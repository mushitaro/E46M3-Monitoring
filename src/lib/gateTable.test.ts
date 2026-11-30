import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    EMPTY_LEDGER,
    RUN_BLOCK_STOP,
    agreedCasesFrom,
    bestTelegram,
    isReadNature,
    mayRun,
    natureOf,
    telegramOfAgreed,
    withAgreedFrames,
    type CatalogJob,
    type EcuIndex,
    type EcuProfile,
    type JobFramesOracle,
    type SgbdResultsTable,
    type TelegramTable,
} from '@tsunagi/monitoring-engine';
import { choicesOf } from './agreedChoices';

const DATA = path.resolve(import.meta.dirname, '..', '..', 'public', 'ecu-data');
const read = <T,>(f: string) => JSON.parse(readFileSync(path.join(DATA, f), 'utf-8')) as T;
const opt = <T,>(f: string): T | null => (existsSync(path.join(DATA, f)) ? read<T>(f) : null);

/**
 * T1 (運営者の計画 2026-11-29): every job of the E46 M3's list, put through `mayRun` parked and moving, as the
 * screen and the assistant put it (the first set of values its own code and EdiabasLib build alike, for a
 * job that takes values). What goes, how, and every refusal's reason, which must be one of S1–S7
 * (stopReasons.ts, docs/NO-STOP.md §2).
 *
 * The plan's table (直したあとの表 第 3 版) counted a read by the audit's map of command bytes, which took an
 * unknown byte for a read when a known read came first (radio SLEEP_MODE `68 05 9b …` while moving) and the
 * byte 0x40 for a read on every module. The gate reads a byte as its module's own SGBD reads it
 * (runGate.ownReadControls) and judges a job by its name first (the canvas's order: nature, frame, the
 * owner's table), so its numbers differ from the table's where the table was loose. They are pinned here.
 */
describe('T1: the gate over every job of the E46 M3', () => {
    const index = read<EcuIndex>('index.json');
    const oracle = read<JobFramesOracle>('job-frames.oracle.json');
    const out = { jobs: 0, parked: { read: 0, readback: 0, drive: 0, local: 0 }, moving: { read: 0, local: 0 }, refused: {} as Record<string, number> };
    const reasons = new Set<string>();
    for (const m of index.modules) {
        // The E46 M3's list: its own fits (std, smg, late, early, opt, cabrio, jp), not the other E46s nor the PC-only SGBDs.
        if (m.fit === 'nonm3' || m.fit === 'unknown') continue;
        const raw = opt<TelegramTable>(`${m.id}.telegrams.json`);
        const jobs = read<EcuProfile>(`${m.id}.jobs.json`).jobs as CatalogJob[];
        const res = opt<SgbdResultsTable>(`${m.id}.results.json`);
        const table = raw ? withAgreedFrames(raw, oracle, res, jobs) : null;
        for (const job of jobs) {
            out.jobs++;
            const choice = job.args.length ? choicesOf(job, jobs, (id) => agreedCasesFrom(oracle, res, m.id, m.address, id))[0] : undefined;
            const tel = choice ? telegramOfAgreed(choice.start) : bestTelegram(table, job.id);
            const at = (motion: 'parked' | 'moving') => mayRun(job, tel, EMPTY_LEDGER, { moduleId: m.id, motion, group: m.group, ...(choice ? { args: choice.start.args, agreed: choice.start } : {}) });
            const p = at('parked');
            const mv = at('moving');
            if (p.allowed) {
                if (p.local) out.parked.local++;
                else if (!p.actuation) out.parked.read++;
                else if (p.actuation.provisional) out.parked.readback++;
                else out.parked.drive++;
                // What goes as a read goes while moving too; what drives never does.
                if (!p.actuation) expect(mv.allowed, `${m.id}.${job.id}`).toBe(true);
                else expect(mv, `${m.id}.${job.id}`).toEqual({ allowed: false, reason: 'run_block_moving' });
            } else {
                out.refused[p.reason] = (out.refused[p.reason] ?? 0) + 1;
                reasons.add(p.reason);
            }
            if (mv.allowed) {
                if (mv.local) out.moving.local++;
                else out.moving.read++;
                expect(mv.actuation, `${m.id}.${job.id}`).toBeUndefined();
            } else reasons.add(mv.reason);
            // A job that goes as a read without its name saying so sends only reads (仮の置き場).
            if (mv.allowed && !mv.local && !isReadNature(natureOf(m.id, job, m.group))) expect(tel?.endedOkay ?? choice?.start.endedOkay, `${m.id}.${job.id}`).toBe(true);
        }
    }

    it('counts the list as the plan does', () => {
        expect(out.jobs).toBe(1602);
    });

    it('sends, parked, what it sends, the way it sends it', () => {
        // The DME's EWS initialisation (mss54 EWS3_INITIALISIEREN, STEUERN_SYNC_MODE) is withheld (D1): 557 → 555.
        // These count every job of the list, rows or not; the plan's measure is the rows (行に出る 1,195 件),
        // and the difference is put to the owner, not settled here.
        expect(out.parked).toEqual({ read: 670, readback: 16, drive: 555, local: 54 });
        // 1,295 parked (670 reads, 16 read back, 555 that drive, 54 the app answers); 724 while moving.
        expect(out.moving).toEqual({ read: 670, local: 54 });
    });

    it('refuses only with a reason that is one of S1–S7', () => {
        for (const r of reasons) expect(RUN_BLOCK_STOP[r as keyof typeof RUN_BLOCK_STOP], r).toMatch(/^S[1-7]$/);
    });
});
