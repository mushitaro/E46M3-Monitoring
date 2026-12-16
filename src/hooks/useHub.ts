'use client';

import { useState } from 'react';
import { CircleDot, Database, Play, PlayCircle, Radar, Radio, Square, Zap } from 'lucide-react';
import type { HubConfig, NoticeTone } from '@/components/Hub';
import type { useDs2Link } from '@/hooks/useDs2Link';
import type { ProbeProgress } from '@/hooks/useProbe';
import { appNow, hasIdent, mayTryFaultRead, type ModuleProtocol } from '@tsunagi/monitoring-engine';
import { hubNoticeFor } from '@/lib/hub';
import { useLinkHub } from './useLinkHub';
import { variantRefusalLine } from '@/lib/notSentText';
import { jobRiskOf, type CatalogJob } from '@tsunagi/monitoring-engine';
import { useLang } from '@/lib/i18n';
import { operationFor, readFramesOf } from '@tsunagi/monitoring-engine';
import type { RunVerdict } from '@tsunagi/monitoring-engine';
import type { Tab } from '@/lib/tabs';
import { viewHubFor } from '@/lib/viewHub';
import { hasDecoder } from '@/views/adaptation/AdaptationView';
import type { Datalog } from '@/views/datalog/useDatalog';

/**
 * The hub, resolved — and the one notice line that goes above it.
 *
 * Two pure functions decide this and neither of them may import React: the
 * link's tiers in `lib/hub`, the view's in `lib/viewHub`. What is left is
 * plumbing — which glyph means READ, which string table entry, which handler —
 * and it is here so the shell states WHAT is true rather than how it is spelled.
 *
 * The link glyphs and verbs come from useLinkHub, shared with embedded instruments.
 */
export function useHub(input: {
    tab: Tab;
    link: ReturnType<typeof useDs2Link>;
    datalog: Datalog;
    practiceArmed: boolean;
    ecuId: string;
    /** What the module's own SGBD lets the app send it (lib/moduleProtocol). */
    target: ModuleProtocol;
    selectedJob: CatalogJob | null;
    runVerdict: RunVerdict | null;
    catalogError: string | null;
    /** The module tables are not this page's (lib/ecuDataAccess): say what a sign-in adds instead of the error. */
    tablesLocked?: boolean;
    /** Present when the selected job is an SMG II procedure. Opens its wizard. */
    openProcedure?: () => void;
    /** A job that drives something: confirmed on the screen first (the owner's rule), then sent with its permit. */
    confirmRun?: () => void;
    /** Present while a PROBE plan runs (hooks/useProbe). */
    probe?: { progress: ProbeProgress; stop: () => void; moduleName?: (id: string) => string };
    /** Present on DIAGNOSIS with ALL MODULES: the scan, and how far one in progress has got. */
    scan?: { run: () => void; progress: { done: number; total: number } | null };
    /** PROBE's board: run the session on the screen (views/probe). */
    probeRun?: { runnable: boolean; run: () => void };
    /** ACTUATOR with a part on: the ring is its STOP (canvas N2). */
    actuator?: { on: boolean; stop: () => void; line?: string; run?: (() => void) | null };
    /** ADAPTATION without a learnt-value reader, DATALOG without the DME's blocks: the row chosen in the list (canvas G, J1). */
    rowRun?: (() => void) | null;
    /** MEMORY: SAVE on the ring (canvas M8). */
    memory?: { save: (() => void) | null };
}): { hub: HubConfig; notice: { text?: string; tone: NoticeTone } } {
    const { t } = useLang();
    const { link, datalog, selectedJob, runVerdict } = input;

    const hub = useLinkHub({
        linkState: link.state,
        practiceArmed: input.practiceArmed,
        reconnecting: link.reconnecting,
        connect: (mode) => void link.connect(mode),
        fromView: viewHubFor({
            tab: input.tab,
            linkState: link.state,
            t: {
                save_hub: t.save,
                hub_read: t.hub_read,
                hub_record: t.hub_record,
                hub_stop: t.hub_stop,
                hub_connected: t.hub_connected,
                op_run: t.op_run,
                op_start: t.op_start,
                samples: t.samples,
                plan_selectHint: t.plan_selectHint,
                adaptations_noDecoder: t.adaptations_noDecoder,
                faults_notEstablished: t.faults_notEstablished,
                datalog_noDecoder: t.datalog_noDecoder,
                probe: t.probe,
                probe_notRunnable: t.probe_notRunnable,
                runBlock: (reason) => t.runBlock[reason],
            },
            icons: { read: Zap, record: Radio, stop: Square, idle: CircleDot, run: Play, start: PlayCircle, probe: Radar, save: Database },
            probeRun: input.probeRun,
            actuator: input.actuator,
            memory: input.memory,
            probe: input.probe
                ? {
                      line: input.probe.progress.resuming
                          ? t.probe_resuming(input.probe.progress.v, input.probe.progress.resumes)
                          : [
                                t.probe_line(input.probe.progress.v, input.probe.progress.settled, input.probe.progress.total, input.probe.progress.samples),
                                input.probe.progress.refused ? t.probe_refused(input.probe.progress.refused) : null,
                                input.probe.progress.reading ? t.probe_reading(input.probe.moduleName?.(input.probe.progress.reading) ?? input.probe.progress.reading) : null,
                            ]
                                .filter(Boolean)
                                .join(' · '),
                      stop: input.probe.stop,
                  }
                : undefined,
            // IDENT first where the module has one, then the fault memory — and only the reads its own
            // SGBD carries, so a module with fault frames but no IDENT is not sent a refused IDENT.
            readFaults: () =>
                void (hasIdent(input.target) ? link.readIdent() : Promise.resolve(null)).then(() =>
                    mayTryFaultRead(input.target) ? link.readFaults() : null,
                ),
            faultsAvailable: hasIdent(input.target) || mayTryFaultRead(input.target),
            scan: input.scan
                ? { run: input.scan.run, line: input.scan.progress ? t.scan_progress(input.scan.progress.done, input.scan.progress.total) : undefined }
                : undefined,
            datalog: {
                decoded: input.target.decoder === 'mss54',
                sampleCount: datalog.samples.length,
                // The car's speed from the link only while it is fresh (a recording without block 19 does not renew it).
                recordingLine: recordingLine(
                    datalog,
                    link.vehicleState && appNow() - link.vehicleState.at < 5_000 ? link.vehicleState.speedKmh : null,
                    t.datalog_hubLine,
                ),
                costNotice: datalog.costNotice,
                readRow: input.rowRun ?? null,
                start: datalog.start,
                stop: datalog.stop,
            },
            adaptation: { decoded: hasDecoder(input.ecuId), read: () => void link.readAdaptations(), run: input.rowRun ?? null },
            service: {
                selected: selectedJob
                    ? { isProcedure: operationFor(selectedJob).kind === 'procedure', risk: jobRiskOf(selectedJob) }
                    : null,
                verdict: runVerdict,
                openProcedure: input.openProcedure,
                run: () => {
                    // The gate's answer, used — not re-derived. `mayRun` decided
                    // this once, and the hub and the panel read the same object.
                    if (runVerdict?.allowed === true && selectedJob) {
                        if (runVerdict.actuation) input.confirmRun?.();
                        else void link.runRead(selectedJob.id, runVerdict.telegram.hex, runVerdict.requires, undefined, readFramesOf(runVerdict));
                    }
                },
            },
        }),
    });

    // One line, one precedence: a link error outranks a catalog error outranks
    // whatever the hub wanted to say about cost or progress. The hub's own
    // notice is never urgent, so it always loses.
    // An ACW visitor in PRACTICE pressed READ (or any ring that reads) and nothing came — the tables it
    // stands on are not this page's (lib/ecuDataAccess), and the press looked unheard (2026-12-16). The
    // press still goes where it went; the line it was pressed under now says why nothing comes back, in
    // the warning's colour, for as long as the link is up. The tables are not handed out for it.
    const [lockedPress, setLockedPress] = useState(false);
    const lockedHere = !!input.tablesLocked && input.tab !== 'memory' && link.state !== 'disconnected';
    const shown: HubConfig =
        lockedHere && hub.onClick && !hub.disabled
            ? { ...hub, onClick: () => { setLockedPress(true); hub.onClick?.(); } }
            : hub;

    const notice = hubNoticeFor({
        // A refusal for the module at the address said in the reader's words (SC10); any other error as the link gives it.
        linkError: link.error ? (variantRefusalLine(link.error, t) ?? link.error) : undefined,
        tablesRefused: lockedHere && lockedPress ? t.tables_readRefused : undefined,
        tablesLocked: input.tablesLocked ? t.tables_signIn : undefined,
        catalogError: input.catalogError ?? undefined,
        viewNotice: hub.notice,
    });

    return { hub: shown, notice };
}

/** The hub's line while a recording runs: 記録中 m:ss · rpm · km/h · samples, from the latest sample. */
function recordingLine(datalog: Datalog, linkKmh: number | null, line: (elapsed: string, rpm: string, kmh: string, samples: number) => string): string {
    const last = datalog.samples[datalog.samples.length - 1];
    const v = datalog.latest as Partial<Record<string, number | null>>;
    const rpm = v['3:n'] ?? v['35:n'] ?? null;
    const kmh = v['19:v'] ?? linkKmh;
    const elapsed = last ? `${Math.floor(last.time / 60)}:${String(Math.floor(last.time % 60)).padStart(2, '0')}` : '0:00';
    return line(elapsed, typeof rpm === 'number' ? String(Math.round(rpm)) : '—', typeof kmh === 'number' ? String(Math.round(kmh)) : '—', datalog.samples.length);
}
