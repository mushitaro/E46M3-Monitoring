'use client';

/**
 * Another module's values as DATALOG channels: `module:JOB:RESULT`, the same names PROBE samples
 * (lib/probe/plan `moduleChannel`). A channel exists where the module's SGBD code for reading that
 * job's answer ships (lib/sgbd/results) and the job takes no argument; its name and unit are the
 * catalogue's. Each is read once per sample, through the run gate, by the job's own code — so a
 * read that may go only parked is empty while the car moves.
 */

import { nativeMeasurement } from './nativeMeasurement.ts';
import type { Ds2Frame } from '@tsunagi/ds2-core';
import { jobIndex, loadEcuCatalog, text, type CatalogJob, type EcuProfile } from '../ecuCatalog.ts';
import type { Ledger } from '../ledger.ts';
import { kwpFrameOf } from '../kwpOnDs2.ts';
import { jobReturnsVin } from '../vin.ts';
import { mayRun, telegramBytes } from '../runGate.ts';
import { bestTelegram, loadTelegrams, telegramIsCertain, type Telegram } from '../telegrams.ts';
import type { Motion } from '../vehicleState.ts';
import { canValuesOf, readCanValues } from './canMessage.ts';
import { answerFrame, foldResults, telemetryValues, loadSgbdResults, type SgbdResultsTable } from './results.ts';
import { readSequence, sequenceOf, sequenceUnits } from './sequenceRead.ts';
import { stepSgbdJob, traceSgbdJob, type SgbdRun, type SgbdTables, type SteppedSgbdJob } from './vm.ts';


export interface ModuleChannelInfo {
    channel: string;
    module: string;
    job: string;
    result: string;
    name: string;
    ja: string;
    unit: string | null;
}

const CHANNEL = /^([a-z0-9_]{2,32}):([A-Z0-9_]{2,64}):([A-Z0-9_]{1,64})$/;

export const isModuleChannel = (c: string) => CHANNEL.test(c) && !c.startsWith('ram:');

interface ModuleData {
    address: number;
    profile: EcuProfile;
    jobs: Map<string, CatalogJob>;
    telegrams: Awaited<ReturnType<typeof loadTelegrams>>;
    results: SgbdResultsTable;
}

const data = new Map<string, Promise<ModuleData | null>>();

/** The module's catalogue, telegrams and SGBD reading code, or null where any is missing. */
export function moduleLogData(module: string, address: number): Promise<ModuleData | null> {
    const key = `${address}:${module}`;
    let hit = data.get(key);
    if (!hit) {
        hit = Promise.all([loadEcuCatalog(module).catch(() => null), loadTelegrams(module), loadSgbdResults(module)]).then(([profile, telegrams, results]) =>
            profile?.address === address && profile.id === module && telegrams?.module === module && telegrams.address === address && results?.module === module ? { address, profile, jobs: jobIndex(profile), telegrams, results } : null,
        );
        data.set(key, hit);
        void hit.then(value => { if (!value && data.get(key) === hit) data.delete(key); },
            () => { if (data.get(key) === hit) data.delete(key); });
    }
    return hit;
}

/** Every channel a module offers DATALOG: each numeric result of each argument-free job whose code ships. */
export function moduleChannels(module: string, d: ModuleData): ModuleChannelInfo[] {
    const out: ModuleChannelInfo[] = [];
    for (const job of d.jobs.values()) {
        const spec = nativeMeasurement(d.results, module, job.id);
        if (!spec || job.class !== 'read' || job.args.length || job.catalogOnly || !job.results.some(r => r.name === spec.result)) continue;
        out.push({ channel: [module, job.id, spec.result].join(':'), module, job: job.id, result: spec.result,
            name: job.en, ja: job.ja, unit: spec.unit });
    }
    for (const jobId of Object.keys(d.results.jobs)) {
        // The fault read is conducted by its own job (sgbd/faultRead), not sampled.
        if (jobId.startsWith('FS_')) continue;
        const job = d.jobs.get(jobId);
        const tel = bestTelegram(d.telegrams, jobId);
        if (!job || job.catalogOnly || job.class !== 'read' || job.args.length > 0 || !tel || !telegramIsCertain(tel) || jobReturnsVin(job)) continue;
        // The units are constants in the job's own code (`…_EINH`): read them by running it once on
        // an answer of zeros long enough for every value. Nothing is sent. A job that sends several
        // frames is run through all of them (./sequenceRead); one whose code would send anything but
        // the table's frames offers no channel rather than an empty one. A KWP-on-DS2 module (the DSC MK60) answers
        // in its own shape, `B8 F1 <target> LL <SID+0x40> …`, which its code reads.
        const kwp = d.telegrams?.framing === 'kwp-ds2';
        // Some of its reads take a first data byte of 0 as "no message yet" and ask again (the CAN
        // reads, `22 01 F5` …): there an answer of ones is run instead. Either way nothing is sent.
        const zeros = kwp ? kwpAnswerOf(tel.hex, 0) : answerFrame(d.address, 0xa0, new Uint8Array(240));
        if (!zeros) continue;
        let values = telemetryValues(d.results, jobId, tel.hex, zeros, kwp);
        const sequence = kwp ? null : sequenceOf(tel);
        // Its status bits and its "no message yet" bytes: an answer of zeros first, one of ones where that gives nothing.
        if (sequence && !values.length) values = sequenceUnits(d.results, jobId, d.address, sequence, 0);
        if (sequence && !values.length) values = sequenceUnits(d.results, jobId, d.address, sequence, 1);
        const ones = kwp && !values.length ? kwpAnswerOf(tel.hex, 1) : null;
        if (ones) values = telemetryValues(d.results, jobId, tel.hex, ones, kwp);
        // A read whose code asks the same frame until it has seen enough is recorded over the run, one
        // send a sample (`heldRead`): its values are those of the job's own run when it ends.
        const units = new Map<string, string | null>(values.length ? values.map(v => [v.name, v.unit]) : (heldRead(d.results, jobId, tel.hex, ones ?? zeros)?.values ?? []).map(v => [v.name, v.unit]));
        for (const r of job.results) {
            if (r.role !== 'value' && r.role !== 'status') continue;
            if (!units.has(r.name) || r.type === 'string' || r.name === 'JOB_STATUS') continue;
            out.push({
                channel: `${module}:${jobId}:${r.name}`,
                module,
                job: jobId,
                result: r.name,
                name: text(d.profile, r.comment, 'en').text || r.name,
                ja: text(d.profile, r.comment, 'ja').text || r.name,
                unit: units.get(r.name) ?? null,
            });
        }
        // What the same answer carries that the SGBD names no result for (./canMessage).
        for (const v of canValuesOf(module, jobId)) out.push({ channel: `${module}:${jobId}:${v.result}`, module, job: jobId, result: v.result, name: v.en, ja: v.ja, unit: v.unit });
    }
    return out;
}

/** An answer to a KWP-on-DS2 request filled with `fill`, as the module lays one out; null when it is not one. */
function kwpAnswerOf(hex: string, fill: number): Uint8Array | null {
    const f = kwpFrameOf(hex, 'units');
    if (!f || f.data.length === 0) return null;
    const data = [f.data[0] + 0x40, ...f.data.subarray(1)];
    const head = [0xb8, 0xf1, f.target, 0, ...data, ...new Array<number>(240 - data.length).fill(fill)];
    head[3] = head.length - 4;
    let x = 0;
    for (const b of head) x ^= b;
    return Uint8Array.from([...head, x]);
}

const fromB64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hexBytes = (h: string) => Uint8Array.from(h.trim().split(/\s+/), (x) => parseInt(x, 16));

/**
 * Whether a read's own code sends its one frame again and again until it has seen enough, and the
 * values it then returns — found by running the code on the same answer every time, nothing sent.
 * The DSC MK60's STATUS_LWS_LI_RE_MAX is one: it reads the steering angle (`22 01 F5`) up to 160 times
 * (its 16 seconds), keeps the largest left and right, and ends early once the wheel has been turned
 * both ways and back. One answer cannot give it; a recording can, a send each sample (運営者 2026-12-05,
 * J1-5「作る」). Null when the job is not such a read: it sends another frame, or never ends, or ends
 * without values.
 *
 * Its code writes each maximum twice under one name, in degrees and then divided by ten (the
 * `…_SAR` results its own list declares, for a test bench): the first, in degrees, is the value.
 */
const held = new Map<string, { values: { name: string; unit: string | null }[] } | null>();
export function heldRead(table: SgbdResultsTable, jobId: string, hex: string, answer: Uint8Array): { values: { name: string; unit: string | null }[] } | null {
    const key = `${table.module}:${jobId}:${hex}`;
    if (held.has(key)) return held.get(key)!;
    const code = table.jobs[jobId];
    let out: { values: { name: string; unit: string | null }[] } | null = null;
    if (code) {
        const sent = hexBytes(hex);
        const frame = sent.subarray(0, sent.length - 1);
        const { run, requests } = traceSgbdJob({ code: fromB64(code.code), base: code.base }, { tables: table.tables as SgbdTables, maxSends: HELD_MAX_SENDS, reply: () => answer });
        const same = requests.length > 1 && requests.every((r) => r.length === frame.length && r.every((b, i) => b === frame[i]));
        const values = same && !run.stopped ? heldValuesOf(run) : null;
        out = values && Object.keys(values).length ? { values: Object.entries(values).map(([name, v]) => ({ name, unit: v.unit })) } : null;
    }
    held.set(key, out);
    return out;
}

/** How many sends a held read may take before it is not one: far past the 160 the steering's takes. */
const HELD_MAX_SENDS = 1000;

/** A held read's numeric values when its run ended well: the first of each name, its unit from the job's `…_EINH`. */
function heldValuesOf(run: SgbdRun): Record<string, { value: number; unit: string | null }> | null {
    const folded = foldResults(run.results);
    if (folded.status !== null && folded.status !== 'OKAY') return null;
    const units = run.results.flatMap((r) => (r.name.endsWith('_EINH') && r.value.kind === 'text' ? [[r.name.slice(0, -5), r.value.value] as const] : []));
    const out: Record<string, { value: number; unit: string | null }> = {};
    for (const v of folded.values) {
        if (typeof v.value !== 'number' || !Number.isFinite(v.value) || v.name in out) continue;
        const unit = v.unit ?? units.filter(([stem]) => v.name.startsWith(`${stem}_`)).sort((a, b) => b[0].length - a[0].length)[0]?.[1] ?? null;
        out[v.name] = { value: v.value, unit };
    }
    return out;
}

/** One module read job a DATALOG run records, with what it needs to go. */
export interface ModuleLogRead {
    module: string;
    address: number;
    job: CatalogJob;
    telegram: Telegram | null;
    results: SgbdResultsTable;
    /** The results of this job the run records. */
    wanted: Set<string>;
    /** The module speaks KWP2000-shaped frames on the DS2 line (kwpOnDs2; the DSC MK60): sent and read as such. */
    kwp?: true;
    /** A held read (`heldRead`): its own code runs across the samples, one send each. */
    held?: { step: SteppedSgbdJob | null; next: Uint8Array | null };
}

/** The reads a selection needs, one per (module, job); null entries for channels no read can give. */
export async function moduleLogReads(channels: readonly string[], addressOf: (module: string) => number | null): Promise<{ reads: ModuleLogRead[]; unknown: string[] }> {
    const reads = new Map<string, ModuleLogRead>();
    const unknown: string[] = [];
    for (const c of channels) {
        const m = CHANNEL.exec(c);
        if (!m || m[1] === 'ram') { unknown.push(c); continue; }
        const [, module, jobId, result] = m;
        const address = addressOf(module);
        const d = address === null ? null : await moduleLogData(module, address);
        const job = d?.jobs.get(jobId);
        const native = nativeMeasurement(d?.results, module, jobId)?.result === result;
        // A job that returns the VIN is never sampled: its answer would sit in the run and the read records.
        if (!d || !job || job.class !== 'read' || jobId.startsWith('FS_') || job.args.length > 0 || jobReturnsVin(job) || (!native && !d.results.jobs[jobId]) || !(job.results.some((r) => r.name === result) || canValuesOf(module, jobId).some((v) => v.result === result))) {
            unknown.push(c);
            continue;
        }
        const key = `${module}:${jobId}`;
        const telegram = bestTelegram(d.telegrams, jobId);
        const kwp = d.telegrams?.framing === 'kwp-ds2';
        const sample = telegram && !native ? (kwp ? kwpAnswerOf(telegram.hex, 1) : answerFrame(d.address, 0xa0, new Uint8Array(240))) : null;
        const isHeld = !!(sample && telegram && heldRead(d.results, jobId, telegram.hex, sample));
        const read: ModuleLogRead = reads.get(key) ?? { module, address: d.address, job, telegram, results: d.results, wanted: new Set<string>(),
            ...(kwp ? { kwp: true as const } : {}), ...(isHeld ? { held: { step: null, next: null } } : {}) };
        read.wanted.add(result);
        reads.set(key, read);
    }
    return { reads: [...reads.values()], unknown };
}

/**
 * Whether this read may go on this sample, and its frame. `null` frame: not now (moving, or not
 * measured stationary), the values of this sample are empty. A refusal for any other reason is
 * returned as `refused`, and the run stops reading it. `sequence` is there when the job sends several
 * frames: the sample then takes all of them (`moduleLogSequence`).
 */
export function moduleLogGate(read: ModuleLogRead, ledger: Ledger, motion: Motion): { frame: Uint8Array | null; sequence?: readonly string[] } | { refused: string } {
    if (read.job.class !== 'read' || read.job.args.length) return { refused: 'run_block_notRead' };
    const v = mayRun(read.job, read.telegram, ledger, { moduleId: read.module, motion });
    if (!v.allowed) return v.reason === 'run_block_moving' ? { frame: null } : { refused: v.reason };
    if (v.requires === 'parked' && motion !== 'parked') return { frame: null };
    const bytes = telegramBytes(v.telegram.hex);
    if (!bytes || bytes[0] !== read.address) return { refused: 'run_block_noTelegram' };
    if (read.kwp && !kwpFrameOf(v.telegram.hex, read.job.id)) return { refused: 'run_block_noTelegram' };
    const sequence = read.kwp || read.held ? null : sequenceOf(v.telegram);
    return { frame: bytes, ...(sequence ? { sequence } : {}) };
}

/** The values a job that sends several frames gives the channels this read records; `send` puts one frame out (./sequenceRead). */
export async function moduleLogSequence(read: ModuleLogRead, sequence: readonly string[], send: Parameters<typeof readSequence>[1]): Promise<Record<string, number | null>> {
    const { numbers } = await readSequence({ module: read.module, address: read.address, jobId: read.job.id, results: read.results, frames: sequence }, send);
    const out: Record<string, number | null> = {};
    for (const r of read.wanted) out[`${read.module}:${read.job.id}:${r}`] = null;
    for (const v of numbers) {
        if (read.wanted.has(v.name) && typeof v.value === 'number') out[`${read.module}:${read.job.id}:${v.name}`] = v.value;
    }
    return out;
}

/** The values one KWP-on-DS2 answer (the whole frame, as it came) gives the channels this read records. */
export function moduleLogKwpValues(read: ModuleLogRead, sent: Uint8Array, answer: Uint8Array): Record<string, number | null> {
    const hex = Array.from(sent, (x) => x.toString(16).padStart(2, '0')).join(' ');
    const out: Record<string, number | null> = {};
    for (const r of read.wanted) out[`${read.module}:${read.job.id}:${r}`] = null;
    for (const v of telemetryValues(read.results, read.job.id, hex, answer, true)) {
        if (read.wanted.has(v.name) && typeof v.value === 'number') out[`${read.module}:${read.job.id}:${v.name}`] = v.value;
    }
    return out;
}

/** The values one answer gives the channels this read records. */
export function moduleLogValues(read: ModuleLogRead, sent: Uint8Array, frame: Ds2Frame): Record<string, number | null> {
    const hex = Array.from(sent, (x) => x.toString(16).padStart(2, '0')).join(' ');
    const decoded = [
        ...telemetryValues(read.results, read.job.id, hex, answerFrame(frame.address, frame.controlOrStatus, frame.payload)),
        ...readCanValues(read.module, read.job.id, frame.controlOrStatus, frame.payload),
    ];
    const out: Record<string, number | null> = {};
    for (const r of read.wanted) out[`${read.module}:${read.job.id}:${r}`] = null;
    for (const v of decoded) {
        if (read.wanted.has(v.name) && typeof v.value === 'number') out[`${read.module}:${read.job.id}:${v.name}`] = v.value;
    }
    return out;
}

/**
 * Whether a held read's own code wants `frame` sent now: it starts the job on its first sample, and
 * after that asks what the job built last. False when the job would send anything else: the frame is
 * then not sent, and the run stops recording it.
 */
export function moduleLogHeldWants(read: ModuleLogRead, frame: Uint8Array): boolean {
    if (!read.held) return false;
    if (!read.held.step) {
        const code = read.results.jobs[read.job.id];
        if (!code) return false;
        const step = stepSgbdJob({ code: fromB64(code.code), base: code.base }, { tables: read.results.tables as SgbdTables });
        const first = step.start();
        if (!('request' in first)) return false;
        read.held = { step, next: first.request };
    }
    const next = read.held.next;
    const mine = frame.subarray(0, frame.length - 1);
    return !!next && next.length === mine.length && next.every((b, i) => b === mine[i]);
}

/**
 * The values one answer gives a held read's channels: null on every sample but the one where its own
 * run ends, which gives the run's values; the next sample starts it again. An answer it cannot read
 * ends the run with nothing, and the next sample starts afresh. `answer` is the whole frame as the
 * job reads it (a KWP-on-DS2 answer as it came, a DS2 one as `answerFrame` lays it out).
 */
export function moduleLogHeldValues(read: ModuleLogRead, answer: Uint8Array): Record<string, number | null> {
    const out: Record<string, number | null> = {};
    for (const r of read.wanted) out[`${read.module}:${read.job.id}:${r}`] = null;
    const step = read.held?.step;
    if (!read.held || !step) return out;
    const r = step.answer(answer);
    if ('request' in r) {
        read.held.next = r.request;
        return out;
    }
    read.held = { step: null, next: null };
    const values = r.run.stopped ? null : heldValuesOf(r.run);
    for (const name of read.wanted) {
        const v = values?.[name];
        if (v) out[`${read.module}:${read.job.id}:${name}`] = v.value;
    }
    return out;
}
