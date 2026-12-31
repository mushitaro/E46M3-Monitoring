/**
 * When the ACW build swaps itself to a newer build it has already downloaded.
 *
 * A swap is a reload, and a reload drops the cable link, the assistant's socket and the screen.
 * Done while the car is in use, it would end a recording or a PROBE run in the middle — and "speed
 * 0" is not "parked for the day": a red light reads the same. So the swap waits for the one state
 * in which nothing is lost:
 *
 *   - a newer build is downloaded and waiting (hooks/useAppUpdate primes it) — downloaded, not only
 *     offered: a reload before the download has finished opens the same build again, and a minute
 *     later reloads again, for as long as the download takes (2026-12-31, on a head unit);
 *   - the link has been down for a while, so a cable that blinks mid-drive does not count;
 *   - nothing on the screen is unsaved — in a build without the journal; with it (ACW), what was read
 *     is on the device as it happened and MEMORY shows it after the reload (owner, 2026-11-13: held by
 *     an episode not kept, the head unit stayed on an old build for days);
 *   - no update is already running.
 *
 * Production never calls this: it makes no request of its own, so it never knows a build waits
 * (THIRD-PARTY-NOTICES.md §1). There a person presses RELOAD, as before.
 */
export const ADOPT_AFTER_DISCONNECTED_MS = 60_000;

export function shouldAdoptBuild(s: {
    waiting: boolean;
    linkState: string;
    /** When the link was last seen go down, or null while it is up. */
    disconnectedSince: number | null;
    now: number;
    unsaved: boolean;
    updating: boolean;
}): boolean {
    if (!s.waiting || s.updating || s.unsaved) return false;
    if (s.linkState !== 'disconnected' || s.disconnectedSince === null) return false;
    return s.now - s.disconnectedSince >= ADOPT_AFTER_DISCONNECTED_MS;
}

/** How often the idle page looks again whether the download has finished, once the minute is over. */
export const ADOPT_RETRY_MS = 15_000;

/**
 * How long after the `tries`-th start of a build's download the page may start it again. Asked for once
 * per build, a download that failed was never taken up again by the page that saw it fail; asked for at
 * every check, one that keeps failing would spend a phone's data on tens of megabytes every two minutes.
 */
export const primeAgainMs = (tries: number): number => Math.min(30, 2 ** Math.max(0, tries)) * 60_000;

const ADOPTED_KEY = 'monitoring.adopted';
type Store = Pick<Storage, 'getItem' | 'setItem'>;

const tabStore = (): Store | null => {
    try {
        return typeof sessionStorage === 'undefined' ? null : sessionStorage;
    } catch {
        return null;
    }
};

/**
 * One swap by itself per step from one build to another, in this tab. A page that comes back still
 * running `running` and still offered `incoming` was not helped by the reload, whatever the reason, and
 * the next one would not help either: UPDATE stays in the header for a person. Kept from `running` too,
 * because the worker that was waiting can be older than the build on offer, and the step after it is a
 * different one. False where it cannot be kept: nothing could then stop the reload after it.
 */
export function takeAdoptTurn(running: string, incoming: string, store: Store | null = tabStore()): boolean {
    const step = `${running}>${incoming}`;
    try {
        if (!store || store.getItem(ADOPTED_KEY) === step) return false;
        store.setItem(ADOPTED_KEY, step);
        return true;
    } catch {
        return false;
    }
}
