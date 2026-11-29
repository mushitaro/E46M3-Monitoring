import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { EcuIndex, EcuProfile } from '@tsunagi/monitoring-engine';
import { isOn, surfaceOf } from './jobSurface';
import { EMPTY_LEDGER } from '@tsunagi/monitoring-engine';
import { isReadNature, mayRun, natureOf } from '@tsunagi/monitoring-engine';
import { bestTelegram, withAgreedFrames, type JobFramesOracle, type SgbdResultsTable, type TelegramTable } from '@tsunagi/monitoring-engine';

const DATA = path.resolve(import.meta.dirname, '..', '..', 'public', 'ecu-data');
const read = <T,>(f: string) => JSON.parse(readFileSync(path.join(DATA, f), 'utf-8')) as T;
const index = read<EcuIndex>('index.json');
const oracle = read<JobFramesOracle>('job-frames.oracle.json');
// The table as the app loads it: only the frames the job's own code and EdiabasLib build alike go (2026-11-29).
const modules = index.modules.map((m) => ({
    id: m.id,
    profile: read<EcuProfile>(`${m.id}.jobs.json`),
    telegrams: withAgreedFrames(
        read<TelegramTable>(`${m.id}.telegrams.json`),
        oracle,
        existsSync(path.join(DATA, `${m.id}.results.json`)) ? read<SgbdResultsTable>(`${m.id}.results.json`) : null,
        read<EcuProfile>(`${m.id}.jobs.json`).jobs,
    ),
}));

describe('every job belongs to exactly one tab', () => {
    it('lands on one surface, across the full installed catalogue', () => {
        // The property that makes this a partition rather than two filters that
        // happen to agree. Two surfaces run a job through DIFFERENT gates —
        // SERVICE via mayRun, ACTUATOR via mayActuate, which is wider in
        // PRACTICE — so a job reachable from both is two answers to "may this be
        // sent", with nothing telling the operator which one they got.
        let counted = 0;
        for (const { id, profile } of modules) {
            for (const job of profile.jobs) {
                const on = [isOn('actuator')(job), isOn('service')(job)].filter(Boolean).length;
                expect(on, `${id}.${job.id} is on ${on} surfaces`).toBe(1);
                counted++;
            }
        }
        // 1524 across 51; 64 more with DSC MK60 (2026-11-10).
        // 1588 until the non-M3 DMEs and GS20 arrived (2026-11-11).
        const nativeProfiles = modules.filter(({ id }) => {
            const file = path.join(DATA, id + '.results.json');
            return existsSync(file) && Boolean(read<{ nativeRpm?: unknown }>(id + '.results.json').nativeRpm);
        });
        expect(modules.length - nativeProfiles.length).toBe(63);
        expect(counted - nativeProfiles.reduce((n, m) => n + m.profile.jobs.length, 0)).toBe(2629);
        const diesel = modules.find(m => m.id === 'dde30ds0')!;
        expect(diesel.profile.jobs.filter(j => !j.catalogOnly).map(j => j.id).sort()).toEqual(
            ['IDENT', 'STATUS_GESCHWINDIGKEIT', 'STATUS_MOTORDREHZAHL'],
        );
        expect(Object.keys(read<TelegramTable>('dde30ds0.telegrams.json').jobs).sort()).toEqual(diesel.profile.jobs.filter(j => !j.catalogOnly).map(j => j.id).sort());
    });

    it('puts the actuators on ACTUATOR and nothing else there', () => {
        for (const { profile } of modules) {
            for (const job of profile.jobs) {
                expect(surfaceOf(job)).toBe(job.class === 'test' ? 'actuator' : 'service');
            }
        }
    });

    it('gives both surfaces something to show', () => {
        // A partition that is empty on one side is a deletion wearing a rule.
        const counts = { actuator: 0, service: 0 };
        for (const { profile } of modules) for (const j of profile.jobs) counts[surfaceOf(j)]++;
        expect(counts.actuator).toBeGreaterThan(0);
        expect(counts.service).toBeGreaterThan(0);
    });
});

describe('SERVICE carries the whole of what a real car will accept', () => {
    it('holds every job mayRun sends as a read on a vehicle with an empty ledger', () => {
        // This is why SERVICE is not deleted. DIAGNOSIS, ADAPTATION and DATALOG
        // send frames built from the protocol, not catalogue jobs; the hub's
        // SERVICE branch is the only path that sends one. If these ever moved to
        // the actuator side, the app would have no surface for the only thing it
        // can do to a car.
        const runnable: string[] = [];
        for (const { id, profile, telegrams } of modules) {
            for (const job of profile.jobs) {
                // As a read: what drives something goes from SERVICE too, with its terms (shippedData.test.ts).
                const v = mayRun(job, bestTelegram(telegrams, job.id), EMPTY_LEDGER, { moduleId: id, motion: 'parked' });
                if (v.allowed && !v.actuation && !v.local) {
                    runnable.push(`${id}.${job.id}`);
                    // A job filed with the things that drive whose every frame reads goes as a read (仮の置き場,
                    // 2026-11-29) and keeps the surface its name gives it.
                    if (!isReadNature(natureOf(id, job))) continue;
                    expect(surfaceOf(job), `${id}.${job.id}`).toBe('service');
                }
            }
        }
        // 86 until the telegram extractor stopped filtering frames through a
        // command whitelist written for MSS54. The ten that arrived are reads
        // on control bytes `READ_ONLY_CONTROLS` already named — 0x14 and 0x0d —
        // whose frames had simply never been recovered.
        //
        // 96 until the extractor read SMG II's four status reads from the job's start to its
        // first send: three of them patch the block number into a shared template
        // (`32 05 0B 03` -> 04, 02, 05), so all four had looked like one shared frame.
        //
        // 100 -> 103: SMG II's GETRIEBEDATEN_LESEN (0x40 reads on SMG II), IDENT and FS_QUICK_LESEN.
        //
        // 103 -> 126: the non-M3 DMEs and GS20 (six modules, 2026-11-11), their own read-only reads.
        //
        // 126 -> 127 (owner, 2026-11-15): reads judged by nature — BM46WIDE's CHECKSUMME_ABFRAGEN (0x0a).
        // DDE3 IDENT uses the protocol read. Its numeric channels use the independently checked sampler.
        const optional = runnable.filter(key => /^(dws|ekp_ds2|gr2)\./.test(key));
        // The optional DS2 modules carry every job's code since 2026-11-29 (D2: GR2's actuator tests had lost theirs).
        expect(optional.sort()).toEqual([
            'dws.FS_LESEN',
            'dws.FS_QUICK_LESEN',
            'dws.HERSTELLDATEN_LESEN',
            'dws.IDENT',
            'dws.PRUEFSTEMPEL_LESEN',
            'dws.STATUS_IO',
            'ekp_ds2.C_CI_LESEN',
            'ekp_ds2.C_FG_LESEN',
            'ekp_ds2.FS_ZAEHLER',
            'ekp_ds2.IDENT',
            'ekp_ds2.PRUEFSTEMPEL_LESEN',
            'ekp_ds2.STATUS_EINREGELZEIT',
            'ekp_ds2.STATUS_MESSWERTE',
            'ekp_ds2.STATUS_REGELUNGSWERTE',
            'gr2.CODIERDATEN_LESEN',
            'gr2.FS_QUICK_LESEN',
            'gr2.IDENT',
            'gr2.STATUS_INKREMENTE',
            'gr2.STATUS_LEITUNG_MFL',
            'gr2.STATUS_LESEN',
        ]);
        //
        // 127 -> 790 (owner's plan, 2026-11-29): reads go by the frames their own code and EdiabasLib build alike.
        // 790 -> 1019 (the same plan, 仮の置き場 and 穴 3): the bytes each module's own SGBD reads with, and
        // the jobs filed with the things that drive whose every frame reads.
        // 1019 -> 1037 (運営者の決定 D1, 2026-11-29): ECU_CONFIG of two DMEs (the gearbox's IDENT at 0x32) and the
        // navigation's reads at 0x3B.
        expect(runnable.length - optional.length).toBe(1037);
    });
});
