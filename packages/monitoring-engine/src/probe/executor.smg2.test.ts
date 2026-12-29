import { afterEach, describe, expect, it } from 'vitest';
import { Ds2Link, Ds2Status, minPayloadLength, simulatedPort, type SimulatedEcuOptions } from '@tsunagi/ds2-core';
import { serialTransport, type CableTransport } from '../link/cable.ts';
import { blockBySelection } from '@tsunagi/ds2-mss54';
import { jobIndex, type EcuProfile } from '../ecuCatalog.ts';
import { EMPTY_LEDGER, type Ledger } from '../ledger.ts';
import { moduleProtocol } from '../moduleProtocol.ts';
import type { SgbdResultsTable } from '../sgbd/results.ts';
import { bestTelegram, type TelegramTable } from '../telegrams.ts';
import { HAVE_SHIPPED_DATA, readShipped, readShippedTable } from '../testing/shipped.ts';
import { runProbe, type ProbeDeps, type ProbeModule, type ProbePlan } from './executor.ts';
import type { ProbeStep } from './plan.ts';

/**
 * PROBE and SMG II, with SMG II's own data as shipped: its telegrams, its catalogue, and the SGBD
 * code that reads its answers (lib/sgbd/results). The simulated SMG II answers every status block
 * and every 0x40 read with 128 bytes whose first two say 3000 — STATUS_IO_LESEN's engine speed, as
 * its own code reads it (`STAT_MOTORDREHZAHL_WERT` = byte 0 << 8 | byte 1, 1/min).
 */

type SimulatedAnswer = ReturnType<NonNullable<SimulatedEcuOptions['respond']>>;

const opened: CableTransport[] = [];
afterEach(async () => {
    for (const t of opened) await t.close().catch(() => {});
    opened.length = 0;
});

function smgAnswer(): Uint8Array {
    const b = new Uint8Array(128);
    b[0] = 0x0b;
    b[1] = 0xb8;
    return b;
}

function bus(speed: () => number, faults: (arg: number | undefined) => SimulatedAnswer = () => ({ payload: new Uint8Array([0x00]) })) {
    const def = blockBySelection(19)!;
    const dme: SimulatedEcuOptions = {
        address: 0x12,
        respond: (req) => {
            if (req.controlOrStatus === 0x0b && req.payload[0] === 19) {
                const b = new Uint8Array(Math.max(minPayloadLength(def.fields), def.expectedLength));
                const v = speed();
                b[0] = v >> 8;
                b[1] = v & 0xff;
                const can = Math.round(v * 16);
                b[2] = can >> 8;
                b[3] = can & 0xff;
                return { payload: b };
            }
            return { status: Ds2Status.REJECTED };
        },
    };
    const smg: SimulatedEcuOptions = {
        address: 0x32,
        respond: (req) => {
            if (req.controlOrStatus === 0x0b || req.controlOrStatus === 0x40) return { payload: smgAnswer() };
            if (req.controlOrStatus === 0x04) return faults(req.payload[0]);
            return { status: Ds2Status.REJECTED };
        },
    };
    return [dme, smg];
}

function smg2Module(): ProbeModule {
    const table = readShippedTable('smg2');
    const jobs = jobIndex(readShipped<EcuProfile>('smg2.jobs.json'));
    return {
        protocol: moduleProtocol('smg2', 0x32, table),
        job: (id) => {
            const job = jobs.get(id);
            return job ? { job, telegram: bestTelegram(table, id) } : null;
        },
        results: readShipped<SgbdResultsTable>('smg2.results.json'),
    };
}

async function harness(speed: () => number, cyclesToRun = 4, ledger: Ledger = EMPTY_LEDGER, faults?: Parameters<typeof bus>[1]) {
    const { port, requestPort } = simulatedPort(bus(speed, faults));
    const transport = serialTransport(requestPort);
    opened.push(transport);
    const link = new Ds2Link(transport, { address: 0x12, timings: { responseTimeoutMs: 40, retryDelayMs: 1, resyncSettleMs: 0, breakSettleMs: 1 } });
    await link.connect();
    let cycles = 0;
    let clock = 1_000_000;
    const observed: string[] = [];
    const smg = smg2Module();
    const deps: ProbeDeps = {
        link,
        module: (id) => (id === 'smg2' ? smg : id === 'mss54' ? { protocol: moduleProtocol('mss54', 0x12, null), job: () => null } : null),
        ledger: () => ledger,
        now: () => (clock += 200),
        pause: async () => {
            cycles++;
        },
        stopped: () => cycles >= cyclesToRun,
        onObserved: (o) => observed.push(o.id),
    };
    return { deps, bus: port.bus!, observed };
}

const plan = (steps: ProbeStep[]): ProbePlan => ({ id: 'plan-smg2', v: 1, steps });
const sentTo = (h: { bus: { at(a: number): { trace: { bytes: Uint8Array }[] } | undefined } }, a: number) =>
    (h.bus.at(a)?.trace ?? []).map((e) => Array.from(e.bytes, (x) => x.toString(16).padStart(2, '0')).join(' '));

describe.skipIf(!HAVE_SHIPPED_DATA)('PROBE samples SMG II values read by its own SGBD code', () => {
    const RPM = 'smg2:STATUS_IO_LESEN:STAT_MOTORDREHZAHL_WERT';

    it('reads the value into every sample while the car is parked', async () => {
        const h = await harness(() => 0);
        const run = await runProbe(plan([{ n: 1, do: 'SMG II engine speed', kind: 'sample', channels: [RPM] }]), h.deps);
        expect(run.samples.length).toBeGreaterThan(0);
        expect(run.samples.every((s) => s.values[RPM] === 3000)).toBe(true);
        expect(sentTo(h, 0x32).every((f) => f === '32 05 0b 03 3f')).toBe(true);
        // The first answer is kept whole, with what was read from it.
        const first = run.exchanges.find((e) => e.module === 'smg2' && e.outcome === 'ok')!;
        expect(first.request).toBe('32 05 0b 03 3f');
        expect(first.values?.find((v) => v.name === 'STAT_MOTORDREHZAHL_WERT')).toEqual({ name: 'STAT_MOTORDREHZAHL_WERT', value: 3000, unit: '1/min' });
        expect(h.observed).toContain('smg2:STATUS_IO_LESEN');
    });

    it('reads it while the car moves: the owner decided status values are read while moving (2026-11-15)', async () => {
        const h = await harness(() => 40);
        const run = await runProbe(plan([{ n: 1, do: 'SMG II engine speed', kind: 'sample', channels: [RPM] }]), h.deps);
        expect(run.samples.length).toBeGreaterThan(0);
        expect(run.samples.every((s) => s.values[RPM] === 3000)).toBe(true);
        expect(sentTo(h, 0x32).some((f) => f.startsWith('32 05 0b'))).toBe(true);
    });

    it('sends nothing once it has been withdrawn, and leaves the value empty', async () => {
        const ledger: Ledger = { ...EMPTY_LEDGER, records: { 'smg2:STATUS_IO_LESEN': { id: 'smg2:STATUS_IO_LESEN', status: 'revoked', reason: 'kill list' } } };
        const h = await harness(() => 40, 4, ledger);
        const run = await runProbe(plan([{ n: 1, do: 'SMG II engine speed', kind: 'sample', channels: [RPM] }]), h.deps);
        expect(run.samples.every((s) => (s.values[RPM] ?? null) === null)).toBe(true);
        expect(sentTo(h, 0x32).some((f) => f.startsWith('32 05 0b'))).toBe(false);
    });
});

describe.skipIf(!HAVE_SHIPPED_DATA)('a read step on SMG II', () => {
    it('keeps the values its SGBD code reads from the answer', async () => {
        const h = await harness(() => 0);
        const run = await runProbe(plan([{ n: 1, do: 'SMG II inputs', kind: 'read', module: 'smg2', job: 'STATUS_IO_LESEN', when: 'parked' }]), h.deps);
        expect(run.steps[0].state).toBe('done');
        const x = run.exchanges.find((e) => e.outcome === 'ok')!;
        expect(x.values?.find((v) => v.name === 'STAT_MOTORDREHZAHL_WERT')?.value).toBe(3000);
    });

    it('reads it while the car moves too, and the fault read behind it goes', async () => {
        const h = await harness(() => 40);
        const run = await runProbe(
            plan([
                { n: 1, do: 'SMG II inputs', kind: 'read', module: 'smg2', job: 'STATUS_IO_LESEN', when: 'any' },
                { n: 2, do: 'SMG II faults', kind: 'faults', module: 'smg2', when: 'any' },
            ]),
            h.deps,
        );
        expect(run.steps[0].state).toBe('done');
        expect(run.steps[1].state).toBe('done');
        expect(sentTo(h, 0x32).some((f) => f.startsWith('32 05 0b'))).toBe(true);
    });
});

describe.skipIf(!HAVE_SHIPPED_DATA)('SMG II learned values', () => {
    it('sends the frames the job builds for arguments 0, 1 and 2, parked, and keeps the values', async () => {
        const h = await harness(() => 0);
        const run = await runProbe(plan([{ n: 1, do: 'SMG II learned values', kind: 'adapt', module: 'smg2', when: 'parked' }]), h.deps);
        expect(run.steps[0].state).toBe('done');
        expect(sentTo(h, 0x32)).toEqual(['32 05 40 00 77', '32 05 40 01 76', '32 05 40 02 75']);
        const keys = Object.keys(run.adaptations ?? {});
        expect(keys.some((k) => k.startsWith('adapt:smg2.0:'))).toBe(true);
        expect(keys.some((k) => k.startsWith('adapt:smg2.1:'))).toBe(true);
        expect(keys.some((k) => k.startsWith('adapt:smg2.2:'))).toBe(true);
        expect(h.observed).toEqual(['smg2:ADAPTIONSWERTE_LESEN(0)', 'smg2:ADAPTIONSWERTE_LESEN(1)', 'smg2:ADAPTIONSWERTE_LESEN(2)']);
    });

    // The same job read from the catalogue is a status read the owner's table sends while moving
    // (r_status); the probe's gate follows the table now (docs/ASSISTANT-LAYERS.md C9, Q5).
    it('reads them while the car moves too, as the owner\'s table reads status values', async () => {
        const h = await harness(() => 40);
        const run = await runProbe(plan([{ n: 1, do: 'SMG II learned values', kind: 'adapt', module: 'smg2', when: 'any' }]), h.deps);
        expect(run.steps[0].state).toBe('done');
        expect(sentTo(h, 0x32)).toEqual(['32 05 40 00 77', '32 05 40 01 76', '32 05 40 02 75']);
        // Seen while moving: not a parked observation for the ledger.
        expect(h.observed).toEqual([]);
    });
});

describe.skipIf(!HAVE_SHIPPED_DATA)('a fault step on SMG II', () => {
    // Made-up entries, not a car's: `04 00` answers the count and the odometer only, `04 01` the entry.
    const COUNT_ONLY = Uint8Array.from([0x01, 0x10, 0x20, 0x30, 0x40]);
    const ENTRY = Uint8Array.from([0x01, 0x13, 0x81, 0x00, 0x3f, 0x10, 0x00, 0x40, 0x01, 0x80, ...new Array<number>(56).fill(0)]);
    const step = plan([{ n: 1, do: 'SMG II faults', kind: 'faults', module: 'smg2', when: 'any' }]);

    it('is read by its own FS_LESEN, so the entry comes back with its text and conditions, moving too', async () => {
        const h = await harness(() => 60, 4, EMPTY_LEDGER, (arg) => ({ payload: arg === 0x01 ? ENTRY : COUNT_ONLY }));
        const run = await runProbe(step, h.deps);
        expect(sentTo(h, 0x32)).toEqual(['32 05 04 01 32']);
        expect(run.steps[0]).toMatchObject({ state: 'done', sent: 1 });
        const x = run.exchanges.find((e) => e.module === 'smg2')!;
        expect(x).toMatchObject({ what: 'FS_LESEN', outcome: 'ok', request: '32 05 04 01 32' });
        expect(x.faults).toHaveLength(1);
        expect(x.faults![0]).toMatchObject({ code: 0x13, text: 'Ansteuerung Shift Lock' });
        expect(x.faults![0].values?.find((v) => v.name === 'F_UW1_WERT')?.unit).toBe('km');
        expect(h.observed).toEqual([]);
    });

    it('says none only when the module says none', async () => {
        const h = await harness(() => 0);
        const run = await runProbe(step, h.deps);
        expect(run.exchanges.find((e) => e.module === 'smg2')?.faults).toEqual([]);
        expect(h.observed).toEqual(['smg2:FS_LESEN']);
    });

    it('a refusal is the module\'s answer: rejected, not asked again, and no faults claimed', async () => {
        const h = await harness(() => 0, 6, EMPTY_LEDGER, () => ({ status: Ds2Status.REJECTED }));
        const run = await runProbe(step, h.deps);
        expect(run.steps[0].state).toBe('rejected');
        expect(sentTo(h, 0x32)).toHaveLength(1);
        expect(run.exchanges.some((e) => e.faults)).toBe(false);
    });

    it('a withdrawn read is not sent', async () => {
        const ledger: Ledger = { ...EMPTY_LEDGER, records: { 'smg2:FS_LESEN': { id: 'smg2:FS_LESEN', status: 'revoked', reason: 'kill list' } } };
        const h = await harness(() => 0, 4, ledger);
        const run = await runProbe(step, h.deps);
        expect(run.steps[0].state).toBe('refused');
        expect(sentTo(h, 0x32)).toEqual([]);
    });
});

describe.skipIf(!HAVE_SHIPPED_DATA)('a fault step on a module whose job reads its identity first', () => {
    async function dsc(respond: SimulatedEcuOptions['respond'], script?: SimulatedEcuOptions['script']) {
        const [dme] = bus(() => 0);
        const { port, requestPort } = simulatedPort([dme, { address: 0x56, respond, script }]);
        const transport = serialTransport(requestPort);
        opened.push(transport);
        const link = new Ds2Link(transport, { address: 0x12, timings: { responseTimeoutMs: 40, retryDelayMs: 1, resyncSettleMs: 0, breakSettleMs: 1 } });
        await link.connect();
        let cycles = 0;
        let clock = 1_000_000;
        const mod: ProbeModule = { protocol: moduleProtocol('dsc_e46', 0x56, readShippedTable('dsc_e46')), job: () => null, results: readShipped<SgbdResultsTable>('dsc_e46.results.json') };
        const run = await runProbe(
            { id: 'plan-dsc', v: 1, steps: [{ n: 1, do: 'DSC faults', kind: 'faults', module: 'dsc_e46', when: 'any' }] },
            { link, module: (id) => (id === 'dsc_e46' ? mod : null), ledger: () => EMPTY_LEDGER, now: () => (clock += 200), pause: async () => void cycles++, stopped: () => cycles >= 6 },
        );
        return { run, sent: sentTo({ bus: port.bus! }, 0x56) };
    }

    it('keeps the entry, and not the identity\'s bytes', async () => {
        const { run, sent } = await dsc((req) => ({ payload: req.controlOrStatus === 0x00 ? Uint8Array.from([0x34, 0x56, 0x78]) : Uint8Array.from([0x01, 0x15, 0x81, 0x02, ...new Array<number>(22).fill(0)]) }));
        expect(sent).toEqual(['56 04 00 52', '56 05 04 01 56']);
        const [ident, faults] = run.exchanges.filter((e) => e.module === 'dsc_e46');
        expect(ident).toMatchObject({ what: 'IDENT', outcome: 'ok', response: null });
        expect(JSON.stringify(run)).not.toContain('34 56 78');
        expect(faults).toMatchObject({ what: 'FS_LESEN', faults: [{ text: 'unbekannter Fehlerort' }] });
    });

    it('a line that fails partway is tried once more, then the step is failed with no faults claimed', async () => {
        const { run } = await dsc(() => ({ payload: Uint8Array.from([0x34]) }), [{ kind: 'respond' }, ...new Array<{ kind: 'silent' }>(40).fill({ kind: 'silent' })]);
        expect(run.steps[0].state).toBe('failed');
        expect(run.exchanges.filter((e) => e.outcome === 'failed')).toHaveLength(2);
        expect(run.exchanges.some((e) => e.faults)).toBe(false);
    });

    it('a job that ends before anything is sent is failed, not done', async () => {
        const h = await harness(() => 0);
        const smg = smg2Module();
        const results = { ...smg.results!, jobs: { ...smg.results!.jobs, FS_LESEN: { ...smg.results!.jobs.FS_LESEN, code: btoa('\xff\xff\xff\xff') } } };
        const run = await runProbe(plan([{ n: 1, do: 'SMG II faults', kind: 'faults', module: 'smg2', when: 'any' }]), { ...h.deps, module: (id) => (id === 'smg2' ? { ...smg, results } : h.deps.module(id)) });
        expect(run.steps[0]).toMatchObject({ state: 'failed', sent: 0 });
        expect(sentTo(h, 0x32)).toEqual([]);
    });
});
