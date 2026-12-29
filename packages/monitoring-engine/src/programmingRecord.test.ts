import { existsSync } from 'node:fs';
import path from 'node:path';
import { afterEach, beforeAll, describe, expect, it } from 'vitest';
import { configureEcuData, fetchEcuDataFromPage } from './ecuData.ts';
import type { CatalogJob, EcuProfile } from './ecuCatalog.ts';
import { EMPTY_LEDGER } from './ledger.ts';
import { LinkSession } from './link/session.ts';
import { moduleProtocol } from './moduleProtocol.ts';
import { practiceCar, resetPracticeCar } from './practiceCar.ts';
import { mayRun, programmingRecordFrames, readFramesOf, telegramBytes } from './runGate.ts';
import { agreedFrameFrom, telegramOfAgreed, withAgreedFrames, type JobFramesOracle } from './sgbd/agreedFrame.ts';
import type { SgbdResultsTable } from './sgbd/results.ts';
import { bestTelegram, type TelegramTable } from './telegrams.ts';
import { HAVE_SHIPPED_DATA, readShipped, SHIPPED_DATA } from './testing/shipped.ts';

/**
 * AIF_LESEN reads the programming record where the module says it is. The recorded frames start at
 * address 0, because EdiabasLib's simulation was answered with nothing, so on a car the second frame
 * was refused. The reads now move by the address in the module's answer, and by nothing else.
 */
const RECORDED = ['12 04 0d 1b', '12 09 06 00 00 00 00 2e 33', '12 09 06 00 00 00 2e 2e 1d'];
const answer = (at: number, length = 96) => {
    const d = new Uint8Array(length);
    d.set([at >> 16, (at >> 8) & 0xff, at & 0xff].slice(0, Math.max(0, length - 60)), Math.min(60, length));
    return d;
};

describe('programmingRecordFrames', () => {
    it('moves the recorded reads by the address in the answer', () => {
        const f = programmingRecordFrames('mss54', 'AIF_LESEN', RECORDED, answer(0x07a1f0))!;
        expect(f.map((h) => h.split(' ').slice(2, -1).join(' '))).toEqual(['0d', '06 00 07 a1 f0 2e', '06 00 07 a2 1e 2e']);
        expect(f.every((h) => telegramBytes(h) !== null)).toBe(true);
    });

    it('moves nothing for another job, another module, a short answer, or an address past 24 bits', () => {
        const at = answer(0x07a1f0);
        expect(programmingRecordFrames('mss54', 'IDENT_AIF', RECORDED, at)).toBeNull();
        expect(programmingRecordFrames('ms430ds0', 'IDENT_AIF', RECORDED, at)).toBeNull();
        expect(programmingRecordFrames('zke5', 'AIF_LESEN', RECORDED, at)).toBeNull();
        expect(programmingRecordFrames('mss54', 'AIF_LESEN', RECORDED, answer(0x07a1f0, 62))).toBeNull();
        expect(programmingRecordFrames('mss54', 'AIF_LESEN', RECORDED, answer(0xffffff))).toBeNull();
    });

    it('moves nothing when a recorded frame is anything but a read of one entry', () => {
        const at = answer(0x07a1f0);
        // A memory write (0x07), another length, another module.
        for (const odd of ['12 09 07 00 00 00 00 2e 32', '12 09 06 00 00 00 00 2f 32', '32 09 06 00 00 00 00 2e 13']) {
            expect(telegramBytes(odd), odd).not.toBeNull();
            expect(programmingRecordFrames('mss54', 'AIF_LESEN', [RECORDED[0], odd], at)).toBeNull();
        }
    });
});

const DIVIDE = 'vm-divide.oracle.json';
interface Case { module: string; job: string; exchanges: [string, string][] }

describe.skipIf(!HAVE_SHIPPED_DATA)('AIF_LESEN with the shipped data', () => {
    const oracle = () => readShipped<JobFramesOracle>('job-frames.oracle.json');
    const sessions: LinkSession[] = [];
    beforeAll(() => {
        configureEcuData(async (file) => {
            const there = existsSync(path.join(SHIPPED_DATA, file));
            return { ok: there, status: there ? 200 : 404, json: async () => (there ? readShipped<unknown>(file) : null) };
        });
        return () => configureEcuData(fetchEcuDataFromPage);
    });
    afterEach(async () => {
        for (const s of sessions.splice(0)) {
            await s.disconnect();
            s.dispose();
        }
        resetPracticeCar();
    });

    it.skipIf(!existsSync(path.join(SHIPPED_DATA, DIVIDE)))('names the frames EdiabasLib sent after an answer with an address in it', () => {
        const seen = new Set<string>();
        const jobs = oracle().jobs; // Read once: the file is large.
        for (const c of readShipped<{ cases: Case[] }>(DIVIDE).cases) {
            if (c.job !== 'AIF_LESEN' || c.exchanges.length < 2) continue;
            const data = new Uint8Array(Buffer.from(c.exchanges[0][1], 'hex')).slice(3, -1);
            const recorded = jobs[`${c.module}:AIF_LESEN`].cases[0].sends;
            const frames = programmingRecordFrames(c.module, c.job, recorded, data);
            if (!frames) continue;
            const sent = c.exchanges.map(([q]) => q);
            expect(frames.slice(0, sent.length).map((h) => h.replaceAll(' ', '').slice(0, -2)), c.module).toEqual(sent);
            seen.add(c.module);
        }
        expect([...seen].sort()).toEqual(['bms46ds0', 'bms46ds1', 'gs20', 'ms420ds0', 'ms430ds0', 'mss54', 'smg2']);
    });

    const read = async (id: string, address: number, args: string[] = []) => {
        const profile = readShipped<EcuProfile>(`${id}.jobs.json`);
        const results = readShipped<SgbdResultsTable>(`${id}.results.json`);
        const table = withAgreedFrames(readShipped<TelegramTable>(`${id}.telegrams.json`), oracle(), results, profile.jobs);
        const job = (profile.jobs as CatalogJob[]).find((j) => j.id === 'AIF_LESEN')!;
        const agreed = agreedFrameFrom(oracle(), results, id, address, job.id, args);
        if (!agreed.ok) throw new Error(agreed.why);
        const telegram = args.length ? telegramOfAgreed(agreed.frame) : bestTelegram(table, job.id);
        const v = mayRun(job, telegram, EMPTY_LEDGER, { moduleId: id, motion: 'parked', group: profile.group, args, agreed: agreed.frame });
        if (!v.allowed || !telegram) throw new Error('the gate refused it');
        const s = new LinkSession({ target: moduleProtocol(id, address, table) });
        sessions.push(s);
        await s.connect('practice');
        practiceCar.wire.length = 0;
        const result = await s.runRead(job.id, telegram.hex, v.requires, undefined, readFramesOf(v));
        const wire = practiceCar.wire.filter((w) => w.to === address && ['0d', '06'].includes(w.hex.split(' ')[2])).map((w) => w.hex.split(' ').slice(2, -1).join(' '));
        return { result, wire, error: s.lastError() };
    };

    it('reads the DME’s record at the address it names, each entry once', async () => {
        practiceCar.programmingRecord = { at: 0x07a1f0, entries: 2 };
        const { result, wire, error } = await read('mss54', 0x12);
        expect(error).toBeNull();
        expect(wire).toEqual(['0d', '06 00 07 a1 f0 2e', '06 00 07 a2 1e 2e', '06 00 07 a2 4c 2e']);
        expect(result?.decoded?.values.find((v) => v.name === 'AIF_ANZAHL_PROG')?.value).toBe(2);
        expect(result?.decoded?.values.find((v) => v.name === 'AIF_DATUM')?.value).toMatch(/^\d\d\.\d\d\.\d\d$/);
    });

    it('reads the gearbox’s first entry at the address it names', async () => {
        practiceCar.programmingRecord = { at: 0x07a1f0, entries: 2 };
        const { wire, error } = await read('smg2', 0x32, ['1']);
        expect(error).toBeNull();
        expect(wire).toEqual(['0d', '06 00 07 a1 f0 2e']);
    });

    it('stops after the first frame when the address cannot hold a record', async () => {
        practiceCar.programmingRecord = { at: 0xffffff, entries: 2 };
        const { wire, error } = await read('mss54', 0x12);
        expect(wire).toEqual(['0d']);
        expect(error ?? '').toMatch(/the job would send/);
    });
});
