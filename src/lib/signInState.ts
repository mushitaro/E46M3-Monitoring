/**
 * The sign-in, as this page last heard it — one store for every place that hears it.
 *
 * Until the ACW build the gate was closed, and the update check alone could say a sign-in had lapsed:
 * every request without one was answered 401 (lib/signInLapse `signInOf`). With the gate open
 * (operator, 2026-12-02) the page itself is 200 to everyone, so a 200 no longer says anything about the
 * sign-in. What says it now is the gate's own answer, `/_gate/status` (owner-sync `gateStatus`), heard
 * wherever the page asks it — before every send (lib/sync/ownerApi), at load, and on the update check
 * of a device that has been signed in before — and a 401 from a closed gate, as before.
 *
 *     unknown  nothing heard yet, or only "could not tell" (offline, m3 not answering)
 *     ok       the gate says this browser is signed in with the right
 *     none     the gate says no one is signed in, and no one ever was on this device: an ACW visitor.
 *              Nothing has lapsed, so nothing is said in the header and the app never goes through
 *              the gate by itself; the places that need an account say "sign in to use it".
 *     lapsed   no one is signed in now, but this device was before (owner-sync's remembered account),
 *              or a closed gate answered 401 with the clocks agreeing
 *     clock    a closed gate answered 401, and this device's clock is more than a day out
 *
 * Framework-free, so lib/ can publish into it and the hooks can read it with useSyncExternalStore.
 */
import type { GateState } from './sync/owner-sync';

export type SignIn = 'unknown' | 'ok' | 'none' | 'lapsed' | 'clock';

let current: SignIn = 'unknown';
const listeners = new Set<() => void>();

export function setSignIn(next: SignIn): void {
    if (next === current) return;
    current = next;
    for (const l of listeners) l();
}

export const signInStore = {
    subscribe(l: () => void): () => void {
        listeners.add(l);
        return () => listeners.delete(l);
    },
    snapshot: (): SignIn => current,
    /** The prerender's answer: nothing heard. */
    serverSnapshot: (): SignIn => 'unknown',
};

/**
 * What the gate's answer says, given whether this device has been signed in before. `unknown` says
 * nothing: the last thing heard stands.
 */
export function signInOfGate(state: GateState, signedInBefore: boolean): SignIn | null {
    if (state === 'active') return 'ok';
    if (state === 'expired') return signedInBefore ? 'lapsed' : 'none';
    return null;
}

/** Publish the gate's answer. */
export function heardGate(state: GateState, signedInBefore: boolean): void {
    const s = signInOfGate(state, signedInBefore);
    if (s) setSignIn(s);
}

/** Whether the header has something to say: only a sign-in that was there and is not now. */
export const signInLapsed = (s: SignIn): s is 'lapsed' | 'clock' => s === 'lapsed' || s === 'clock';

/**
 * Whether the assistant bridge may ask for a ticket. Not for an ACW visitor ('none'), and not before
 * anything is heard unless this device has been signed in before (offline at start, or m3 not
 * answering: the owner's bridge tries as it always did). A lapsed sign-in keeps it: the bridge says
 * "signed out" in its own words and tries again (lib/bridge/bridgeClient).
 */
export function bridgeMayAsk(s: SignIn, signedInBefore: boolean): boolean {
    if (s === 'none') return false;
    if (s === 'unknown') return signedInBefore;
    return true;
}
