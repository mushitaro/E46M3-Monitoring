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
import { answerFrame, telemetryValues, loadSgbdResults, type SgbdResultsTable } from './results.ts';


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
        if (!job || job.catalogOnly || job.class !== 'read' || job.args.length > 0 || !tel || !telegramIsCertain(tel)) continue;
        // The units are constants in the job's own code (`…_EINH`): read them by running it once on
        // an answer of zeros long enough for every value. Nothing is sent. A job whose code would
        // send another frame than the table's, or a second one, cannot be read from one answer:
        // it offers no channel rather than an empty one. A KWP-on-DS2 module (the DSC MK60) answers
        // in its own shape, `B8 F1 <target> LL <SID+0x40> …`, which its code reads.
        const kwp = d.telegrams?.framing === 'kwp-ds2';
        // Some of its reads take a first data byte of 0 as "no message yet" and ask again (the CAN
        // reads, `22 01 F5` …): there an answer of ones is run instead. Either way nothing is sent.
        const zeros = kwp ? kwpAnswerOf(tel.hex, 0) : answerFrame(d.address, 0xa0, new Uint8Array(240));
        if (!zeros) continue;
        let values = telemetryValues(d.results, jobId, tel.hex, zeros, kwp);
        const ones = kwp && !values.length ? kwpAnswerOf(tel.hex, 1) : null;
        if (ones) values = telemetryValues(d.results, jobId, tel.hex, ones, kwp);
        const units = new Map(values.map(v => [v.name, v.unit]));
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
        if (!d || !job || job.class !== 'read' || jobId.startsWith('FS_') || job.args.length > 0 || jobReturnsVin(job) || (!native && !d.results.jobs[jobId]) || !job.results.some((r) => r.name === result)) {
            unknown.push(c);
            continue;
        }
        const key = `${module}:${jobId}`;
        const read: ModuleLogRead = reads.get(key) ?? { module, address: d.address, job, telegram: bestTelegram(d.telegrams, jobId), results: d.results, wanted: new Set<string>(),
            ...(d.telegrams?.framing === 'kwp-ds2' ? { kwp: true as const } : {}) };
        read.wanted.add(result);
        reads.set(key, read);
    }
    return { reads: [...reads.values()], unknown };
}

/**
 * Whether this read may go on this sample, and its frame. `null` frame: not now (moving, or not
 * measured stationary), the values of this sample are empty. A refusal for any other reason is
 * returned as `refused`, and the run stops reading it.
 */
export function moduleLogGate(read: ModuleLogRead, ledger: Ledger, motion: Motion): { frame: Uint8Array | null } | { refused: string } {
    if (read.job.class !== 'read' || read.job.args.length) return { refused: 'run_block_notRead' };
    const v = mayRun(read.job, read.telegram, ledger, { moduleId: read.module, motion });
    if (!v.allowed) return v.reason === 'run_block_moving' ? { frame: null } : { refused: v.reason };
    if (v.requires === 'parked' && motion !== 'parked') return { frame: null };
    const bytes = telegramBytes(v.telegram.hex);
    if (!bytes || bytes[0] !== read.address) return { refused: 'run_block_noTelegram' };
    if (read.kwp && !kwpFrameOf(v.telegram.hex, read.job.id)) return { refused: 'run_block_noTelegram' };
    return { frame: bytes };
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
    const decoded = telemetryValues(read.results, read.job.id, hex, answerFrame(frame.address, frame.controlOrStatus, frame.payload));
    const out: Record<string, number | null> = {};
    for (const r of read.wanted) out[`${read.module}:${read.job.id}:${r}`] = null;
    for (const v of decoded) {
        if (read.wanted.has(v.name) && typeof v.value === 'number') out[`${read.module}:${read.job.id}:${v.name}`] = v.value;
    }
    return out;
}
