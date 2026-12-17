'use client';

/**
 * "What will actually go out on the wire" — per job, when it is knowable.
 *
 * `tools/extract_telegrams.py` walks the SGBD `.prg` bytecode offline and
 * recovers the DS2 request frames each job emits. That is a STATIC scrape of a
 * bytecode interpreter, so its confidence varies and the grading matters more
 * than the bytes:
 *
 *   single   — exactly one telegram, emitted by this job and no other. These
 *              are the bytes. Cross-validated: SMG II's SEED_KEY extracts as
 *              `32 08 90 42 4d 57 05 f7`, byte-identical to what ds2-core
 *              builds from scratch, checksum included.
 *   multiple — several candidates. The job branches, and which frame goes out
 *              depends on arguments or ECU state the scrape cannot evaluate.
 *   shared   — the same frame appears under several job names. The SGBD builds
 *              the real request from arguments at run time, and the scrape
 *              recovered only the template.
 *
 * A shared telegram is NOT this job's telegram. Showing one as if it were is
 * how you send a neighbouring job's command, so the UI prints the grade next to
 * the bytes every time and the run gate treats anything below `single` as
 * unknown.
 *
 * DSC (E46) has ZERO single-graded telegrams — not in its 15 reads, not anywhere:
 * all 124 rows in its table are `shared` or `multiple`. That is a real result
 * about the module, not a gap to paper over, and it is why nothing in DSC is
 * runnable.
 *
 * (This said "all 48 jobs". 48 is the number of KEYS IN THIS TABLE; the DSC
 * catalogue has 54 jobs, six of which the scrape recovered nothing for. Two
 * different counts, and the sentence used the wrong one.)
 */

import { loadEcuCatalog } from './ecuCatalog.ts';
import { readEcuData } from './ecuData.ts';
import { agreeInSlices, loadJobFramesOracle, withAgreedFrames } from './sgbd/agreedFrame.ts';
import { loadSgbdResults } from './sgbd/results.ts';

export type TelegramConfidence = 'single' | 'multiple' | 'shared';

export interface Telegram {
    /** Space-separated lowercase hex, address byte first, checksum last. */
    hex: string;
    /** The DS2 control byte. */
    cmd: number;
    /** Its human name, from the extractor's own table. */
    cmdName: string;
    occurrences: number;
    sharedWithJobs?: number;
    confidence: TelegramConfidence;
    /**
     * Every frame of a job that sends several, in order, the first (`hex`) included: what its own code
     * and EdiabasLib send for it (sgbd/agreedFrame.ts). Absent: the job sends one frame.
     */
    sequence?: string[];
    /**
     * `agreed`: built by the job's own code, and EdiabasLib builds the same (sgbd/agreedFrame.ts
     * `telegramOfAgreed`). Only such a frame is sent (2026-11-29). Absent: the offline scrape's reading of
     * the bytecode, kept to show and never to send.
     */
    basis?: 'agreed';
    /** EdiabasLib's run of it ended OKAY (sgbd/agreedFrame `AgreedFrame.endedOkay`). */
    endedOkay?: true;
    /**
     * The job's own code and EdiabasLib both send nothing for it, and it ends without an error (INFO,
     * which says what the SGBD file is, and reads that answer from the file's own tables). The app runs
     * its code and answers it; nothing goes to the car (owner's plan, 2026-11-29). `hex` is empty.
     */
    local?: true;
}

export interface TelegramTable {
    module: string;
    sgbd: string;
    address: number;
    source?: string;
    /** `kwp-ds2`: KWP2000-shaped frames on DS2's line (lib/kwpOnDs2). Absent: DS2. */
    framing?: 'kwp-ds2';
    jobs: Record<string, Telegram[]>;
    /**
     * The table as the offline scrape read it, before `withAgreedFrames` kept only the agreed frames in
     * `jobs`. moduleProtocol takes the module's own protocol frames (IDENT, FS_LESEN, FS_LOESCHEN,
     * DIAGNOSE_AUFRECHT, DIAGNOSE_ENDE, AIF) from it by exact bytes, as it did before: those frames go by
     * their own gate (`fault-read`, runGate `mayJobSend`) and their own decoders, not as jobs.
     */
    scraped?: Record<string, Telegram[]>;
}

const cache = new Map<string, TelegramTable | null>();

/**
 * Returns null — not a throw — when a module has no table. A missing telegram
 * file must degrade the job view to "unknown", never break it: the catalogue is
 * still worth reading without one.
 */
export async function loadTelegrams(moduleId: string): Promise<TelegramTable | null> {
    const hit = cache.get(moduleId);
    if (hit !== undefined) return hit;
    try {
        const raw = await loadRaw(moduleId);
        if (!raw) {
            cache.set(moduleId, null);
            return null;
        }
        // A job that takes no values sends what its own code and EdiabasLib build alike (sgbd/agreedFrame).
        const [oracle, results, profile] = await Promise.all([loadJobFramesOracle(), loadSgbdResults(moduleId), loadEcuCatalog(moduleId).catch(() => null)]);
        const table = withAgreedFrames(raw, oracle, results, profile?.jobs);
        cache.set(moduleId, table);
        return table;
    } catch {
        cache.set(moduleId, null);
        return null;
    }
}

/**
 * `loadTelegrams`, with every job agreed ahead (sgbd/agreedFrame `agreeInSlices`) a few milliseconds at a
 * time: for what reads every job's frame at once (the rows of the screen and the assistant's status, the
 * catalogue), so that the page keeps answering while SMG II's take seconds. The same table.
 */
export async function loadAgreedTelegrams(moduleId: string): Promise<TelegramTable | null> {
    const table = await loadTelegrams(moduleId);
    await agreeInSlices(table);
    return table;
}

const rawOnce = new Map<string, Promise<TelegramTable | null>>();
const loadRaw = (moduleId: string): Promise<TelegramTable | null> => {
    let p = rawOnce.get(moduleId);
    if (!p) {
        p = readEcuData(`${moduleId}.telegrams.json`)
            .then((res) => (res.ok ? (res.json() as Promise<TelegramTable>) : null))
            .catch(() => null);
        rawOnce.set(moduleId, p);
    }
    return p;
};

const protocolCache = new Map<string, TelegramTable | null>();

/**
 * The table for what needs every module's protocol frames at once (identity, the all-module scan):
 * agreed as `loadTelegrams` agrees it (each job when first asked for), without loading every module's
 * catalogue to learn its read bytes, which `loadTelegrams` does when the module is opened. The full table
 * where it is already loaded.
 */
export async function loadProtocolTelegrams(moduleId: string): Promise<TelegramTable | null> {
    const full = cache.get(moduleId);
    if (full !== undefined) return full;
    const hit = protocolCache.get(moduleId);
    if (hit !== undefined) return hit;
    try {
        const raw = await loadRaw(moduleId);
        const [oracle, results] = raw ? await Promise.all([loadJobFramesOracle(), loadSgbdResults(moduleId)]) : [null, null];
        const table = raw ? withAgreedFrames(raw, oracle, results) : null;
        protocolCache.set(moduleId, table);
        return table;
    } catch {
        protocolCache.set(moduleId, null);
        return null;
    }
}

/** The best telegram for a job, or null. Best = the highest confidence present. */
export function bestTelegram(table: TelegramTable | null, jobId: string): Telegram | null {
    const list = table?.jobs[jobId];
    if (!list || list.length === 0) return null;
    const rank: Record<TelegramConfidence, number> = { single: 3, multiple: 2, shared: 1 };
    return list.reduce((best, t) => (rank[t.confidence] > rank[best.confidence] ? t : best));
}

/**
 * Is this job's request known well enough to send?
 *
 * Only a frame the job's own code builds and EdiabasLib builds alike (`basis: 'agreed'`), reads as well
 * as drives (owner's plan, 2026-11-29). The offline scrape's `single` used to open a read on its own: a
 * reading of the bytecode, never compared with what BMW's runner sends, and it carried whatever values
 * the bytecode held. It is shown, and no longer sent.
 */
export function telegramIsCertain(t: Telegram | null): t is Telegram {
    return !!t && t.basis === 'agreed';
}
