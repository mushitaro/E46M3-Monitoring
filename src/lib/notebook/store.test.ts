import { describe, expect, it } from 'vitest';
import { currentPlan, type NotebookEntry } from '@tsunagi/monitoring-engine';
import { pullProblem } from './store';

/**
 * A drive (2026-12-17): the device's copy of a record stopped at plan v4 under a mandate long ended,
 * while the account held the desk's v5 and v6 under the account's copy of the mandates. The device
 * refused v5 and v6 on its own rules, so it never came level, and each plan the tab wrote on its v4
 * was refused by the account as stale and taken off again.
 */
const D = 86_400_000;
const T0 = 1_795_823_000_000;
const R = 'rec-ceff0001';
const e = (id: string, at: number, by: NotebookEntry['by'], body: NotebookEntry['body']): NotebookEntry => ({ id, sessionId: R, at, by, body });
const steps = [{ n: 1, do: 'SMG II の故障メモリを読む', kind: 'faults', module: 'smg2', when: 'any' }] as never;
const plan = (id: string, at: number, by: NotebookEntry['by'], v: number, re: string | undefined, mandate: string) =>
    e(id, at, by, { kind: 'plan', v, re, mandate, purpose: 'SMG II の健康診断', steps });

// The mandate the plans act under, as the account holds it and as the device holds it: the device's
// copy says it was given before the plans (another clock), so on the device the desk's plan is outside it.
const mandateThere = e('m-0000001', T0, 'driver', { kind: 'mandate', words: '健康診断', modules: ['smg2'], until: T0 + D });
const mandateHere = { ...mandateThere, at: T0 + 2 * D, body: { ...mandateThere.body, until: T0 + 3 * D } } as NotebookEntry;
const v4 = plan('p-0000004', T0 + 1000, 'chat', 4, undefined, 'm-0000001');
const v5 = plan('desk-p-0000005', T0 + 2000, 'desk', 5, 'p-0000004', 'm-0000001');

describe('an entry brought down from the account', () => {
    it('is taken though the device’s own copy of the record would refuse it', () => {
        const device = [mandateHere, v4];
        expect(pullProblem(v5, device, false)).toMatch(/not standing/);
        expect(pullProblem(v5, device, true)).toBeNull();
        expect(currentPlan([...device, v5]).plan?.body).toMatchObject({ v: 5 });
    });

    it('is still held to its shape', () => {
        const bad = { ...v5, body: { ...v5.body, v: -1 } } as NotebookEntry;
        expect(pullProblem(bad, [mandateHere, v4], true)).not.toBeNull();
    });

    it('leaves what the device writes itself under the record’s rules', () => {
        const old = plan('p-0000009', T0 + 3000, 'chat', 4, undefined, 'm-0000001');
        expect(pullProblem(old, [mandateThere, v4, v5], false)).toMatch(/stale plan/);
    });
});
