import { readFileSync } from 'node:fs';
import path from 'node:path';
import { gzipSync } from 'node:zlib';
import { describe, expect, it } from 'vitest';
import type { NotebookEntry } from '@tsunagi/monitoring-engine';
import { sqliteD1Before } from '../testing/sqliteD1';
import * as sessionsIndex from '../../../functions/api/sessions/index';
import * as sessionById from '../../../functions/api/sessions/[id]';
import * as diagnostics from '../../../functions/api/diagnostics/index';
import * as notebook from '../../../functions/api/notebook/index';
import * as runs from '../../../functions/api/runs/index';

/**
 * The operator's rows are found under the account id the gate gives today (migrations/0006).
 *
 * Since identity moved to M's platform (2026-11-27), the gate puts the platform's id on every
 * request, and the operator's m3 account was joined onto it; the rows sent before were filed under
 * the m3 id, and every route asks `owner = ?`. Nothing failed loudly: SYNC listed only what came
 * after, a restore was a 404, a re-send a 409, a delegated record's notebook and runs were empty.
 *
 * The store is filled as it stood before 0006 (the operator's rows under the old id, one under the
 * new, someone else's beside them), the migrations from 0006 on are applied, and the real routes are
 * asked as the gate would ask them. Without 0006 every check below fails.
 */

/** The operator's account on m3 until 2026-11-27, and the one on the platform it was joined onto. */
const OLD = 'ac5c6c31-5137-4fd7-9b5d-ceb17f98027c';
const NEW = '50e199f8-22c8-4201-b3d8-ea2b15d0d715';
const OTHER = 'other000-0000-4000-8000-000000000001';
const FIRST = '0006';
const FILE = path.resolve(import.meta.dirname, '../../../migrations/0006_monitoring_owner_moved.sql');
const TABLES = ['monitoring_sessions', 'monitoring_diagnostics', 'monitoring_notebook', 'monitoring_reads', 'monitoring_runs', 'monitoring_wake'] as const;

const T0 = Date.UTC(2026, 10, 1);
const REC = 'rec-phone-0001';
const gz = (v: unknown) => gzipSync(Buffer.from(JSON.stringify(v)));
const mandate: NotebookEntry = {
    id: 'mandate-phone-01',
    sessionId: REC,
    at: T0,
    by: 'driver',
    body: { kind: 'mandate', words: 'DSC が早く効く。原因を', modules: ['dsc_e46'], until: T0 + 7 * 86_400_000 },
};

function store() {
    const s = sqliteD1Before(FIRST);
    const { db } = s;
    const session = db.prepare(
        'INSERT INTO monitoring_sessions (id, owner, label, created_at, synced_at, mock, session_gz) VALUES (?,?,?,?,?,0,?)',
    );
    session.run('sess-phone-0001', OLD, 'Session from the phone', T0, T0 + 1, gz({ id: 'sess-phone-0001' }));
    session.run('sess-after-0001', NEW, 'Session after the move', T0 + 10, T0 + 11, gz({ id: 'sess-after-0001' }));
    session.run('sess-other-0001', OTHER, 'Someone else', T0 + 20, T0 + 21, gz({ id: 'sess-other-0001' }));
    db.prepare('INSERT INTO monitoring_diagnostics (id, owner, created_at, synced_at, job, mock) VALUES (?,?,?,?,?,0)')
        .run('diag-phone-0001', OLD, T0, T0 + 1, 'IDENT');
    db.prepare('INSERT INTO monitoring_notebook (id, owner, record, at, by, kind, entry, synced_at) VALUES (?,?,?,?,?,?,?,?)')
        .run(mandate.id, OLD, REC, mandate.at, mandate.by, mandate.body.kind, JSON.stringify(mandate), T0 + 1);
    db.prepare('INSERT INTO monitoring_reads (id, owner, at, synced_at, module, job, outcome, motion) VALUES (?,?,?,?,?,?,?,?)')
        .run('read-phone-0001', OLD, T0, T0 + 1, 'mss54', 'IDENT', 'ok', 'parked');
    db.prepare(
        'INSERT INTO monitoring_runs (id, owner, record, n, plan_v, started_at, ended_at, end_reason, sample_count, mock, synced_at, run_gz) VALUES (?,?,?,?,?,?,?,?,?,0,?,?)',
    ).run('run-phone-0001', OLD, REC, 1, 1, T0, T0 + 60_000, 'done', 10, T0 + 60_001, gz({}));
    db.prepare('INSERT INTO monitoring_wake (record, owner, last_fired, reason) VALUES (?,?,?,?)').run(REC, OLD, T0, 'mandate');
    return s;
}

const count = (db: ReturnType<typeof store>['db'], table: string, owner?: string) =>
    Number((owner === undefined
        ? db.prepare(`SELECT count(*) AS n FROM ${table}`).get()
        : db.prepare(`SELECT count(*) AS n FROM ${table} WHERE owner = ?`).get(owner))!.n);

function asNew(d1: ReturnType<typeof store>['d1'], method: string, url: string, params: Record<string, string> = {}, body?: unknown) {
    return {
        request: new Request(`https://e46m3-monitoring-preview.pages.dev${url}`, {
            method,
            body: body === undefined ? undefined : JSON.stringify(body),
            headers: body === undefined ? undefined : { 'content-type': 'application/json' },
        }),
        env: { RUNS_DB: d1 },
        data: { owner: { id: NEW, label: '#TEST' } },
        params,
    };
}

describe('migrations/0006: the operator\'s rows under the id the gate gives today', () => {
    it('is there, after 0005', () => {
        const { rest } = sqliteD1Before(FIRST);
        expect(rest.length).toBeGreaterThan(0);
    });

    it('lets SYNC list, restore and re-send what was sent before the move', async () => {
        const { d1, applyRest } = store();
        applyRest();

        const list = (await (await sessionsIndex.onRequestGet(asNew(d1, 'GET', '/api/sessions'))).json()) as { sessions: { id: string }[] };
        expect(list.sessions.map((s) => s.id).sort()).toEqual(['sess-after-0001', 'sess-phone-0001']);

        const restore = await sessionById.onRequestGet(asNew(d1, 'GET', '/api/sessions/sess-phone-0001', { id: 'sess-phone-0001' }));
        expect(restore.status).toBe(200);

        const resend = await sessionsIndex.onRequestPost(asNew(d1, 'POST', '/api/sessions', {}, {
            id: 'sess-phone-0001', label: 'Session from the phone', createdAt: T0,
            sessionGz: gz({ id: 'sess-phone-0001' }).toString('base64'),
        }));
        expect(resend.status).toBe(200);

        const diags = (await (await diagnostics.onRequestGet(asNew(d1, 'GET', '/api/diagnostics'))).json()) as { diagnostics?: { id: string }[] };
        expect(JSON.stringify(diags)).toContain('diag-phone-0001');
    });

    it('gives a record handed over before the move its notebook and runs', async () => {
        const { d1, applyRest } = store();
        applyRest();
        const nb = (await (await notebook.onRequestGet(asNew(d1, 'GET', `/api/notebook?record=${REC}`))).json()) as { entries: NotebookEntry[] };
        expect(nb.entries.map((e) => e.id)).toEqual([mandate.id]);
        const rs = (await (await runs.onRequestGet(asNew(d1, 'GET', `/api/runs?record=${REC}`))).json()) as { runs: { id: string }[] };
        expect(rs.runs.map((r) => r.id)).toEqual(['run-phone-0001']);
    });

    it('leaves nothing under the old id, touches no one else\'s row, and adds or loses none', () => {
        const { db, applyRest } = store();
        const totals = TABLES.map((t) => count(db, t));
        applyRest();
        expect(TABLES.map((t) => count(db, t, OLD))).toEqual(TABLES.map(() => 0));
        expect(db.prepare('SELECT owner FROM monitoring_sessions WHERE id = ?').get('sess-other-0001')!.owner).toBe(OTHER);
        expect(TABLES.map((t) => count(db, t))).toEqual(totals);
    });

    it('changes nothing more when applied twice', () => {
        const { db, applyRest } = store();
        applyRest();
        const once = JSON.stringify(TABLES.map((t) => db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all()));
        db.exec(readFileSync(FILE, 'utf-8'));
        expect(JSON.stringify(TABLES.map((t) => db.prepare(`SELECT * FROM ${t} ORDER BY 1`).all()))).toBe(once);
    });

    it('touches no table of the M35080 tool that shares the database', () => {
        const sql = readFileSync(FILE, 'utf-8').replace(/--.*$/gm, '');
        expect(sql).not.toMatch(/m35080_/);
    });
});
