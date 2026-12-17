import { describe, expect, it } from 'vitest';
import { mayActuate } from '../actuationGate.ts';
import type { CatalogJob, EcuProfile } from '../ecuCatalog.ts';
import { EMPTY_LEDGER } from '../ledger.ts';
import { mayRun, readFramesOf } from '../runGate.ts';
import { bestTelegram, type TelegramTable } from '../telegrams.ts';
import { HAVE_SHIPPED_DATA, readShipped } from '../testing/shipped.ts';
import { agreeInSlices, agreedCasesFrom, agreedCasesInSlices, agreedFrameFrom, isAgreedFor, runName, telegramOfAgreed, withAgreedFrames, type JobFramesOracle } from './agreedFrame.ts';
import type { SgbdResultsTable } from './results.ts';

describe('the name a run of a job that takes values goes by', () => {
    it('is the job and the part it drives, as a procedure is called by its program', () => {
        expect(runName('STEUERN_STELLGLIED', ['HYDROPUMPE', 'AKTIV', '0'])).toBe('STEUERN_STELLGLIED(HYDROPUMPE)');
        expect(runName('STEUERN_EKP', [])).toBe('STEUERN_EKP');
        expect(runName('STEUERN_EKP', undefined)).toBe('STEUERN_EKP');
    });
});

describe.skipIf(!HAVE_SHIPPED_DATA)('the frames a job that takes values may send: the app and EdiabasLib alike', () => {
    const oracle = () => readShipped<JobFramesOracle>('job-frames.oracle.json');
    const smg2 = () => readShipped<SgbdResultsTable>('smg2.results.json');
    const job = () => readShipped<EcuProfile>('smg2.jobs.json').jobs.find((j) => j.id === 'STEUERN_STELLGLIED') as CatalogJob;
    const HYDRO = ['HYDROPUMPE', 'AKTIV', '0'];

    it('agrees on a set EdiabasLib was run with and the app builds alike', () => {
        const r = agreedFrameFrom(oracle(), smg2(), 'smg2', 0x32, 'STEUERN_STELLGLIED', HYDRO);
        expect(r).toMatchObject({ ok: true, frame: { moduleId: 'smg2', jobId: 'STEUERN_STELLGLIED', args: HYDRO, hex: '32 07 0c 05 01 00 3d' } });
    });

    it('agrees on nothing EdiabasLib was not run with, or sent nothing for', () => {
        // A PIN in place of the name: EdiabasLib's job refuses it.
        expect(agreedFrameFrom(oracle(), smg2(), 'smg2', 0x32, 'STEUERN_STELLGLIED', ['0x05', 'AKTIV', '0']).ok).toBe(false);
        // A number outside every stretch EdiabasLib was run with, and a fraction where only whole numbers were.
        expect(agreedFrameFrom(oracle(), smg2(), 'smg2', 0x32, 'STEUERN_STELLGLIED', ['HYDROPUMPE', 'AKTIV', '70000']).ok).toBe(false);
        expect(agreedFrameFrom(oracle(), smg2(), 'smg2', 0x32, 'STEUERN_STELLGLIED', ['HYDROPUMPE', 'AKTIV', '7.5']).ok).toBe(false);
        // A word nobody tried.
        expect(agreedFrameFrom(oracle(), smg2(), 'smg2', 0x32, 'STEUERN_STELLGLIED', ['HYDROPUMPE', 'HALB', '0']).ok).toBe(false);
        // No oracle at all.
        expect(agreedFrameFrom(null, smg2(), 'smg2', 0x32, 'STEUERN_STELLGLIED', HYDRO).ok).toBe(false);
    });

    it('opens a number between two tried values only where every tried value between them agreed', () => {
        // 0, 1, 2, 10, 100, 127, 128, 200, 254, 255 were tried; 77 lies between 10 and 100.
        const r = agreedFrameFrom(oracle(), smg2(), 'smg2', 0x32, 'STEUERN_STELLGLIED', ['MAGNETVENTIL_KUPPLUNG', 'POSITIONSVORGABE', '77']);
        expect(r).toMatchObject({ ok: true, frame: { basis: 'range', args: ['MAGNETVENTIL_KUPPLUNG', 'POSITIONSVORGABE', '77'], hex: '32 07 0c 0a 00 4d 7e' } });
    });

    it('lists only agreed sets, all for this job', () => {
        const all = agreedCasesFrom(oracle(), smg2(), 'smg2', 0x32, 'STEUERN_STELLGLIED');
        expect(all.length).toBeGreaterThan(0);
        expect(all.every((f) => f.jobId === 'STEUERN_STELLGLIED' && !f.args[0].startsWith('0x'))).toBe(true);
    });

    it('opens the gate only for its own job, values and bytes', () => {
        const r = agreedFrameFrom(oracle(), smg2(), 'smg2', 0x32, 'STEUERN_STELLGLIED', HYDRO);
        if (!r.ok) throw new Error(r.why);
        const f = r.frame;
        expect(isAgreedFor(f, 'smg2', 'STEUERN_STELLGLIED', HYDRO, f.hex)).toBe(true);
        expect(isAgreedFor(f, 'smg2', 'STEUERN_STELLGLIED', ['HYDROPUMPE', 'AKTIV', '1'], f.hex)).toBe(false);
        expect(isAgreedFor(f, 'smg2', 'STEUERN_STELLGLIED', HYDRO, '32 07 0c 0a 01 00 32')).toBe(false);
        expect(isAgreedFor(f, 'mss54', 'STEUERN_STELLGLIED', HYDRO, f.hex)).toBe(false);
        expect(isAgreedFor(undefined, 'smg2', 'STEUERN_STELLGLIED', HYDRO, f.hex)).toBe(false);

        const ctx = { moduleId: 'smg2', mode: 'practice' as const, motion: 'parked' as const, group: 'drivetrain' };
        // Without an agreed frame: refused, as every job that takes values was.
        expect(mayActuate(job(), telegramOfAgreed(f), EMPTY_LEDGER, ctx)).toMatchObject({ allowed: false, reason: 'run_block_needsArgs' });
        // With it, for these values: PRACTICE runs it, with its terms.
        expect(mayActuate(job(), telegramOfAgreed(f), EMPTY_LEDGER, { ...ctx, args: HYDRO, agreed: f })).toMatchObject({
            allowed: true,
            telegram: { hex: f.hex },
            actuation: { nature: 'a_smg' },
        });
        // Handed for other values than it was agreed for: refused.
        expect(mayActuate(job(), telegramOfAgreed(f), EMPTY_LEDGER, { ...ctx, args: ['HYDROPUMPE', 'AKTIV', '1'], agreed: f }).allowed).toBe(false);
    });

    it('on a car, runs these values parked, with their terms, and not others', () => {
        const r = agreedFrameFrom(oracle(), smg2(), 'smg2', 0x32, 'STEUERN_STELLGLIED', HYDRO);
        if (!r.ok) throw new Error(r.why);
        const f = r.frame;
        const ctx = { moduleId: 'smg2', motion: 'parked' as const, group: 'drivetrain', args: HYDRO, agreed: f };
        // PRACTICE first is the build's, for every part (owner, 2026-11-26: src/lib/practiceEveryItem.test.ts).
        expect(mayRun(job(), telegramOfAgreed(f), EMPTY_LEDGER, ctx)).toMatchObject({ allowed: true, requires: 'parked', actuation: { nature: 'a_smg' } });
        expect(mayRun(job(), telegramOfAgreed(f), EMPTY_LEDGER, { ...ctx, motion: 'moving' })).toMatchObject({ allowed: false, reason: 'run_block_moving' });
        expect(mayRun(job(), telegramOfAgreed(f), EMPTY_LEDGER, { ...ctx, args: ['HYDROPUMPE', 'AKTIV', '1'] }).allowed).toBe(false);
    });
});

describe.skipIf(!HAVE_SHIPPED_DATA)('a job that sends nothing: the app answers it (owner plan, 2026-11-29)', () => {
    const oracle = () => readShipped<JobFramesOracle>('job-frames.oracle.json');
    const mss54 = () => readShipped<SgbdResultsTable>('mss54.results.json');
    const raw = () => readShipped<TelegramTable>('mss54.telegrams.json');
    const job = (id: string) => readShipped<EcuProfile>('mss54.jobs.json').jobs.find((j) => j.id === id) as CatalogJob;

    it('INFO sends nothing on either side, so its telegram is the local one, and the gate lets it answer without measuring', () => {
        const t = bestTelegram(withAgreedFrames(raw(), oracle(), mss54()), 'INFO');
        expect(t).toMatchObject({ local: true, basis: 'agreed', hex: '' });
        const v = mayRun(job('INFO'), t, EMPTY_LEDGER, { moduleId: 'mss54', motion: 'moving', group: 'D_0012' });
        expect(v).toMatchObject({ allowed: true, local: true, requires: 'none' });
        expect(v.allowed && readFramesOf(v)).toEqual({ local: true });
    });

    it('INITIALISIERUNG is not answered here: it sets up the line, which the link does itself', () => {
        const t = bestTelegram(withAgreedFrames(raw(), oracle(), mss54()), 'INITIALISIERUNG');
        expect(t?.local).toBeUndefined();
    });

    it('a job of another nature that sends nothing works on the interface and is not answered as if it had run', () => {
        const local = { hex: '', cmd: -1, cmdName: '', occurrences: 0, confidence: 'single', basis: 'agreed', local: true } as const;
        expect(mayRun(job('EDIC_RESET'), local, EMPTY_LEDGER, { moduleId: 'mss54', motion: 'parked', group: 'D_0012' })).toEqual({ allowed: false, reason: 'run_block_noTelegram' });
    });
});

describe.skipIf(!HAVE_SHIPPED_DATA)('jobs agreed ahead, a slice at a time (2026-12-17: the head unit went silent on SMG II)', () => {
    const oracle = () => readShipped<JobFramesOracle>('job-frames.oracle.json');
    const load = (id: string) => ({
        raw: readShipped<TelegramTable>(`${id}.telegrams.json`),
        results: readShipped<SgbdResultsTable>(`${id}.results.json`),
        jobs: readShipped<EcuProfile>(`${id}.jobs.json`).jobs,
    });

    it('agrees every job of SMG II as asking each would, handing the page back many times on the way', async () => {
        const o = oracle();
        const { raw, results, jobs } = load('smg2');
        const ahead = withAgreedFrames(raw, o, results, jobs);
        let pauses = 0;
        let longest = 0;
        let since = performance.now();
        await agreeInSlices(ahead, {
            sliceMs: 10,
            pause: async () => {
                pauses++;
                longest = Math.max(longest, performance.now() - since);
                await new Promise((r) => setTimeout(r, 0));
                since = performance.now();
            },
        });
        // FS_LESEN and FS_SHADOW_LESEN run millions of steps each: they are agreed across many slices,
        // none of them much longer than asked (a pause comes every PAUSE_EVERY steps).
        expect(pauses).toBeGreaterThan(20);
        expect(longest).toBeLessThan(500);
        const asked = withAgreedFrames(raw, o, results, jobs);
        for (const id of Object.keys(asked.jobs)) expect(ahead.jobs[id], id).toEqual(asked.jobs[id]);
        expect(bestTelegram(ahead, 'FS_LESEN')).toEqual(bestTelegram(asked, 'FS_LESEN'));
    }, 60_000);

    it('agrees nothing twice: a job already asked for is kept, and a table agreed ahead resolves at once', async () => {
        const { raw, results, jobs } = load('smg2');
        const t = withAgreedFrames(raw, oracle(), results, jobs);
        const first = t.jobs['FS_LESEN'];
        let pauses = 0;
        await agreeInSlices(t, { pause: async () => void pauses++ });
        expect(t.jobs['FS_LESEN']).toBe(first);
        const before = pauses;
        await agreeInSlices(t, { pause: async () => void pauses++ });
        expect(pauses).toBe(before);
        await agreeInSlices(null);
    }, 60_000);

    it('a job that takes values: the same cases in slices as at once', async () => {
        const o = oracle();
        const results = readShipped<SgbdResultsTable>('smg2.results.json');
        const sliced = await agreedCasesInSlices(o, results, 'smg2', 0x32, 'STEUERN_STELLGLIED', () => new Promise((r) => setTimeout(r, 0)));
        expect(sliced.length).toBeGreaterThan(0);
        expect(sliced).toEqual(agreedCasesFrom(o, results, 'smg2', 0x32, 'STEUERN_STELLGLIED'));
    }, 60_000);
});
