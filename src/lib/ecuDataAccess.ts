/**
 * The module tables (`/ecu-data/`), for a signed-in owner only — and what the page does for everyone else.
 *
 * The tables are made from BMW's SGBD and the karter16 decompilation (THIRD-PARTY-NOTICES.md §3), and they
 * go only to a signed-in owner (m3 ledger §3a decision 18): the gate answers 401 for them to anyone else,
 * open or closed (functions/_middleware.ts `OWNER_ONLY`). Almost everything this app does stands on them —
 * the module list, the jobs, the telegrams it may send, which module answers at an address, PRACTICE's car.
 *
 * Without this file, an ACW visitor's page asked for each table anyway and was refused each time: thirteen
 * 401s in the console on the first screen, and "Could not load the catalogue for mss54 (HTTP 401)" in the
 * notice line (measured on `wrangler pages dev`, 2026-12-14). So, in the ACW build, the loader asks the
 * gate once per page before the first table (`/_gate/status`, the question the table's own request would
 * have put with the same cookie, and which carries nothing). `expired` — nobody signed in — locks the
 * tables for the page: no table is asked for, every read answers 401 at once, and the screen says what a
 * sign-in adds (`tablesLocked`). `active` and `unknown` (offline, m3 not answering, or no gate at all, as
 * under the e2e runner's static server) read the tables as before. A 401 that comes anyway locks them too.
 *
 * Signing in goes through the gate and comes back to a new page, so the lock never needs undoing here.
 */
import { configureEcuData, fetchEcuDataFromPage, type EcuDataLoader, type EcuDataResponse } from '@tsunagi/monitoring-engine';
import { heardGate } from './signInState';
import { gateStatus, isPreviewBuild, type GateState } from './sync/owner-sync';
import { signedInBefore } from './sync/ownerApi';

let locked = false;
const listeners = new Set<() => void>();

function lock(): void {
    if (locked) return;
    locked = true;
    for (const l of listeners) l();
}

/** Whether this page has been told the tables are not for it. For useSyncExternalStore. */
export const tablesLockedStore = {
    subscribe(l: () => void): () => void {
        listeners.add(l);
        return () => listeners.delete(l);
    },
    snapshot: (): boolean => locked,
    serverSnapshot: (): boolean => false,
};

const REFUSED: EcuDataResponse = { ok: false, status: 401, json: async () => null };

let asked: Promise<GateState> | null = null;

/** The page's loader: the gate's answer first in the ACW build, then the table. */
export const ownerEcuData: EcuDataLoader = async (file) => {
    if (locked) return REFUSED;
    if (isPreviewBuild()) {
        asked ??= gateStatus().then(({ state }) => {
            heardGate(state, signedInBefore());
            return state;
        });
        if ((await asked) === 'expired') {
            lock();
            return REFUSED;
        }
    }
    const res = await fetchEcuDataFromPage(file);
    if (res.status === 401) lock();
    return res;
};

/** Installed once, by the page, before the first table is read. */
export function installEcuDataAccess(): void {
    configureEcuData(ownerEcuData);
}

/** Tests only: a fresh page. */
export function resetEcuDataAccessForTest(): void {
    locked = false;
    asked = null;
}
