import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
    hasFaultRead,
    hasIdent,
    moduleProtocol,
    withAgreedFrames,
    type EcuIndex,
    type EcuProfile,
    type JobFramesOracle,
    type SgbdResultsTable,
    type TelegramTable,
} from '@tsunagi/monitoring-engine';

const DATA = path.resolve(import.meta.dirname, '..', '..', 'public', 'ecu-data');
const read = <T,>(f: string) => JSON.parse(readFileSync(path.join(DATA, f), 'utf-8')) as T;
const opt = <T,>(f: string): T | null => (existsSync(path.join(DATA, f)) ? read<T>(f) : null);

/**
 * The module's own protocol frames (IDENT, FS_LESEN, FS_LOESCHEN, the heartbeat) survive the agreed
 * frames (PR 2 lost them: the MSS54's FS_LESEN has no agreed frame, so the table the link loads held none,
 * and the engine's and the other DMEs' fault reads were never sent — the WORKS demo test caught it).
 * Where a job has agreed frames they are the ones; otherwise the table's own, by exact bytes, as before.
 */
describe('the protocol frames, after the agreed frames', () => {
    const index = read<EcuIndex>('index.json');
    const oracle = read<JobFramesOracle>('job-frames.oracle.json');
    const lost: string[] = [];
    for (const m of index.modules) {
        const raw = opt<TelegramTable>(`${m.id}.telegrams.json`);
        if (!raw) continue;
        const agreed = withAgreedFrames(raw, oracle, opt<SgbdResultsTable>(`${m.id}.results.json`), read<EcuProfile>(`${m.id}.jobs.json`).jobs);
        const before = moduleProtocol(m.id, m.address, raw);
        const after = moduleProtocol(m.id, m.address, agreed);
        if (hasIdent(before) && !hasIdent(after)) lost.push(`${m.id} IDENT`);
        if (hasFaultRead(before) && !hasFaultRead(after)) lost.push(`${m.id} FS_LESEN`);
        if (before.clear && !after.clear) lost.push(`${m.id} FS_LOESCHEN`);
        if (before.keepAlive && !after.keepAlive) lost.push(`${m.id} DIAGNOSE_AUFRECHT`);
    }

    it('are none lost', () => {
        expect(lost).toEqual([]);
    });

    it('keep the MSS54 quick test and entries', () => {
        const raw = read<TelegramTable>('mss54.telegrams.json');
        const p = moduleProtocol('mss54', 0x12, withAgreedFrames(raw, oracle, opt<SgbdResultsTable>('mss54.results.json'), read<EcuProfile>('mss54.jobs.json').jobs));
        expect(p.faults.map((f) => f.hex)).toEqual(['12 05 04 00 13', '12 05 04 01 12']);
    });
});
