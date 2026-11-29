'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { appNow, isAnchored, onAnchor } from '@tsunagi/monitoring-engine';
import {
    BEAT_MS,
    STALE_MS,
    activityNow,
    crashSummary,
    detectCrashes,
    deviceStorage,
    markNoticed,
    newPageId,
    readCrashRecords,
    writeFootprint,
    type ActivityInput,
    type CrashRecord,
    type Footprint,
    type PageWeight,
} from '@/lib/crashRecord';

/** What the shell says the page is doing, every render. */
export interface CrashWitnessInput extends ActivityInput {
    screen: string;
    module: string;
    practice: boolean;
    build: string;
}

/** The lock a living page holds, so the next page can ask whether a footprint's page is still open. */
const LOCK_PREFIX = 'monitoring.page.';

interface LockManagerLike {
    request(name: string, cb: () => Promise<void>): Promise<unknown>;
    query(): Promise<{ held?: { name?: string }[] }>;
}

const locks = (): LockManagerLike | null => {
    try {
        const l = (navigator as Navigator & { locks?: LockManagerLike }).locks;
        return l && typeof l.request === 'function' && typeof l.query === 'function' ? l : null;
    } catch {
        return null;
    }
};

/** The ids of the pages still open, or null where that cannot be asked. */
async function alivePages(): Promise<Set<string> | null> {
    const l = locks();
    if (!l) return null;
    try {
        const q = await l.query();
        return new Set((q.held ?? []).map((h) => h.name ?? '').filter((n) => n.startsWith(LOCK_PREFIX)).map((n) => n.slice(LOCK_PREFIX.length)));
    } catch {
        return null;
    }
}

/** The JS heap in MB where the browser says it (Chromium's `performance.memory`), else null. */
function heapMB(): number | null {
    try {
        const m = (performance as Performance & { memory?: { usedJSHeapSize?: number } }).memory;
        return m && typeof m.usedJSHeapSize === 'number' ? m.usedJSHeapSize / 1_048_576 : null;
    } catch {
        return null;
    }
}

/**
 * 落ちた記録 (lib/crashRecord): this page's footprints while it lives, and the pages before it that
 * died without closing, found once when this one opens.
 *
 * Off (`enabled` false) it writes and reads nothing: the production build keeps nothing on the device.
 * The weight step (ナビで重さを測る段) rides in the footprint: the longest single task the browser
 * reported (PerformanceObserver `longtask`, where it has one) and the JS heap, so a record says
 * whether the page was heavy when it went.
 */
export function useCrashRecord(enabled: boolean, input: CrashWitnessInput) {
    const [page] = useState(newPageId);
    const [records, setRecords] = useState<CrashRecord[]>([]);
    // The records this open found, newest last: the first row of `>_`, and the notice once.
    const [found, setFound] = useState<CrashRecord[]>([]);
    const [notice, setNotice] = useState<CrashRecord | null>(null);

    const longest = useRef<number | null>(null);
    // The last footprint's weight: read when the assistant asks, so measuring it re-renders nothing.
    const weight = useRef<PageWeight>({ longestTaskMs: null, heapMB: null });
    const prevAt = useRef<number | null>(null);
    const started = useRef<number | null>(null);
    const activity = useRef<{ kind: string; job: string | null; since: number } | null>(null);
    const closed = useRef<Footprint['closed']>(null);
    const latest = useRef(input);
    useEffect(() => {
        latest.current = input;
    });

    const now = activityNow(input);
    const activityKey = `${now.kind}|${now.job ?? ''}`;

    const write = useCallback(() => {
        if (!enabled) return;
        const at = appNow();
        const s = latest.current;
        const a = activityNow(s);
        if (started.current === null) started.current = at;
        if (!activity.current || activity.current.kind !== a.kind || activity.current.job !== a.job) activity.current = { ...a, since: at };
        const w: PageWeight = { longestTaskMs: longest.current, heapMB: heapMB() };
        writeFootprint(deviceStorage(), {
            v: 1,
            page,
            build: s.build || null,
            started: started.current,
            at,
            prevAt: prevAt.current,
            anchored: isAnchored(),
            screen: s.screen,
            module: s.module,
            link: s.linkState,
            practice: s.practice,
            activity: activity.current as Footprint['activity'],
            weight: w,
            closed: closed.current,
        });
        prevAt.current = at;
        weight.current = { longestTaskMs: w.longestTaskMs, heapMB: w.heapMB === null ? null : Math.round(w.heapMB * 10) / 10 };
    }, [enabled, page]);

    // The page's clock put right under it (lib/clock): what was timed before moves with it.
    useEffect(
        () =>
            onAnchor((step) => {
                if (started.current !== null) started.current += step;
                if (prevAt.current !== null) prevAt.current += step;
                if (activity.current) activity.current = { ...activity.current, since: activity.current.since + step };
            }),
        [],
    );

    // A footprint every beat, and at once when what is running changes, so a page that dies a second
    // after a READ starts still says READ.
    useEffect(() => {
        if (!enabled) return;
        write();
        const id = setInterval(write, BEAT_MS);
        return () => clearInterval(id);
    }, [enabled, write]);
    useEffect(() => {
        if (enabled) write();
    }, [enabled, write, activityKey]);

    // Closed normally: the last footprint says so. Back from the background cache or from hidden, it is open again.
    useEffect(() => {
        if (!enabled) return;
        const onHide = () => {
            closed.current = 'pagehide';
            write();
        };
        const onShow = () => {
            closed.current = null;
            write();
        };
        const onVisibility = () => {
            closed.current = document.visibilityState === 'hidden' ? 'hidden' : null;
            write();
        };
        window.addEventListener('pagehide', onHide);
        window.addEventListener('pageshow', onShow);
        document.addEventListener('visibilitychange', onVisibility);
        return () => {
            window.removeEventListener('pagehide', onHide);
            window.removeEventListener('pageshow', onShow);
            document.removeEventListener('visibilitychange', onVisibility);
        };
    }, [enabled, write]);

    // The longest task the browser reports (Chromium has `longtask`; others report nothing, and say null).
    useEffect(() => {
        if (!enabled || typeof PerformanceObserver === 'undefined') return;
        let po: PerformanceObserver | null = null;
        try {
            if (!(PerformanceObserver.supportedEntryTypes ?? []).includes('longtask')) return;
            po = new PerformanceObserver((list) => {
                for (const e of list.getEntries()) {
                    if (longest.current === null || e.duration > longest.current) longest.current = Math.round(e.duration);
                }
            });
            po.observe({ type: 'longtask', buffered: true });
        } catch {
            po = null;
        }
        return () => po?.disconnect();
    }, [enabled]);

    // This page is alive while it holds its lock; the pages before it that hold none and left a
    // footprint not closed died. Read once when the page opens, and once more a little later when a
    // footprint was too fresh to tell (no Web Locks to ask).
    useEffect(() => {
        if (!enabled) return;
        let cancelled = false;
        let timer: ReturnType<typeof setTimeout> | null = null;
        let release: (() => void) | null = null;
        const l = locks();
        if (l) {
            try {
                void l
                    .request(LOCK_PREFIX + page, () => new Promise<void>((resolve) => (release = resolve)))
                    .catch(() => {});
            } catch {
                /* asked by staleness instead */
            }
        }
        const look = async (again: boolean) => {
            const alive = await alivePages();
            if (cancelled) return;
            const storage = deviceStorage();
            const r = detectCrashes(storage, page, appNow(), alive);
            const all = readCrashRecords(storage);
            setRecords(all);
            if (r.found.length) {
                setFound((was) => [...was, ...r.found]);
                // Said once on the notice line, and marked said at once: the next open does not say it again.
                setNotice(r.found[r.found.length - 1]);
                markNoticed(storage, r.found.map((x) => x.page));
            }
            if (r.waiting && !again) timer = setTimeout(() => void look(true), STALE_MS);
        };
        void look(false);
        return () => {
            cancelled = true;
            if (timer) clearTimeout(timer);
            (release as (() => void) | null)?.();
        };
    }, [enabled, page]);

    const dismiss = useCallback(() => setNotice(null), []);
    const summary = useCallback(() => crashSummary(records, found.length, weight.current), [records, found.length]);

    return {
        /** Every crash record on this device, oldest first (MEMORY's 落ちた記録). */
        records,
        /** The ones this open found, newest last (the first row of `>_`). */
        found,
        /** The one the notice line says, once, until it is dismissed. */
        notice,
        dismiss,
        /** What monitoring_status says of it, and of this page's weight as its last footprint measured it. */
        summary,
    };
}

export type CrashWitness = ReturnType<typeof useCrashRecord>;
