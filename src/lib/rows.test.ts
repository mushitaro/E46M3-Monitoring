import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    EMPTY_LEDGER,
    noProtocol,
    RUN_BLOCK_STOP,
    withAgreedFrames,
    type CatalogJob,
    type EcuProfile,
    type JobFramesOracle,
    type SgbdResultsTable,
    type TelegramTable,
} from '@tsunagi/monitoring-engine';
import { useMonitoringFacade as monitoringFacade } from '../hooks/useMonitoringFacade';
import { matchesFilter, rowsOf, rowsOn, tabCounts, verdictFor, type ModuleRows } from './rows';
import { JOB_TABS } from './surface';

/**
 * PR 4 (2026-11-29): the screen's rows and the assistant's are one object (T7), and the screen's filter
 * and the assistant's are one function (T8). The end-to-end test lays the drawn screen beside
 * monitoring_status (scenarios/e2e/sc-rows-*.mjs); this holds the pieces it rests on.
 */
const DATA = path.resolve(import.meta.dirname, '..', '..', 'public', 'ecu-data');
const read = <T,>(f: string) => JSON.parse(readFileSync(path.join(DATA, f), 'utf-8')) as T;
const oracle = read<JobFramesOracle>('job-frames.oracle.json');
const load = (id: string) => {
    const profile = read<EcuProfile>(`${id}.jobs.json`);
    const results = existsSync(path.join(DATA, `${id}.results.json`)) ? read<SgbdResultsTable>(`${id}.results.json`) : null;
    const telegrams = withAgreedFrames(read<TelegramTable>(`${id}.telegrams.json`), oracle, results, profile.jobs);
    return { profile, telegrams };
};

describe('rowsOf: every row says what its press will ask the gate (T7)', () => {
    for (const id of ['mss54', 'smg2', 'dsc_mk60', 'ihka46']) {
        it(`${id}: the row's word is the gate's own answer`, () => {
            const { profile, telegrams } = load(id);
            for (const mode of ['vehicle', 'practice'] as const) {
                for (const motion of ['parked', 'moving'] as const) {
                    const all = rowsOf({ profile, telegrams, ledger: EMPTY_LEDGER, motion, mode });
                    for (const r of all.rows) {
                        const job = profile.jobs.find((j) => j.id === r.job) as CatalogJob;
                        const v = verdictFor(r.tab, job, { telegrams, ledger: EMPTY_LEDGER, motion, mode, moduleId: id, group: profile.group });
                        if (v.allowed) expect(r.when, `${id}.${r.job} ${mode} ${motion}`).toBe(v.actuation || v.requires === 'parked' ? 'parked' : 'moving');
                        else if (v.reason === 'run_block_needsArgs') expect(r.when).toBe('choose');
                        else expect([r.when, r.reason, r.stop]).toEqual(['refused', v.reason, RUN_BLOCK_STOP[v.reason]]);
                    }
                    // Nothing that moves something goes while moving.
                    if (motion === 'moving' && mode === 'vehicle') expect(all.rows.filter((r) => r.part === 'output' && r.when === 'moving')).toEqual([]);
                    const counts = tabCounts(all);
                    expect(JOB_TABS.reduce((n, t) => n + counts[t].total, 0) + Object.values(all.hidden).reduce((a, b) => a + b, 0)).toBe(profile.jobs.length);
                }
            }
        }, 60_000);
    }

    it('reads go while moving on DATALOG and DIAGNOSIS (MSS54, a car measured moving)', () => {
        const { profile, telegrams } = load('mss54');
        const all = rowsOf({ profile, telegrams, ledger: EMPTY_LEDGER, motion: 'moving', mode: 'vehicle' });
        expect(rowsOn(all, 'datalog').filter((r) => r.when === 'moving').length).toBeGreaterThan(20);
        expect(rowsOn(all, 'diagnosis').find((r) => r.job === 'IDENT')?.when).toBe('moving');
    });
});

describe('the filter: one function for the screen and the assistant (T8)', () => {
    const { profile, telegrams } = load('smg2');
    const all = rowsOf({ profile, telegrams, ledger: EMPTY_LEDGER, motion: 'parked', mode: 'practice' });

    it('matches the name in either language and the SGBD name, every word, any width', () => {
        const row = { job: 'STEUERN_STELLGLIED', name: { ja: '油圧ポンプを入れる', en: 'Hydraulic pump on' } };
        expect(matchesFilter(row, '')).toBe(true);
        expect(matchesFilter(row, '油圧')).toBe(true);
        expect(matchesFilter(row, 'pump')).toBe(true);
        expect(matchesFilter(row, 'ｓｔｅｕｅｒｎ')).toBe(true);
        expect(matchesFilter(row, 'steuern stellglied')).toBe(true);
        expect(matchesFilter(row, 'steuern brake')).toBe(false);
    });

    it('monitoring_status rows are the screen’s rows, under the screen’s filter or the one asked', () => {
        let screenFilter = 'adapt';
        const rows = (tab: string, filter?: string, ask?: Record<string, unknown>) =>
            facade(all, tab, () => screenFilter, (f) => (screenFilter = f)).rows!({ ...(filter !== undefined ? { filter } : {}), ...ask }) as Record<string, unknown>;
        for (const tab of JOB_TABS) {
            const answer = rows(tab, undefined, { full: true });
            expect((answer.list as { job: string }[]).map((r) => r.job)).toEqual(rowsOn(all, tab, 'adapt').slice(0, 80).map((r) => r.job));
            expect(answer.count).toEqual(tabCounts(all, 'adapt')[tab]);
            expect(answer.onScreen).toBe(true);
            const other = rows(tab, 'lesen');
            expect((other.list as { job: string }[]).map((r) => r.job)).toEqual(rowsOn(all, tab, 'lesen').slice(0, 80).map((r) => r.job));
            expect(other.onScreen).toBe(false);
        }
        // The same rows twice: the second says they are unchanged rather than sending them again.
        const f = facade(all, 'service', () => screenFilter, (x) => (screenFilter = x));
        expect(f.rows!({})).toHaveProperty('list');
        expect(f.rows!({})).toMatchObject({ unchanged: true });
        f.filter!('');
        expect(screenFilter).toBe('');
    });
});

function facade(all: ModuleRows, tab: string, filter: () => string, setFilter: (f: string) => void) {
    const link = { mode: 'practice', state: 'connected', vehicleState: null, motion: 'parked', fitment: new Map(), scanProgress: null, scan: null, error: null, faults: null, rawFaults: null, ident: null };
    return monitoringFacade({
        link,
        ecuId: all.module,
        ecuIndex: null,
        catalog: null,
        target: noProtocol(all.module, 0x32),
        ledger: EMPTY_LEDGER,
        datalog: { current: () => [], isRunning: () => false, snapshot: () => ({ samples: [], segments: [] }) },
        sessions: {},
        probe: { progress: null, available: null },
        probeSessions: {},
        mode: 'manual',
        tab,
        updateWaiting: false,
        defaultDevice: { headUnit: 'ナビ', phone: '電話', desktop: 'PC', tablet: 'タブレット' },
        jobRows: { all, filter: filter(), setFilter, lang: 'ja' },
    } as unknown as Parameters<typeof monitoringFacade>[0]);
}
