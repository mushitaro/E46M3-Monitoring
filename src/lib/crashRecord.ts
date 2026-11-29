/**
 * 落ちた記録: the page that died without closing (owner's request #17).
 *
 * The failure notes (views/sessions/useSessions `useFailureNotes`) keep a read that failed. A page
 * that dies — the tab killed, the head unit's browser crashing, out of memory — leaves nothing,
 * because nothing runs after it. So the page leaves footprints while it lives: every few seconds,
 * and whenever what it is doing changes, one small record of what was happening is written to the
 * device. A page that closes normally marks its last footprint closed (pagehide, or hidden). The next
 * page to open finds a footprint that is not closed and whose page is no longer alive: that page
 * died, and its last footprint is the crash record.
 *
 * What a footprint holds is closed: the screen, the module id, the link's state, what was running
 * (a kind from a closed set and the job's SGBD name), the build, the page's clock and how heavy the
 * page was (its longest task, its JS heap). Nothing from the car: no VIN, no telegram, no answer.
 * Every text that goes in passes `token`, which drops anything that is not a plain identifier or
 * that looks like a VIN or like bytes, so a wrong caller cannot put one there either.
 *
 * Plain functions over a storage, so the tests run them without a browser. Every storage access is
 * wrapped: a private window or blocked storage only means no record is kept.
 */
import { PLAUSIBLE_FROM } from '@tsunagi/monitoring-engine';

/** One page's footprint is under this prefix and its page id. */
export const FOOTPRINT_PREFIX = 'monitoring.footprint.';
/** The crash records found so far, newest last. */
export const CRASH_KEY = 'monitoring.crashRecords';
/** How many crash records are kept: the newest. */
export const CRASH_CAP = 20;
/** How often a living page writes its footprint. */
export const BEAT_MS = 4_000;
/**
 * Where it cannot be asked which pages are alive (no Web Locks), a footprint older than this is a
 * dead page's: a living one would have written a newer one. Three beats and a second.
 */
export const STALE_MS = 3 * BEAT_MS + 1_000;

/** What the page was doing, most specific first. */
export const ACTIVITY_KINDS = ['actuator', 'procedure', 'probe', 'scan', 'datalog', 'read', 'connected', 'idle'] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number];

export interface Activity {
    kind: ActivityKind;
    /** The SGBD job's name where the page knew it; null otherwise (said as [値]). */
    job: string | null;
    /** When it began (appNow). */
    since: number;
}

/** How heavy the page was: the longest single task seen, and the JS heap where the browser says it. */
export interface PageWeight {
    longestTaskMs: number | null;
    heapMB: number | null;
}

export interface Footprint {
    v: 1;
    page: string;
    build: string | null;
    /** When the page started, and when this footprint was written (appNow, ms). */
    started: number;
    at: number;
    /** The footprint before this one, so a page that stalled before it died shows the gap. */
    prevAt: number | null;
    /** appNow was on the server's time when it was written (lib/clock). */
    anchored: boolean;
    screen: string | null;
    module: string | null;
    link: string | null;
    practice: boolean;
    activity: Activity;
    weight: PageWeight;
    /** How the page closed: null while it is open. A closed one is not a crash. */
    closed: null | 'pagehide' | 'hidden';
}

export interface CrashRecord {
    v: 1;
    page: string;
    build: string | null;
    /** The last footprint's time: the page died within a beat after it (appNow, ms). */
    at: number;
    /** Its time cannot be trusted (before the app existed: a head unit's clock not yet put right). */
    undated: boolean;
    screen: string | null;
    module: string | null;
    link: string | null;
    practice: boolean;
    activity: Activity;
    /** How long what was running had run by the last footprint. */
    runningMs: number;
    /** How long the page had been open by the last footprint. */
    pageAgeMs: number;
    /** The gap between the last two footprints: far over BEAT_MS when the page stalled first. */
    beatGapMs: number | null;
    /** When the next page found it, and how long after the last footprint that was. */
    foundAt: number;
    downMs: number;
    weight: PageWeight;
    /** The notice slot has said it once: it is not said again. */
    noticed: boolean;
}

export type StorageLike = Pick<Storage, 'getItem' | 'setItem' | 'removeItem' | 'key' | 'length'>;

/** The device's storage, or null where there is none or it cannot even be reached. */
export function deviceStorage(): StorageLike | null {
    try {
        return typeof localStorage === 'undefined' ? null : localStorage;
    } catch {
        return null;
    }
}

/** Seventeen VIN characters (no I, O, Q) with at least one digit and one letter. */
const VIN_LIKE = /(?=[A-HJ-NPR-Z0-9]*\d)(?=[A-HJ-NPR-Z0-9]*[A-HJ-NPR-Z])[A-HJ-NPR-Z0-9]{17}/i;
/** Bytes: three or more two-digit hex groups, or a run of eight hex digits or more. */
const BYTES_LIKE = /(?:^|[^0-9a-f])[0-9a-f]{2}(?:[\s:,-][0-9a-f]{2}){2,}(?![0-9a-f])|^[0-9a-f]{8,}$/i;
const IDENT = /^[A-Za-z][A-Za-z0-9_.-]{0,63}$/;
/** scripts/build-id.mjs: `<count>.<sha>`, `+` when uncommitted; or `dev`. */
const BUILD = /^(?:\d{1,6}\.[0-9a-f]{4,40}\+?|dev)$/;
const PAGE = /^[a-z0-9]{4,32}$/;

/** A plain identifier (a module id, a job's SGBD name, a tab), or null: never a VIN, never bytes. */
export function token(v: unknown): string | null {
    if (typeof v !== 'string' || !IDENT.test(v)) return null;
    if (VIN_LIKE.test(v) || BYTES_LIKE.test(v)) return null;
    return v;
}

const num = (v: unknown): number | null => (typeof v === 'number' && Number.isFinite(v) ? v : null);
const pos = (v: unknown): number | null => {
    const n = num(v);
    return n === null || n < 0 ? null : Math.round(n);
};
const build = (v: unknown): string | null => (typeof v === 'string' && BUILD.test(v) ? v : null);
const kind = (v: unknown): ActivityKind => ((ACTIVITY_KINDS as readonly unknown[]).includes(v) ? (v as ActivityKind) : 'idle');

function activityOf(v: unknown, fallback: number): Activity {
    const a = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    return { kind: kind(a.kind), job: token(a.job), since: num(a.since) ?? fallback };
}

function weightOf(v: unknown): PageWeight {
    const w = (v && typeof v === 'object' ? v : {}) as Record<string, unknown>;
    const heap = num(w.heapMB);
    return { longestTaskMs: pos(w.longestTaskMs), heapMB: heap === null || heap < 0 ? null : Math.round(heap * 10) / 10 };
}

/** A footprint as written, field by field from the closed set: anything else is dropped. */
export function cleanFootprint(f: Partial<Footprint> & { page: string; at: number }): Footprint | null {
    if (typeof f.page !== 'string' || !PAGE.test(f.page)) return null;
    const at = num(f.at);
    if (at === null) return null;
    return {
        v: 1,
        page: f.page,
        build: build(f.build),
        started: num(f.started) ?? at,
        at,
        prevAt: num(f.prevAt),
        anchored: f.anchored === true,
        screen: token(f.screen),
        module: token(f.module),
        link: token(f.link),
        practice: f.practice === true,
        activity: activityOf(f.activity, at),
        weight: weightOf(f.weight),
        closed: f.closed === 'pagehide' || f.closed === 'hidden' ? f.closed : null,
    };
}

/** Writes this page's footprint. False when the device keeps nothing. */
export function writeFootprint(storage: StorageLike | null, f: Partial<Footprint> & { page: string; at: number }): boolean {
    const clean = cleanFootprint(f);
    if (!storage || !clean) return false;
    try {
        storage.setItem(FOOTPRINT_PREFIX + clean.page, JSON.stringify(clean));
        return true;
    } catch {
        return false;
    }
}

function readFootprints(storage: StorageLike): { key: string; f: Footprint | null }[] {
    const out: { key: string; f: Footprint | null }[] = [];
    try {
        const keys: string[] = [];
        for (let i = 0; i < storage.length; i++) {
            const k = storage.key(i);
            if (k && k.startsWith(FOOTPRINT_PREFIX)) keys.push(k);
        }
        for (const key of keys) {
            let f: Footprint | null = null;
            try {
                const raw = JSON.parse(storage.getItem(key) ?? 'null') as Partial<Footprint> & { page: string; at: number };
                f = raw ? cleanFootprint(raw) : null;
            } catch {
                f = null;
            }
            out.push({ key, f });
        }
    } catch {
        /* nothing readable */
    }
    return out;
}

function cleanRecord(v: unknown): CrashRecord | null {
    if (!v || typeof v !== 'object') return null;
    const r = v as Record<string, unknown>;
    const at = num(r.at);
    const foundAt = num(r.foundAt);
    if (typeof r.page !== 'string' || !PAGE.test(r.page) || at === null || foundAt === null) return null;
    return {
        v: 1,
        page: r.page,
        build: build(r.build),
        at,
        undated: r.undated === true || at < PLAUSIBLE_FROM,
        screen: token(r.screen),
        module: token(r.module),
        link: token(r.link),
        practice: r.practice === true,
        activity: activityOf(r.activity, at),
        runningMs: pos(r.runningMs) ?? 0,
        pageAgeMs: pos(r.pageAgeMs) ?? 0,
        beatGapMs: pos(r.beatGapMs),
        foundAt,
        downMs: pos(r.downMs) ?? 0,
        weight: weightOf(r.weight),
        noticed: r.noticed === true,
    };
}

/** The crash records on this device, oldest first. */
export function readCrashRecords(storage: StorageLike | null): CrashRecord[] {
    if (!storage) return [];
    try {
        const v = JSON.parse(storage.getItem(CRASH_KEY) ?? '[]') as unknown;
        return Array.isArray(v) ? v.map(cleanRecord).filter((r): r is CrashRecord => r !== null).slice(-CRASH_CAP) : [];
    } catch {
        return [];
    }
}

function writeCrashRecords(storage: StorageLike, records: readonly CrashRecord[]): boolean {
    try {
        storage.setItem(CRASH_KEY, JSON.stringify(records.slice(-CRASH_CAP)));
        return true;
    } catch {
        return false;
    }
}

/** The record a dead page's last footprint makes, found at `now`. */
export function recordOf(f: Footprint, now: number): CrashRecord {
    return {
        v: 1,
        page: f.page,
        build: f.build,
        at: f.at,
        undated: f.at < PLAUSIBLE_FROM,
        screen: f.screen,
        module: f.module,
        link: f.link,
        practice: f.practice,
        activity: f.activity,
        runningMs: Math.max(0, Math.round(f.at - f.activity.since)),
        pageAgeMs: Math.max(0, Math.round(f.at - f.started)),
        beatGapMs: f.prevAt === null ? null : Math.max(0, Math.round(f.at - f.prevAt)),
        foundAt: now,
        downMs: Math.max(0, Math.round(now - f.at)),
        weight: f.weight,
        noticed: false,
    };
}

/**
 * The pages that died, found by the page `self` at `now`. `alive` is the ids of the pages still open
 * (Web Locks), or null where that cannot be asked: then a footprint is a dead page's once it is
 * older than STALE_MS, and `waiting` says one was too fresh to tell yet (ask again after STALE_MS).
 *
 * A closed footprint is removed: that page went normally. A dead page's becomes a crash record and is
 * removed, so it is found once. The new records are returned, and kept with the others (CRASH_CAP).
 */
export function detectCrashes(
    storage: StorageLike | null,
    self: string,
    now: number,
    alive: ReadonlySet<string> | null,
): { found: CrashRecord[]; waiting: boolean } {
    if (!storage) return { found: [], waiting: false };
    const found: CrashRecord[] = [];
    let waiting = false;
    for (const { key, f } of readFootprints(storage)) {
        if (f?.page === self) continue;
        const gone = () => {
            try {
                storage.removeItem(key);
            } catch {
                /* found again next time */
            }
        };
        if (!f || f.closed) {
            gone();
            continue;
        }
        if (alive ? alive.has(f.page) : now - f.at < STALE_MS) {
            if (!alive) waiting = true;
            continue;
        }
        found.push(recordOf(f, now));
        gone();
    }
    if (found.length) {
        found.sort((a, b) => a.at - b.at);
        writeCrashRecords(storage, [...readCrashRecords(storage), ...found]);
    }
    return { found, waiting };
}

/** The notice slot has said these: they are not said again on the next open. */
export function markNoticed(storage: StorageLike | null, pages: readonly string[]): void {
    if (!storage || pages.length === 0) return;
    const ids = new Set(pages);
    const all = readCrashRecords(storage);
    if (!all.some((r) => ids.has(r.page) && !r.noticed)) return;
    writeCrashRecords(storage, all.map((r) => (ids.has(r.page) ? { ...r, noticed: true } : r)));
}

/** The things a page may be doing, as the shell knows them. */
export interface ActivityInput {
    linkState: string;
    scanning: boolean;
    probing: boolean;
    procedure: string | null;
    armedJob: string | null;
}

/** What is running now, most specific first: what is energised, then the run that holds the link. */
export function activityNow(s: ActivityInput): { kind: ActivityKind; job: string | null } {
    if (s.armedJob) return { kind: 'actuator', job: token(s.armedJob) };
    if (s.procedure) return { kind: 'procedure', job: token(s.procedure) };
    if (s.probing) return { kind: 'probe', job: null };
    if (s.scanning) return { kind: 'scan', job: null };
    if (s.linkState === 'logging') return { kind: 'datalog', job: null };
    if (s.linkState === 'busy') return { kind: 'read', job: null };
    if (s.linkState === 'connected' || s.linkState === 'connecting') return { kind: 'connected', job: null };
    return { kind: 'idle', job: null };
}

/**
 * What the assistant's monitoring_status says of it: how many, the newest, and how heavy this page is
 * now. Names, kinds and lengths only; no bytes.
 */
export function crashSummary(records: readonly CrashRecord[], foundNow: number, weight: PageWeight) {
    const latest = records.length ? records[records.length - 1] : null;
    return {
        count: records.length,
        foundThisOpen: foundNow,
        latest: latest
            ? {
                  at: latest.undated ? null : new Date(latest.at).toISOString(),
                  running: latest.activity.kind,
                  job: latest.activity.job,
                  screen: latest.screen,
                  module: latest.module,
                  practice: latest.practice,
                  runningS: Math.round(latest.runningMs / 1000),
                  pageOpenS: Math.round(latest.pageAgeMs / 1000),
                  beatGapS: latest.beatGapMs === null ? null : Math.round(latest.beatGapMs / 100) / 10,
                  foundAfterS: Math.round(latest.downMs / 1000),
                  build: latest.build,
                  weight: latest.weight,
              }
            : null,
        weightNow: weight,
        note: 'A crash record is a page of this app that died without closing (the tab killed, the browser crashed, out of memory), found when the next page opened. Its last footprint says what was running. null is not known.',
    };
}

export type CrashSummary = ReturnType<typeof crashSummary>;

/** A new page's id: lowercase letters and digits, unlike any VIN or bytes. */
export function newPageId(): string {
    return `p${Date.now().toString(36)}${Math.random().toString(36).slice(2, 8)}`.replace(/[^a-z0-9]/g, '');
}
