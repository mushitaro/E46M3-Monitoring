/**
 * The frame a job that takes values sends for the values chosen, built by the job's own code.
 *
 * The owner decided (2026-11-15) that the jobs that drive something run with values chosen on the
 * screen: SMG II's STEUERN_STELLGLIED (which actuator, active or not), the DME's pin forcing, the
 * resets that name what they reset. A scraped frame carries values nobody chose, and a template
 * filled here would be this app's reading of the SGBD. So the module's own SGBD code is run, dry,
 * with the values as EDIABAS takes them (strings, first argument first): it stops at its send and
 * the frame it built is the one to send (sgbd/vm.ts `runSgbdJob` without `sent`). The interface adds
 * the checksum, as EDIABAS's does.
 *
 * The code is carried for these jobs only where the dump has every table they read
 * (tools/gen_sgbd_results.py). A job whose code is not carried is shown and not run.
 */
import { runSgbdJob, type SgbdJobCode } from './vm.ts';
import { loadSgbdResults, type SgbdResultsTable } from './results.ts';

export type JobFrame = { ok: true; hex: string; bytes: Uint8Array; usedClock?: boolean } | { ok: false; why: string; usedClock?: boolean };

const fromBase64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));
const hexOf = (b: Uint8Array) => Array.from(b, (x) => x.toString(16).padStart(2, '0')).join(' ');

/** Whether the module's own code for this job is carried (so its frame can be built for chosen values). */
export function hasJobCode(table: SgbdResultsTable | null, jobId: string): boolean {
    return !!table?.jobs[jobId];
}

/** The frame the job builds for these values, from a loaded table. Pure. */
export function jobFrameFrom(table: SgbdResultsTable | null, address: number, jobId: string, args: readonly string[], also?: ReadonlySet<number>): JobFrame {
    const entry = table?.jobs[jobId];
    if (!table || !entry) return { ok: false, why: `the code of ${jobId} is not carried` };
    const job: SgbdJobCode = { code: fromBase64(entry.code), base: entry.base };
    let run;
    try {
        run = runSgbdJob(job, { args, tables: table.tables, shm: initialShm(table) });
    } catch (e) {
        return { ok: false, why: `the job did not run: ${e instanceof Error ? e.message : String(e)}` };
    }
    const req = run.request;
    if (!req) return { ok: false, why: run.stopped ? `the job stopped before sending: ${run.stopped.reason}` : 'the job sent nothing' };
    const f = finishFrame(req, address, also);
    return run.usedClock ? { ...f, usedClock: true } : f;
}

/**
 * EDIABAS's shared memory as the SGBD's INITIALISIERUNG leaves it: EDIABAS runs that job before the
 * first job of an SGBD, and a job may read what it set (IHKA's drive jobs do). Run dry: it stops at a
 * send, if it has one, as nothing of it goes on the line here.
 */
export function initialShm(table: SgbdResultsTable | null): Map<string, Uint8Array> {
    const shm = new Map<string, Uint8Array>();
    const init = table?.jobs.INITIALISIERUNG;
    if (!table || !init) return shm;
    try {
        runSgbdJob({ code: fromBase64(init.code), base: init.base }, { tables: table.tables, shm });
    } catch {
        /* an INITIALISIERUNG the interpreter cannot run leaves nothing shared */
    }
    return shm;
}

/**
 * A frame as the interface sends it: the job's bytes and the XOR checksum the interface appends. DS2
 * counts every byte in its second; KWP on DS2 (the DSC MK60: `B8 <target> F1 <LL> …`, ../kwpOnDs2)
 * counts the data in its fourth. Either way it must be to this module (or to an address `also` lists) and
 * its length must be its own.
 */
export function finishFrame(req: Uint8Array, address: number, also?: ReadonlySet<number>): JobFrame {
    // `also`: another module's address this module's own jobs send to (../otherAddress, D1).
    if (req.length < 3 || (req[0] !== address && !also?.has(req[0]))) return { ok: false, why: `the job would send ${hexOf(req)}, not to this module` };
    const bytes = new Uint8Array(req.length + 1);
    bytes.set(req);
    bytes[req.length] = req.reduce((x, b) => x ^ b, 0);
    const kwp = req[0] === 0xb8;
    const whole = kwp ? (bytes.length >= 5 ? bytes[3] + 5 : -1) : bytes[1];
    if (whole !== bytes.length) return { ok: false, why: `the job built ${hexOf(bytes)}, whose length byte is not its length` };
    return { ok: true, hex: hexOf(bytes), bytes };
}

/** The frame the job builds for these values. */
export async function buildJobFrame(moduleId: string, address: number, jobId: string, args: readonly string[]): Promise<JobFrame> {
    return jobFrameFrom(await loadSgbdResults(moduleId), address, jobId, args);
}
