/**
 * The account half of SYNC: this app's own /api/sessions and /api/diagnostics, through the owner
 * gate, with the cookie the gate set when the owner arrived from m3.
 *
 * Every call here goes through `ownerApi` (lib/sync/ownerApi): nothing at all unless `canSync()` —
 * the ACW build (app-variant=preview), once its notice is acknowledged; production and `next dev`
 * make no request, not a failed one, none (THIRD-PARTY-NOTICES §1) — and then nothing unless the
 * gate says this browser is signed in with the right. The ACW build is open to everyone (operator,
 * 2026-12-02), and for someone not signed in nothing is sent, listed or asked beyond that question.
 *
 * No token, no settings: the requests are same-origin and the gate knows who is asking. Nothing
 * here sends an owner id — the server takes the owner from the gate, never from the body.
 */
import { gunzipB64, gzipB64, type ApiResult } from './owner-sync';
import { canSync, ownerApi } from './ownerApi';
import { isSavedSession, summarise, type SavedSession } from '@tsunagi/monitoring-engine';

/** Re-exported where the callers have always found it (lib/sync/ownerApi holds it now). */
export { canSync };

/** A cloud session as the list shows it — every column but the blob. */
export interface CloudSessionRow {
    id: string;
    label: string;
    created_at: number;
    synced_at: number;
    ecu: string | null;
    mock: number;
    fault_count: number | null;
    sample_count: number;
    failure_count: number;
    app_build: string | null;
    session_bytes: number;
}

export interface CloudDiagnosticRow {
    id: string;
    created_at: number;
    synced_at: number;
    ecu: string | null;
    job: string;
    error: string | null;
    error_kind: string | null;
    transport: string | null;
    mock: number;
    app_build: string | null;
    payload_bytes: number | null;
}

export async function sendSession(s: SavedSession): Promise<ApiResult<{ id: string; storedBytes: number }>> {
    const sum = summarise(s);
    return ownerApi('/api/sessions', {
        method: 'POST',
        body: {
            id: s.id,
            label: s.label,
            createdAt: s.createdAt,
            ecu: s.ecu,
            mock: s.mock,
            faultCount: sum.faultCount,
            sampleCount: sum.sampleCount,
            failureCount: sum.failureCount,
            appBuild: s.appBuild,
            sessionGz: await gzipB64(JSON.stringify(s)),
        },
    });
}

export async function listCloudSessions(): Promise<ApiResult<{ sessions: CloudSessionRow[] }>> {
    return ownerApi('/api/sessions');
}

/**
 * One cloud session, decoded and shape-checked, ready for the local store. Null with the result
 * when it could not be fetched or is not a session this build can read.
 */
export async function fetchCloudSession(id: string): Promise<{ session: SavedSession | null; result: ApiResult<unknown> }> {
    const r = await ownerApi<{ sessionGz: string | null }>(`/api/sessions/${encodeURIComponent(id)}`);
    if (!r.ok || !r.data?.sessionGz) return { session: null, result: r };
    try {
        const parsed: unknown = JSON.parse(new TextDecoder().decode(await gunzipB64(r.data.sessionGz)));
        return { session: isSavedSession(parsed) ? parsed : null, result: r };
    } catch {
        return { session: null, result: r };
    }
}

export async function deleteCloudSession(id: string): Promise<ApiResult<unknown>> {
    return ownerApi(`/api/sessions/${encodeURIComponent(id)}`, { method: 'DELETE' });
}

export async function listDiagnostics(): Promise<ApiResult<{ diagnostics: CloudDiagnosticRow[] }>> {
    return ownerApi('/api/diagnostics');
}

export async function deleteDiagnostic(id: string): Promise<ApiResult<unknown>> {
    return ownerApi(`/api/diagnostics/${encodeURIComponent(id)}`, { method: 'DELETE' });
}
