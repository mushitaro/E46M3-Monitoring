import { describe, expect, it } from 'vitest';
import {
    BEAT_MS,
    CRASH_CAP,
    CRASH_KEY,
    FOOTPRINT_PREFIX,
    STALE_MS,
    activityNow,
    crashSummary,
    detectCrashes,
    markNoticed,
    newPageId,
    readCrashRecords,
    token,
    writeFootprint,
    type Footprint,
    type StorageLike,
} from './crashRecord';
import { crashText, UNKNOWN_VALUE } from './crashText';
import { en } from './i18n/en';
import { ja } from './i18n/ja';
import { CHROME } from './i18n/chrome';

/** A Storage over a Map, as localStorage behaves; `broken` throws on every call, as a blocked one does. */
function memory(): StorageLike & { dump(): string; map: Map<string, string> } {
    const map = new Map<string, string>();
    return {
        map,
        get length() {
            return map.size;
        },
        key: (i: number) => [...map.keys()][i] ?? null,
        getItem: (k: string) => map.get(k) ?? null,
        setItem: (k: string, v: string) => void map.set(k, String(v)),
        removeItem: (k: string) => void map.delete(k),
        dump: () => [...map.entries()].map(([k, v]) => `${k}=${v}`).join('\n'),
    };
}
const broken: StorageLike = {
    get length(): number {
        throw new Error('blocked');
    },
    key: () => {
        throw new Error('blocked');
    },
    getItem: () => {
        throw new Error('blocked');
    },
    setItem: () => {
        throw new Error('blocked');
    },
    removeItem: () => {
        throw new Error('blocked');
    },
};

const T0 = Date.UTC(2026, 10, 29, 3, 0, 0);
const foot = (over: Partial<Footprint> = {}): Partial<Footprint> & { page: string; at: number } => ({
    v: 1,
    page: 'pdeadpage1',
    build: '412.7025061',
    started: T0,
    at: T0 + 60_000,
    prevAt: T0 + 56_000,
    anchored: true,
    screen: 'diagnosis',
    module: 'mss54',
    link: 'busy',
    practice: true,
    activity: { kind: 'scan', job: null, since: T0 + 50_000 },
    weight: { longestTaskMs: 180, heapMB: 42.37 },
    closed: null,
    ...over,
});

describe('footprints', () => {
    it('writes one per page, under its id, and overwrites it on the next beat', () => {
        const s = memory();
        expect(writeFootprint(s, foot())).toBe(true);
        expect(writeFootprint(s, foot({ at: T0 + 64_000, prevAt: T0 + 60_000 }))).toBe(true);
        expect([...s.map.keys()]).toEqual([`${FOOTPRINT_PREFIX}pdeadpage1`]);
        const f = JSON.parse(s.getItem(`${FOOTPRINT_PREFIX}pdeadpage1`)!) as Footprint;
        expect(f).toMatchObject({ at: T0 + 64_000, prevAt: T0 + 60_000, screen: 'diagnosis', module: 'mss54', activity: { kind: 'scan' }, closed: null });
    });

    it('works without storage: nothing is written, nothing throws', () => {
        expect(writeFootprint(null, foot())).toBe(false);
        expect(writeFootprint(broken, foot())).toBe(false);
        expect(detectCrashes(broken, 'pme', T0, null)).toEqual({ found: [], waiting: false });
        expect(detectCrashes(null, 'pme', T0, null)).toEqual({ found: [], waiting: false });
        expect(readCrashRecords(broken)).toEqual([]);
        expect(() => markNoticed(broken, ['pdeadpage1'])).not.toThrow();
    });

    it('keeps no VIN and no bytes, whatever a caller passes', () => {
        const s = memory();
        writeFootprint(
            s,
            foot({
                screen: 'WBSBL93060JR12345',
                module: '32 07 0c 05 01 00 3d',
                link: 'a0b1c2d3e4f5',
                activity: { kind: 'read', job: 'WBSBL93060JR12345', since: T0 },
                build: '12 80 04 00 6c',
                // Anything not in the shape is dropped too.
                ...({ vin: 'WBSBL93060JR12345', answer: '12 80 04 00 6c' } as object),
            }),
        );
        detectCrashes(s, 'pme', T0 + 120_000, new Set());
        const all = s.dump();
        expect(all).not.toMatch(/WBSBL93060JR12345|JR12345/);
        expect(all).not.toMatch(/[A-HJ-NPR-Z0-9]{17}/);
        expect(all).not.toMatch(/\b[0-9a-f]{2}(?:\s[0-9a-f]{2}){2,}\b/i);
        expect(all).not.toMatch(/a0b1c2d3e4f5/);
        const [r] = readCrashRecords(s);
        expect(r).toMatchObject({ screen: null, module: null, link: null, build: null, activity: { kind: 'read', job: null } });
    });

    it('lets plain identifiers through', () => {
        for (const ok of ['mss54', 'smg2', 'dsc_mk60', 'STATUS_LESEN', 'STEUERN_STELLGLIED', 'diagnosis', 'logging']) expect(token(ok)).toBe(ok);
        for (const no of ['WBSBL93060JR12345', '32 07 0c', 'deadbeef', '', 'a b', 42, null]) expect(token(no)).toBeNull();
    });

    it('page ids are plain lowercase, never VIN-like', () => {
        for (let i = 0; i < 50; i++) {
            const id = newPageId();
            expect(id).toMatch(/^[a-z0-9]{4,32}$/);
            expect(id.length).toBeLessThan(17);
        }
    });
});

describe('a clean close is not a crash', () => {
    it('pagehide and hidden mark it closed: the next page removes it and records nothing', () => {
        for (const closed of ['pagehide', 'hidden'] as const) {
            const s = memory();
            writeFootprint(s, foot({ closed }));
            const r = detectCrashes(s, 'pme', T0 + 120_000, new Set());
            expect(r.found).toEqual([]);
            expect(s.map.size).toBe(0);
            expect(readCrashRecords(s)).toEqual([]);
        }
    });

    it('a page still open (it holds its lock) is not a crash, however old its footprint', () => {
        const s = memory();
        writeFootprint(s, foot());
        expect(detectCrashes(s, 'pme', T0 + 600_000, new Set(['pdeadpage1'])).found).toEqual([]);
        expect(s.map.has(`${FOOTPRINT_PREFIX}pdeadpage1`)).toBe(true);
    });

    it('the page never finds itself', () => {
        const s = memory();
        writeFootprint(s, foot({ page: 'pme1' }));
        expect(detectCrashes(s, 'pme1', T0 + 600_000, new Set()).found).toEqual([]);
    });
});

describe('detection on reopen', () => {
    it('a footprint not closed whose page is gone is a crash record, found once', () => {
        const s = memory();
        writeFootprint(s, foot());
        const found = T0 + 90_000;
        const r = detectCrashes(s, 'pme', found, new Set());
        expect(r.found).toHaveLength(1);
        expect(r.found[0]).toMatchObject({
            page: 'pdeadpage1',
            at: T0 + 60_000,
            undated: false,
            screen: 'diagnosis',
            module: 'mss54',
            practice: true,
            activity: { kind: 'scan', job: null },
            runningMs: 10_000,
            pageAgeMs: 60_000,
            beatGapMs: 4_000,
            foundAt: found,
            downMs: 30_000,
            weight: { longestTaskMs: 180, heapMB: 42.4 },
            noticed: false,
        });
        expect(readCrashRecords(s)).toHaveLength(1);
        // Found once: the footprint is gone, and the next page finds nothing new.
        expect(detectCrashes(s, 'pnext', found + 5_000, new Set()).found).toEqual([]);
        expect(readCrashRecords(s)).toHaveLength(1);
    });

    it('without Web Locks a fresh footprint waits, and is a crash once it is stale', () => {
        const s = memory();
        writeFootprint(s, foot());
        const fresh = detectCrashes(s, 'pme', T0 + 60_000 + BEAT_MS, null);
        expect(fresh).toEqual({ found: [], waiting: true });
        const stale = detectCrashes(s, 'pme', T0 + 60_000 + STALE_MS, null);
        expect(stale.found).toHaveLength(1);
        expect(stale.waiting).toBe(false);
    });

    it('a time before the app existed is undated (a head unit clock not yet set)', () => {
        const s = memory();
        writeFootprint(s, foot({ at: Date.UTC(2006, 0, 1), started: Date.UTC(2006, 0, 1), prevAt: null, activity: { kind: 'idle', job: null, since: Date.UTC(2006, 0, 1) } }));
        const [r] = detectCrashes(s, 'pme', Date.UTC(2006, 0, 1) + 60_000, new Set()).found;
        expect(r.undated).toBe(true);
        expect(r.beatGapMs).toBeNull();
        expect(crashText(r, { ...CHROME, ...ja }).when).toBe(UNKNOWN_VALUE);
        expect(crashSummary([r], 1, { longestTaskMs: null, heapMB: null }).latest?.at).toBeNull();
    });

    it('keeps the newest CRASH_CAP records', () => {
        const s = memory();
        for (let i = 0; i < CRASH_CAP + 5; i++) {
            writeFootprint(s, foot({ page: `pdead${i}`, at: T0 + i * 1000 }));
            detectCrashes(s, 'pme', T0 + i * 1000 + 60_000, new Set());
        }
        const all = readCrashRecords(s);
        expect(all).toHaveLength(CRASH_CAP);
        expect(all[0].page).toBe('pdead5');
        expect(all[all.length - 1].page).toBe(`pdead${CRASH_CAP + 4}`);
        expect((JSON.parse(s.getItem(CRASH_KEY)!) as unknown[]).length).toBe(CRASH_CAP);
    });

    it('the notice says it once: marked noticed, it stays so', () => {
        const s = memory();
        writeFootprint(s, foot());
        const [r] = detectCrashes(s, 'pme', T0 + 90_000, new Set()).found;
        markNoticed(s, [r.page]);
        expect(readCrashRecords(s)[0].noticed).toBe(true);
    });

    it('a broken list is read as none, not thrown', () => {
        const s = memory();
        s.setItem(CRASH_KEY, '{not json');
        expect(readCrashRecords(s)).toEqual([]);
        s.setItem(CRASH_KEY, JSON.stringify([{ page: 'x' }, 7, null]));
        expect(readCrashRecords(s)).toEqual([]);
    });
});

describe('what was running', () => {
    const base = { linkState: 'disconnected', scanning: false, probing: false, procedure: null, armedJob: null };
    it('most specific first', () => {
        expect(activityNow(base)).toEqual({ kind: 'idle', job: null });
        expect(activityNow({ ...base, linkState: 'connected' })).toEqual({ kind: 'connected', job: null });
        expect(activityNow({ ...base, linkState: 'busy' })).toEqual({ kind: 'read', job: null });
        expect(activityNow({ ...base, linkState: 'logging' })).toEqual({ kind: 'datalog', job: null });
        expect(activityNow({ ...base, linkState: 'busy', scanning: true })).toEqual({ kind: 'scan', job: null });
        expect(activityNow({ ...base, linkState: 'logging', probing: true })).toEqual({ kind: 'probe', job: null });
        expect(activityNow({ ...base, procedure: 'STEUERN_PROGRAMM' })).toEqual({ kind: 'procedure', job: 'STEUERN_PROGRAMM' });
        expect(activityNow({ ...base, linkState: 'busy', armedJob: 'STEUERN_STELLGLIED' })).toEqual({ kind: 'actuator', job: 'STEUERN_STELLGLIED' });
    });
});

describe('said in words', () => {
    it('in both languages, [値] for what is not known, no em-dash', () => {
        const s = memory();
        writeFootprint(s, foot({ activity: { kind: 'read', job: null, since: T0 }, weight: { longestTaskMs: null, heapMB: null } }));
        const [r] = detectCrashes(s, 'pme', T0 + 90_000, new Set()).found;
        for (const cat of [ja, en]) {
            const x = crashText(r, { ...CHROME, ...cat });
            expect(x.what).toContain(UNKNOWN_VALUE);
            expect(x.weight).toContain(UNKNOWN_VALUE);
            expect(x.what).toContain('DIAGNOSIS');
            expect(x.what).toContain('MSS54');
            const all = [x.what, x.detail, x.weight, cat.crash_notice(x.when, x.what), cat.crash_logLine(x.when, x.what), cat.crash_info, cat.crash_title, cat.crash_empty];
            for (const line of all) expect(line).not.toMatch(/[—–]/);
        }
    });

    it('the status summary carries names and lengths only', () => {
        const s = memory();
        writeFootprint(s, foot());
        detectCrashes(s, 'pme', T0 + 90_000, new Set());
        const sum = crashSummary(readCrashRecords(s), 1, { longestTaskMs: 50, heapMB: 30 });
        expect(sum).toMatchObject({
            count: 1,
            foundThisOpen: 1,
            latest: { at: new Date(T0 + 60_000).toISOString(), running: 'scan', screen: 'diagnosis', module: 'mss54', runningS: 10, foundAfterS: 30, weight: { longestTaskMs: 180 } },
            weightNow: { longestTaskMs: 50, heapMB: 30 },
        });
        expect(JSON.stringify(sum)).not.toMatch(/\b[0-9a-f]{2}(?:\s[0-9a-f]{2}){2,}\b/i);
    });
});
