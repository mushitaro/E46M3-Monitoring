import { describe, expect, it, vi } from 'vitest';
import type { LucideIcon } from 'lucide-react';
import { TAB_ORDER, type Tab } from './tabs';
import { viewHubFor, type ViewHubState } from './viewHub';

const icon = (n: string) => n as unknown as LucideIcon;
const ICONS = {
    read: icon('READ'),
    record: icon('RECORD'),
    stop: icon('STOP'),
    idle: icon('IDLE'),
    run: icon('RUN'),
    start: icon('START'),
    probe: icon('PROBE'),
    save: icon('SAVE'),
};

const T = {
    hub_read: 'READ',
    hub_record: 'RECORD',
    hub_stop: 'STOP',
    hub_connected: 'LINKED',
    op_run: 'RUN',
    op_start: 'START',
    samples: 'SAMPLES',
    plan_selectHint: 'pick a job',
    adaptations_noDecoder: 'no decoder ported',
    faults_notEstablished: 'no frame for this module',
    datalog_noDecoder: 'no live-block layout',
    probe: 'PROBE',
    probe_notRunnable: 'no plan may run',
    runBlock: (r: string) => `blocked: ${r}`,
    save_hub: 'Save',
};

const state = (over: Partial<ViewHubState> = {}): ViewHubState => ({
    tab: 'diagnosis',
    linkState: 'connected',
    t: T,
    icons: ICONS,
    readFaults: () => {},
    faultsAvailable: true,
    datalog: { decoded: true, sampleCount: 0, costNotice: '2 channels / 1 block', start: () => {}, stop: () => {} },
    adaptation: { decoded: true, read: () => {} },
    service: { selected: null, verdict: null, run: () => {} },
    ...over,
});

describe('a running log outranks the tab', () => {
    it('offers STOP from every tab, not just DATALOG', () => {
        // The one rule here that is not "whatever tab is up". A recording is
        // HAPPENING; its stop has to stay one press away from wherever the
        // operator wandered to.
        for (const tab of TAB_ORDER) {
            const cfg = viewHubFor(state({ tab, linkState: 'logging' }));
            expect(cfg?.label, tab).toBe('STOP');
            expect(cfg?.tone, tab).toBe('armed');
        }
    });

    it('wires STOP to the datalog stop, and says how much is captured', () => {
        const stop = vi.fn();
        const cfg = viewHubFor(
            state({ tab: 'service', linkState: 'logging', datalog: { ...state().datalog, sampleCount: 412, stop } }),
        );
        cfg?.onClick?.();
        expect(stop).toHaveBeenCalledOnce();
        expect(cfg?.notice).toBe('412 SAMPLES');
    });

    it('a PROBE run stops through its own stop and reports its own line', () => {
        const stop = vi.fn();
        const datalogStop = vi.fn();
        const cfg = viewHubFor(
            state({
                tab: 'diagnosis',
                linkState: 'logging',
                probe: { line: 'PROBE v2 · 1/3 · 40 samples', stop },
                datalog: { ...state().datalog, stop: datalogStop },
            }),
        );
        cfg?.onClick?.();
        expect(stop).toHaveBeenCalledOnce();
        expect(datalogStop).not.toHaveBeenCalled();
        expect(cfg?.label).toBe('STOP');
        expect(cfg?.notice).toBe('PROBE v2 · 1/3 · 40 samples');
    });

    it('keeps STOP while PROBE waits between runs to begin again after the line dropped', () => {
        const stop = vi.fn();
        const cfg = viewHubFor(state({ tab: 'probe', linkState: 'connected', probe: { line: 'PROBE v1 · line dropped · resuming (1/3)', stop } }));
        cfg?.onClick?.();
        expect(stop).toHaveBeenCalledOnce();
        expect(cfg?.label).toBe('STOP');
        expect(cfg?.notice).toBe('PROBE v1 · line dropped · resuming (1/3)');
    });

    it('is pressable — a stop that the busy tier could disable is not a stop', () => {
        const cfg = viewHubFor(state({ tab: 'datalog', linkState: 'logging' }));
        expect(cfg?.disabled).toBeFalsy();
        expect(cfg?.onClick).toBeTypeOf('function');
    });
});

describe('each tab supplies its own verb', () => {
    it('DIAGNOSIS reads', () => {
        const readFaults = vi.fn();
        const cfg = viewHubFor(state({ tab: 'diagnosis', readFaults }));
        cfg?.onClick?.();
        expect(cfg?.label).toBe('READ');
        expect(readFaults).toHaveBeenCalledOnce();
    });

    it('DIAGNOSIS with ALL MODULES reads every module, and counts the scan on the notice line', () => {
        const readFaults = vi.fn();
        const run = vi.fn();
        const cfg = viewHubFor(state({ tab: 'diagnosis', readFaults, faultsAvailable: false, scan: { run, line: 'Scanning 3 / 37' } }));
        cfg?.onClick?.();
        expect(cfg).toMatchObject({ label: 'READ', tone: 'ready', notice: 'Scanning 3 / 37' });
        expect(run).toHaveBeenCalledOnce();
        expect(readFaults).not.toHaveBeenCalled();
    });

    it('DATALOG records, and states the cost before you press it', () => {
        const cfg = viewHubFor(state({ tab: 'datalog' }));
        expect(cfg?.label).toBe('RECORD');
        expect(cfg?.notice).toBe('2 channels / 1 block');
    });

    it('ADAPTATION reads where a decoder was ported', () => {
        const read = vi.fn();
        const cfg = viewHubFor(state({ tab: 'adaptation', adaptation: { decoded: true, read } }));
        cfg?.onClick?.();
        expect(read).toHaveBeenCalledOnce();
        expect(cfg?.disabled).toBeFalsy();
    });

    // Design v20 (canvas G, owner-approved 2026-11-29) changed this: a module whose learnt values the app does
    // not read has its adjustments as the tab, and the ring runs the one chosen. It still says why it cannot,
    // rather than going quiet: until a row is chosen, it says to choose one.
    it('ADAPTATION without a reader runs the chosen adjustment, and says why it cannot before one is chosen', () => {
        const cfg = viewHubFor(state({ tab: 'adaptation', adaptation: { decoded: false, read: () => {} } }));
        expect(cfg?.label).toBe(T.op_run);
        expect(cfg?.disabled).toBe(true);
        expect(cfg?.onClick).toBeUndefined();
        expect(cfg?.notice).toBe(T.plan_selectHint);
        const run = vi.fn();
        const chosen = viewHubFor(state({ tab: 'adaptation', adaptation: { decoded: false, read: () => {}, run } }));
        expect(chosen).toMatchObject({ label: T.op_run, tone: 'ready' });
        chosen?.onClick?.();
        expect(run).toHaveBeenCalledOnce();
    });

    // Design v20 (canvas M7) changed this: the ring is RUN for the row chosen in the list.
    it('ACTUATOR with nothing on: RUN for the chosen row, and why not before one is chosen', () => {
        expect(viewHubFor(state({ tab: 'actuator' }))).toBeNull();
        const none = viewHubFor(state({ tab: 'actuator', actuator: { on: false, stop: () => {} } }));
        expect(none).toMatchObject({ label: T.op_run, disabled: true, notice: T.plan_selectHint });
        const run = vi.fn();
        const chosen = viewHubFor(state({ tab: 'actuator', actuator: { on: false, stop: () => {}, run } }));
        expect(chosen).toMatchObject({ label: T.op_run, tone: 'ready' });
        chosen?.onClick?.();
        expect(run).toHaveBeenCalledOnce();
    });

    it('ACTUATOR with a part on: the ring is its STOP, with what and how long (canvas N2)', () => {
        const stop = vi.fn();
        const cfg = viewHubFor(state({ tab: 'actuator', actuator: { on: true, stop, line: 'pump · 7 s' } }));
        expect(cfg?.label).toBe(T.hub_stop);
        expect(cfg?.tone).toBe('armed');
        expect(cfg?.notice).toBe('pump · 7 s');
        cfg?.onClick?.();
        expect(stop).toHaveBeenCalledOnce();
    });
});

describe('SERVICE renders the gate, and never re-derives it', () => {
    const sel = { isProcedure: false, risk: 'low' } as const;

    it('has no verb with no object', () => {
        const cfg = viewHubFor(state({ tab: 'service' }));
        expect(cfg?.label).toBe('LINKED');
        expect(cfg?.disabled).toBe(true);
        expect(cfg?.notice).toBe('pick a job');
    });

    it('is disabled with the gate’s own reason when the gate refuses', () => {
        const cfg = viewHubFor(
            state({
                tab: 'service',
                service: { selected: sel, verdict: { allowed: false, reason: 'run_block_notRead' }, run: () => {} },
            }),
        );
        expect(cfg?.disabled).toBe(true);
        expect(cfg?.onClick).toBeUndefined();
        expect(cfg?.notice).toBe('blocked: run_block_notRead');
    });

    it('refuses when there is no verdict at all — absent is not permission', () => {
        const cfg = viewHubFor(state({ tab: 'service', service: { selected: sel, verdict: null, run: () => {} } }));
        expect(cfg?.disabled).toBe(true);
        expect(cfg?.onClick).toBeUndefined();
    });

    it('goes red only when an allowed control is armed to do something irreversible', () => {
        const allowed = { allowed: true, telegram: { hex: '12 04 00 16', confidence: 'single' } } as never;
        const high = viewHubFor(
            state({
                tab: 'service',
                service: { selected: { isProcedure: false, risk: 'high' }, verdict: allowed, run: () => {} },
            }),
        );
        expect(high?.tone).toBe('armed-danger');

        // Same risk, refused: an armed-looking ring on a button that cannot
        // fire is theatre.
        const blocked = viewHubFor(
            state({
                tab: 'service',
                service: {
                    selected: { isProcedure: false, risk: 'high' },
                    verdict: { allowed: false, reason: 'run_block_notRead' },
                    run: () => {},
                },
            }),
        );
        expect(blocked?.tone).toBe('idle');
    });

    it('a program STARTS and everything else RUNS', () => {
        const allowed = { allowed: true, telegram: { hex: '32 04 00 36', confidence: 'single' } } as never;
        const proc = viewHubFor(
            state({
                tab: 'service',
                service: { selected: { isProcedure: true, risk: 'medium' }, verdict: allowed, run: () => {} },
            }),
        );
        expect(proc?.label).toBe('START');
        expect(proc?.Icon).toBe(ICONS.start);
    });
});

describe('the switch is exhaustive', () => {
    it('answers for every declared tab', () => {
        // Not a formality: a tab whose hub branch is missing renders a ring with
        // no verb, which reads as "connected, nothing to do" on a tab that has
        // plenty to do.
        const seen = new Set<Tab>();
        for (const tab of TAB_ORDER) {
            expect(() => viewHubFor(state({ tab }))).not.toThrow();
            seen.add(tab);
        }
        expect(seen.size).toBe(TAB_ORDER.length);
    });
});

describe('a module is offered only what its own SGBD lets the app send it', () => {
    it('does not offer READ on a module with no IDENT or fault-read frame, and says why', () => {
        const readFaults = vi.fn();
        const cfg = viewHubFor(state({ tab: 'diagnosis', faultsAvailable: false, readFaults }));
        expect(cfg).toMatchObject({ disabled: true, tone: 'idle', notice: 'no frame for this module' });
        cfg?.onClick?.();
        expect(readFaults).not.toHaveBeenCalled();
    });

    it('does not offer RECORD on a module whose live blocks it cannot decode', () => {
        const start = vi.fn();
        const cfg = viewHubFor(state({ tab: 'datalog', datalog: { ...state().datalog, decoded: false, start } }));
        // Design v20 (canvas J1): the ring is READ for the module's chosen 「値を見る」 row, and says nothing of the
        // MSS54's blocks; before a row is chosen it says to choose one. It never offers RECORD.
        expect(cfg).toMatchObject({ label: T.hub_read, disabled: true, notice: T.plan_selectHint });
        cfg?.onClick?.();
        expect(start).not.toHaveBeenCalled();
    });
});

describe('PROBE', () => {
    it('runs the session on the screen from the board, and says why not when it may not', () => {
        const run = vi.fn();
        const ok = viewHubFor(state({ tab: 'probe', probeRun: { runnable: true, run } }));
        expect(ok).toMatchObject({ label: 'PROBE', tone: 'ready' });
        ok?.onClick?.();
        expect(run).toHaveBeenCalled();
        const no = viewHubFor(state({ tab: 'probe', probeRun: { runnable: false, run } }));
        expect(no).toMatchObject({ disabled: true, notice: 'no plan may run' });
    });

    it('leaves STARTUP to its sub-actions', () => {
        expect(viewHubFor(state({ tab: 'startup' }))).toBeNull();
    });
});
