import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    EMPTY_LEDGER,
    RUN_BLOCK_STOP,
    agreedCasesFrom,
    bestTelegram,
    mayRun,
    telegramOfAgreed,
    withAgreedFrames,
    type CatalogJob,
    type EcuProfile,
    type JobFramesOracle,
    type SgbdResultsTable,
    type TelegramTable,
} from '@tsunagi/monitoring-engine';
import { choicesOf } from './agreedChoices';

/**
 * T6 (運営者の決定 D2, 2026-11-29): a job that drives a part by writing the module's RAM (control 0x07:
 * the climate control's STEUERN_GEBLAESE and 40 more, the cruise control's) is an actuator test, not a
 * write: it runs parked, read back first, and a car measured moving refuses it with S1. A read by its
 * name whose frames write RAM (the cruise control's STATUS_FGRMOT_PLUS) is in the provisional place:
 * parked and read back, as a drive.
 */
const DATA = path.resolve(import.meta.dirname, '..', '..', 'public', 'ecu-data');
const HAVE = existsSync(path.join(DATA, 'job-frames.oracle.json'));
const read = <T,>(f: string) => JSON.parse(readFileSync(path.join(DATA, f), 'utf-8')) as T;

describe.skipIf(!HAVE)('a job that writes RAM to drive a part (D2)', () => {
    const setup = (moduleId: string, jobId: string) => {
        const oracle = read<JobFramesOracle>('job-frames.oracle.json');
        const profile = read<EcuProfile>(`${moduleId}.jobs.json`);
        const results = read<SgbdResultsTable>(`${moduleId}.results.json`);
        const table = withAgreedFrames(read<TelegramTable>(`${moduleId}.telegrams.json`), oracle, results, profile.jobs);
        const jobs = profile.jobs as CatalogJob[];
        const job = jobs.find((j) => j.id === jobId)!;
        const choice = job.args.length ? choicesOf(job, jobs, (id) => agreedCasesFrom(oracle, results, moduleId, profile.address, id))[0] : undefined;
        const telegram = choice ? telegramOfAgreed(choice.start) : bestTelegram(table, jobId);
        const ask = (motion: 'parked' | 'moving') =>
            mayRun(job, telegram, EMPTY_LEDGER, { moduleId, motion, group: profile.group, ...(choice ? { args: choice.start.args, agreed: choice.start } : {}) });
        return { telegram, ask };
    };

    it('the blower: an actuator test, parked with its terms; moving, S1', () => {
        const { telegram, ask } = setup('ihka46', 'STEUERN_GEBLAESE');
        expect(telegram?.hex.split(' ')[2]).toBe('07');
        const parked = ask('parked');
        expect(parked.allowed).toBe(true);
        if (parked.allowed) {
            expect(parked.actuation?.nature).toBe('a_comfort');
            expect(parked.requires).toBe('parked');
        }
        const moving = ask('moving');
        expect(moving.allowed).toBe(false);
        if (!moving.allowed) expect(RUN_BLOCK_STOP[moving.reason]).toBe('S1');
    });

    it('a read by its name whose frame writes RAM: provisional, parked and read back', () => {
        const { ask } = setup('gr2', 'STATUS_FGRMOT_PLUS');
        const parked = ask('parked');
        expect(parked.allowed).toBe(true);
        if (parked.allowed) expect(parked.actuation?.provisional).toBe(true);
        const moving = ask('moving');
        expect(moving.allowed).toBe(false);
        if (!moving.allowed) expect(RUN_BLOCK_STOP[moving.reason]).toBe('S1');
    });
});
