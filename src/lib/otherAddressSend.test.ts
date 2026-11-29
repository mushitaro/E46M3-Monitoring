import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { afterAll, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import {
    EMPTY_LEDGER,
    LinkSession,
    bestTelegram,
    configureEcuData,
    fetchEcuDataFromPage,
    mayActuate,
    moduleProtocol,
    practiceCar,
    resetPracticeCar,
    setPracticeAnswers,
    withAgreedFrames,
    type CatalogJob,
    type EcuDataLoader,
    type EcuProfile,
    type JobFramesOracle,
    type SgbdResultsTable,
    type TelegramTable,
} from '@tsunagi/monitoring-engine';
import { startActuation } from './actuation';

/**
 * T5 (運営者の決定 D1, 2026-11-29): the DSC's steering-angle zeroing sends, from its own code, frames to
 * the steering angle sensor at 0x57. They go there only when 0x57 answers as the sensor, the read-back
 * names the sensor and its address, and a car whose 0x57 does not answer is sent nothing there.
 */
const DATA = path.resolve(import.meta.dirname, '..', '..', 'public', 'ecu-data');
const HAVE = existsSync(path.join(DATA, 'job-frames.oracle.json'));
const read = <T,>(f: string) => JSON.parse(readFileSync(path.join(DATA, f), 'utf-8')) as T;
const fromDisk: EcuDataLoader = async (file) => {
    const p = path.join(DATA, file);
    return existsSync(p) ? { ok: true, status: 200, json: async () => JSON.parse(readFileSync(p, 'utf-8')) } : { ok: false, status: 404, json: async () => null };
};

describe.skipIf(!HAVE)('a job that sends to another module’s address (D1)', () => {
    const JOB = 'ABGLEICH_LWS_AQ_SENSOREN';
    beforeAll(() => configureEcuData(fromDisk));
    afterAll(() => {
        configureEcuData(fetchEcuDataFromPage);
        resetPracticeCar();
    });
    beforeEach(() => {
        resetPracticeCar();
        setPracticeAnswers(read<JobFramesOracle>('job-frames.oracle.json'));
    });

    const run = async () => {
        const oracle = read<JobFramesOracle>('job-frames.oracle.json');
        const profile = read<EcuProfile>('dsc_e46.jobs.json');
        const table = withAgreedFrames(read<TelegramTable>('dsc_e46.telegrams.json'), oracle, read<SgbdResultsTable>('dsc_e46.results.json'), profile.jobs);
        const job = (profile.jobs as CatalogJob[]).find((j) => j.id === JOB)!;
        const v = mayActuate(job, bestTelegram(table, JOB), EMPTY_LEDGER, { moduleId: 'dsc_e46', mode: 'practice', motion: 'parked', group: profile.group });
        const s = new LinkSession({ target: moduleProtocol('dsc_e46', 0x56, table) });
        await s.connect('practice');
        const started = v.allowed
            ? await startActuation({ job, moduleId: 'dsc_e46', verdict: v, phase: 'pulse', telegrams: table, now: Date.now(), send: (n, h, r, p) => s.runRead(n, h, r, p), arm: () => {} })
            : null;
        const log = s.getSnapshot().log.map((l) => `${l.kind} ${l.text}`);
        const error = s.lastError();
        await s.disconnect();
        s.dispose();
        return { v, started, log, error };
    };

    it('reads back the sensor at 0x57, and goes there when 0x57 answers', async () => {
        const { v, started, log } = await run();
        expect(v.allowed).toBe(true);
        if (!v.allowed) return;
        expect(v.actuation?.others?.map((o) => [o.address, o.part.ja, o.modules])).toEqual([[0x57, '舵角センサ', ['lws5']]]);
        expect(started?.sent).toBe(true);
        expect(log.some((l) => /^tx .*\(to lws5 at 0x57\)/.test(l))).toBe(true);
    });

    it('sends nothing to 0x57 when nothing answers there', async () => {
        practiceCar.fitted = practiceCar.fitted.filter((a) => a !== 0x57);
        const { started, log, error } = await run();
        expect(started?.sent).toBe(false);
        expect(log.some((l) => /^tx .*\(to lws5 at 0x57\)/.test(l))).toBe(false);
        expect(error ?? '').toMatch(/0x57/);
    });
});
