/**
 * A read job that sends several frames, taken as one sample.
 *
 * The cluster's STATUS_IO_LESEN asks seven blocks and names its results as it goes (the oil pressure
 * switch is in the fifth); the DSC's and the steering sensor's reads ask the IDENT first. PROBE and
 * DATALOG used to send the first frame alone, which the job's own code cannot be read from.
 *
 * The job runs here as it runs on the module's own screen (link/session `readByCode`): each frame it
 * builds goes only if it is the next of the frames the gate opened (its own code and EdiabasLib build
 * them alike, sgbd/agreedFrame), or one already sent asked again, and only as `mayJobSend` lets it.
 * What goes on the line, and how it is retried and recorded, is the caller's `send`.
 */
import type { Ds2Frame } from '@tsunagi/ds2-core';
import { mayJobSend } from '../runGate.ts';
import type { Telegram } from '../telegrams.ts';
import { finishFrame, initialShm } from './jobFrame.ts';
import { answerFrame, foldResults, type ReadValue, type SgbdResultsTable } from './results.ts';
import { runSgbdJobLive, traceSgbdJob, type SgbdRun, type SgbdTables } from './vm.ts';

/** The most frames one sample may take, repeats included: as the module's own screen allows. */
const MAX_SENDS = 16;

/** The frames of a job that sends several, in order; null where it sends one. */
export function sequenceOf(telegram: Telegram | null): readonly string[] | null {
    return telegram?.sequence && telegram.sequence.length > 1 ? telegram.sequence : null;
}

export interface SequenceExchange {
    request: string;
    frame: Ds2Frame;
}

export interface SequenceRead {
    exchanges: SequenceExchange[];
    /** Everything the job reported, as its own code reads the answers; empty when it did not end OKAY. */
    values: ReadValue[];
    /** The numbers among them that do not rest on bytes past an answer's end (as `telemetryValues`). */
    numbers: ReadValue[];
}

const codeOf = (table: SgbdResultsTable, jobId: string) => {
    const code = table.jobs[jobId];
    return code ? { code: Uint8Array.from(atob(code.code), (c) => c.charCodeAt(0)), base: code.base } : null;
};

/** What each table's INITIALISIERUNG leaves shared: run once, and handed to each run as a copy of its own. */
const shared = new WeakMap<SgbdResultsTable, Map<string, Uint8Array>>();
const optionsOf = (table: SgbdResultsTable) => {
    const shm = shared.get(table) ?? initialShm(table);
    shared.set(table, shm);
    return { tables: table.tables as SgbdTables, shm: new Map([...shm].map(([k, v]) => [k, v.slice()] as const)), maxSends: MAX_SENDS };
};

/** What a run reported when it ended well: every result set's status OKAY, and no stop before its end. */
function valuesOf(run: SgbdRun): ReadValue[] {
    if (run.stopped || run.results.some((r) => r.name === 'JOB_STATUS' && r.value.kind === 'text' && r.value.value !== 'OKAY')) return [];
    return foldResults(run.results).values;
}

/** The numbers of a run over `answers`, kept only where they stay the same without each answer's checksum. */
function numbersOf(table: SgbdResultsTable, jobId: string, values: readonly ReadValue[], answers: readonly Uint8Array[]): ReadValue[] {
    const job = codeOf(table, jobId);
    if (!job) return [];
    const { run } = traceSgbdJob(job, { ...optionsOf(table), reply: (_, i) => answers[i]?.subarray(0, -1) ?? null });
    const bounded = valuesOf(run);
    return values.filter((v) => typeof v.value === 'number' && Number.isFinite(v.value) && bounded.some((b) => b.name === v.name && b.value === v.value && b.unit === v.unit));
}

/**
 * The numeric results such a job gives when every frame is answered with `fill`: what it offers as
 * channels, and in which units. Nothing is sent. Empty when it would send anything but its frames.
 */
export function sequenceUnits(table: SgbdResultsTable, jobId: string, address: number, frames: readonly string[], fill: number): ReadValue[] {
    const job = codeOf(table, jobId);
    if (!job) return [];
    const answer = answerFrame(address, 0xa0, new Uint8Array(240).fill(fill));
    const { run, requests } = traceSgbdJob(job, { ...optionsOf(table), reply: () => answer });
    const sent = requests.map((r) => {
        const f = finishFrame(r, address);
        return f.ok ? f.hex : null;
    });
    if (sent.some((h, i) => h === null || (h !== frames[i] && !(i >= frames.length && sent.slice(0, i).includes(h))))) return [];
    return numbersOf(table, jobId, valuesOf(run), requests.map(() => answer));
}

/**
 * Runs the job over the line. `send` puts one frame out and gives back the module's positive answer, or
 * throws; what it throws ends the read and is thrown again here as it was, so that the caller can tell
 * a held gate from a refusal and a refusal from a lost line. No value is given from part of a read.
 */
export async function readSequence(
    read: { module: string; address: number; jobId: string; results: SgbdResultsTable; frames: readonly string[] },
    send: (control: number, payload: Uint8Array, hex: string) => Promise<Ds2Frame>,
): Promise<SequenceRead> {
    const job = codeOf(read.results, read.jobId);
    if (!job) throw new Error(`${read.jobId}: its code is not carried, so its frames cannot be built here`);
    const exchanges: SequenceExchange[] = [];
    const answers: Uint8Array[] = [];
    let failure: { error: unknown } | null = null;
    const run = await runSgbdJobLive(job, {
        ...optionsOf(read.results),
        exchange: async (request) => {
            try {
                const built = finishFrame(request, read.address);
                if (!built.ok) throw new Error(`${read.jobId}: ${built.why}`);
                const i = exchanges.length;
                if (built.hex !== read.frames[i] && !(i >= read.frames.length && exchanges.some((x) => x.request === built.hex))) {
                    throw new Error(`${read.jobId}: frame ${i + 1}: the job would send ${built.hex}, not ${read.frames[i] ?? 'more than it was compared with'}`);
                }
                const may = mayJobSend(read.module, read.address, built.bytes.slice(0, -1));
                if (!may.ok) throw new Error(`${read.jobId}: ${may.why}`);
                const frame = await send(may.control, may.payload, built.hex);
                exchanges.push({ request: built.hex, frame });
                const answer = answerFrame(frame.address, frame.controlOrStatus, frame.payload);
                answers.push(answer);
                return answer;
            } catch (error) {
                failure = { error };
                throw error;
            }
        },
    });
    if (failure) throw (failure as { error: unknown }).error;
    const values = valuesOf(run);
    return { exchanges, values, numbers: numbersOf(read.results, read.jobId, values, answers) };
}
