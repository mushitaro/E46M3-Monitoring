import { afterEach, describe, expect, it } from 'vitest';
import { Ds2Link, Ds2Status, minPayloadLength, simulatedPort, type SimulatedEcuOptions } from '@tsunagi/ds2-core';
import { serialTransport, type CableTransport } from '../link/cable.ts';
import { MSS54_ADAPTATION_BLOCKS, blockBySelection } from '@tsunagi/ds2-mss54';
import type { CatalogJob } from '../ecuCatalog.ts';
import { EMPTY_LEDGER, type Ledger } from '../ledger.ts';
import { moduleProtocol } from '../moduleProtocol.ts';
import type { TelegramTable } from '../telegrams.ts';
import { runProbe, type ProbeDeps, type ProbePlan } from './executor.ts';
import type { ProbeStep } from './plan.ts';

/**
 * The executor against a K-line of simulated modules, with the car's speed in the test's hand.
 *
 * The DME answers block 3 and block 19 with the speed set here, and a RAM read; DSC answers its
 * own fault read. What is asserted is what went out on the wire and what was recorded — the
 * executor's promises are about frames, so the frames are the evidence.
 */

const opened: CableTransport[] = [];
afterEach(async () => {
    for (const t of opened) await t.close().catch(() => {});
    opened.length = 0;
});

function block(selection: number, fill: (b: Uint8Array) => void): Uint8Array {
    const def = blockBySelection(selection)!;
    const b = new Uint8Array(Math.max(minPayloadLength(def.fields), def.expectedLength));
    fill(b);
    return b;
}

function car(opts: { speed: () => number; dme?: 'dead'; dscRefuses?: boolean; noSpeed?: boolean }) {
    const dme: SimulatedEcuOptions = {
        address: 0x12,
        script: opts.dme === 'dead' ? Array.from({ length: 50 }, () => ({ kind: 'dead' as const })) : undefined,
        respond: (req) => {
            if (req.controlOrStatus === 0x0b && req.payload[0] === 19) {
                if (opts.noSpeed) return { status: Ds2Status.REJECTED };
                const v = opts.speed();
                return { payload: block(19, (b) => {
                    b[0] = v >> 8; b[1] = v & 0xff;
                    const can = Math.round(v * 16);
                    b[2] = can >> 8; b[3] = can & 0xff;
                }) };
            }
            if (req.controlOrStatus === 0x0b && req.payload[0] === 3) return { payload: block(3, (b) => { b[0] = 0x03; b[1] = 0x70; }) };
            // Block 83 (EGAS): the driver's torque request 250.0 Nm, the torque after intervention 150.0 Nm,
            // and the intervention request byte set — a DSC/ASC torque cut as the DME sees it.
            if (req.controlOrStatus === 0x0b && req.payload[0] === 83)
                return { payload: block(83, (b) => { b[34] = 0x09; b[35] = 0xc4; b[38] = 0x05; b[39] = 0xdc; b[44] = 0x01; }) };
            if (req.controlOrStatus === 0x06) return { payload: new Uint8Array([0x12, 0x34]) };
            if (req.controlOrStatus === 0x0b && req.payload[0] === 4) return { payload: new Uint8Array([0xaa, 0xbb]) };
            // The learned-value blocks: long enough for every field, all zero.
            if (req.controlOrStatus === 0x0b && MSS54_ADAPTATION_BLOCKS.some((b) => b.selection === req.payload[0])) return { payload: new Uint8Array(160) };
            return { status: Ds2Status.REJECTED };
        },
    };
    const dsc: SimulatedEcuOptions = {
        address: 0x56,
        respond: (req) =>
            req.controlOrStatus === 0x04
                ? opts.dscRefuses
                    ? { status: Ds2Status.REJECTED }
                    : { payload: new Uint8Array([0x01, 0x5d, 0x20]) }
                : { status: Ds2Status.REJECTED },
    };
    return [dme, dsc];
}

const DSC_TABLE: TelegramTable = {
    module: 'dsc_e46',
    sgbd: 'DSC_E46',
    address: 0x56,
    jobs: { IDENT: [{ hex: '56 04 00 52', cmd: 0, cmdName: '', occurrences: 1, confidence: 'shared' }], FS_LESEN: [{ hex: '56 05 04 01 56', cmd: 4, cmdName: '', occurrences: 1, confidence: 'shared' }] },
};
const STATUS_DIGITAL = { id: 'STATUS_DIGITAL', class: 'read', args: [], results: [] } as unknown as CatalogJob;

async function harness(opts: Parameters<typeof car>[0], stopAfterCycles = 6, ledger: Ledger = EMPTY_LEDGER) {
    const { port, requestPort } = simulatedPort(car(opts));
    const transport = serialTransport(requestPort);
    opened.push(transport);
    const link = new Ds2Link(transport, { address: 0x12, timings: { responseTimeoutMs: 40, retryDelayMs: 1, resyncSettleMs: 0, breakSettleMs: 1 } });
    await link.connect();
    let cycles = 0;
    const observed: string[] = [];
    let clock = 1_000_000;
    const deps: ProbeDeps = {
        link,
        module: (id) =>
            id === 'dsc_e46'
                ? { protocol: moduleProtocol('dsc_e46', 0x56, DSC_TABLE), job: () => null }
                : id === 'mss54'
                  ? { protocol: moduleProtocol('mss54', 0x12, null), job: (j) => (j === 'STATUS_DIGITAL' ? { job: STATUS_DIGITAL, telegram: { hex: '12 05 0b 04 18', cmd: 0x0b, cmdName: '', occurrences: 1, confidence: 'single', basis: 'agreed' } } : null) }
                  : null,
        ledger: () => ledger,
        now: () => (clock += 200),
        pause: async () => {
            cycles++;
        },
        stopped: () => cycles >= stopAfterCycles,
        onObserved: (o) => observed.push(o.id),
    };
    return { deps, bus: port.bus!, observed, cyclesRun: () => cycles };
}

const plan = (steps: ProbeStep[], judge?: ProbePlan['judge']): ProbePlan => ({ id: 'plan-0001', v: 1, steps, judge });
const FAULTS_PARKED: ProbeStep = { n: 1, do: 'DSC faults, parked', kind: 'faults', module: 'dsc_e46', when: 'parked' };

describe('a parked car', () => {
    it('reads the module’s own fault frame at its own address, records it, and tells the ledger', async () => {
        const h = await harness({ speed: () => 0 });
        const run = await runProbe(plan([FAULTS_PARKED, { n: 2, do: 'Digital status', kind: 'read', module: 'mss54', job: 'STATUS_DIGITAL', when: 'parked' }]), h.deps);
        expect(run.end).toBe('done');
        expect(run.steps.map((s) => s.state)).toEqual(['done', 'done']);
        expect(h.bus.at(0x56)!.trace.map((e) => Array.from(e.bytes))).toEqual([[0x56, 0x05, 0x04, 0x01, 0x56]]);
        expect(run.exchanges.filter((e) => e.outcome === 'ok').map((e) => [e.module, e.what, e.response])).toEqual([
            ['dsc_e46', 'FS_LESEN', '01 5d 20'],
            ['mss54', 'STATUS_DIGITAL', 'aa bb'],
        ]);
        expect(h.observed).toEqual(['dsc_e46:FS_LESEN', 'mss54:STATUS_DIGITAL']);
    });
});

describe('a moving car', () => {
    it('lets a parked-only step wait — no frame, no refusal — and sends it once the car stops', async () => {
        let speed = 30;
        const h = await harness({ speed: () => speed }, 12);
        const steps: ProbeStep[] = [FAULTS_PARKED, { n: 2, do: 'speed', kind: 'sample', channels: ['19:v'] }];
        const p = runProbe(plan(steps), { ...h.deps, pause: async () => { if (h.cyclesRun() === 5) speed = 0; await h.deps.pause(); } });
        const run = await p;
        const dscFrames = h.bus.at(0x56)!.trace;
        expect(dscFrames).toHaveLength(1);
        // Every sample before the stop read 30 km/h; the fault read went after the speed fell to 0.
        const firstFault = run.exchanges.find((e) => e.what === 'FS_LESEN')!;
        expect(firstFault.motion).toBe('parked');
        expect(run.samples.filter((s) => s.values['19:v'] === 30).length).toBeGreaterThan(3);
        expect(run.exchanges.some((e) => e.outcome === 'refused')).toBe(false);
    });

    it('marks the stretch around each moment a capture’s condition holds, and judges the samples', async () => {
        const h = await harness({ speed: () => 25 }, 8);
        const run = await runProbe(
            plan(
                [{ n: 1, do: 'slow corners', kind: 'capture', condition: [{ channel: '19:v', op: '<=', value: 40 }, { channel: '19:v', op: '>', value: 10 }], preS: 1, postS: 1, times: 2 }],
                [{ id: 'j1', channel: '19:v', stat: 'max', op: '<=', value: 50, provenance: 'program' }],
            ),
            h.deps,
        );
        expect(run.captures.length).toBe(2);
        expect(run.captures[1].at).toBeGreaterThan(run.captures[0].to);
        expect(run.judges).toEqual([expect.objectContaining({ id: 'j1', value: 25, pass: true })]);
    });
});

// scenarios/capabilities.json says dme.torque-intervention is built: these are the channels it means.
describe('the DSC/ASC torque intervention, as the DME sees it (block 83)', () => {
    it('reads the requested torque, the torque after the intervention and the request byte on a moving car, and captures the moment', async () => {
        const h = await harness({ speed: () => 35 }, 6);
        const channels = ['83:md_ind_wunsch', '83:md_ind_ne', '83:asc_st'];
        const run = await runProbe(
            plan([
                { n: 1, do: 'torque', kind: 'sample', channels },
                { n: 2, do: 'torque cut', kind: 'capture', condition: [{ channel: '83:asc_st', op: '>', value: 0 }], preS: 1, postS: 1, times: 1 },
            ]),
            h.deps,
        );
        expect(run.exchanges.some((e) => e.outcome === 'refused')).toBe(false);
        const s = run.samples.find((x) => x.values['83:asc_st'] !== undefined)!;
        expect(s.values['83:md_ind_wunsch']).toBeCloseTo(250, 5);
        expect(s.values['83:md_ind_ne']).toBeCloseTo(150, 5);
        expect(s.values['83:asc_st']).toBe(1);
        expect(run.captures.length).toBe(1);
    });
});

describe('the sample rate (operator, 2026-11-13: TUNER reads one block at about 4 Hz; PROBE must too)', () => {
    const blocksSent = (h: Awaited<ReturnType<typeof harness>>, selection: number) =>
        h.bus.at(0x12)!.trace.filter((e) => e.bytes[2] === 0x0b && e.bytes[3] === selection).length;

    it('reads one block a sample when nothing waits on the speed, and the speed only as often as it is due', async () => {
        const h = await harness({ speed: () => 40 }, 30);
        const run = await runProbe(plan([{ n: 1, do: 'rpm', kind: 'sample', channels: ['3:n'] }]), h.deps);
        const block3 = blocksSent(h, 3);
        const block19 = blocksSent(h, 19);
        expect(run.samples.length).toBeGreaterThanOrEqual(29);
        expect(block3).toBe(run.samples.length);
        // The first cycle and then once per SPEED_REFRESH_MS of the test's clock: far fewer than one a sample.
        expect(block19).toBeGreaterThan(1);
        expect(block19).toBeLessThan(block3 / 2);
        // A cycle that read the speed carries it; the others say nothing about it rather than repeat it.
        expect(run.samples.filter((x) => x.values['19:v'] === 40)).toHaveLength(block19);
    });

    it('reads the speed every cycle while a one-shot step is still pending, and stops once it settles', async () => {
        let speed = 30;
        const h = await harness({ speed: () => speed }, 30);
        const run = await runProbe(plan([FAULTS_PARKED, { n: 2, do: 'rpm', kind: 'sample', channels: ['3:n'] }]), {
            ...h.deps,
            pause: async () => {
                if (h.cyclesRun() === 8) speed = 0;
                await h.deps.pause();
            },
        });
        expect(run.steps[0].state).toBe('done');
        const trace = h.bus.at(0x12)!.trace.filter((e) => e.bytes[2] === 0x0b).map((e) => e.bytes[3]);
        // Until the parked-only read went, each block 3 had a block 19 beside it.
        const firstFault = run.exchanges.find((e) => e.what === 'FS_LESEN')!;
        expect(firstFault.motion).toBe('parked');
        const beforeStop = trace.slice(0, 16);
        expect(beforeStop.filter((x) => x === 19)).toHaveLength(8);
        // After it, the speed is read only when due.
        const after = trace.slice(20);
        expect(after.filter((x) => x === 19).length).toBeLessThan(after.filter((x) => x === 3).length / 2);
    });

    it('reads the speed every cycle when the plan itself samples it', async () => {
        const h = await harness({ speed: () => 40 }, 12);
        const run = await runProbe(plan([{ n: 1, do: 'speed and rpm', kind: 'sample', channels: ['3:n', '19:v'] }]), h.deps);
        expect(blocksSent(h, 19)).toBe(run.samples.length);
        expect(run.samples.every((x) => x.values['19:v'] === 40)).toBe(true);
    });
});

describe('an unknown speed is not a stopped car', () => {
    it('keeps a parked-only step waiting when the DME will not give the speed', async () => {
        const h = await harness({ speed: () => 0, noSpeed: true }, 8);
        const run = await runProbe(plan([FAULTS_PARKED, { n: 2, do: 'rpm', kind: 'sample', channels: ['3:n'] }]), h.deps);
        // The gate lets an unknown-motion read through on condition that the car is measured
        // stationary; the executor is where that condition is kept. Nothing went to DSC.
        expect(h.bus.at(0x56)!.trace).toHaveLength(0);
        expect(run.steps[0].state).toBe('pending');
        expect(run.exchanges).toEqual([expect.objectContaining({ what: 'LIVE_19', outcome: 'rejected' })]);
        expect(run.samples.length).toBeGreaterThan(0);
    });

    it('sends a fault read with the speed unknown: it goes while the car moves too (operator, 2026-11-04)', async () => {
        const h = await harness({ speed: () => 0, noSpeed: true }, 8);
        const run = await runProbe(plan([{ ...FAULTS_PARKED, when: 'any' }]), h.deps);
        expect(h.bus.at(0x56)!.trace.length).toBeGreaterThan(0);
        expect(run.steps[0].state).not.toBe('pending');
    });
});

describe('what it refuses, and how it says so', () => {
    it('sends nothing to a module whose read was withdrawn, and records why once', async () => {
        const killed: Ledger = { version: 1, records: { 'dsc_e46:FS_LESEN': { id: 'dsc_e46:FS_LESEN', status: 'revoked', reason: 'bad frame' } } };
        const h = await harness({ speed: () => 0 }, 6, killed);
        const run = await runProbe(plan([FAULTS_PARKED]), h.deps);
        expect(h.bus.at(0x56)!.trace).toHaveLength(0);
        expect(run.exchanges.filter((e) => e.outcome === 'refused')).toEqual([expect.objectContaining({ reason: 'run_block_revoked' })]);
        expect(run.steps[0].state).toBe('refused');
    });

    it('takes a module’s refusal as an answer: recorded verbatim, never asked again', async () => {
        const h = await harness({ speed: () => 0, dscRefuses: true }, 10);
        const run = await runProbe(plan([FAULTS_PARKED]), h.deps);
        expect(h.bus.at(0x56)!.trace).toHaveLength(1);
        expect(run.steps[0].state).toBe('rejected');
        expect(run.exchanges.at(-1)).toMatchObject({ outcome: 'rejected', reason: expect.stringMatching(/0x/) });
    });

    it('ends the run when the DME stops answering, instead of recording silence as data', async () => {
        const h = await harness({ speed: () => 0, dme: 'dead' }, 50);
        const run = await runProbe(plan([{ n: 1, do: 'speed', kind: 'sample', channels: ['19:v'] }]), h.deps);
        expect(run.end).toBe('link-lost');
        expect(run.exchanges.filter((e) => e.outcome === 'failed')).toHaveLength(3);
        expect(run.exchanges.filter((e) => e.outcome === 'failed').every((e) => typeof e.reason === 'string' && e.reason.length > 0)).toBe(true);
        expect(run.samples).toHaveLength(0);
    });

    it('does not take a heartbeat between its frames for a lost line (2026-11-09: runs ended link-lost on a live link)', async () => {
        const h = await harness({ speed: () => 30 });
        let samples = 0;
        let beats = 0;
        // The tab's tester-present lands in the gap after a cycle, as the 2 s timer did on the car:
        // it holds the gate while the run's next frames try to go.
        const deps: ProbeDeps = {
            ...h.deps,
            pause: async () => {
                await new Promise((r) => setTimeout(r, 0));
                if (beats < 5) {
                    beats++;
                    void h.deps.link.keepAlive();
                }
            },
            onSample: () => samples++,
            stopped: () => samples >= 8,
        };
        const run = await runProbe(plan([{ n: 1, do: 'speed', kind: 'sample', channels: ['19:v'] }]), deps);
        expect(beats).toBe(5);
        expect(run.end).toBe('stopped');
        expect(run.samples).toHaveLength(8);
        expect(run.exchanges.filter((e) => e.outcome === 'failed')).toHaveLength(0);
    });

    it('reads DME RAM only in the master windows, as raw big-endian bytes', async () => {
        const h = await harness({ speed: () => 0 }, 3);
        const run = await runProbe(plan([{ n: 1, do: 'torque request', kind: 'ram', address: 'FFD1A2', bytes: 2, every: 1 }]), h.deps);
        expect(run.samples[0].values['ram:FFD1A2']).toBe(0x1234);
        const ramReq = h.bus.at(0x12)!.trace.find((e) => e.request.controlOrStatus === 0x06)!;
        expect(Array.from(ramReq.request.payload)).toEqual([0x04, 0xff, 0xd1, 0xa2, 0x02]);
    });
});

describe('a health check', () => {
    it('reads the learned values once, parked, every block through the gate', async () => {
        const h = await harness({ speed: () => 0 });
        const run = await runProbe(plan([{ n: 1, do: 'learned values', kind: 'adapt', when: 'parked' }]), h.deps);
        expect(run.end).toBe('done');
        expect(run.steps[0].state).toBe('done');
        const sent = run.exchanges.filter((e) => e.outcome === 'ok').map((e) => e.what);
        expect(sent).toEqual(MSS54_ADAPTATION_BLOCKS.map((b) => `ADAPT_${b.selection}`));
        expect(Object.keys(run.adaptations ?? {}).length).toBeGreaterThan(20);
        expect(Object.values(run.adaptations ?? {}).every((v) => v === null || typeof v === 'number')).toBe(true);
    });

    it('waits with the learned values while the car moves, when the plan asks for them parked', async () => {
        const h = await harness({ speed: () => 40 }, 4);
        const run = await runProbe(plan([{ n: 1, do: 'learned values', kind: 'adapt', when: 'parked' }, { n: 2, do: 'speed', kind: 'sample', channels: ['19:v'] }]), h.deps);
        expect(run.exchanges.some((e) => e.what.startsWith('ADAPT_'))).toBe(false);
        expect(run.steps[0].state).toBe('pending');
    });

    // The owner's table reads status values while moving (r_status, 2026-11-15); learned values are
    // filed there too, so the gate no longer holds them to a parked car (Q5, 2026-11-27).
    it('reads the learned values while the car moves, when the plan allows it', async () => {
        const h = await harness({ speed: () => 40 }, 4);
        const run = await runProbe(plan([{ n: 1, do: 'learned values', kind: 'adapt', when: 'any' }, { n: 2, do: 'speed', kind: 'sample', channels: ['19:v'] }]), h.deps);
        const sent = run.exchanges.filter((e) => e.outcome === 'ok' && e.what.startsWith('ADAPT_')).map((e) => e.what);
        expect(sent).toEqual(MSS54_ADAPTATION_BLOCKS.map((b) => `ADAPT_${b.selection}`));
    });

    it('reads a whole block when it is named with a star', async () => {
        const h = await harness({ speed: () => 0 }, 3);
        const run = await runProbe(plan([{ n: 1, do: 'all of block 3', kind: 'sample', channels: ['3:*'] }]), h.deps);
        const fields = blockBySelection(3)!.fields.length;
        const keys = Object.keys(run.samples[0].values).filter((k) => k.startsWith('3:'));
        expect(keys.length).toBe(fields);
    });
});

