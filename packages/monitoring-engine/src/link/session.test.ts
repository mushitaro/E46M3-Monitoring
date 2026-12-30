import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { configureEcuData, fetchEcuDataFromPage, type EcuDataLoader } from '../ecuData.ts';
import type { EcuIndex } from '../ecuCatalog.ts';
import { moduleProtocol } from '../moduleProtocol.ts';
import { M3_IDENTS, NON_M3_IDENTS, practiceCar, resetPracticeCar } from '../practiceCar.ts';
import type { PracticeFleet } from '../practiceFleet.ts';
import type { TelegramTable } from '../telegrams.ts';
import { HAVE_SHIPPED_DATA, readShipped } from '../testing/shipped.ts';
import type { EcuProfile } from '../ecuCatalog.ts';
import { mayActuate } from '../actuationGate.ts';
import { loadScanTargets, loadProbeModules } from '../probe/modules.ts';
import { moduleLogReads } from '../sgbd/logChannels.ts';
import { telemetryValues, answerFrame, type SgbdResultsTable } from '../sgbd/results.ts';
import type { ChannelId } from '@tsunagi/ds2-mss54';
import { EMPTY_LEDGER } from '../ledger.ts';
import { decisionFor } from '../policy.ts';
import { permitFor } from '../runGate.ts';
import { bestTelegram } from '../telegrams.ts';
import { LinkSession, type LinkSnapshot } from './session.ts';

/**
 * The link session with no screen: what the app's hook and another app's screens drive. Run here
 * against the practice car (the simulator behind a real Web Serial transport), with the ECU data
 * handed in through `configureEcuData` — the way an app other than MONITORING gives it.
 */

/** The shipped data read from disk, answered as `fetch` would. */
const fromDisk: EcuDataLoader = async (file) => {
    try {
        const body = readShipped<unknown>(file);
        return { ok: true, status: 200, json: async () => body };
    } catch {
        return { ok: false, status: 404, json: async () => null };
    }
};

describe.skipIf(!HAVE_SHIPPED_DATA)('a LinkSession on the practice car', () => {
    let index: EcuIndex;
    const identFor = (id: string) => {
        if (id === 'mss54') return M3_IDENTS[0x12];
        const { practiceFleet } = readShipped<{ practiceFleet: PracticeFleet }>('variants.json');
        const model = Object.values(practiceFleet.models).find(row => row.module === id);
        if (!model) throw new Error('Missing practice fixture: ' + id);
        return model.ident;
    };
    const opened: LinkSession[] = [];
    const sessionFor = (id: string) => {
        const entry = index.modules.find((m) => m.id === id)!;
        const s = new LinkSession({ target: moduleProtocol(id, entry.address, readShipped<TelegramTable>(`${id}.telegrams.json`)) });
        opened.push(s);
        return s;
    };

    beforeAll(() => {
        configureEcuData(fromDisk);
        index = readShipped<EcuIndex>('index.json');
        return () => configureEcuData(fetchEcuDataFromPage);
    });
    afterEach(async () => {
        for (const s of opened) {
            await s.disconnect();
            s.dispose();
        }
        opened.length = 0;
        resetPracticeCar();
    });

    it.each(['ms450ds0','me9k_ng4','me9n45','mev9n46','mev9n46l','dde50k47','d50m47a','d50m47b1','d50m57a1','d50m57e1'])(
        'identifies %s and judges its own engine speed and temperature for the same PROBE run', async id => {
            practiceCar.rpmProgram = id;
            practiceCar.idents = { ...practiceCar.idents, 0x12: { hw: '00', diag: '00' } };
            const s = sessionFor('mss54');
            await s.connect('practice');
            await s.readIdent();
            expect(s.getSnapshot().fitment.get(0x12)?.moduleId, JSON.stringify(s.getSnapshot().log.slice(-8))).toBe(id);
            const channel = id + ':STATUS_MOTORDREHZAHL:STAT_MOTORDREHZAHL_WERT';
            const temperature = id + ':STATUS_MOTORTEMPERATUR:STAT_MOTORTEMPERATUR_WERT';
            const steps = [{ n: 1, kind: 'sample' as const, do: 'Engine readings', channels: [channel, temperature] }];
            const modules = await loadProbeModules(steps, index);
            let count = 0;
            const run = await s.startProbe({ id: 'practice', v: 1, steps, judge: [
                { id: 'rotation', channel, stat: 'max', op: '>', value: 0, provenance: 'program' },
                { id: 'warm', channel: temperature, stat: 'max', op: '>', value: 100, provenance: 'program' },
            ] },
                { module: m => modules.get(m) ?? null, ledger: () => EMPTY_LEDGER, onSample: () => { if (++count === 4) s.stopLog(); } });
            expect(run?.judges, s.lastError() ?? '').toMatchObject([{ pass: true, n: 4 }, { pass: true, n: 4 }]);
        },
        // The first loads the module tables, each checked against EdiabasLib's frames as it loads.
        30_000,
    );

    it('identifies the practice SSG with its own gearbox target and records voltage and gear', async () => {
        practiceCar.gearboxProgram = 'gs30';
        practiceCar.idents = { ...practiceCar.idents, 0x12: NON_M3_IDENTS[0x12] };
        const session = sessionFor('gs30');
        await session.connect('practice');
        expect(await session.readIdent(), session.lastError() ?? '').not.toBeNull();
        expect(session.getSnapshot().fitment.get(0x32)).toMatchObject({ moduleId: 'gs30', sgbd: 'GS30' });
        const channels = ['gs30:STATUS_BATTERIESPANNUNG:STAT_UBAT_WERT', 'gs30:STATUS_ISTGANG:STAT_ISTGANG_WERT'];
        const steps = [{ n: 1, kind: 'sample' as const, do: 'Read the sequential gearbox', channels }];
        const modules = await loadProbeModules(steps, index);
        let count = 0;
        const run = await session.startProbe({ id: 'gearbox', v: 1, steps,
            judge: channels.map((channel, n) => ({ id: String(n), channel, stat: 'max', op: '>', value: 0, provenance: 'program' })) },
            { module: m => modules.get(m) ?? null, ledger: () => EMPTY_LEDGER,
              onSample: () => { if (++count === 3) session.stopLog(); } });
        expect(run?.judges[0]?.value, session.lastError() ?? '').toBeCloseTo(14.4434, 4);
        expect(run?.judges[1]).toMatchObject({ value: 2, pass: true, n: 3 });
    });

    it('connects, says so in its snapshot and to subscribers, and identifies the DME through the loader it was given', async () => {
        const s = sessionFor('mss54');
        const seen: LinkSnapshot['state'][] = [];
        const off = s.subscribe(() => seen.push(s.getSnapshot().state));
        await s.connect('practice');
        off();
        expect(s.getSnapshot()).toMatchObject({ state: 'connected', mode: 'practice', error: null });
        expect(seen).toContain('connecting');
        expect(seen.at(-1)).toBe('connected');
        // The identity is read on the DME before anything else goes to it: the M3 rule needs the
        // variant rules, which came through the configured loader.
        const ident = await s.readIdent();
        expect(ident?.length).toBeGreaterThan(0);
        expect(s.getSnapshot().fitment.get(0x12)?.moduleId).toBe('mss54');
    });

    it('reads all four GS20 learned memory blocks as raw data from the identified gearbox', async () => {
        practiceCar.idents = { ...NON_M3_IDENTS };
        const session = sessionFor('ms430ds0');
        await session.connect('practice');
        const targets = (await loadScanTargets(index)).filter(t => t.address === 0x12 || t.address === 0x32);
        const scan = await session.scanAll(targets, () => EMPTY_LEDGER);
        expect(scan?.results.find(r => Number(r.address) === 0x32)?.variant?.moduleId).toBe('gs20');
        const table = readShipped<SgbdResultsTable>('gs20.results.json');
        const jobs = Object.keys(table.rawResultNames ?? {}).filter(job => /^ADAPTIONSWERTE_.*_LESEN$/.test(job));
        expect(jobs).toHaveLength(4);
        for (const job of jobs) {
            const read = await session.readFittedJob('gs20', 0x32, job, () => EMPTY_LEDGER);
            expect(read?.decoded, session.lastError() ?? job).toMatchObject({
                stopped: null, status: 'OKAY', rawValues: [{ name: 'DATEN', hex: Array.from({ length: 16 }, (_, n) => n.toString(16).padStart(2, '0')).join(' ') }],
            });
            expect(read?.decoded?.values).toEqual([]);
        }
    });

    it.each(['ms420ds0', 'ms430ds0', 'bms46ds0', 'bms46ds1'])('reads the independently simulated idle adaptation and speed on %s', async module => {
        practiceCar.idents = { 0x12: identFor(module) };
        const session = sessionFor(module);
        await session.connect('practice');
        const targets = (await loadScanTargets(index)).filter(t => t.address === 0x12);
        await session.scanAll(targets, () => EMPTY_LEDGER);
        const read = await session.readFittedJob(module, 0x12, 'STATUS_LL_ADAPTION', () => EMPTY_LEDGER);
        const expected = readShipped<{ practiceLearned: { expectedIdle: { value: number; unit: string } } }>(module + '.results.json').practiceLearned.expectedIdle;
        expect(read?.decoded?.status, session.getSnapshot().error ?? module).toBe('OKAY');
        const idle = read?.decoded?.values.find(v => v.name === 'STAT_LL_ADAPTION_WERT');
        expect(idle?.unit).toBe(expected.unit);
        expect(idle?.value).toBeCloseTo(expected.value, 5);
        await session.disconnect();
        await session.connect('practice');
        expect(await session.readFittedJob(module, 0x12, 'STATUS_LL_ADAPTION', () => EMPTY_LEDGER)).toBeNull();
        await session.readIdent();
        expect((await session.readFittedJob(module, 0x12, 'STATUS_LL_ADAPTION', () => EMPTY_LEDGER))?.decoded?.status).toBe('OKAY');
        expect(await session.readVehicleState()).toBe('parked');
        practiceCar.speedKmh = 23;
        expect(await session.readVehicleState()).toBe('moving');
    });

    it('runs a SERVICE read only for the module found by a scan of this connection', async () => {
        const s = sessionFor('mss54');
        await s.connect('practice');
        const read = (module: string, job = 'STATUS_DIGITAL') => s.readFittedJob(module, 0x12, job, () => EMPTY_LEDGER);
        expect(await read('mss54')).toBeNull();
        const targets = (await loadScanTargets(index)).filter(t => t.address === 0x12);
        await s.scanAll(targets, () => EMPTY_LEDGER);
        expect(await read('ms430ds0')).toBeNull();
        expect(await read('mss54', 'FS_LOESCHEN')).toBeNull();
        expect(await read('mss54')).toMatchObject({ jobId: 'STATUS_DIGITAL', error: null });
        await s.disconnect();
        await s.connect('practice');
        // The scan stays for the list and the assistant (a module switch is DISCONNECT, CONNECT),
        // but a scan of another connection does not vouch for this one.
        expect(s.getSnapshot().scan?.results.some(r => Number(r.address) === 0x12)).toBe(true);
        expect(s.getSnapshot().scanLive).toBe(false);
        expect(await read('mss54')).toBeNull();
        await s.scanAll(targets, () => EMPTY_LEDGER);
        expect(s.getSnapshot().scanLive).toBe(true);
        expect(await read('mss54')).toMatchObject({ jobId: 'STATUS_DIGITAL', error: null });
    });

    it('keeps DDE3 identification when this ECU has no released fault reader', async () => {
        practiceCar.idents = { 0x12: identFor('dde30ds0') };
        const s = sessionFor('dde30ds0');
        await s.connect('practice');
        const targets = (await loadScanTargets(index)).filter(t => t.address === 0x12);
        const scan = await s.scanAll(targets, () => EMPTY_LEDGER);
        expect(scan?.results[0]).toMatchObject({ outcome: 'identified', variant: { moduleId: 'dde30ds0' } });
        expect(scan?.results[0]?.faults).toBeUndefined();
        const start = s.getSnapshot().log.length;
        expect(await s.readVehicleState()).toBe('unknown');
        expect(s.getSnapshot().log.slice(start).some(line => line.text.includes('Speed preflight (DME block'))).toBe(false);
    });

    it('records the DSC MK60’s wheel speeds, its KWP-shaped frame built by its own code, and judges them in PROBE', async () => {
        const channel = 'dsc_mk60:STATUS_RADGESCHWINDIGKEIT:STAT_RAD_GESCHW_VL_WERT';
        const s = sessionFor('mss54');
        await s.connect('practice');
        await s.readIdent();
        const steering = 'dsc_mk60:STATUS_CAN_LWS_1_LESEN:STAT_LENKWINKEL_WERT';
        const { reads, unknown } = await moduleLogReads([channel, steering], (m) => (m === 'dsc_mk60' ? 0xb8 : null));
        expect(unknown).toEqual([]);
        expect(reads[0]).toMatchObject({ kwp: true, telegram: { hex: 'b8 29 f1 02 21 07 44' } });
        const angles: (number | null)[] = [];
        const before = practiceCar.wire.length;
        const samples: (number | null)[] = [];
        await new Promise<void>((resolve, reject) => {
            s.startLog([], (sample) => {
                samples.push((sample.values as Record<string, number | null>)[channel] ?? null);
                angles.push((sample.values as Record<string, number | null>)[steering] ?? null);
                if (samples.length === 2) s.stopLog();
            }, (failure) => (failure ? reject(new Error(failure)) : resolve()), { reads, ledger: () => EMPTY_LEDGER });
            if (s.getSnapshot().state !== 'logging') reject(new Error(s.lastError() ?? 'not logging'));
        });
        expect(samples).toHaveLength(2);
        expect(samples).toEqual([0, 0]);
        expect(angles).toEqual([0, 0]);
        // The frame on the wire is the agreed one, to the DSC's KWP target behind 0xB8.
        expect(practiceCar.wire.slice(before).filter((f) => f.hex === 'b8 29 f1 02 21 07 44').length).toBeGreaterThanOrEqual(2);
        const steps = [{ n: 1, kind: 'sample' as const, do: 'Wheel speeds', channels: [channel] }];
        const modules = await loadProbeModules(steps, index);
        let measured = 0;
        // Rolling at 42 km/h, the wheel speeds are read while moving (the owner's table: status values).
        practiceCar.speedKmh = 42;
        const run = await s.startProbe({ id: 'wheels', v: 1, steps, judge: [{ id: 'vl', channel, stat: 'mean', op: '>', value: 41.9, provenance: 'program' }] },
            { module: (m) => modules.get(m) ?? null, ledger: () => EMPTY_LEDGER, onSample: () => { if (++measured === 2) s.stopLog(); } });
        expect(run?.samples.length, s.lastError() ?? '').toBe(2);
        expect(run?.judges[0]).toMatchObject({ pass: true, n: 2 });
    }, 20000);

    it('reads the DSC MK60’s steering offset and wheel speeds as PROBE read steps, by its own code', async () => {
        const s = sessionFor('mss54');
        await s.connect('practice');
        await s.readIdent();
        practiceCar.speedKmh = 0;
        const steps = [
            { n: 1, kind: 'read' as const, do: 'Steering offset', module: 'dsc_mk60', job: 'STATUS_SENSOREN_OFFSET', when: 'any' as const },
            { n: 2, kind: 'read' as const, do: 'Wheel speeds', module: 'dsc_mk60', job: 'STATUS_RADGESCHWINDIGKEIT', when: 'any' as const },
        ];
        const modules = await loadProbeModules(steps, index);
        const run = await s.startProbe({ id: 'dsc', v: 1, steps }, { module: (m) => modules.get(m) ?? null, ledger: () => EMPTY_LEDGER, onSample: () => undefined });
        expect(run?.steps.map((x) => x.state), s.lastError() ?? '').toEqual(['done', 'done']);
        const wheels = run?.exchanges.find((x) => x.what === 'STATUS_RADGESCHWINDIGKEIT' && x.outcome === 'ok');
        expect(wheels?.request).toBe('b8 29 f1 02 21 07 44');
        expect(wheels?.values?.find((v) => v.name === 'STAT_RAD_GESCHW_VL_WERT')?.value).toBe(0);
    });

    it('says a pulled cable from two silent beats in a row, and keeps a silence an operation started during (IJ04)', async () => {
        const s = sessionFor('smg2');
        await s.connect('practice');
        await s.readIdent();
        s.setWatch(true);
        practiceCar.lineDown = true;
        const waitLost = async (ms: number) => {
            for (let t = 0; t < ms && !s.getSnapshot().lineLost; t += 20) await new Promise((r) => setTimeout(r, 20));
            return s.getSnapshot().lineLost;
        };
        // One tick: the miss is asked again at once, so no second tick is needed.
        s.heartbeat();
        expect(await waitLost(8000)).toBe(true);
        practiceCar.lineDown = false;
        s.heartbeat();
        for (let t = 0; t < 4000 && s.getSnapshot().lineLost; t += 20) await new Promise((r) => setTimeout(r, 20));
        expect(s.getSnapshot().lineLost).toBe(false);

        // A beat in flight when an operation begins (an output's time-out stop): its silence still counts.
        practiceCar.lineDown = true;
        s.heartbeat();
        await new Promise((r) => setTimeout(r, 5));
        // The operation's own silence is the second: the line is said lost when it ends, not two beats later.
        await s.readIdent();
        expect(s.getSnapshot().lineLost).toBe(true);
        s.setWatch(false);
        practiceCar.lineDown = false;
    }, 30000);

    describe('a stop nobody answered, after a reconnect (owner, 2026-12-29)', () => {
        const STOP = '32 07 0c 05 00 00 3c';
        const permit = { kind: 'stop' as const, moduleId: 'smg2', jobId: 'STEUERN_STELLGLIED', hex: STOP, engine: null, issuedAt: 0 };
        const stops = () => practiceCar.wire.filter((f) => f.hex === STOP).length;
        /** SMG II answered while the part was on; then the link was closed. */
        const was = async () => {
            const s = sessionFor('smg2');
            await s.connect('practice');
            expect(s.identityNow('smg2')).toBeNull();
            await s.readIdent();
            const id = s.identityNow('smg2') ?? (() => { throw new Error('no identity'); })();
            await s.disconnect();
            expect(s.identityNow('smg2')).toBeNull();
            return { s, id };
        };
        it('goes to the module that identifies itself the same', async () => {
            const { s, id } = await was();
            await s.connect('practice');
            const r = await s.stopAgain('STEUERN_STELLGLIED', STOP, permit, id);
            expect(r, s.lastError() ?? '').toMatchObject({});
            expect(r).not.toBe('not-same');
            expect(stops()).toBe(1);
        });
        it('does not go to an SMG II that identifies itself otherwise', async () => {
            const { s, id } = await was();
            practiceCar.idents = { ...practiceCar.idents, 0x32: { hw: '2F', diag: '01' } };
            await s.connect('practice');
            expect(await s.stopAgain('STEUERN_STELLGLIED', STOP, permit, id)).toBe('not-same');
            expect(stops()).toBe(0);
        });
        it('does not cross from the car to PRACTICE, to another module, or carry a start', async () => {
            const { s, id } = await was();
            await s.connect('practice');
            const before = practiceCar.wire.length;
            expect(await s.stopAgain('STEUERN_STELLGLIED', STOP, permit, { ...id, mode: 'vehicle' })).toBe('not-same');
            expect(await s.stopAgain('STEUERN_STELLGLIED', STOP, permit, { ...id, moduleId: 'gs20' })).toBe('not-same');
            expect(await s.stopAgain('STEUERN_STELLGLIED', STOP, { ...permit, kind: 'run' }, id)).toBe('not-same');
            expect(practiceCar.wire.length).toBe(before);
        });
        it('waits for a module that says nothing yet, and goes when it speaks on the same link', async () => {
            const { s, id } = await was();
            practiceCar.lineDown = true;
            await s.connect('practice');
            expect(await s.stopAgain('STEUERN_STELLGLIED', STOP, permit, id)).toBe('no-answer');
            expect(s.getSnapshot()).toMatchObject({ lineLost: true, lineReturns: 0 });
            practiceCar.lineDown = false;
            for (let t = 0; t < 4000 && s.getSnapshot().lineLost; t += 100) {
                s.heartbeat();
                await new Promise((r) => setTimeout(r, 100));
            }
            expect(s.getSnapshot()).toMatchObject({ lineLost: false, lineReturns: 1 });
            expect(stops()).toBe(0);
            expect(await s.stopAgain('STEUERN_STELLGLIED', STOP, permit, id)).toMatchObject({});
            expect(stops()).toBe(1);
        }, 30000);
        it('is counted as unanswered when the line is back before it was called lost, and once', async () => {
            const { s } = await was();
            await s.connect('practice');
            await s.readIdent();
            s.setWatch(true);
            const beats = async () => {
                for (let i = 0; i < 10; i++) {
                    s.heartbeat();
                    await new Promise((r) => setTimeout(r, 50));
                }
            };
            practiceCar.lineDown = true;
            expect(await s.runRead('STEUERN_STELLGLIED', STOP, 'none', permit)).toBeNull();
            practiceCar.lineDown = false;
            expect(s.getSnapshot()).toMatchObject({ lineLost: false, lineReturns: 0 });
            await beats();
            expect(s.getSnapshot().lineReturns).toBe(1);
            // The module answers its beat and not its stop: said once, not for ever.
            practiceCar.inject.push({ to: 0x32, ctrl: 0x0c, kind: 'silent', times: 99 });
            expect(await s.runRead('STEUERN_STELLGLIED', STOP, 'none', permit)).toBeNull();
            await beats();
            expect(s.getSnapshot().lineReturns).toBe(1);
            s.setWatch(false);
        }, 60000);
        it('knows a module at an address no rule tells apart by its IDENT on the heartbeat', async () => {
            const s = sessionFor('ihka46');
            await s.connect('practice');
            await s.readFaults();
            s.setWatch(true);
            for (let i = 0; i < 100 && !s.identityNow('ihka46'); i++) {
                s.heartbeat();
                await new Promise((r) => setTimeout(r, 20));
            }
            s.setWatch(false);
            expect(s.identityNow('ihka46')).not.toBeNull();
        });
    });

    it('reads the speed on the heartbeat while a parked-only screen is open, quietly', async () => {
        const s = sessionFor('mss54');
        await s.connect('practice');
        await s.readIdent();
        practiceCar.speedKmh = 30;
        const logBefore = s.getSnapshot().log.length;
        s.setWatchMotion(true);
        s.heartbeat();
        for (let i = 0; i < 50 && s.getSnapshot().motion !== 'moving'; i++) await new Promise((r) => setTimeout(r, 20));
        expect(s.getSnapshot().motion).toBe('moving');
        expect(s.getSnapshot().vehicleState?.speedKmh).toBe(30);
        // Not an operation: the state never left `connected`, and the comms log was not told.
        expect(s.getSnapshot().state).toBe('connected');
        expect(s.getSnapshot().log.slice(logBefore).some((l) => /Speed preflight/.test(l.text))).toBe(false);
        // On a connection opened on another module (the DSC), the DME is identified first, as a preflight does.
        const dsc = sessionFor('dsc_mk60');
        await dsc.connect('practice');
        dsc.setWatchMotion(true);
        dsc.heartbeat();
        for (let i = 0; i < 50 && dsc.getSnapshot().motion !== 'moving'; i++) await new Promise((r) => setTimeout(r, 20));
        expect(dsc.getSnapshot().motion).toBe('moving');
        dsc.setWatchMotion(false);
        await dsc.disconnect();
        // Off again: the heartbeat reads no speed.
        s.setWatchMotion(false);
        const wire = practiceCar.wire.length;
        s.heartbeat();
        s.heartbeat();
        await new Promise((r) => setTimeout(r, 200));
        expect(practiceCar.wire.slice(wire).some((f) => f.to === 0x12 && f.hex.startsWith('12 05 0b 13'))).toBe(false);
    });

    it('records another module also when the recording begins over a heartbeat', async () => {
        const channel = 'smg2:STATUS_IO_LESEN:STAT_PHYD_WERT';
        const s = sessionFor('mss54');
        await s.connect('practice');
        await s.readIdent();
        const { reads } = await moduleLogReads([channel], () => 0x32);
        // The beat is still waiting for its answer when SMG II would be asked which module it is.
        practiceCar.inject = [{ to: 0x12, kind: 'slow', delayMs: 300, times: 1 }];
        s.heartbeat();
        await new Promise((r) => setTimeout(r, 5));
        const values: (number | null | undefined)[] = [];
        await new Promise<void>((resolve, reject) => {
            s.startLog(['3:n' as ChannelId], (sample) => {
                values.push((sample.values as Record<string, number | null>)[channel]);
                s.stopLog();
            }, (failure) => (failure ? reject(new Error(failure)) : resolve()), { reads, ledger: () => EMPTY_LEDGER });
        });
        expect(values[0]).toBeGreaterThan(50);
    });

    it('begins a PROBE run over a heartbeat, and still reads another module', async () => {
        const channel = 'smg2:STATUS_IO_LESEN:STAT_PHYD_WERT';
        const s = sessionFor('mss54');
        await s.connect('practice');
        await s.readIdent();
        const steps = [{ n: 1, kind: 'sample' as const, do: 'Pressure', channels: [channel] }];
        const modules = await loadProbeModules(steps, index);
        practiceCar.inject = [{ to: 0x12, kind: 'slow', delayMs: 300, times: 1 }];
        s.heartbeat();
        await new Promise((r) => setTimeout(r, 5));
        const run = await s.startProbe({ id: 'beat', v: 1, steps },
            { module: (m) => modules.get(m) ?? null, ledger: () => EMPTY_LEDGER, onSample: () => s.stopLog() });
        expect(run?.samples[0]?.values[channel], s.lastError() ?? '').toBeGreaterThan(50);
    });

    describe('with thirteen faults in the DME, two more than one answer holds', () => {
        const PAGES = ['12 05 04 00 13', '12 05 04 01 12', '12 05 04 0c 1f'];
        const codes = Array.from({ length: 13 }, (_, i) => i + 1);
        const faultReads = () => practiceCar.wire.filter((f) => f.to === 0x12 && f.hex.startsWith('12 05 04')).map((f) => f.hex);
        const connected = async () => {
            practiceCar.dmeFaults = codes.map((code) => ({ code, type: 0x41, frequency: 1 }));
            const s = sessionFor('mss54');
            await s.connect('practice');
            await s.readIdent();
            return s;
        };

        it('DIAGNOSIS reads them all', async () => {
            const s = await connected();
            await s.readFaults();
            expect(s.getSnapshot().faults?.map((f) => [f.number, f.errorCode])).toEqual(codes.map((c) => [c, c]));
            expect(faultReads()).toEqual(PAGES);
        });

        it('DIAGNOSIS shows what came and says that the rest did not, when the second page is refused', async () => {
            const s = await connected();
            practiceCar.inject = [{ to: 0x12, ctrl: 0x04, data: '0c', kind: 'negative', times: 99 }];
            expect(await s.readFaults()).toBeNull();
            expect(s.getSnapshot().faults).toHaveLength(11);
            expect(s.lastError()).toBeTruthy();
        });

        it('the scan of all modules reads them all', async () => {
            const s = await connected();
            const run = await s.scanAll((await loadScanTargets(index)).filter((t) => t.address === 0x12), () => EMPTY_LEDGER);
            expect((run?.results[0].decoded as { errorCode: number }[]).map((f) => f.errorCode)).toEqual(codes);
            expect(faultReads()).toEqual(PAGES);
        });

        it('PROBE reads them all', async () => {
            const s = await connected();
            const steps = [{ n: 1, kind: 'faults' as const, do: 'DME faults', module: 'mss54', when: 'parked' as const }];
            const modules = await loadProbeModules(steps, index);
            const run = await s.startProbe({ id: 'faults', v: 1, steps },
                { module: (m) => modules.get(m) ?? null, ledger: () => EMPTY_LEDGER, onSample: () => undefined });
            expect(run?.exchanges.filter((x) => x.what === 'FS_LESEN').map((x) => x.request)).toEqual(PAGES);
            expect(run?.exchanges.at(-1)?.faults).toHaveLength(13);
        });
    });

    it.each(['mss54', 'ms430ds0', 'ms420ds0', 'dde30ds0', 'bms43ds0', 'bms46ds0', 'bms46ds1'])('%s logs the identified ECU and judges its native RPM in PROBE', async id => {
        const mss54 = id === 'mss54';
        const channel = mss54 ? '3:n' : `${id}:STATUS_MOTORDREHZAHL:STAT_MOTORDREHZAHL_WERT`;
        practiceCar.idents = { 0x12: identFor(id) };
        practiceCar.engineRunning = true;
        const s = sessionFor(id);
        await s.connect('practice');
        await s.readIdent();
        expect(s.getSnapshot().fitment.get(0x12)?.moduleId).toBe(id);
        const { reads, unknown } = await moduleLogReads(mss54 ? [] : [channel], () => 0x12);
        expect(unknown).toEqual([]);
        const samples: number[] = [];
        await new Promise<void>((resolve, reject) => {
            s.startLog(mss54 ? [channel as ChannelId] : [], sample => {
                const value = (sample.values as Record<string, number>)[channel];
                if (typeof value === 'number') samples.push(value);
                s.stopLog();
            }, failure => failure ? reject(new Error(failure)) : resolve(), { reads, ledger: () => EMPTY_LEDGER });
            if (s.getSnapshot().state !== 'logging') reject(new Error(s.lastError() ?? 'not logging'));
        });
        expect(samples).toHaveLength(1);
        expect(samples[0]).toBeGreaterThan(750);
        expect(samples[0]).toBeLessThan(900);
        const steps = [{ n: 1, kind: 'sample' as const, do: 'RPM', channels: [channel] }];
        const modules = await loadProbeModules(steps, index);
        let measured = 0;
        const run = await s.startProbe({ id: 'rpm', v: 1, steps, judge: [{ id: 'rpm', channel, stat: 'mean', op: '>', value: 750, provenance: 'program' }] },
            { module: m => modules.get(m) ?? null, ledger: () => EMPTY_LEDGER, onSample: () => { if (++measured === 3) s.stopLog(); } });
        expect(run?.samples.length, s.lastError() ?? '').toBe(3);
        expect(run?.judges[0]).toMatchObject({ pass: true, n: 3 });
        if (!mss54) {
            expect(run!.samples.every(sample => Object.keys(sample.values).every(c => c.startsWith(id + ':')))).toBe(true);
            const incompatible = await s.startProbe({ id: 'wrong', v: 1, steps: [{ ...steps[0], channels: ['3:n'] }] },
                { module: () => null, ledger: () => EMPTY_LEDGER, onSample: () => s.stopLog() });
            expect(incompatible).toBeNull();
            const table = readShipped<SgbdResultsTable>(`${id}.results.json`);
            expect(telemetryValues(table, 'STATUS_MOTORDREHZAHL', reads[0].telegram!.hex,
                answerFrame(0x12, 0xa0, new Uint8Array([4])))).toEqual([]);
        }
    });

    it('reads the DME fault memory, decoded', async () => {
        const s = sessionFor('mss54');
        await s.connect('practice');
        const faults = await s.readFaults();
        expect(Array.isArray(faults)).toBe(true);
        expect(s.getSnapshot().faults?.length).toBe(practiceCar.dmeFaults.length);
    });

    it('sends nothing that must wait for a stationary car while the car is moving', async () => {
        const s = sessionFor('mss54');
        await s.connect('practice');
        practiceCar.speedKmh = 40;
        const cleared = await s.clearFaults();
        expect(cleared).toBeNull();
        expect(s.lastError()).toMatch(/not sent — the car could not be shown to be stationary \(moving\)/);
        // The same refusal as a shape, with the speed the DME gave (for SUITE's maintenance_car_run).
        expect(s.lastNotSent()).toMatchObject({ reason: 'moving', measured: { motion: 'moving', speedKmh: 40 } });
        s.clearError();
        expect(s.lastNotSent()).toBeNull();
        expect(s.getSnapshot().state).toBe('connected');
    });

    it('refuses an operation for a module other than the one the link was opened for', async () => {
        const s = sessionFor('mss54');
        await s.connect('practice');
        const smg = index.modules.find((m) => m.id === 'smg2')!;
        s.setTarget(moduleProtocol('smg2', smg.address, readShipped<TelegramTable>('smg2.telegrams.json')));
        expect(await s.readIdent()).toBeNull();
        expect(s.lastError()).toMatch(/The module changed under an open link/);
    });

    it('keeps a snapshot until something changes, so a screen re-renders only on a change', async () => {
        const s = sessionFor('mss54');
        const before = s.getSnapshot();
        s.clearError();
        expect(s.getSnapshot()).toBe(before);
        await s.connect('practice');
        expect(s.getSnapshot()).not.toBe(before);
    });

    describe('a job that drives something (owner, 2026-11-15)', () => {
        /** An MSS54 job the owner decided to run, with a certain frame and no arguments, and its verdict in PRACTICE. */
        const drive = (pred: (j: EcuProfile['jobs'][number]) => boolean = () => true) => {
            const profile = readShipped<EcuProfile>('mss54.jobs.json');
            const tables = readShipped<TelegramTable>('mss54.telegrams.json');
            for (const job of profile.jobs) {
                if (!pred(job)) continue;
                const v = mayActuate(job, bestTelegram(tables, job.id), EMPTY_LEDGER, { moduleId: 'mss54', mode: 'practice', motion: 'parked', group: 'engine' });
                if (v.allowed && v.actuation && decisionFor('mss54', job, 'engine').how === 'run') return { job, v };
            }
            throw new Error('no such job');
        };

        it('runs in PRACTICE with its permit, measures the battery and engine first, and counts as practised', async () => {
            const practised: string[] = [];
            const s = new LinkSession({ target: moduleProtocol('mss54', 0x12, readShipped<TelegramTable>('mss54.telegrams.json')), onPracticed: (p) => practised.push(p.jobId) });
            opened.push(s);
            await s.connect('practice');
            const { job, v } = drive((j) => !j.preconditions.includes('engine_off'));
            const permit = permitFor(v, 'mss54', job.id, Date.now())!;
            const r = await s.runRead(job.id, v.telegram.hex, v.requires, permit);
            expect(r, s.lastError() ?? '').not.toBeNull();
            expect(practised).toEqual([job.id]);
            expect(s.getSnapshot().log.some((l) => /Battery and engine preflight/.test(l.text))).toBe(true);
        });

        it('sends nothing on a permit for another frame, a weak battery, or an engine its SGBD wants stopped', async () => {
            const s = sessionFor('mss54');
            await s.connect('practice');
            const { job, v } = drive((j) => j.preconditions.includes('engine_off'));
            const permit = permitFor(v, 'mss54', job.id, Date.now())!;
            expect(await s.runRead(job.id, '12 05 0b 03 1f', v.requires, permit)).toBeNull();
            expect(s.lastError()).toMatch(/the permit does not cover this frame/);
            expect(s.lastNotSent()).toMatchObject({ reason: 'permission', what: job.id });
            // The practice car idles: an engine-off job is not sent.
            expect(await s.runRead(job.id, v.telegram.hex, v.requires, permit)).toBeNull();
            expect(s.lastError()).toMatch(/asks for the engine stopped/);
            expect(s.lastNotSent()).toMatchObject({ reason: 'engine', measured: { engineWanted: 'off' } });
            expect(s.lastNotSent()?.measured.voltageV).toBeGreaterThanOrEqual(12);
            expect(s.lastNotSent()?.measured.rpm).toBeGreaterThan(0);
            practiceCar.engineRunning = false;
            practiceCar.batteryV = 11.4;
            expect(await s.runRead(job.id, v.telegram.hex, v.requires, permit)).toBeNull();
            expect(s.lastError()).toMatch(/battery reads 11\.4 V, under 12 V/);
            expect(s.lastNotSent()).toMatchObject({ reason: 'voltage', measured: { voltageV: 11.4, minVoltageV: 12 } });
            practiceCar.batteryV = 12.6;
            expect(await s.runRead(job.id, v.telegram.hex, v.requires, permit)).not.toBeNull();
        });

        it('asks a running thing again without measuring, and releases it whatever is measured', async () => {
            const s = sessionFor('mss54');
            await s.connect('practice');
            const { job, v } = drive((j) => j.preconditions.includes('engine_off'));
            const run = permitFor(v, 'mss54', job.id, Date.now())!;
            const before = s.getSnapshot().log.length;
            // The engine idles, which the run itself would refuse: a re-ask and a release are not held back by it.
            expect(await s.runRead(job.id, v.telegram.hex, 'parked', { ...run, kind: 'follow' })).not.toBeNull();
            expect(await s.runRead(job.id, v.telegram.hex, 'none', { ...run, kind: 'stop' })).not.toBeNull();
            expect(s.getSnapshot().log.slice(before).some((l) => /preflight/.test(l.text))).toBe(false);
        });

        it('sends a start with no stop in hand once when nothing answers, says the part may be on, and stops at once behind it', async () => {
            const s = sessionFor('mss54');
            await s.connect('practice');
            const { job, v } = drive((j) => !j.preconditions.includes('engine_off'));
            const run = permitFor(v, 'mss54', job.id, Date.now())!;
            const [, , ctrl] = v.telegram.hex.split(' ').map((b) => parseInt(b, 16));
            practiceCar.inject.push({ to: 0x12, ctrl, kind: 'silent', times: 1 });
            expect(await s.runRead(job.id, v.telegram.hex, v.requires, run)).toBeNull();
            const starts = () => practiceCar.wire.filter((f) => f.hex === v.telegram.hex.toLowerCase());
            expect(starts()).toHaveLength(1);
            expect(s.lastRunUnanswered()).toBe(true);
            const before = practiceCar.wire.length;
            expect(await s.runRead(job.id, v.telegram.hex, 'none', { ...run, kind: 'stop' })).not.toBeNull();
            expect(s.lastRunUnanswered()).toBe(false);
            const sent = practiceCar.wire.slice(before).map((f) => f.hex);
            // The stop, the identity (an empty answer would prove nothing after a drive), the stop again.
            expect(sent).toEqual([v.telegram.hex.toLowerCase(), '12 04 00 16', v.telegram.hex.toLowerCase()]);
        }, 20_000);

        it('asks a start whose stop is in hand again by itself, so one lost answer is not a second press', async () => {
            const s = sessionFor('mss54');
            await s.connect('practice');
            const { job, v } = drive((j) => !j.preconditions.includes('engine_off'));
            const run = { ...permitFor(v, 'mss54', job.id, Date.now())!, held: true as const };
            const [, , ctrl] = v.telegram.hex.split(' ').map((b) => parseInt(b, 16));
            practiceCar.inject.push({ to: 0x12, ctrl, kind: 'silent', times: 1 });
            expect(await s.runRead(job.id, v.telegram.hex, v.requires, run)).not.toBeNull();
            expect(practiceCar.wire.filter((f) => f.hex === v.telegram.hex.toLowerCase())).toHaveLength(2);
            expect(s.lastRunUnanswered()).toBe(false);
        }, 20_000);

        it('asks the fault clear again by itself when one answer is lost', async () => {
            const s = sessionFor('mss54');
            await s.connect('practice');
            await s.readIdent();
            practiceCar.inject.push({ to: 0x12, ctrl: 0x05, kind: 'silent', times: 1 });
            expect(await s.clearFaults()).not.toBeNull();
            expect(practiceCar.wire.filter((f) => f.to === 0x12 && f.hex.startsWith('12 04 05'))).toHaveLength(2);
        }, 20_000);
    });
});
