import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import type { EcuIndex, EcuProfile } from '@tsunagi/monitoring-engine';
import { JOB_TABS, placeOf } from './surface';
import { EMPTY_LEDGER } from '@tsunagi/monitoring-engine';
import { mayRun, natureOf } from '@tsunagi/monitoring-engine';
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

describe('every job has one row on one tab, or a reason it has none (PR 4)', () => {
    const placed = modules.flatMap(({ id, profile, telegrams }) =>
        profile.jobs.map((job) => ({ id, job, group: profile.group, place: placeOf(id, job, { group: profile.group, telegram: bestTelegram(telegrams, job.id) }) })),
    );
    const key = (x: { id: string; job: { id: string } }) => `${x.id}.${x.job.id}`;

    it('places every job of every module, once', () => {
        for (const { id, job, place } of placed) {
            // A tab and no reason, or a reason and no tab: never both, never neither.
            expect(place.tab === null, `${id}.${job.id}`).toBe(place.hidden !== null);
            if (place.tab !== null) expect(JOB_TABS, `${id}.${job.id}`).toContain(place.tab);
        }
        // 1524 across 51; 64 more with DSC MK60 (2026-11-10).
        // 1588 until the non-M3 DMEs and GS20 arrived (2026-11-11).
        const nativeProfiles = modules.filter(({ id }) => {
            const file = path.join(DATA, id + '.results.json');
            return existsSync(file) && Boolean(read<{ nativeRpm?: unknown }>(id + '.results.json').nativeRpm);
        });
        expect(modules.length - nativeProfiles.length).toBe(63);
        expect(placed.length - nativeProfiles.reduce((n, m) => n + m.profile.jobs.length, 0)).toBe(2629);
        const diesel = modules.find(m => m.id === 'dde30ds0')!;
        expect(diesel.profile.jobs.filter(j => !j.catalogOnly).map(j => j.id).sort()).toEqual(
            ['IDENT', 'STATUS_GESCHWINDIGKEIT', 'STATUS_MOTORDREHZAHL'],
        );
        expect(Object.keys(read<TelegramTable>('dde30ds0.telegrams.json').jobs).sort()).toEqual(diesel.profile.jobs.filter(j => !j.catalogOnly).map(j => j.id).sort());
    });

    it('hides only writes, safety devices, the app’s own traffic and the immobiliser sync (運営者の表, D1)', () => {
        const hidden = placed.filter((x) => x.place.hidden !== null);
        for (const x of hidden) {
            const nature = natureOf(x.id, x.job, x.group);
            if (x.place.hidden === 'write') expect(nature, key(x)).toBe('w');
            if (x.place.hidden === 'safety') expect(nature, key(x)).toBe('a_safety');
        }
        // Every write and safety device is hidden; nothing else of theirs has a row.
        for (const x of placed) {
            const nature = natureOf(x.id, x.job, x.group);
            if (nature === 'w') expect(x.place.hidden, key(x)).toBe('write');
            if (nature === 'a_safety') expect(x.place.hidden, key(x)).toBe('safety');
        }
        // The immobiliser's sync with the DME (0x44) is never a row (T5): on every DME that has it. With it, the
        // DME's own half, its EWS initialisation (control 0x6c; the plan's table 第 3 版 hides these, D1).
        expect(hidden.filter((x) => x.place.hidden === 'withheld').map(key).sort()).toEqual([
            'bms46ds0.STEUERN_SYNC_MODE',
            'bms46ds1.STEUERN_SYNC_MODE',
            'dde40kw0.WECHSELCODE_SYNC_DME',
            'me9k42.WECHSELCODE_SYNC_DME',
            'me9n45.WECHSELCODE_SYNC_DME',
            'mev9n46.WECHSELCODE_SYNC_DME',
            'mev9n46l.WECHSELCODE_SYNC_DME',
            'ms420ds0.STEUERN_SYNC_MODE',
            'ms430ds0.STEUERN_SYNC_MODE',
            'mss54.EWS3_INITIALISIEREN',
            'mss54.EWS3_SYNC',
            'mss54.STEUERN_SYNC_MODE',
        ]);
        // What a person uses is not hidden as the app's traffic (audit C3).
        for (const k of ['mss54.SLEEP_MODE', 'radio_bm54.STEUERN_AUDIO_KEY', 'cdc_46.STEUERGERAETE_RESET', 'mss54.EDIC_RESET', 'mss54.ABGAS_VARIANTE_LESEN', 'dsc_mk60.C_C_LESEN']) {
            const x = placed.find((p) => key(p) === k);
            if (x) expect(x.place.tab, k).not.toBeNull();
        }
        const by = (h: string) => hidden.filter((x) => x.place.hidden === h).length;
        // withheld: the six syncs to 0x44 and the six EWS initialisations on the DME (D1, above).
        expect({ write: by('write'), safety: by('safety'), protocol: by('protocol'), withheld: by('withheld') }).toEqual({ write: 315, safety: 1, protocol: 340, withheld: 12 });
    });

    it('puts each kind where the canvas does (V2): memory reads on SERVICE, learnt values on ADAPTATION', () => {
        const tabOf = (k: string) => placed.find((p) => key(p) === k)?.place.tab;
        expect(tabOf('mss54.RAM_LESEN')).toBe('service');
        expect(tabOf('dsc_mk60.SPEICHER_LESEN')).toBe('service');
        expect(tabOf('smg2.FLASH_LESEN')).toBe('service');
        expect(tabOf('dsc_mk60.FASTA_EINSPURMODELL')).toBe('adaptation');
        expect(tabOf('dsc_mk60.LENKWINKEL_DSC_ABGLEICHEN')).toBe('adaptation');
        expect(tabOf('dsc_mk60.STATUS_LESEN_RPA')).toBe('datalog');
        expect(tabOf('dsc_mk60.IDENT_TEVES_ECU_SW_NR')).toBe('diagnosis');
        expect(tabOf('dsc_mk60.FS_LOESCHEN')).toBe('diagnosis');
        expect(tabOf('smg2.TESTPRG_STARTEN')).toBe('service');
        expect(tabOf('smg2.STEUERN_STELLGLIED')).toBe('actuator');
        // A RAM write that switches the blower is driven where any part is (D2).
        expect(tabOf('ihka46.STEUERN_GEBLAESE')).toBe('actuator');
        const parts = new Set(placed.filter((p) => p.place.tab === 'actuator').map((p) => p.place.part));
        expect([...parts]).toEqual(['output']);
        const counts: Record<string, number> = {};
        for (const p of placed) if (p.place.tab) counts[p.place.tab] = (counts[p.place.tab] ?? 0) + 1;
        // The six EWS initialisations withheld (D1, above) left SERVICE (1) and ADAPTATION (5). SMG II's
        // TESTPRG_STOP moved from SERVICE to ACTUATOR, where canvas M7 draws it (0.4.0): one job, nothing else.
        expect(tabOf('smg2.TESTPRG_STOP')).toBe('actuator');
        expect(counts).toEqual({ actuator: 867, diagnosis: 642, service: 508, adaptation: 315, datalog: 1705 });
    });
});

describe('every read a real car will accept has a row', () => {
    it('holds every job mayRun sends as a read on a vehicle with an empty ledger', () => {
        const keepAlive: string[] = [];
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
                    // Every one of them is a row on some tab (PR 4: nothing the car accepts is hidden), but the
                    // ones the app sends itself to keep the session up (DIAGNOSE_WEITER, DIAGNOSE_ERHALTEN).
                    const place = placeOf(id, job, { group: profile.group, telegram: bestTelegram(telegrams, job.id) });
                    if (place.hidden === 'protocol') keepAlive.push(`${id}.${job.id}`);
                    else expect(place.tab, `${id}.${job.id}`).not.toBeNull();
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
        expect(keepAlive.every((k) => /DIAGNOSE_(WEITER|ERHALTEN|FORTSETZEN|TESTBIT)|^\w+\.INFO$/.test(k.split('.').slice(1).join('.')) || /\.INFO$/.test(k)), keepAlive.join(' ')).toBe(true);
    });
});
