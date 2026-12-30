/**
 * What the executor needs to know about each module a plan names: what its own SGBD lets the app
 * send it (lib/moduleProtocol), its catalogue jobs with their best telegrams, and the SGBD code that
 * reads its answers where that ships (lib/sgbd/results).
 *
 * Loaded once, before the run, for the plan's modules and the DME (whose block 19 every cycle
 * reads). A module missing from the index stays out of the map, and the executor refuses its steps
 * as `unknown module` rather than guessing an address.
 */
import { jobIndex, loadEcuCatalog, text, type EcuIndex } from '../ecuCatalog.ts';
import { moduleProtocol } from '../moduleProtocol.ts';
import { loadSgbdResults } from '../sgbd/results.ts';
import { bestTelegram, loadProtocolTelegrams, loadTelegrams } from '../telegrams.ts';
import type { ProbeModule } from './executor.ts';
import { modulesOf, type ProbeStep } from './plan.ts';
import { scanTargets, type ScanTarget } from './scan.ts';

export async function loadProbeModules(steps: readonly ProbeStep[], index: EcuIndex): Promise<Map<string, ProbeModule>> {
    const ids = [...new Set(['mss54', ...modulesOf(steps)])];
    const out = new Map<string, ProbeModule>();
    await Promise.all(
        ids.map(async (id) => {
            const entry = index.modules.find((m) => m.id === id);
            if (!entry) return;
            const [table, profile, results] = await Promise.all([loadTelegrams(id), loadEcuCatalog(id).catch(() => null), loadSgbdResults(id)]);
            const jobs = profile ? jobIndex(profile) : new Map();
            out.set(id, {
                protocol: moduleProtocol(id, entry.address, table),
                job: (jobId) => {
                    const job = jobs.get(jobId);
                    // The frame only when it is asked for: finding it runs the job's own code against
                    // EdiabasLib's record of it, about a minute on a head unit for SMG II's FS_LESEN.
                    return job ? { job, get telegram() { return bestTelegram(table, jobId); } } : null;
                },
                results,
                faultText: (code) => {
                    const known = profile?.faultText?.find((f) => f.code.trim().toLowerCase() === code.trim().toLowerCase());
                    return known && profile ? text(profile, known.text, 'en').text || null : null;
                },
            });
        }),
    );
    return out;
}

/**
 * Every module in the index with what its own SGBD lets the app send it, grouped by address for
 * an all-module scan (lib/probe/scan). A module whose telegram table does not load is still listed:
 * with no frame, its address says it was not asked rather than disappearing from the answer.
 */
export async function loadScanTargets(index: EcuIndex): Promise<ScanTarget[]> {
    const protocols = await Promise.all(index.modules.map(async (m) => moduleProtocol(m.id, m.address, await loadProtocolTelegrams(m.id))));
    return scanTargets(protocols);
}
