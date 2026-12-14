/**
 * When the ACW build's sign-in has lapsed, and what the app does about it.
 *
 * ## Open gate (ACW, operator 2026-12-02)
 *
 * The gate is open now, so the page is 200 to everyone and the update check hears a 401 only from a
 * gate set back to closed. What says the sign-in now is the gate's own answer (lib/signInState): asked
 * before every send, at load, and — on a device that has been signed in before — on every update check
 * (`checkSignIn`, below). Someone who has never signed in on this device is `none`, not `lapsed`:
 * nothing has lapsed, the header says nothing, and the app never sends them through the gate by itself.
 *
 * ## Why the app has to notice at all
 *
 * The service worker answers every navigation from its cache — that is what opens the app in a
 * garage with no signal — so a lapsed sign-in never brings up the gate's sign-in page. The app just
 * goes on running the build it has, and the update check, the one request that would have brought a
 * newer build, is answered 401 instead. That is what happened on the car's head unit on 2026-10-29:
 * its cookies went when its clock was put right (it boots at 2006-12-18), and the ACW build ran an
 * old build in silence, RELOAD reloading the same one, for as long as nobody looked.
 *
 * So the update check publishes what it heard (`signInOf`, hooks/useAppUpdate) and the shell acts
 * on it (`lapseAction`):
 *
 *     repass         go through the gate again by itself (owner-sync `reauthHref`). m3 sends an
 *                    owner who is still signed in there straight back, and the app opens again with
 *                    a sign-in. Only when that costs nothing: the state lib/adoptBuild waits for
 *                    before it swaps a build (the link down a minute, nothing unsaved, no update
 *                    running), a network, and a clock the server agrees with.
 *     notice-signin  otherwise, say so in the header, with SIGN IN AGAIN.
 *     notice-clock   the device's clock is out. Going through the gate now would only show its page
 *                    that waits for the clock, and the app would be off the screen until the head
 *                    unit put its clock right. So say that, and decide again at the next check (two
 *                    minutes), which will find the clock right. Nothing to press.
 *     none           nothing has said the sign-in lapsed.
 *
 * At most one trip per tab in ten minutes (`repassAllowed`), kept in sessionStorage, which lasts as
 * long as the tab and survives the trip through m3. If m3 sends the owner back still without a
 * sign-in that holds, the next 401 shows the notice rather than starting a loop that keeps the
 * screen bouncing through m3.
 *
 * Production never gets here. It makes no request of its own, so it never hears a 401
 * (THIRD-PARTY-NOTICES.md §1), and nothing stands in front of it to answer one.
 */
import { ADOPT_AFTER_DISCONNECTED_MS } from './adoptBuild';
import { canSync, sendGate, signedInBefore } from './sync/ownerApi';
import { clockAgrees } from './sync/owner-sync';
import type { SignIn } from './signInState';

/** The sign-in, as the page last heard it (lib/signInState holds it and says what each word means). */
export type { SignIn };

export type LapseAction = 'repass' | 'notice-signin' | 'notice-clock' | 'none';

/** The link down this long first, as before a build swap: a cable that blinks mid-drive does not count. */
export const REPASS_AFTER_DISCONNECTED_MS = ADOPT_AFTER_DISCONNECTED_MS;

/** At most one trip through the gate per tab in this long. */
export const REPASS_GUARD_MS = 10 * 60_000;

/**
 * What a response from this origin says about the sign-in, or null when it says nothing.
 *
 * A 401 is a closed gate: every request it cannot match to a session gets one. A 503 is m3 out of
 * reach, which is not a lapse (owner-sync `gateStatus` reads it the same way), and a 404 is about the
 * path. A 2xx says nothing any more: the open gate answers the page to everyone, signed in or not.
 */
export function signInOf(res: Response): SignIn | null {
    if (res.status === 401) return clockAgrees(res) ? 'lapsed' : 'clock';
    return null;
}

export function lapseAction(s: {
    signIn: SignIn;
    linkState: string;
    /** When the link was last seen go down, or null while it is up. */
    disconnectedSince: number | null;
    now: number;
    unsaved: boolean;
    /** An update reload is running: it ends in a reload of its own. */
    updating: boolean;
    online: boolean;
    /** `repassAllowed`: no trip from this tab in the last ten minutes, and storage to say so. */
    guardOpen: boolean;
}): LapseAction {
    // Signed in, not heard yet, or never signed in on this device: nothing has lapsed.
    if (s.signIn === 'ok' || s.signIn === 'unknown' || s.signIn === 'none') return 'none';
    if (s.signIn === 'clock') return 'notice-clock';
    if (s.unsaved || s.updating || !s.online || !s.guardOpen) return 'notice-signin';
    if (s.linkState !== 'disconnected' || s.disconnectedSince === null) return 'notice-signin';
    return s.now - s.disconnectedSince >= REPASS_AFTER_DISCONNECTED_MS ? 'repass' : 'notice-signin';
}

const REPASS_KEY = 'sign-in:repassed-at';

/**
 * Whether this tab may go through the gate by itself now. False where storage cannot be read: then
 * nothing could stop the trip after it, and the notice is the safe answer.
 *
 * Either side of `now`, because the clock this was stamped under may since have moved. The stamp is
 * only written with the clock agreeing to within a day, but a day is wider than the guard.
 */
export function repassAllowed(now: number): boolean {
    try {
        const raw = sessionStorage.getItem(REPASS_KEY);
        if (raw === null) return true;
        const at = Number(raw);
        return !Number.isFinite(at) || Math.abs(now - at) >= REPASS_GUARD_MS;
    } catch {
        return false;
    }
}

/** Stamps the trip. False when it could not be kept, and then the trip is not made, for the same reason. */
export function markRepass(now: number): boolean {
    try {
        sessionStorage.setItem(REPASS_KEY, String(now));
        return true;
    } catch {
        return false;
    }
}

/**
 * Hear the sign-in on a device that has been signed in before, from the update check.
 *
 * With the gate open, the update check's 200 no longer says whether the owner is still signed in, so
 * on each check (two minutes, and on coming back to the tab) the gate is asked (lib/sync/ownerApi
 * `sendGate`), which publishes the answer. It is also where the gate extends its cookie, once a day and
 * only with this device's clock right (gate.ts): an owner who never opens MEMORY keeps the sign-in as
 * long as the car is driven, as `keepSignIn` used to do once a day.
 *
 * Not asked for a device that has never been signed in: the page asked once at load (`sendGate` from
 * page.tsx), and signing in is a trip through m3 that reloads the page. Not asked before the owner's
 * acknowledgement of what the build sends (`canSync`), nor when the answer was not a 2xx: a 401 is
 * already said by `signInOf`, and anything else is the host blinking.
 */
export async function checkSignIn(res: Response): Promise<void> {
    if (!res.ok || !canSync() || !signedInBefore()) return;
    await sendGate();
}
