import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
// A plain function of the screen's state (it calls no React hook), so it is called directly here.
import { useMonitoringFacade as monitoringFacade } from './useMonitoringFacade';

/**
 * Moving to TUNER is not held up by an episode nobody saved (owner, 2026-12-31): it is on the device
 * and MEMORY has it afterwards. Only what the device could not keep is asked about.
 */
const assign = vi.fn();
const disconnect = vi.fn(async () => {});

function facade(over: { state?: string; unsaved?: boolean; lost?: boolean } = {}) {
    const input = {
        link: { mode: 'practice', state: over.state ?? 'disconnected', disconnect },
        ecuId: 'mss54',
        sessions: { unsaved: over.unsaved ?? false, lostOnLeaving: async () => over.lost ?? false },
        probe: { progress: null, available: null },
        probeSessions: {},
        datalog: {},
    };
    return monitoringFacade(input as unknown as Parameters<typeof monitoringFacade>[0]);
}

beforeEach(() => {
    vi.useFakeTimers();
    vi.stubGlobal('window', { location: { assign } });
    assign.mockClear();
    disconnect.mockClear();
});
afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
});

describe('monitoring_open_tuner', () => {
    it('goes at once with an episode not saved, and says where it is', async () => {
        const r = (await facade({ unsaved: true }).openTuner(false)) as { opened: boolean; kept?: string };
        expect(r.opened).toBe(true);
        expect(r.kept).toMatch(/MEMORY/);
        await vi.runAllTimersAsync();
        expect(disconnect).toHaveBeenCalledOnce();
        expect(assign).toHaveBeenCalledOnce();
    });

    it('asks when the device has not kept it, and goes on the owner’s yes', async () => {
        const f = facade({ unsaved: true, lost: true });
        await expect(f.openTuner(false)).resolves.toMatchObject({ opened: false, unsaved: true });
        await vi.runAllTimersAsync();
        expect(assign).not.toHaveBeenCalled();
        await expect(f.openTuner(true)).resolves.toMatchObject({ opened: true });
    });

    it('still waits for a recording to be stopped first', async () => {
        await expect(facade({ state: 'logging' }).openTuner(true)).resolves.toMatchObject({ opened: false });
    });
});
