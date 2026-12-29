import { afterEach, describe, expect, it } from 'vitest';
import { Ds2Link, Ds2Status, WebSerialTransport, simulatedPort, type Ds2Frame, type SimulatedEcuOptions } from '@tsunagi/ds2-core';
import { jobIndex, type EcuProfile } from '../ecuCatalog.ts';
import { EMPTY_LEDGER } from '../ledger.ts';
import { moduleProtocol } from '../moduleProtocol.ts';
import { runProbe, type ProbeDeps, type ProbeModule } from '../probe/executor.ts';
import type { ProbeStep } from '../probe/plan.ts';
import { bestTelegram } from '../telegrams.ts';
import { HAVE_SHIPPED_DATA, readShipped, readShippedTable } from '../testing/shipped.ts';
import { moduleChannels, moduleLogGate, moduleLogSequence, type ModuleLogRead } from './logChannels.ts';
import type { SgbdResultsTable } from './results.ts';
import { readSequence, sequenceOf } from './sequenceRead.ts';

/**
 * Reads that send several frames, with the shipped data: the cluster's STATUS_IO_LESEN, whose oil
 * pressure switch is in its fifth answer, and the DSC's reads, which ask the IDENT first.
 *
 * What a bit means is the SGBD's: the tests ask only that the value follows the answer it is in.
 */
const IO_FRAMES = ['80 07 0b 14 00 00 98', '80 07 0b 14 03 00 9b', '80 07 0b 14 05 00 9d', '80 07 0b 14 06 00 9e', '80 07 0b 14 09 00 91', '80 07 0b 14 0d 00 95', '80 07 0b 14 0e 00 96'];
const OIL = 'kombi46r:STATUS_IO_LESEN:STAT_OELDRUCK_EIN';

const opened: WebSerialTransport[] = [];
afterEach(async () => {
    for (const t of opened) await t.close().catch(() => {});
    opened.length = 0;
});

const shipped = (id: string, address: number) => {
    const profile = readShipped<EcuProfile>(`${id}.jobs.json`);
    const telegrams = readShippedTable(id);
    return { address, profile, jobs: jobIndex(profile), telegrams, results: readShipped<SgbdResultsTable>(`${id}.results.json`) };
};
const probeModule = (id: string, d: ReturnType<typeof shipped>): ProbeModule => ({
    protocol: moduleProtocol(id, d.address, d.telegrams),
    job: (j) => (d.jobs.get(j) ? { job: d.jobs.get(j)!, telegram: bestTelegram(d.telegrams, j) } : null),
    results: d.results,
});
const frameOf = (address: number, payload: Uint8Array): Ds2Frame => ({ address, length: payload.length + 4, controlOrStatus: 0xa0, payload, checksum: 0 });
/** The cluster: every status block `rest`, but the one the oil pressure switch is in (selection 9) `oil`. */
const cluster = (oil: () => number, refuse?: number): SimulatedEcuOptions => ({
    address: 0x80,
    respond: (req) => {
        if (req.controlOrStatus !== 0x0b || req.payload[1] === refuse) return { status: Ds2Status.REJECTED };
        return { payload: new Uint8Array(4).fill(req.payload[1] === 9 ? oil() : 0) };
    },
});

async function harness(id: string, d: ReturnType<typeof shipped>, ecu: SimulatedEcuOptions, cyclesToRun = 3) {
    const { port, requestPort } = simulatedPort([{ address: 0x12, respond: () => ({ status: Ds2Status.REJECTED }) }, ecu]);
    const transport = new WebSerialTransport({ requestPort });
    opened.push(transport);
    const link = new Ds2Link(transport, { address: 0x12, timings: { responseTimeoutMs: 40, retryDelayMs: 1, resyncSettleMs: 0, breakSettleMs: 1 } });
    await link.connect();
    let cycles = 0;
    let clock = 1_000_000;
    const mod = probeModule(id, d);
    const deps: ProbeDeps = {
        link,
        module: (m) => (m === id ? mod : null),
        ledger: () => EMPTY_LEDGER,
        now: () => (clock += 200),
        pause: async () => void cycles++,
        stopped: () => cycles >= cyclesToRun,
    };
    const sent = () => (port.bus!.at(ecu.address!)?.trace ?? []).map((e) => Array.from(e.bytes, (x) => x.toString(16).padStart(2, '0')).join(' '));
    return { deps, sent };
}
const probe = (deps: ProbeDeps, step: ProbeStep) => runProbe({ id: 'p', v: 1, steps: [step] }, deps);

// Whole tables are checked against EdiabasLib's frames here: past vitest's 5 s on a busy machine.
describe.skipIf(!HAVE_SHIPPED_DATA)('a read job that sends several frames', { timeout: 60_000 }, () => {
    const kombi = HAVE_SHIPPED_DATA ? shipped('kombi46r', 0x80) : null!;
    const dsc = HAVE_SHIPPED_DATA ? shipped('dsc_e46', 0x56) : null!;

    it('is offered to DATALOG with its values: the oil pressure switch, the DSC’s and the steering’s sensors', () => {
        expect(moduleChannels('kombi46r', kombi).map((c) => c.channel)).toContain(OIL);
        const units = new Map(moduleChannels('dsc_e46', dsc).map((c) => [c.channel, c.unit]));
        expect(units.get('dsc_e46:STATUS_LWS:STAT_LENKWINKEL_WERT')).toBe('Grad');
        expect(units.get('dsc_e46:STATUS_OFFSET_LESEN:STAT_OFFSET_QUERBESCHLEUNIGUNG_WERT')).toBe('g');
    });

    it('offers no job that returns the VIN', () => {
        for (const id of ['mss54', 'alc_ds2']) {
            const d = shipped(id, id === 'mss54' ? 0x12 : 0x66);
            expect(moduleChannels(id, d).some((c) => ['AIF_LESEN', 'FG_NR_SMC_LESEN'].includes(c.job))).toBe(false);
        }
    });

    it('goes in PROBE as all its frames in order, each sample, and the oil pressure switch follows its own answer', async () => {
        let oil = 0;
        const h = await harness('kombi46r', kombi, cluster(() => (oil++ % 2 ? 0xff : 0)));
        const run = await probe(h.deps, { n: 1, do: 'oil pressure switch', kind: 'sample', channels: [OIL] });
        expect(run.samples).toHaveLength(3);
        expect(h.sent()).toEqual([...IO_FRAMES, ...IO_FRAMES, ...IO_FRAMES]);
        const values = run.samples.map((s) => s.values[OIL]);
        expect(values.every((v) => v === 0 || v === 1)).toBe(true);
        expect(values[0]).not.toBe(values[1]);
        expect(values[2]).toBe(values[0]);
        const first = run.exchanges.find((e) => e.module === 'kombi46r')!;
        expect(first).toMatchObject({ outcome: 'ok', request: IO_FRAMES.join(' | ') });
        expect(first.response!.split(' | ')).toHaveLength(7);
    });

    it('goes in a PROBE read step the same way', async () => {
        const h = await harness('kombi46r', kombi, cluster(() => 0));
        const run = await probe(h.deps, { n: 1, do: 'inputs', kind: 'read', module: 'kombi46r', job: 'STATUS_IO_LESEN', when: 'any' });
        expect(run.steps[0].state).toBe('done');
        expect(h.sent()).toEqual(IO_FRAMES);
        expect(run.exchanges.find((e) => e.module === 'kombi46r')?.values?.some((v) => v.name === 'STAT_OELDRUCK_EIN')).toBe(true);
    });

    it('gives no value when the module refuses one of the frames, and does not ask again', async () => {
        const h = await harness('kombi46r', kombi, cluster(() => 0, 0x0d));
        const run = await probe(h.deps, { n: 1, do: 'oil pressure switch', kind: 'sample', channels: [OIL] });
        expect(run.samples.every((s) => (s.values[OIL] ?? null) === null)).toBe(true);
        expect(h.sent()).toEqual(IO_FRAMES.slice(0, 6));
        expect(run.exchanges.filter((e) => e.module === 'kombi46r').map((e) => e.outcome)).toEqual(['rejected']);
    });

    it('keeps an IDENT it asks first out of the evidence', async () => {
        const h = await harness('dsc_e46', dsc, { address: 0x56, respond: (req) => ({ payload: new Uint8Array(40).fill(req.controlOrStatus === 0 ? 0x30 : 1) }) });
        const run = await probe(h.deps, { n: 1, do: 'steering angle', kind: 'sample', channels: ['dsc_e46:STATUS_LWS:STAT_LENKWINKEL_WERT'] });
        const first = run.exchanges.find((e) => e.module === 'dsc_e46')!;
        expect(first.response).toMatch(/^\(IDENT: 40 bytes\) \| 01 01/);
        expect(typeof run.samples[0].values['dsc_e46:STATUS_LWS:STAT_LENKWINKEL_WERT']).toBe('number');
    });

    it('leaves no VIN in a PROBE run: not sampled, and a read step keeps no answer bytes', async () => {
        const gs20 = shipped('gs20', 0x32);
        const ecu: SimulatedEcuOptions = { address: 0x32, respond: () => ({ payload: new Uint8Array(40).fill(0x31) }) };
        const step = await harness('gs20', gs20, ecu);
        const run = await probe(step.deps, { n: 1, do: 'id', kind: 'read', module: 'gs20', job: 'AIF_LESEN', when: 'any' });
        expect(step.sent().length).toBeGreaterThan(0);
        const kept = run.exchanges.filter((e) => e.module === 'gs20');
        expect(kept.map((e) => e.response)).toEqual(['']);
        expect(JSON.stringify(kept)).not.toMatch(/31 31 31|1111111{2}/);
        const sampled = await harness('gs20', gs20, ecu);
        await probe(sampled.deps, { n: 1, do: 'id', kind: 'sample', channels: ['gs20:AIF_LESEN:AIF_KM_STAND'] });
        expect(sampled.sent()).toEqual([]);
    });

    it('goes in DATALOG through the gate, frame by frame', async () => {
        const read: ModuleLogRead = { module: 'kombi46r', address: 0x80, job: kombi.jobs.get('STATUS_IO_LESEN')!, telegram: bestTelegram(kombi.telegrams, 'STATUS_IO_LESEN'), results: kombi.results, wanted: new Set(['STAT_OELDRUCK_EIN']) };
        const gate = moduleLogGate(read, EMPTY_LEDGER, 'moving');
        expect(gate).toMatchObject({ sequence: IO_FRAMES });
        const sent: string[] = [];
        const values = await moduleLogSequence(read, (gate as { frame: Uint8Array; sequence: readonly string[] }).sequence, async (_c, _p, hex) => {
            sent.push(hex);
            return frameOf(0x80, new Uint8Array(4));
        });
        expect(sent).toEqual(IO_FRAMES);
        expect(values[OIL]).toBeTypeOf('number');
    });

    it('stops at a frame the gate did not open, and hands back what the line threw as it was', async () => {
        const read = { module: 'kombi46r', address: 0x80, jobId: 'STATUS_IO_LESEN', results: kombi.results };
        const sent: string[] = [];
        const send = async (_c: number, _p: Uint8Array, hex: string) => {
            sent.push(hex);
            return frameOf(0x80, new Uint8Array(4));
        };
        await expect(readSequence({ ...read, frames: [IO_FRAMES[0], IO_FRAMES[2]] }, send)).rejects.toThrow(/frame 2/);
        expect(sent).toEqual([IO_FRAMES[0]]);
        const lost = new Error('the cable has gone');
        await expect(readSequence({ ...read, frames: IO_FRAMES }, () => Promise.reject(lost))).rejects.toBe(lost);
        expect(sequenceOf(bestTelegram(kombi.telegrams, 'STATUS_CAN_EINSPRITZMENGE_LESEN'))).toBeNull();
    });
});
