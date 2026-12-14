/**
 * The one way this app talks to its own API: `api()` (owner-sync.ts), asked of the gate first.
 *
 * **Why it exists.** The ACW build is open to everyone (GATE_MODE=open, operator 2026-12-02). Someone
 * who has not signed in can use it, and the privacy policy says that then nothing is sent. The API would
 * answer 401 — but by then the request, and whatever it carries, has left the device. So the question is
 * asked before anything goes: the gate's own status says whether this browser is signed in with the
 * right, and only `active` lets a request out. Asking it carries nothing of the owner's, and the policy
 * names it ("checking whether you are signed in"). SMG2's `src/lib/ownerApi.ts`, for this app.
 *
 * **Not the same as "lapsed".** The gate answers `expired` both for a lapsed sign-in and for someone who
 * never signed in. `signedInBefore()` tells the two apart on this device, which is what the words on
 * screen and the outbox need: a lapsed owner's records wait for them, a stranger's are not kept for
 * anyone. Every answer is published to the page's sign-in (lib/signInState).
 *
 * `unknown` — offline, m3 not answering — is neither: nothing is sent, and nobody is told they are
 * signed out.
 *
 * Every module that sends imports from here and never `api` itself; `ownerApi.test.ts` reads the
 * sources and says so.
 */
import { previewNoticeAcknowledged } from '@/lib/previewNotice';
import { heardGate } from '@/lib/signInState';
import { api, gateStatus, isPreviewBuild, type ApiResult, type GateState } from './owner-sync';

/**
 * Whether the account half may make a request at all: the ACW build (app-variant=preview), once its
 * notice has been acknowledged. Asked at the moment of each call rather than once, so an acknowledgement
 * opens it and nothing before one can. Production and `next dev` answer no, and then nothing is asked,
 * not even whether anyone is signed in.
 */
export const canSync = (): boolean => isPreviewBuild() && previewNoticeAcknowledged();

/**
 * Whether an account was ever confirmed on this device. The key is the canonical outbox's (owner-sync.ts
 * `ACCOUNT_KEY`): the account it stamps a waiting record with.
 */
export function signedInBefore(): boolean {
    try {
        return localStorage.getItem('owner-sync:account') !== null;
    } catch {
        return false;
    }
}

/** May something of the owner's leave this device now? `notice`: the first-run dialog comes first. */
export async function sendGate(): Promise<GateState | 'notice'> {
    if (!canSync()) return 'notice';
    const { state } = await gateStatus();
    heardGate(state, signedInBefore());
    return state;
}

export interface OwnerResult<T> extends ApiResult<T> {
    /** No request was made, and why. */
    refused?: 'notice' | 'signed-out' | 'unknown';
}

const none = { ok: false, status: 0, data: null, expired: false, tooLarge: false };

function refusal<T>(state: Exclude<GateState, 'active'> | 'notice'): OwnerResult<T> {
    if (state === 'expired') return { ...none, expired: true, refused: 'signed-out' };
    return { ...none, refused: state };
}

/** `api()`, when the gate says who is asking — and no request at all when it does not. Never throws. */
export async function ownerApi<T = unknown>(path: string, init: { method?: string; body?: unknown } = {}): Promise<OwnerResult<T>> {
    const state = await sendGate();
    if (state === 'active') return api<T>(path, init);
    return refusal<T>(state);
}

/** The API, handed to `run` once the gate has said who is asking. */
export type OwnerCall = <T = unknown>(path: string, init?: { method?: string; body?: unknown }) => Promise<ApiResult<T>>;

/**
 * Several requests behind one question: `run` gets the API only when the gate says `active`, and null
 * comes back without a request when it does not. For a round of requests that belong together (an
 * investigation's notebook and runs), so the gate is asked once and not before each.
 */
export async function asOwner<R>(run: (call: OwnerCall) => Promise<R>): Promise<R | null> {
    const state = await sendGate();
    if (state !== 'active') return null;
    return run(api);
}

/**
 * The API for the callback of the canonical `outbox.flush` only. The flush asks /_gate/status itself and
 * sends nothing unless it says `active` with this device's account (owner-sync.ts), so asking again
 * before each waiting record would only double the questions.
 */
export const flushed: OwnerCall = api;
