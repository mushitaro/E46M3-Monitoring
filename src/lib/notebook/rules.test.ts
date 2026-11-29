import { describe, expect, it } from 'vitest';
import { addProblem, currentPlan, entryProblem, liveMandate, mergeEntries, notebookLine, openAsks, runnablePlan, STALE_PLAN, statusOf, type NotebookEntry } from './rules';
import { ramSegment, stepsProblem, type ProbeStep } from '@tsunagi/monitoring-engine';

const T0 = 1_800_000_000_000;
let seq = 0;
const entry = (by: NotebookEntry['by'], body: NotebookEntry['body'], at = T0 + seq): NotebookEntry => ({
    id: `entry-${String(++seq).padStart(4, '0')}`,
    sessionId: 'session-0001',
    at,
    by,
    body,
});

const STEPS: ProbeStep[] = [
    { n: 1, do: 'Read DSC fault memory while parked', kind: 'faults', module: 'dsc_e46', when: 'parked' },
    { n: 2, do: 'Keep speed and throttle', kind: 'sample', channels: ['19:v', '3:wdk1'] },
    { n: 3, do: 'Mark slow corners', kind: 'capture', condition: [{ channel: '19:v', op: '<=', value: 40 }], preS: 5, postS: 5 },
];
const mandate = (modules: string[] = ['dsc_e46', 'mss54'], by: NotebookEntry['by'] = 'driver', until = T0 + 86_400_000) =>
    entry(by, { kind: 'mandate', words: '低速カーブで DSC が早く効く気がする。原因と対策を考えて', modules, until });
const plan = (by: NotebookEntry['by'], m?: string, steps = STEPS) => entry(by, { kind: 'plan', v: 1, mandate: m, purpose: 'DSC early in slow corners', steps });

describe('a mandate is the owner’s, and the desk acts inside it', () => {
    it('can be given only by the driver or the owner', () => {
        expect(entryProblem(mandate([], 'desk'))).toMatch(/owner's own words/);
        expect(entryProblem(mandate([], 'chat'))).toMatch(/owner's own words/);
        expect(entryProblem(mandate([], 'driver'))).toBeNull();
    });

    it('lasts at most 30 days', () => {
        expect(entryProblem(mandate([], 'owner', T0 + 31 * 86_400_000))).toMatch(/within 30 days/);
    });

    it('is required for a plan by the assistant or the desk, and must still stand', () => {
        const m = mandate();
        expect(addProblem(plan('desk'), [m])).toMatch(/acts under a mandate/);
        expect(addProblem(plan('desk', m.id), [m])).toBeNull();
        const withdrawn = entry('owner', { kind: 'status', re: m.id, to: 'withdrawn' });
        expect(addProblem(plan('desk', m.id), [m, withdrawn])).toMatch(/not standing/);
        const late = { ...plan('desk', m.id), at: T0 + 2 * 86_400_000 };
        expect(addProblem(late, [m])).toMatch(/not standing/);
    });

    it('limits a plan to the modules it names, and says to ask for the rest', () => {
        const m = mandate(['dsc_e46']);
        // The sample and capture steps are the DME's, which this mandate does not name.
        expect(addProblem(plan('chat', m.id), [m])).toMatch(/mss54 is outside it/);
        const anyModule = mandate([]);
        expect(addProblem(plan('chat', anyModule.id), [anyModule])).toBeNull();
    });

    it('is not needed when the driver or the owner writes the plan themselves', () => {
        expect(addProblem(plan('owner'), [])).toBeNull();
    });

    it('stands only between when it was given and its end', () => {
        const m = mandate();
        expect(liveMandate([m], m.id, m.at - 1)).toBeNull();
        expect(liveMandate([m], m.id, m.at + 1)?.id).toBe(m.id);
    });
});

describe('TUNER’s rules, kept', () => {
    it('lets only the driver or the owner write a note', () => {
        expect(entryProblem(entry('desk', { kind: 'note', run: null, t: null, text: 'x', via: 'voice' }))).toMatch(/ask instead/);
        expect(entryProblem(entry('driver', { kind: 'note', run: 1, t: 12, text: '今ランプ点いた', via: 'voice' }))).toBeNull();
    });

    it('refuses a fact without evidence', () => {
        expect(entryProblem(entry('desk', { kind: 'fact', text: 'x' } as never))).toMatch(/evidence is required/);
    });

    it('keeps a disagreement beside what it disagrees with', () => {
        const a = entry('desk', { kind: 'read', text: 'LWS offset', sure: 'mid' });
        const b = entry('chat', { kind: 'read', text: 'tyre size', sure: 'low', re: a.id });
        expect(statusOf([a, b], a.id)).toBe('disputed');
    });

    it('merges two copies of the same record without duplicates, in time order', () => {
        const a = entry('driver', { kind: 'note', run: null, t: null, text: 'a', via: 'screen' }, T0 + 5);
        const b = entry('desk', { kind: 'ask', to: 'driver', text: 'b?' }, T0 + 1);
        expect(mergeEntries([a], [b, a]).map((e) => e.id)).toEqual([b.id, a.id]);
        expect(openAsks([a, b])).toHaveLength(1);
    });
});

describe('plan steps are reads, and say so in a form the tab can check', () => {
    it('accepts the plan shape and refuses unknown kinds and malformed channels', () => {
        expect(stepsProblem(STEPS)).toBeNull();
        expect(stepsProblem([{ n: 1, do: 'x', kind: 'actuate', module: 'dsc_e46' }])).toMatch(/kind must be/);
        expect(stepsProblem([{ n: 1, do: 'x', kind: 'sample', channels: ['v'] }])).toMatch(/selection:symbol/);
    });

    it('takes a whole live block and the learned values, and nothing else under those names', () => {
        expect(stepsProblem([{ n: 1, do: 'all of block 3', kind: 'sample', channels: ['3:*'] }])).toBeNull();
        expect(stepsProblem([{ n: 1, do: 'learned values', kind: 'adapt', when: 'parked' }])).toBeNull();
        expect(stepsProblem([{ n: 1, do: 'x', kind: 'adapt' }])).toMatch(/when must be/);
        expect(stepsProblem([{ n: 1, do: 'x', kind: 'sample', channels: ['*:*'] }])).toMatch(/selection:symbol/);
    });

    it('reads RAM only inside the DME master windows, as TUNER measured them', () => {
        expect(ramSegment('FFD1A2', 2)).toBe(0x04);
        expect(ramSegment('FF8010', 1)).toBe(0x01);
        expect(ramSegment('FF9000', 1)).toBeNull(); // the low window ends at FF8FFF
        expect(ramSegment('FFEFFF', 2)).toBeNull(); // straddles the high window's end
        expect(stepsProblem([{ n: 1, do: 'x', kind: 'ram', address: '7F0000', bytes: 2, every: 1 }])).toMatch(/master RAM windows/);
    });
});

describe('the plan the tab runs', () => {
    const at = (e: NotebookEntry, t: number, sessionId = e.sessionId): NotebookEntry => ({ ...e, at: t, sessionId });

    it('is the current plan of a record whose mandate stands', () => {
        const m = mandate();
        const p = plan('desk', m.id);
        const r = runnablePlan([m, p], T0 + 1000);
        expect(r.ok && r.entry.id).toBe(p.id);
    });

    it('stops when the mandate ends or is withdrawn', () => {
        const m = mandate();
        const p = plan('desk', m.id);
        expect(runnablePlan([m, p], T0 + 2 * 86_400_000)).toEqual({ ok: false, reason: 'mandate-ended' });
        const w = entry('owner', { kind: 'status', re: m.id, to: 'withdrawn' });
        expect(runnablePlan([m, p, w], T0 + 1000)).toEqual({ ok: false, reason: 'mandate-ended' });
    });

    it('needs no mandate for a plan the driver or the owner wrote', () => {
        const p = plan('owner');
        const r = runnablePlan([p], T0 + 1000);
        expect(r.ok && r.entry.id).toBe(p.id);
    });

    it('runs a record that forked before plans were one line: the plan written last', () => {
        const p1 = plan('owner');
        const p2 = plan('owner');
        const r = runnablePlan([p1, p2], T0 + 1000);
        expect(r.ok && r.entry.id).toBe(p2.id);
    });

    it('takes the record whose plan was written last', () => {
        const a = at(plan('owner'), T0 + 10, 'record-aaaa');
        const b = at(plan('owner'), T0 + 20, 'record-bbbb');
        const r = runnablePlan([b, a], T0 + 1000);
        expect(r.ok && r.sessionId).toBe('record-bbbb');
    });

    it('takes the record the assistant names, when it names one', () => {
        const a = at(plan('owner'), T0 + 10, 'record-aaaa');
        const b = at(plan('owner'), T0 + 20, 'record-bbbb');
        const r = runnablePlan([b, a], T0 + 1000, 'record-aaaa');
        expect(r.ok && r.sessionId).toBe('record-aaaa');
        expect(runnablePlan([b, a], T0 + 1000, 'record-cccc')).toEqual({ ok: false, reason: 'none' });
    });
});

describe('a mandate names what kind of investigation it is', () => {
    const m = (extra: object) => ({ ...mandate(), body: { ...mandate().body, ...extra } }) as NotebookEntry;

    it('takes reactive, predictive or symptom, and the fault codes a reactive one follows', () => {
        expect(entryProblem(m({ mode: 'reactive', focus: ['mss54:0x2A', 'dsc_e46:0x5D'] }))).toBeNull();
        expect(entryProblem(m({ mode: 'predictive' }))).toBeNull();
        expect(entryProblem(m({ mode: 'symptom' }))).toBeNull();
    });

    it('refuses a mode it does not know and a code without its module', () => {
        expect(entryProblem(m({ mode: 'tuning' }))).toMatch(/mandate.mode/);
        expect(entryProblem(m({ focus: ['0x2A'] }))).toMatch(/mandate.focus/);
    });
});


/** A plan written on `on` (an entry, or nothing for the first), as the version given. */
const planOn = (by: NotebookEntry['by'], v: number, on: NotebookEntry | null, m?: string, at?: number): NotebookEntry =>
    entry(by, { kind: 'plan', v, ...(on ? { re: on.id } : {}), mandate: m, purpose: `v${v}`, steps: STEPS }, at);

describe('a record’s plans are one line of versions (T15, #15)', () => {
    it('takes each plan as the next version of the current one', () => {
        const m = mandate();
        const v1 = planOn('chat', 1, null, m.id);
        expect(addProblem(v1, [m])).toBeNull();
        const v2 = planOn('desk', 2, v1, m.id);
        expect(addProblem(v2, [m, v1])).toBeNull();
        expect(currentPlan([m, v1, v2]).plan?.id).toBe(v2.id);
        expect(notebookLine([m, v1, v2])).toBe('PLAN v2');
    });

    it('refuses the later of two writers on the same version, saying what the plan is now', () => {
        const m = mandate();
        const v1 = planOn('owner', 1, null);
        const desk = planOn('desk', 2, v1, m.id);
        const device = planOn('chat', 2, v1, m.id);
        // The desk got there first; the device wrote on v1 too, and is told to read v2 and write on it.
        expect(addProblem(device, [m, v1, desk])).toBe(`${STALE_PLAN} the plan is now v2 (${desk.id}, by desk); read it again and write on it: re ${desk.id}, v 3`);
        expect(addProblem(planOn('chat', 3, desk, m.id), [m, v1, desk])).toBeNull();
        // The version is the current one's plus one, even when re is right.
        expect(addProblem(planOn('chat', 5, desk, m.id), [m, v1, desk])).toMatch(/^stale plan:.*v 3$/);
        // The owner on the screen keeps the line too.
        expect(addProblem(planOn('owner', 2, v1), [m, v1, desk])).toMatch(/^stale plan:/);
    });

    it('starts a record at any version above those in it, and takes the same entry again', () => {
        const v3 = planOn('owner', 3, null);
        expect(addProblem(v3, [])).toBeNull(); // NEXT carries a form on with its version
        expect(addProblem(v3, [v3])).toBeNull();
        expect(addProblem(planOn('owner', 1, { id: 'entry-none-0000' } as NotebookEntry), [])).toMatch(/not a plan of this record/);
    });

    it('reads a record that forked before as one line: the plan written last, the others folded in', () => {
        const p1 = planOn('owner', 1, null, undefined, T0 + 1);
        const a = planOn('desk', 2, p1, undefined, T0 + 2);
        const b = planOn('chat', 3, p1, undefined, T0 + 3);
        const c = currentPlan([p1, b, a]);
        expect(c.plan?.id).toBe(b.id);
        expect(c.folded.map((x) => x.id)).toEqual([a.id]);
        expect(notebookLine([p1, a, b])).toBe('PLAN v3');
        // The next plan writes on the one written last.
        expect(addProblem(planOn('owner', 4, b), [p1, a, b])).toBeNull();
        expect(addProblem(planOn('owner', 4, a), [p1, a, b])).toMatch(/^stale plan:/);
    });
});
