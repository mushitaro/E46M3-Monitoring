import { describe, expect, it } from 'vitest';
import { jobIndex, type EcuProfile } from '../ecuCatalog.ts';
import { EMPTY_LEDGER, type Ledger } from '../ledger.ts';
import { bestTelegram, type TelegramTable } from '../telegrams.ts';
import { HAVE_SHIPPED_DATA, readShipped, readShippedTable } from '../testing/shipped.ts';
import { heldRead, isModuleChannel, moduleChannels, moduleLogGate, moduleLogHeldValues, moduleLogHeldWants, moduleLogKwpValues, moduleLogReads, moduleLogValues, type ModuleLogRead } from './logChannels.ts';
import type { SgbdResultsTable } from './results.ts';

describe('module channel names', () => {
    it('are module:JOB:RESULT, and not the DME’s or RAM’s', () => {
        expect(isModuleChannel('smg2:STATUS_IO_LESEN:STAT_MOTORDREHZAHL_WERT')).toBe(true);
        expect(isModuleChannel('3:n')).toBe(false);
        expect(isModuleChannel('ram:FFD1A2')).toBe(false);
    });
});

describe.skipIf(!HAVE_SHIPPED_DATA)('SMG II as DATALOG channels', () => {
    const profile = HAVE_SHIPPED_DATA ? readShipped<EcuProfile>('smg2.jobs.json') : null;
    const telegrams = HAVE_SHIPPED_DATA ? readShippedTable('smg2') : null;
    const results = HAVE_SHIPPED_DATA ? readShipped<SgbdResultsTable>('smg2.results.json') : null;
    const d = () => ({ address: 0x32, profile: profile!, jobs: jobIndex(profile!), telegrams: telegrams!, results: results! });

    it('offers the numbers of the argument-free reads, named and with the unit the job’s own code gives', () => {
        const list = moduleChannels('smg2', d());
        const rpm = list.find((c) => c.channel === 'smg2:STATUS_IO_LESEN:STAT_MOTORDREHZAHL_WERT');
        expect(rpm).toMatchObject({ module: 'smg2', job: 'STATUS_IO_LESEN', unit: '1/min' });
        expect(rpm!.name).not.toBe('');
        // The learned values take an argument: not a DATALOG channel.
        expect(list.some((c) => c.job === 'ADAPTIONSWERTE_LESEN')).toBe(false);
        expect(list.every((c) => !c.result.endsWith('_EINH') && c.result !== 'JOB_STATUS')).toBe(true);
    });

    const read = (): ModuleLogRead => ({
        module: 'smg2',
        address: 0x32,
        job: jobIndex(profile!).get('STATUS_IO_LESEN')!,
        telegram: bestTelegram(telegrams!, 'STATUS_IO_LESEN'),
        results: results!,
        wanted: new Set(['STAT_MOTORDREHZAHL_WERT']),
    });

    it('goes parked, moving and unmeasured: the owner decided status values are read while moving (2026-11-15)', () => {
        const frame = { frame: Uint8Array.from([0x32, 0x05, 0x0b, 0x03, 0x3f]) };
        for (const motion of ['parked', 'moving', 'unknown'] as const) expect(moduleLogGate(read(), EMPTY_LEDGER, motion)).toEqual(frame);
        // A withdrawal still stops it.
        const killed: Ledger = { ...EMPTY_LEDGER, records: { 'smg2:STATUS_IO_LESEN': { id: 'smg2:STATUS_IO_LESEN', status: 'revoked', reason: 'x' } } };
        expect(moduleLogGate(read(), killed, 'moving')).toEqual({ refused: 'run_block_revoked' });
    });

    it('takes the wanted value from the answer', () => {
        const payload = new Uint8Array(128);
        payload[0] = 0x0b;
        payload[1] = 0xb8;
        const v = moduleLogValues(read(), Uint8Array.from([0x32, 0x05, 0x0b, 0x03, 0x3f]), { address: 0x32, length: 132, controlOrStatus: 0xa0, payload, checksum: 0 });
        expect(v).toEqual({ 'smg2:STATUS_IO_LESEN:STAT_MOTORDREHZAHL_WERT': 3000 });
    });
});

describe.skipIf(!HAVE_SHIPPED_DATA)('the DSC MK60 (KWP-on-DS2) as DATALOG channels', () => {
    const profile = HAVE_SHIPPED_DATA ? readShipped<EcuProfile>('dsc_mk60.jobs.json') : null;
    const telegrams = HAVE_SHIPPED_DATA ? readShippedTable('dsc_mk60') : null;
    const results = HAVE_SHIPPED_DATA ? readShipped<SgbdResultsTable>('dsc_mk60.results.json') : null;
    const d = () => ({ address: 0xb8, profile: profile!, jobs: jobIndex(profile!), telegrams: telegrams!, results: results! });
    const kwpAnswer = (data: number[]) => {
        const head = [0xb8, 0xf1, 0x29, data.length, ...data];
        return Uint8Array.from([...head, head.reduce((x, b) => x ^ b, 0)]);
    };

    it('offers the wheel speeds and the sensors, read by the frames its own code and EdiabasLib build alike', () => {
        const list = moduleChannels('dsc_mk60', d());
        for (const c of ['STATUS_RADGESCHWINDIGKEIT:STAT_RAD_GESCHW_VL_WERT', 'STATUS_RADGESCHWINDIGKEIT:STAT_RAD_GESCHW_HR_WERT', 'STATUS_SENSOREN_OFFSET:STAT_OFFSET_LENKWINKEL_WERT',
            // A CAN read whose code asks again while its first data byte is 0: its unit from an answer of ones.
            'STATUS_CAN_LWS_1_LESEN:STAT_LENKWINKEL_WERT', 'STATUS_CAN_DME_1_LESEN:STAT_MOTORDREHZAHL_WERT'])
            expect(list.map((x) => x.channel)).toContain(`dsc_mk60:${c}`);
        // The steering's left and right maximum reads until the wheel has been turned both ways (its own code
        // asks the same frame again and again): one answer cannot give it, a recording can (J1-5, 2026-12-05).
        const held = list.filter((x) => x.job === 'STATUS_LWS_LI_RE_MAX');
        expect(held.map((x) => [x.result, x.unit])).toEqual([['STAT_LENKWINKEL_WERT_LI_MAX', 'Grad'], ['STAT_LENKWINKEL_WERT_RE_MAX', 'Grad']]);
        expect(list.find((x) => x.channel === 'dsc_mk60:STATUS_SENSOREN_OFFSET:STAT_OFFSET_LENKWINKEL_WERT')?.unit).toBe('Grad');
    });

    // scenarios/capabilities.json says dsc.wheel-speeds and dsc.sensors are built: these are the channels it means.
    it('offers all four wheel speeds, the yaw rate, the lateral acceleration, both circuit pressures and the steering angle', () => {
        const list = moduleChannels('dsc_mk60', d());
        const unit = (c: string) => list.find((x) => x.channel === `dsc_mk60:${c}`)?.unit;
        for (const wheel of ['VL', 'VR', 'HL', 'HR'])
            expect(list.map((x) => x.channel)).toContain(`dsc_mk60:STATUS_RADGESCHWINDIGKEIT:STAT_RAD_GESCHW_${wheel}_WERT`);
        for (const c of ['STATUS_SENSOREN:STAT_DRUCKSENSOR_DRUCKSTANGENKREIS_DRUCK_WERT', 'STATUS_SENSOREN:STAT_DRUCKSENSOR_SCHWIMMKREIS_DRUCK_WERT'])
            expect(list.map((x) => x.channel)).toContain(`dsc_mk60:${c}`);
        expect(unit('STATUS_SENSOREN:STAT_DREHRATENSENSOR_GESCHW_WERT')).toBe('Grad/sec');
        expect(unit('STATUS_SENSOREN:STAT_QUERBESCHLEUNIGUNGSSENSOR_WERT')).toBe('g');
        expect(unit('STATUS_CAN_LWS_1_LESEN:STAT_LENKWINKEL_WERT')).toBe('Grad');
    });

    it('sends the agreed KWP frame and reads the whole answer with the job’s own code', async () => {
        expect(bestTelegram(telegrams!, 'STATUS_RADGESCHWINDIGKEIT')?.hex).toBe('b8 29 f1 02 21 07 44');
        const read: ModuleLogRead = { module: 'dsc_mk60', address: 0xb8, job: jobIndex(profile!).get('STATUS_RADGESCHWINDIGKEIT')!, telegram: bestTelegram(telegrams!, 'STATUS_RADGESCHWINDIGKEIT'),
            results: results!, wanted: new Set(['STAT_RAD_GESCHW_VL_WERT']), kwp: true };
        const gate = moduleLogGate(read, EMPTY_LEDGER, 'moving');
        expect(gate).toEqual({ frame: Uint8Array.from([0xb8, 0x29, 0xf1, 0x02, 0x21, 0x07, 0x44]) });
        const zero = moduleLogKwpValues(read, (gate as { frame: Uint8Array }).frame, kwpAnswer([0x61, 0x07, ...new Array(16).fill(0)]));
        expect(zero).toEqual({ 'dsc_mk60:STATUS_RADGESCHWINDIGKEIT:STAT_RAD_GESCHW_VL_WERT': 0 });
        // A refusal is no value.
        expect(moduleLogKwpValues(read, (gate as { frame: Uint8Array }).frame, kwpAnswer([0x7f, 0x21, 0x12]))).toEqual({ 'dsc_mk60:STATUS_RADGESCHWINDIGKEIT:STAT_RAD_GESCHW_VL_WERT': null });
    });

    it('records the steering’s maximum left and right over the run, its own code a send each sample', async () => {
        const telegram = bestTelegram(telegrams!, 'STATUS_LWS_LI_RE_MAX');
        expect(heldRead(results!, 'STATUS_LWS_LI_RE_MAX', telegram!.hex, kwpAnswer([0x62, 0x01, 0xf5, ...new Array(32).fill(1)]))).toBeTruthy();
        // A read that one answer gives is not held.
        expect(heldRead(results!, 'STATUS_CAN_LWS_1_LESEN', bestTelegram(telegrams!, 'STATUS_CAN_LWS_1_LESEN')!.hex, kwpAnswer([0x62, 0x01, 0xf5, ...new Array(32).fill(1)]))).toBeNull();
        const read: ModuleLogRead = { module: 'dsc_mk60', address: 0xb8, job: jobIndex(profile!).get('STATUS_LWS_LI_RE_MAX')!, telegram, results: results!,
            wanted: new Set(['STAT_LENKWINKEL_WERT_LI_MAX', 'STAT_LENKWINKEL_WERT_RE_MAX']), kwp: true, held: { step: null, next: null } };
        const gate = moduleLogGate(read, EMPTY_LEDGER, 'moving');
        // The same frame as the CAN steering read: `22 01 F5`.
        expect(gate).toEqual({ frame: Uint8Array.from([0xb8, 0x29, 0xf1, 0x03, 0x22, 0x01, 0xf5, 0xb5]) });
        const frame = (gate as { frame: Uint8Array }).frame;
        // The angle as the job reads it: a fresh message (1), then 0.04395 ° a step, the top bit of the second byte the sign.
        const angle = (deg: number) => {
            const r = Math.round(Math.abs(deg) / 0.04395);
            return kwpAnswer([0x62, 0x01, 0xf5, 1, r & 0xff, ((r >> 8) & 0x7f) | (deg < 0 ? 0x80 : 0), 0, 0, 0, 0, 0]);
        };
        const samples: Record<string, number | null>[] = [];
        for (let i = 0; i < 60 && !samples.some((x) => x['dsc_mk60:STATUS_LWS_LI_RE_MAX:STAT_LENKWINKEL_WERT_LI_MAX'] !== null); i++) {
            expect(moduleLogHeldWants(read, frame)).toBe(true);
            samples.push(moduleLogHeldValues(read, angle(Math.sin(i / 3) * 500)));
        }
        const last = samples.at(-1)!;
        // Nothing until the job ends (the wheel turned both ways and back), then its own maxima, in degrees.
        expect(samples.slice(0, -1).every((x) => Object.values(x).every((v) => v === null))).toBe(true);
        expect(last['dsc_mk60:STATUS_LWS_LI_RE_MAX:STAT_LENKWINKEL_WERT_LI_MAX']).toBeCloseTo(497.69, 1);
        expect(last['dsc_mk60:STATUS_LWS_LI_RE_MAX:STAT_LENKWINKEL_WERT_RE_MAX']).toBeCloseTo(-499.49, 1);
        // The next sample starts it again.
        expect(read.held?.step).toBeNull();
        expect(moduleLogHeldWants(read, frame)).toBe(true);
        // A frame the job would not send is not wanted.
        expect(moduleLogHeldWants(read, Uint8Array.from([0xb8, 0x29, 0xf1, 0x02, 0x21, 0x07, 0x44]))).toBe(false);
    });

    it('never samples a job that returns the VIN', async () => {
        const { reads, unknown } = await moduleLogReads(['dsc_mk60:IDENT_VIN:VIN'], () => 0xb8);
        expect(reads).toEqual([]);
        expect(unknown).toEqual(['dsc_mk60:IDENT_VIN:VIN']);
    });
});
