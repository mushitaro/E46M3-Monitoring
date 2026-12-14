/**
 * Error records: sent by the app itself, the moment an operation fails.
 *
 * The opposite of a session in every respect that matters. A session goes up because the owner
 * pressed SYNC; a failure is worth most at the instant it happens, is small, and is exactly the
 * thing nobody saves — a read that failed produces no session worth keeping. So this is automatic,
 * best-effort and silent:
 *
 *   - it never throws into the caller, and it never awaits on the caller's path — the operation it
 *     describes has already failed, and a report about it must not become a second failure;
 *   - a record that cannot be sent (offline, the session expired, the server down) goes into a small
 *     outbox in IndexedDB and is sent after the next send that succeeds — and only while the gate
 *     says the session is active, and only to the account it was queued under: if someone else
 *     has signed in on this device since, the outbox drops what is waiting rather than file it
 *     under them (owner-sync.ts `outbox.flush`, which asks /_gate/status once per flush);
 *   - a failed CONNECT is recorded too, with no identity and no payload: the failures that never
 *     got as far as a response are the ones most worth reading, and returning early when there was
 *     no report is how those used to leave no trace at all.
 *
 * Each record carries the ECU, what was attempted, the error text and its classification, the
 * transport, the build id and the PRACTICE flag — a list mixing simulated failures with real ones
 * would be worse than no list.
 *
 * ACW only: production and `next dev` carry no app-variant tag, and then this does nothing at
 * all — no request, no IndexedDB.
 *
 * And only for a device that has been signed in (`signedInBefore`, lib/sync/ownerApi). The ACW build
 * is open to everyone (operator, 2026-12-02), and for someone who has never signed in here nothing is
 * sent and nothing is kept for later: no record is written, the outbox is not opened. A lapsed owner's
 * failure waits in the outbox for their next sign-in, as before.
 *
 * And not before the notice: until the owner has acknowledged what this build sends (its first-run
 * dialog, lib/previewNotice.ts), `canSync()` is false, nothing is sent and the outbox is not flushed —
 * which would first ask /_gate/status. A failure in that window is kept the way one without signal is
 * kept, in the outbox, and goes with the first send that succeeds after it.
 */
import { gzipB64, isPreviewBuild, outbox } from './owner-sync';
import { canSync, flushed, ownerApi, signedInBefore, type OwnerCall } from './ownerApi';

const box = outbox('monitoring-outbox');

export interface FailureReport {
    ecu: string;
    job: string;
    error: string;
    errorKind: string | null;
    transport: string | null;
    mock: boolean;
    ident: { hex: string; length: number } | null;
    /** Comms-log lines up to and including the failure (lib/sync/session.ts `excerpt`). */
    excerpt: string[];
}

/** The build this record came from, as build-id.mjs stamped it. */
function appBuild(): string | null {
    return document.querySelector('meta[name="build-id"]')?.getAttribute('content') ?? null;
}

/**
 * Sent, or not worth sending again. A 400/409/413 will be refused the same way every time, so it
 * leaves the queue rather than blocking every record behind it; only "could not reach it" and
 * "not signed in" keep it waiting.
 */
async function post(call: OwnerCall, body: unknown): Promise<boolean> {
    const r = await call('/api/diagnostics', { method: 'POST', body });
    if (r.ok) return true;
    return r.status === 400 || r.status === 409 || r.status === 413;
}

/**
 * The last door before the network, whoever calls: not acknowledged, or not signed in, is "not sent",
 * and the record stays where it is (ownerApi asks the gate before anything goes).
 */
const send = (body: unknown) => post(ownerApi, body);

/** Inside `outbox.flush`, which has just asked the gate itself. */
const sendWaiting = (body: unknown) => post(flushed, body);

/** Fire and forget. Returns immediately; nothing it does can reach the caller. */
export function reportFailure(report: FailureReport): void {
    // `isPreviewBuild`, not `canSync`: before the notice is acknowledged the record is still kept
    // (below), only not sent. Never signed in on this device: nothing is made at all.
    if (!isPreviewBuild() || !signedInBefore()) return;
    void (async () => {
        try {
            const body = {
                id: crypto.randomUUID(),
                createdAt: Date.now(),
                ecu: report.ecu,
                job: report.job,
                error: report.error,
                errorKind: report.errorKind,
                transport: report.transport,
                mock: report.mock,
                appBuild: appBuild(),
                payloadGz: await gzipB64(JSON.stringify({ ident: report.ident, excerpt: report.excerpt })),
            };
            if (await send(body)) await box.flush(sendWaiting);
            else await box.add(body);
        } catch {
            // Nowhere to put it. The operation already failed; this must not add a second failure.
        }
    })();
}

/**
 * Send whatever is waiting — after a SYNC went through, say. Never throws. Nothing before the
 * notice is acknowledged: `outbox.flush` asks /_gate/status before it sends, so the send's own
 * check would come one request too late.
 */
export async function flushErrorRecords(): Promise<number> {
    if (!canSync()) return 0;
    return box.flush(sendWaiting);
}

/** How many records are waiting on this device. */
export function waitingErrorRecords(): Promise<number> {
    if (!canSync()) return Promise.resolve(0);
    return box.count();
}
