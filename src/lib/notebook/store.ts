/**
 * CO-WORK kept on this device, in IndexedDB (lib/sync/db.ts, store `notebook`).
 *
 * Every write this device makes goes through `addProblem` inside the transaction that writes it, so
 * what the assistant through the bridge or the owner on the screen writes can only be what the rules
 * allow, and two writers cannot both pass the check against a record that changes between them. An
 * entry brought down from the account was held to the rules there, and is checked here for its shape
 * only (`pullProblem`): the account's record is the one the device follows.
 *
 * Entries are only added: a finding is withdrawn by a `status` entry (rules.ts). The two exceptions
 * are the clock's (`retimeEntries`) and the account's refusal of a plan written on an older version
 * (`dropStalePlans`). Removing a whole record goes with removing what it belongs to, and
 * is not offered yet.
 *
 * ACW-only, like lib/sync.
 */
import { appNow, isAnchored, onAnchor } from '@tsunagi/monitoring-engine';
import { inTransaction, NOTEBOOK } from '../sync/db';
import { retimed } from '@tsunagi/monitoring-engine';
import { addProblem, entryProblem, mergeEntries, type NotebookEntry } from '@tsunagi/monitoring-engine';

/** Entries this page wrote before it heard the server's time: their `at` is the head unit's clock (./clock). */
const writtenBeforeAnchor = new Set<string>();

/** The entries of one record, in the order written. */
export function listEntries(sessionId: string): Promise<NotebookEntry[]> {
    return inTransaction<NotebookEntry[]>(NOTEBOOK, 'readonly', (s, done) => {
        const req = s.index('sessionId').getAll(sessionId);
        req.onsuccess = () => done(mergeEntries(req.result as NotebookEntry[]));
    });
}

/** Every entry on the device, in the order written. */
export function listAllEntries(): Promise<NotebookEntry[]> {
    return inTransaction<NotebookEntry[]>(NOTEBOOK, 'readonly', (s, done) => {
        const req = s.getAll();
        req.onsuccess = () => done(mergeEntries(req.result as NotebookEntry[]));
    });
}

/**
 * Take off the device the plans the owner's account refused because they were written on an older
 * version (rules `STALE_PLAN`, #15): the desk wrote the next version first, so the device's write was
 * never one. The only removal this store makes; nothing else an entry says changes.
 */
export function dropStalePlans(ids: readonly string[]): Promise<void> {
    return inTransaction<void>(NOTEBOOK, 'readwrite', (s, done) => {
        for (const id of ids) s.delete(id);
        done(undefined);
    });
}

/**
 * Put right the times of entries written before this page knew the server's time (lib/clock): the
 * head unit's clock may say 2007, and a mandate given then would read as long ended. Each entry is
 * put back as `retimeEntries` was given it — the same id, the same words, only `at` (and a mandate's
 * `until`) moved.
 */
export function retimeEntries(entries: readonly NotebookEntry[]): Promise<void> {
    return inTransaction<void>(NOTEBOOK, 'readwrite', (s, done) => {
        for (const e of entries) s.put(e);
        done(undefined);
    });
}

/**
 * The rule an entry meets to be added here. One this device writes is checked against the record as
 * the device holds it (`addProblem`). One brought down from the owner's account was checked there
 * against the account's record when it was written, and the account's record is the one line of
 * versions (#15): checking it again here only against the shape (`entryProblem`) keeps the device
 * level with it. A drive (2026-12-17): the device's copy of a record differed from the account's
 * (its plan line stopped at v4 under a mandate long ended), so it refused the desk's v5 and v6, and
 * every plan the tab wrote on its v4 was refused by the account as stale and taken off again — the
 * assistant's plan never stood and PROBE could not start.
 */
export function pullProblem(e: unknown, record: readonly NotebookEntry[], fromAccount: boolean): string | null {
    return fromAccount ? entryProblem(e) : addProblem(e, record);
}

/**
 * Add entries to their records, each checked against the record as it stands with the ones before
 * it in this call (`pullProblem`). All or nothing: the first refusal aborts the transaction and
 * rejects with the rule's sentence, which the caller relays to the writer unchanged.
 */
export function addEntries(entries: readonly NotebookEntry[], opts: { fromAccount?: boolean } = {}): Promise<void> {
    const sessions = [...new Set(entries.map((e) => e.sessionId))];
    return inTransaction<void>(NOTEBOOK, 'readwrite', (s, done, fail) => {
        const records = new Map<string, NotebookEntry[]>();
        let pending = sessions.length;
        const write = () => {
            for (const e of entries) {
                const record = records.get(e.sessionId) ?? [];
                const problem = pullProblem(e, record, opts.fromAccount === true);
                if (problem) return fail(new Error(problem));
                if (!record.some((y) => y.id === e.id)) {
                    s.put(e);
                    record.push(e);
                    // Timed by this page's clock before it was set; what the account sent is on its own.
                    if (!opts.fromAccount && !isAnchored()) writtenBeforeAnchor.add(e.id);
                }
            }
            done(undefined);
        };
        if (pending === 0) return done(undefined);
        for (const id of sessions) {
            const req = s.index('sessionId').getAll(id);
            req.onsuccess = () => {
                records.set(id, mergeEntries(req.result as NotebookEntry[]));
                if (--pending === 0) write();
            };
        }
    });
}

/**
 * Put CO-WORK's times right when this page first hears the server's time (./clock `retimed`), and
 * call `changed` when any moved. Where the time was heard before this was called, the entries still
 * dated before the ACW build are settled at once. Returns the unsubscribe.
 */
export function watchNotebookClock(changed: () => void): () => void {
    const run = async (step: number) => {
        try {
            const moved = retimed(await listAllEntries(), new Set(writtenBeforeAnchor), step, appNow());
            writtenBeforeAnchor.clear();
            if (moved.length > 0) {
                await retimeEntries(moved);
                changed();
            }
        } catch {
            /* left as written; the account puts its own copy right on the way in */
        }
    };
    // Heard already: what an earlier page left undated is settled now. Either way, the next time the
    // page's clock is set (a test build forgets and hears again) moves what was written before it.
    if (isAnchored()) void run(0);
    return onAnchor((step) => void run(step));
}
