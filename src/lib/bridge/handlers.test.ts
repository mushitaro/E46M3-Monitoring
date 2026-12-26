import { describe, expect, it, vi } from 'vitest';
import { addProblem, mergeEntries, runnablePlan, type NotebookEntry } from '@tsunagi/monitoring-engine';
import { emptyBoard, type Board } from '@tsunagi/monitoring-engine';
import type { ProbeLive, StoredRun } from '../probe/runStore';
import type { Mode } from '../tabs';
import { bridgeHandlers, pickRecord, type TabFacade } from './handlers';
import { MONITORING_TOOLS } from './tools';

/**
 * The handlers over a facade that keeps CO-WORK in memory under the same rules as the device store
 * (every write through addProblem). What is checked is what the assistant can and cannot make the
 * tab do, and who each entry is written as.
 */

const T0 = 1_800_000_000_000;

function tab(over: Partial<TabFacade> = {}) {
    let now = T0;
    let seq = 0;
    let entries: NotebookEntry[] = [];
    let live: ProbeLive | null = null;
    let open: string | null = null;
    let mode: Mode = 'manual';
    const boards = new Map<string, Board>();
    const f: TabFacade = {
        now: () => now,
        newId: () => `id-${String(++seq).padStart(6, '0')}`,
        status: () => ({ device: 'ナビ', link: 'connected' }),
        faults: () => [],
        refreshFaults: async () => ({ fresh: null }),
        catalog: async () => [],
        entries: async () => entries,
        add: async (es) => {
            // As the store does: each entry against the record with the ones before it in this call.
            let next = entries;
            for (const e of es) {
                const problem = addProblem(e, next.filter((x) => x.sessionId === e.sessionId));
                if (problem) throw new Error(problem);
                next = mergeEntries(next, [e]);
            }
            entries = next;
        },
        live: () => live,
        lastRun: () => null,
        ledger: () => [],
        sessions: async () => [],
        display: vi.fn((t) => {
            mode = t === 'startup' || t === 'probe' ? 'probe' : 'manual';
        }),
        pane: vi.fn(),
        stage: async () => ({}),
        read: async () => ({}),
        actuate: vi.fn(async (q) => ({ started: true, ...q })),
        procedure: vi.fn(async (q) => ({ started: true, ...q })),
        variant: vi.fn(() => ({ recorded: true })),
        stopOutputs: vi.fn(async () => ({ stopped: [] })),
        startLog: () => null,
        datalog: () => ({ selected: ['3:n'], samples: 0 }),
        datalogMoment: () => null,
        logChannels: (q) => ({ query: q.query ?? null }),
        stopLog: () => 'recording',
        save: async () => ({ saved: true }),
        sync: async () => ({ sent: 0 }),
        openTuner: (discard) => ({ opened: discard }),
        connect: async () => ({ connected: true }),
        disconnect: async (stop) => ({ disconnected: true, stopped: stop }),
        scan: async () => ({ started: true }),
        switchModule: async (id) => ({ switched: true, module: { id } }),
        probe: async (record) => ({ started: true, record }),
        runs: async () => [],
        mode: () => mode,
        session: () => open,
        openSession: (id) => {
            open = id;
        },
        openSaved: async () => null,
        newSession: () => {
            open = `id-${String(++seq).padStart(6, '0')}`;
            return open;
        },
        board: async (record) => boards.get(record) ?? emptyBoard(record),
        putBoard: async (b) => {
            boards.set(b.record, b);
        },
        ...over,
    };
    return {
        f,
        h: bridgeHandlers(f),
        tick: (ms: number) => (now += ms),
        setLive: (l: ProbeLive | null) => (live = l),
        entries: () => entries,
        open: () => open,
    };
}

const STEPS = [{ n: 1, do: 'DSC faults, parked', kind: 'faults', module: 'dsc_e46', when: 'parked' }];

describe('every tool the tab names has an answer', () => {
    it('one handler per tool', () => {
        expect(Object.keys(bridgeHandlers(tab().f)).sort()).toEqual(Object.keys(MONITORING_TOOLS).sort());
    });
});

describe('an investigation is the owner’s, and the assistant works inside it', () => {
    it('starts with the owner’s words as the mandate, and a plan under it runs', async () => {
        const t = tab();
        const inv = (await t.h.monitoring_investigate({ words: '低速カーブで DSC が早く効く', modules: ['dsc_e46', 'mss54'], days: 7 })) as { record: string; mandate: string };
        const mandate = t.entries().find((e) => e.id === inv.mandate)!;
        expect(mandate.by).toBe('driver');
        await t.h.monitoring_plan({ record: inv.record, mandate: inv.mandate, purpose: 'DSC early', steps: STEPS });
        const plan = t.entries().find((e) => e.body.kind === 'plan')!;
        expect(plan.by).toBe('chat');
        const r = runnablePlan(t.entries(), T0 + 1000);
        expect(r.ok && r.entry.id).toBe(plan.id);
    });

    it('refuses a plan with no mandate, or outside it, with the rule’s sentence', async () => {
        const t = tab();
        const inv = (await t.h.monitoring_investigate({ words: 'DSC だけ見て', modules: ['dsc_e46'], days: 3 })) as { record: string; mandate: string };
        await expect(t.h.monitoring_plan({ record: inv.record, purpose: 'x', steps: STEPS })).rejects.toThrow(/acts under a mandate/);
        const smg = [{ n: 1, do: 'SMG faults', kind: 'faults', module: 'smg2', when: 'parked' }];
        await expect(t.h.monitoring_plan({ record: inv.record, mandate: inv.mandate, purpose: 'x', steps: smg })).rejects.toThrow(/outside it/);
    });

    it('holds a mandate to at most 30 days', async () => {
        const t = tab();
        await t.h.monitoring_investigate({ words: 'ずっと見てて', modules: [], days: 365 });
        const m = t.entries()[0];
        expect(m.body.kind === 'mandate' && m.body.until - m.at).toBe(30 * 86_400_000);
    });

    it('withdraws a mandate as the owner, and the plan stops being runnable', async () => {
        const t = tab();
        const inv = (await t.h.monitoring_investigate({ words: '調べて', modules: [], days: 7 })) as { record: string; mandate: string };
        await t.h.monitoring_plan({ record: inv.record, mandate: inv.mandate, purpose: 'x', steps: STEPS });
        await t.h.monitoring_finding({ record: inv.record, kind: 'status', re: inv.mandate, status: 'withdrawn' });
        expect(t.entries().at(-1)!.by).toBe('driver');
        expect(runnablePlan(t.entries(), T0 + 1000).ok).toBe(false);
    });
});

describe('the driver’s words and the assistant’s own', () => {
    it('keeps a note as the driver’s, on the clock of the run in progress', async () => {
        const t = tab();
        const inv = (await t.h.monitoring_investigate({ words: '調べて', modules: [], days: 7 })) as { record: string };
        t.setLive({ sessionId: inv.record, n: 2, startedAt: T0, planV: 1, samples: [] });
        t.tick(12_300);
        const r = (await t.h.monitoring_note({ text: '今効いた' })) as { run: number; t: number };
        expect(r).toMatchObject({ run: 2, t: 12.3 });
        expect(t.entries().at(-1)!.by).toBe('driver');
    });

    it('writes an answer as the person’s words, and a reading as its own', async () => {
        const t = tab();
        const inv = (await t.h.monitoring_investigate({ words: '調べて', modules: [], days: 7 })) as { record: string };
        const ask = (await t.h.monitoring_finding({ record: inv.record, kind: 'ask', to: 'driver', text: '雨でしたか？' })) as { id: string };
        await t.h.monitoring_finding({ record: inv.record, kind: 'answer', re: ask.id, text: '晴れ' });
        await t.h.monitoring_finding({ record: inv.record, kind: 'read', sure: 'low', text: 'ゼロ点ずれの可能性' });
        expect(t.entries().slice(-3).map((e) => e.by)).toEqual(['chat', 'driver', 'chat']);
    });

    it('refuses a fact without evidence', async () => {
        const t = tab();
        await t.h.monitoring_investigate({ words: '調べて', modules: [], days: 7 });
        await expect(t.h.monitoring_finding({ kind: 'fact', text: '舵角 3°' })).rejects.toThrow(/evidence/);
    });

    it('marks a step only on a run of that record', async () => {
        const t = tab();
        await t.h.monitoring_investigate({ words: '調べて', modules: [], days: 7 });
        await expect(t.h.monitoring_mark({ n: 1 })).rejects.toThrow(/No PROBE run/);
    });
});

describe('what loses something waits for a yes', () => {
    it('stops a recording only when confirmed', async () => {
        const stopLog = vi.fn(() => 'recording' as const);
        const t = tab({ stopLog });
        await expect(t.h.monitoring_stop_log({})).rejects.toThrow(/confirmed: true/);
        expect(stopLog).not.toHaveBeenCalled();
        await expect(t.h.monitoring_stop_log({ confirmed: true })).resolves.toEqual({ stopped: 'recording' });
    });

    it('saves and sends on the owner’s word', async () => {
        const t = tab();
        await expect(t.h.monitoring_save({})).rejects.toThrow(/confirmed/);
        await expect(t.h.monitoring_save({ confirmed: true })).resolves.toEqual({ saved: true });
        await expect(t.h.monitoring_sync_upload({ confirmed: true })).resolves.toEqual({ sent: 0 });
    });

    it('opens TUNER on the owner’s word, and passes on whether unsaved work may go', async () => {
        const openTuner = vi.fn((discard: boolean) => ({ opened: discard }));
        const t = tab({ openTuner });
        await expect(t.h.monitoring_open_tuner({})).rejects.toThrow(/confirmed/);
        expect(openTuner).not.toHaveBeenCalled();
        await expect(t.h.monitoring_open_tuner({ confirmed: true })).resolves.toEqual({ opened: false });
        await expect(t.h.monitoring_open_tuner({ confirmed: true, discard_unsaved: true })).resolves.toEqual({ opened: true });
    });

    it('connects again and lets the cable go on the owner’s word, and passes on a confirmed stop', async () => {
        const t = tab();
        await expect(t.h.monitoring_connect({})).rejects.toThrow(/confirmed/);
        await expect(t.h.monitoring_connect({ confirmed: true })).resolves.toEqual({ connected: true });
        await expect(t.h.monitoring_disconnect({})).rejects.toThrow(/confirmed/);
        await expect(t.h.monitoring_disconnect({ confirmed: true })).resolves.toEqual({ disconnected: true, stopped: false });
        await expect(t.h.monitoring_disconnect({ confirmed: true, stop_recording: true })).resolves.toEqual({ disconnected: true, stopped: true });
    });

    it('passes a refusal to start through as the answer’s error', async () => {
        const t = tab({ startLog: () => 'Only the MSS54 has a live-block layout.' });
        await expect(t.h.monitoring_start_log({})).rejects.toThrow(/MSS54/);
    });
});

describe('a moment', () => {
    const run = (samples: number, hz = 5): StoredRun => ({
        id: 'r1', sessionId: 'rec-0001', n: 1, planId: 'p', planV: 1, startedAt: T0, endedAt: T0 + (samples / hz) * 1000, end: 'stopped',
        samples: Array.from({ length: samples }, (_, i) => ({ t: i / hz, values: { '19:v': i } })),
        exchanges: [], captures: [], steps: [], judges: [],
    });

    it('is the window around the time asked, counted back from the call', async () => {
        const t = tab({ lastRun: () => run(600) });
        t.tick(120_000); // the run lasted 120 s and ended now
        const m = (await t.h.monitoring_moment({ seconds_ago: 10, window_s: 4 })) as { recorded: boolean; window: { centre: number }; samples: { t: number }[] };
        expect(m.recorded).toBe(true);
        expect(m.window.centre).toBe(110);
        expect(m.samples[0].t).toBeGreaterThanOrEqual(108);
        expect(m.samples.at(-1)!.t).toBeLessThanOrEqual(112);
    });

    it('says so when nothing was recorded then', async () => {
        const t = tab({ lastRun: () => run(10) });
        t.tick(3_600_000);
        const m = (await t.h.monitoring_moment({})) as { recorded: boolean; reason: string };
        expect(m.recorded).toBe(false);
        expect(m.reason).toMatch(/No samples/);
    });

    it('keeps only the channels named, so a long window fits (owner, 2026-11-13)', async () => {
        const t = tab({ lastRun: () => ({ ...run(600), samples: Array.from({ length: 600 }, (_, i) => ({ t: i / 5, values: { '19:v': i, '3:ub': 13 + (i % 7) / 10, '3:n': 800 } })) }) });
        t.tick(120_000);
        const m = (await t.h.monitoring_moment({ seconds_ago: 10, window_s: 4, channels: ['3:ub'] })) as { samples: { values: Record<string, unknown> }[] };
        expect(m.samples.length).toBeGreaterThan(0);
        expect(m.samples.every((s) => Object.keys(s.values).join() === '3:ub')).toBe(true);
        await expect(t.h.monitoring_moment({ channels: [] })).rejects.toThrow(/channels/);
    });

    it("gives a run's spread for the channels asked, in one small answer", async () => {
        const samples = Array.from({ length: 600 }, (_, i) => ({ t: i / 5, values: { '19:v': i, '3:ub': i === 300 ? 11.8 : 13.5 } }));
        const t = tab({ lastRun: () => ({ ...run(600), samples }) });
        t.tick(120_000);
        type O = { stats: Record<string, unknown>; samples: number; span?: unknown };
        const o = (await t.h.monitoring_run_overview({ channels: ['3:ub', '3:n'] })) as O;
        expect(o.samples).toBe(600);
        expect(o.stats).toEqual({ '3:ub': { n: 600, min: 11.8, minAt: 60, max: 13.5, maxAt: 0, mean: 13.497 }, '3:n': null });
        const part = (await t.h.monitoring_run_overview({ channels: ['3:ub'], from_s: 70 })) as O;
        expect(part.stats['3:ub']).toMatchObject({ min: 13.5, n: 250 });
        expect(part.span).toEqual({ from: 70 });
        expect(((await t.h.monitoring_run_overview({})) as O).stats).toBeUndefined();
    });

    it("gives a fault step's faults as every other fault read does, and leaves them out where nothing read them", async () => {
        const x = (o: object) => ({ t: 1, module: 'smg2', what: 'FS_LESEN', request: '32 05 04 01 32', response: '01', outcome: 'ok', motion: 'moving', ...o });
        const exchanges = [
            x({ step: 1, faults: [{ code: 19, text: 'Ansteuerung Shift Lock', kinds: [], values: [{ name: 'F_HFK', value: 2 }, { name: 'F_UW1_TEXT', value: 'Kilometerstand' }, { name: 'F_UW1_WERT', value: 1230, unit: 'km' }] }] }),
            x({ step: 2, faults: [] }),
            x({ step: 3 }),
        ];
        const t = tab({ lastRun: () => ({ ...run(10), exchanges }) as never });
        const { recent } = (await t.h.monitoring_run_overview({})) as { recent: { faults?: unknown[] }[] };
        expect(recent[0].faults).toEqual([expect.objectContaining({ location: 19, text: 'Ansteuerung Shift Lock', count: 2, when: [expect.objectContaining({ value: 1230, unit: 'km' })] })]);
        expect(recent[1].faults).toEqual([]);
        expect('faults' in recent[2]).toBe(false);
    });

    it('thins a wide window', async () => {
        const t = tab({ lastRun: () => run(1000, 10) });
        t.tick(100_000);
        const m = (await t.h.monitoring_moment({ seconds_ago: 50, window_s: 60 })) as { samples: unknown[] };
        expect(m.samples.length).toBeLessThanOrEqual(120);
    });
});

describe('which record a call means', () => {
    it('is the one named, or the one with the newest plan', () => {
        const e = (id: string, sessionId: string, at: number, body: NotebookEntry['body'], by: NotebookEntry['by'] = 'owner'): NotebookEntry => ({ id, sessionId, at, by, body });
        const entries = [
            e('a-000001', 'rec-aaaa', T0, { kind: 'plan', v: 1, purpose: 'a', steps: STEPS as never }),
            e('b-000001', 'rec-bbbb', T0 + 5, { kind: 'note', run: null, t: null, text: 'x', via: 'voice' }, 'driver'),
        ];
        expect(pickRecord(entries, undefined).id).toBe('rec-aaaa');
        expect(pickRecord(entries, 'rec-bbbb').id).toBe('rec-bbbb');
        expect(() => pickRecord(entries, 'rec-cccc')).toThrow(/no record/);
        expect(() => pickRecord([], undefined)).toThrow(/monitoring_investigate/);
    });
});

describe('the AI modes', () => {
    const run = (n: number, mean: number): StoredRun =>
        ({
            id: `r${n}`,
            sessionId: 'x',
            n,
            planId: 'p',
            planV: 1,
            startedAt: n,
            endedAt: n + 1000,
            end: 'stopped',
            samples: [{ t: 0, values: { '3:tmot': mean } }],
            exchanges: [],
            captures: [],
            steps: [],
            judges: [],
        }) as StoredRun;

    it('keeps the mode and the fault codes a reactive investigation follows', async () => {
        const t = tab();
        const inv = (await t.h.monitoring_investigate({ words: '0x2A が出た、調べて', modules: [], days: 7, mode: 'reactive', focus: ['mss54:0x2A'] })) as { record: string };
        const cowork = (await t.h.monitoring_cowork({})) as { records: Array<{ mandate: { mode: string; focus: string[] } }> };
        expect(cowork.records[0].mandate).toMatchObject({ mode: 'reactive', focus: ['mss54:0x2A'] });
        expect(inv.record).toBeTruthy();
    });

    it('carries a record on: a new mandate in the same record, so its runs stay one history', async () => {
        const t = tab();
        const first = (await t.h.monitoring_investigate({ words: '全部見て', modules: [], days: 30, mode: 'predictive' })) as { record: string };
        t.tick(31 * 86_400_000);
        const again = (await t.h.monitoring_investigate({ words: '続けて見て', modules: [], days: 30, mode: 'predictive', record: first.record })) as { record: string; continued: boolean };
        expect(again).toMatchObject({ record: first.record, continued: true });
        expect(t.entries().filter((e) => e.body.kind === 'mandate' && e.sessionId === first.record)).toHaveLength(2);
    });

    it('refuses to carry on a record that is not on the device', async () => {
        const t = tab();
        await expect(t.h.monitoring_investigate({ words: 'x', modules: [], days: 1, record: 'nope-0000' })).rejects.toThrow(/no record/);
    });

    it('starts PROBE for the record named, and says so when it is not there', async () => {
        const probe = vi.fn(async (record: string | undefined) => ({ started: true, record }));
        const t = tab({ probe });
        const inv = (await t.h.monitoring_investigate({ words: 'x', modules: [], days: 1 })) as { record: string };
        await t.h.monitoring_probe({ record: inv.record });
        expect(probe).toHaveBeenCalledWith(inv.record);
        await expect(t.h.monitoring_probe({ record: 'nope-0000' })).rejects.toThrow(/no record/);
    });

    it('compares the last run with the one before, and a run with another record’s baseline', async () => {
        const runs: Record<string, StoredRun[]> = {};
        const t = tab({ runs: async (r) => runs[r] ?? [] });
        const a = (await t.h.monitoring_investigate({ words: 'a', modules: [], days: 1, mode: 'predictive' })) as { record: string };
        const b = (await t.h.monitoring_investigate({ words: 'b', modules: [], days: 1, mode: 'symptom' })) as { record: string };
        runs[a.record] = [run(1, 88), run(2, 91)];
        runs[b.record] = [run(1, 95)];
        const c = (await t.h.monitoring_compare({ record: a.record })) as { a: { n: number }; b: { n: number }; channels: Array<{ delta: number }> };
        expect([c.a.n, c.b.n, c.channels[0].delta]).toEqual([1, 2, 3]);
        const d = (await t.h.monitoring_compare({ record: b.record, baseline: { record: a.record } })) as { channels: Array<{ delta: number }> };
        expect(d.channels[0].delta).toBe(4);
        await expect(t.h.monitoring_compare({ record: b.record })).rejects.toThrow(/first of record .* follows no session; name a baseline/);
        const tr = (await t.h.monitoring_compare({ record: a.record, trend: true, channels: ['3:tmot'] })) as { trend: Array<{ points: unknown[] }> };
        expect(tr.trend[0].points).toHaveLength(2);
    });
});


/** A run as the store keeps it, for the session and version given. */
const kept = (sessionId: string, n: number, planV: number, values: Array<Record<string, number>>, judges: StoredRun['judges'] = []): StoredRun => ({
    id: `${sessionId}-run-${n}`,
    sessionId,
    n,
    planId: 'p',
    planV,
    startedAt: T0 + n * 1000,
    endedAt: T0 + n * 1000 + values.length * 250,
    end: 'stopped',
    samples: values.map((v, i) => ({ t: i / 4, values: v })),
    exchanges: [],
    captures: [],
    steps: [],
    judges,
});

const SAMPLE = (channels: string[]) => [{ n: 1, do: 'sample', kind: 'sample', channels }];

describe('PROBE sessions: NEW SESSION, the owner’s words, NEXT', () => {
    it('opens an empty session, which the owner’s words then start', async () => {
        const { h, open } = tab();
        await expect(h.monitoring_session({ action: 'new' })).rejects.toThrow(/confirmed/);
        const started = (await h.monitoring_session({ action: 'new', confirmed: true })) as { record: string };
        expect(open()).toBe(started.record);
        // A plan has nowhere to go yet: the session is empty.
        await expect(h.monitoring_plan({ mandate: 'x'.repeat(8), purpose: 'p', steps: STEPS })).rejects.toThrow(/new and empty/);
        const m = (await h.monitoring_investigate({ words: 'アイドルが揺れる', modules: [], days: 7, mode: 'symptom' })) as { record: string };
        expect(m.record).toBe(started.record);
    });

    it('carries a session that has taken data into the next, linked, with its form', async () => {
        const runs = new Map<string, StoredRun[]>();
        const { h, entries, open } = tab({ runs: async (r) => runs.get(r) ?? [] });
        const m = (await h.monitoring_investigate({ words: '毎週の点検', modules: ['mss54'], days: 7, mode: 'predictive' })) as { record: string; mandate: string };
        await h.monitoring_plan({ mandate: m.mandate, purpose: '定点', steps: SAMPLE(['3:n', '3:tmot']) });
        await expect(h.monitoring_session({ action: 'next', confirmed: true })).rejects.toThrow(/no data|taken no data/);
        runs.set(m.record, [kept(m.record, 1, 1, [{ '3:n': 800, '3:tmot': 90 }])]);
        const next = (await h.monitoring_session({ action: 'next', confirmed: true })) as { record: string; follows: string; plan: { v: number } };
        expect(next.follows).toBe(m.record);
        expect(next.plan.v).toBe(1);
        expect(open()).toBe(next.record);
        const mandate = entries().find((e) => e.sessionId === next.record && e.body.kind === 'mandate');
        expect(mandate?.by).toBe('driver');
        expect(mandate?.body).toMatchObject({ words: '毎週の点検', modules: ['mss54'], mode: 'predictive', follows: m.record });

        // The new session's first run is compared with the last run of the one it follows; an
        // item added in between is said, not set beside nothing.
        const mandate2 = mandate!.id;
        await h.monitoring_plan({ mandate: mandate2, on: 1, purpose: '定点 + 油温', steps: SAMPLE(['3:n', '3:tmot', '3:toel']) });
        runs.set(next.record, [kept(next.record, 1, 2, [{ '3:n': 810, '3:tmot': 92, '3:toel': 95 }])]);
        const c = (await h.monitoring_compare({})) as { a: { record: string }; b: { record: string }; items: { added: Array<{ label: string }>; removed: unknown[] } };
        expect(c.a.record).toBe(m.record);
        expect(c.b.record).toBe(next.record);
        expect(c.items.added.map((i) => i.label)).toEqual(['3:toel']);
        expect(c.items.removed).toEqual([]);
    });

    it('says a new version counts from the next run once the session has data', async () => {
        const runs = new Map<string, StoredRun[]>();
        const { h } = tab({ runs: async (r) => runs.get(r) ?? [] });
        const m = (await h.monitoring_investigate({ words: 'w', modules: [], days: 7 })) as { record: string; mandate: string };
        await h.monitoring_plan({ mandate: m.mandate, purpose: 'p', steps: SAMPLE(['3:n']) });
        runs.set(m.record, [kept(m.record, 1, 1, [{ '3:n': 1 }])]);
        const v2 = (await h.monitoring_plan({ mandate: m.mandate, on: 1, purpose: 'p2', steps: SAMPLE(['3:n', '19:v']) })) as { v: number; form?: string };
        expect(v2.v).toBe(2);
        expect(v2.form).toMatch(/run 2/);
    });

    it('writes a plan on the version read, and refuses one written on an older one (T15)', async () => {
        const pulls: number[] = [];
        const { h, f } = tab({ pullShared: async () => void pulls.push(1) });
        const m = (await h.monitoring_investigate({ words: 'w', modules: [], days: 7 })) as { record: string; mandate: string };
        await h.monitoring_plan({ mandate: m.mandate, on: 0, purpose: 'p1', steps: SAMPLE(['3:n']) });
        // With a plan there, the assistant says which version it read.
        await expect(h.monitoring_plan({ mandate: m.mandate, purpose: 'p2', steps: SAMPLE(['3:n']) })).rejects.toThrow(/plan is v1 .*on: 1/);
        const cw = (await h.monitoring_cowork({ record: m.record })) as { nextPlan: { on: number; v: number } };
        expect(cw.nextPlan).toEqual({ on: 1, v: 2 });
        await h.monitoring_plan({ mandate: m.mandate, on: 1, purpose: 'p2', steps: SAMPLE(['3:n']) });
        // Another writer got v2 in first: a plan written on v1 is refused, with what the plan is now.
        await expect(h.monitoring_plan({ mandate: m.mandate, on: 1, purpose: 'p2 again', steps: SAMPLE(['3:n']) })).rejects.toThrow(/^stale plan: the plan is now v2 .* v 3$/);
        await expect(h.monitoring_plan({ mandate: m.mandate, on: 7, purpose: 'x', steps: SAMPLE(['3:n']) })).rejects.toThrow(/no plan v7/);
        // Each write first brought the record level with the account.
        expect(pulls.length).toBe(5);
        expect((await f.entries()).filter((e) => e.body.kind === 'plan').map((e) => (e.body as { v: number }).v)).toEqual([1, 2]);
    });
});

describe('monitoring_status: what PROBE\'s picture shows (T16, #16)', () => {
    it('returns the board\'s own graph and cards with their numbers, beside the placed parts', async () => {
        const shown = { record: 'rec-00000001', kind: 'auto' as const, run: 1, graph: { channel: '3:n', value: 900, mean: 850, min: 800, max: 900, n: 2 }, cards: [] };
        const { h } = tab({ picture: () => shown });
        const st = (await h.monitoring_status({})) as { shown?: unknown; board: unknown[] };
        expect(st.shown).toEqual(shown);
        expect(st.board).toEqual([]);
        const none = (await tab({ picture: () => null }).h.monitoring_status({})) as { shown?: unknown };
        expect(none.shown).toBeUndefined();
    });
});

describe('monitoring_display pane', () => {
    it('switches LIST and VISU without a tab, or with one', async () => {
        const { f, h } = tab();
        expect(await h.monitoring_display({ pane: 'visu' })).toEqual({ pane: 'visu' });
        expect(f.pane).toHaveBeenLastCalledWith('visu');
        expect(await h.monitoring_display({ show: 'datalog', pane: 'list' })).toEqual({ shown: 'datalog', pane: 'list' });
        expect(f.display).toHaveBeenLastCalledWith('datalog');
        expect(f.pane).toHaveBeenLastCalledWith('list');
    });
    it('refuses an unknown pane and an empty call', async () => {
        const { h } = tab();
        await expect(h.monitoring_display({ pane: 'graph' })).rejects.toThrow(/list or visu/);
        await expect(h.monitoring_display({})).rejects.toThrow(/pane/);
    });
});

describe('the PROBE board', () => {
    it('places parts, puts the board on the screen, and reads it back in monitoring_status', async () => {
        const { f, h } = tab();
        const m = (await h.monitoring_investigate({ words: 'w', modules: [], days: 7 })) as { record: string };
        const r = (await h.monitoring_show({ parts: [{ kind: 'message', text: '油温が先週より 5℃ 高いです。' }, { kind: 'compare' }] })) as { placed: string[]; screen: string };
        expect(r.placed).toEqual(['p1', 'p2']);
        expect(f.display).toHaveBeenLastCalledWith('probe');
        const s = (await h.monitoring_status({})) as { mode: string; session: string; board: Array<{ id: string; kind: string }> };
        expect(s).toMatchObject({ mode: 'probe', session: m.record });
        expect(s.board.map((p) => p.kind)).toEqual(['message', 'compare']);
    });

    it('refuses a number written into a part the tab draws itself, and a part it does not have', async () => {
        const { h } = tab();
        await h.monitoring_investigate({ words: 'w', modules: [], days: 7 });
        await expect(h.monitoring_show({ parts: [{ kind: 'values', text: 'rpm 800' }] })).rejects.toThrow(/only a message part/);
        await expect(h.monitoring_show({ parts: [{ kind: 'gauge' }] })).rejects.toThrow(/part.kind/);
    });

    it('changes which numbers a placed graph shows large, and reads them back (owner, 2026-11-13)', async () => {
        const { h } = tab();
        await h.monitoring_investigate({ words: 'w', modules: [], days: 7 });
        await h.monitoring_show({ parts: [{ kind: 'graph', channels: ['35:evan1_ist', '35:evan1_soll'] }] });
        type Line = { board: Array<{ id: string; show?: string[] }> };
        expect(((await h.monitoring_status({})) as Line).board[0].show).toEqual(['value', 'target']);
        const r = (await h.monitoring_show({ set: [{ id: 'p1', show: ['value', 'delta', 'max', 'min'] }] })) as { placed: string[] } & Line;
        expect(r.placed).toEqual([]);
        expect(r.board).toEqual([expect.objectContaining({ id: 'p1', show: ['value', 'delta', 'max', 'min'] })]);
        await expect(h.monitoring_show({ set: [{ id: 'p1', show: ['peak'] }] })).rejects.toThrow(/part.show/);
    });
});

describe('monitoring_actuate and monitoring_stop_outputs', () => {
    it('hands the owner\'s words, the module and the job to the facade, pulse unless start is asked', async () => {
        const { f, h } = tab();
        await h.monitoring_actuate({ module: 'radio', job: 'STEUERN_SEEK_UP', owner_said: 'いいよ' });
        expect(f.actuate).toHaveBeenCalledWith({ module: 'radio', job: 'STEUERN_SEEK_UP', phase: 'pulse', ownerSaid: 'いいよ' });
        await h.monitoring_actuate({ module: 'radio', job: 'STEUERN_FADER_LV', phase: 'start' });
        expect(f.actuate).toHaveBeenLastCalledWith({ module: 'radio', job: 'STEUERN_FADER_LV', phase: 'start', ownerSaid: '' });
    });

    it('stops without asking anything', async () => {
        const { f, h } = tab();
        expect(await h.monitoring_stop_outputs({})).toEqual({ stopped: [] });
        expect(f.stopOutputs).toHaveBeenCalled();
    });
});

describe('monitoring_variant (owner, 2026-11-26: docs/NO-STOP.md §4 D2)', () => {
    it('hands the module and the owner\'s words to the facade, and nothing else', async () => {
        const { f, h } = tab();
        expect(await h.monitoring_variant({ module: 'dsc_e46', owner_said: '後期の DSC だよ' })).toEqual({ recorded: true });
        expect(f.variant).toHaveBeenCalledWith({ module: 'dsc_e46', ownerSaid: '後期の DSC だよ' });
        await h.monitoring_variant({ module: 'ascmk20' });
        expect(f.variant).toHaveBeenLastCalledWith({ module: 'ascmk20', ownerSaid: '' });
    });
});

