'use client';

import { memo, useMemo, useState } from 'react';
import { ArrowLeft, CloudDownload, Database, Eye, Link2, Trash2 } from 'lucide-react';
import { ConfirmDialog } from '../../components/ConfirmDialog';
import { DataList, DataRow, Field, LABEL, MultiTitle, Pane, Pill, Section, TextButton, Well, humanName } from '../../components/ui';
import { useShowDetail } from '../../components/shell/ShowDetail';
import { isShown, useFaultDetail, type FaultShown } from '../shared/FaultDetail';
import { faultTitle } from '../../lib/faultWords';
import { useLang } from '../../lib/i18n';
import { faultEntries, faultSourceOfRaw, type EcuProfile, type FaultEntry } from '@tsunagi/monitoring-engine';
import { KEEP_MS, expiresAt, type Episode, type JournalEvent } from '@tsunagi/monitoring-engine';
import { needsSync, parseCsv, savedScanFaults, sessionFaultCount, sessionLabel, summarise, type SavedSession } from '@tsunagi/monitoring-engine';
import { SAVE_TONE, SYNC_TONE } from '../../lib/sync/status';
import { CountReadout } from '../shared/CountReadout';
import { FaultEntries, useCatalogs } from '../shared/FaultEntries';
import type { StatusLook } from '../../lib/sync/status';

import { SavedValues } from './SavedValues';
import type { CrashRecord } from '../../lib/crashRecord';
import { crashText } from '../../lib/crashText';

export interface MemoryViewState {
    viewing: string | null; view(id: string | null): void; local: SavedSession[] | null; busy: string | null;
    saveLook: StatusLook; syncLook: StatusLook | null; current: { faults: number | null; samples: number; failures: number };
    content: boolean; notice: { tone: 'error'|'ok'|'warn'|'info'; text: string } | null;
    unkept: Episode[]; now: number; undatedExpiry(ep: Episode): number | null; episodeNow: Episode | null; cloudEnabled: boolean;
    save(): unknown; keep(start: number): unknown; join(ep: Episode): unknown; removeLocal(id: string): unknown;
    /** The account's sessions, as SESSION SYNC lists them (null until the account answered: not signed in, or not yet). */
    cloud: readonly { id: string }[] | null;
    /** The gate's answer: only `active` (signed in) shows the account's line (nothing is asked for anyone else). */
    gate: { state: string } | null;
}

/**
 * The account's sessions as MEMORY counts them: how many, and how many of them are not on this device. Null
 * unless the person is signed in and the account answered — someone not signed in is asked nothing and shown
 * nothing of an account (the list is read only after the gate says `active`, useSessions `readCloud`).
 */
export function accountSessions(s: Pick<MemoryViewState, 'cloudEnabled' | 'cloud' | 'gate' | 'local'>): { total: number; notHere: number } | null {
    if (!s.cloudEnabled || s.gate?.state !== 'active' || s.cloud === null) return null;
    const here = new Set((s.local ?? []).map((x) => x.id));
    return { total: s.cloud.length, notHere: s.cloud.filter((x) => !here.has(x.id)).length };
}

type Confirm = { id: string; label: string; synced: boolean };

const when = (ms: number) => new Date(ms).toLocaleString();

/**
 * MEMORY — MANUAL's records: what this connection holds and SAVE, the records on this device, and
 * the door to SESSION SYNC (SyncPanel). A read-only viewer opens a saved record in place of the
 * list. The last tab (operator, 2026-11-02): MANUAL is tried first and kept afterwards. Behind
 * SYNC, as TUNER has it: the account, its copies, the error records, ASSISTANT and the reads
 * cleared for a moving car.
 *
 * Preview only (lib/features.ts `sessionSync`).
 */
export const SessionsView = memo(function SessionsView({
    sessions: s,
    catalog,
    ecuId,
    crashes = [],
    onOpenCrash,
    onOpenSync,
    assistantOn,
    movingOk,
}: {
    /** Whether the assistant is on, for its line (canvas M8: 「アシスタント ON」). */
    assistantOn?: boolean;
    /** How many reads the ledger lets go while moving (canvas M8: 「走行中も許すもの（台帳）」). */
    movingOk?: number;
    /** 「開く ›」 on a crash record: MULTI shows it (canvas N5). */
    onOpenCrash?: (r: CrashRecord) => void;
    sessions: MemoryViewState;
    /** 落ちた記録 (lib/crashRecord): the pages of this app that died without closing, oldest first. */
    crashes?: readonly CrashRecord[];
    /** Opens SESSION SYNC (SyncPanel), where the assistant and the ledger are set. The hub's SYNC opens it too. */
    onOpenSync?: () => void;
    /** The loaded module's catalogue, used to name a saved fault when the session is for the same module. */
    catalog: EcuProfile | null;
    ecuId: string;
}) {
    const { t } = useLang();
    // Which saved session is open: the sessions' own, so the assistant can open one too (SC12 step 1).
    const viewing = s.viewing;
    const setViewing = s.view;
    const [confirm, setConfirm] = useState<Confirm | null>(null);
    const viewed = viewing ? (s.local ?? []).find((x) => x.id === viewing) : undefined;
    const busy = s.busy !== null;

    const dialog = confirm && (
        <ConfirmDialog
            title={t.sessions_deleteLocal_title}
            consequence={t.sessions_deleteLocal_consequence(confirm.label, confirm.synced)}
            confirmLabel={t.sessions_delete_confirm}
            onCancel={() => setConfirm(null)}
            onConfirm={() => {
                setConfirm(null);
                if (viewing === confirm.id) setViewing(null);
                void s.removeLocal(confirm.id);
            }}
        />
    );

    if (viewed) {
        return (
            <>
                <SessionViewer
                    session={viewed}
                    catalog={viewed.ecu === ecuId ? catalog : null}
                    onBack={() => setViewing(null)}
                />
                {dialog}
            </>
        );
    }

    return (
        <Pane>
            <Section
                title={t.sessions_current}
                info={t.sessions_current_info}
                actions={
                    // The state words only, at the right of the head (canvas M8: 「NOTHING YET · SYNCED」). The
                    // presses are SAVE in the row below and the hub's SAVE and SYNC; below 900px the menu
                    // sheet's SESSION cells, where TUNER keeps them (tsunagi-m-ux §11). Words and tones from
                    // lib/sync/status, so the places cannot disagree.
                    <span className={`flex items-baseline gap-2 font-mono ${LABEL}`} data-memory-state>
                        <span className={SAVE_TONE[s.saveLook.tone] ?? 'text-slate-400'} title={s.saveLook.title}>{s.saveLook.label}</span>
                        {s.syncLook && (
                            <>
                                <span className="text-slate-600">·</span>
                                <span className={SYNC_TONE[s.syncLook.tone] ?? 'text-slate-400'} title={s.syncLook.title}>{s.syncLook.label}</span>
                            </>
                        )}
                    </span>
                }
            >
                <div className="flex flex-col gap-1.5">
                    <div className="flex items-baseline justify-between gap-3 text-xs text-slate-300">
                        {s.content ? <CurrentCounts s={s} /> : <span className="text-slate-500">{t.sessions_nothing}</span>}
                    </div>
                    {/* The outcome of the last SAVE or SYNC is the HUB's notice line (page.tsx), not a line here. */}
                </div>
            </Section>

            {/* What the journal recorded and SAVE has not kept (lib/journal): newest first, each
                with its days left. SAVE keeps one whole; JOIN joins it to the one before it. */}
            <Section title={t.sessions_unkept} count={s.unkept.length + (s.content ? 1 : 0)} info={t.sessions_unkept_info}>
                {s.unkept.length === 0 && !s.content ? (
                    <p className="py-2 text-xs text-slate-500">{t.sessions_emptyUnkept}</p>
                ) : (
                    <DataList>
                        {/* This connection, first: what it recorded and read, and SAVE in its row (canvas M8:
                            「03:02 からの記録（n・tmot） SAVE」). */}
                        {s.content && (
                            <DataRow
                                key="now"
                                data={{ 'data-unkept-now': '' }}
                                name={humanName(nowLabel(s, t))}
                                trailing={
                                    <TextButton onClick={() => void s.save()} disabled={busy}>
                                        {t.save}
                                    </TextButton>
                                }
                            />
                        )}
                        {s.unkept.map((ep, i) => (
                            <DataRow
                                key={ep.start}
                                name={humanName(sessionLabel(ep.start, ep.ecu ?? ecuId, ep.mock))}
                                trailing={
                                    <span className="flex shrink-0 items-baseline gap-3">
                                        {ep.mock && <Pill tone="secondary">{t.practice}</Pill>}
                                        <TextButton onClick={() => void s.keep(ep.start)} disabled={busy} Icon={Database}>
                                            {t.save}
                                        </TextButton>
                                        {i < s.unkept.length - 1 && (
                                            <TextButton onClick={() => void s.join(ep)} disabled={busy} Icon={Link2}>
                                                {t.join}
                                            </TextButton>
                                        )}
                                    </span>
                                }
                                detail={
                                    <>
                                    <SegmentsLine datalog={lastDatalog(ep)} />
                                    <p className="font-mono text-[11px] text-slate-500">
                                        {t.sessions_counts(lastFaultCount(ep), ep.counts.samples, ep.counts.failures)} ·{' '}
                                        {/* From the later of the episode's end and the minute clock: the clock may still read the
                                            minute before an episode that has just ended. */}
                                        {ep.undated
                                            ? t.sessions_undated(undatedDays(s.undatedExpiry(ep), s.now))
                                            : t.sessions_expiresIn(Math.ceil((expiresAt(ep) - Math.max(s.now, ep.end)) / 86_400_000))}
                                    </p>
                                    </>
                                }
                            />
                        ))}
                    </DataList>
                )}
            </Section>

            <SavedFaults sessions={s.local ?? []} catalog={catalog} />

            <Section title={t.sessions_onDevice} count={s.local?.length}>
                {s.local !== null && s.local.length === 0 ? (
                    <p className="py-2 text-xs text-slate-500">{t.sessions_emptyLocal}</p>
                ) : (
                    <DataList>
                        {(s.local ?? []).map((x) => {
                            const sum = summarise(x);
                            const pending = needsSync(x);
                            return (
                                <DataRow
                                    key={x.id}
                                    name={humanName(x.label)}
                                    leading={
                                        s.cloudEnabled ? (
                                            <Pill tone={pending ? 'neutral' : 'ok'}>{pending ? t.pill_local : t.pill_synced}</Pill>
                                        ) : undefined
                                    }
                                    trailing={
                                        <span className="flex shrink-0 items-baseline gap-3">
                                            {x.mock && <Pill tone="secondary">{t.practice}</Pill>}
                                            <TextButton onClick={() => setViewing(x.id)} Icon={Eye}>
                                                {t.view}
                                            </TextButton>
                                            <TextButton
                                                onClick={() => setConfirm({ id: x.id, label: x.label, synced: !pending })}
                                                disabled={busy}
                                                tone="danger"
                                                Icon={Trash2}
                                            >
                                                {t.remove}
                                            </TextButton>
                                        </span>
                                    }
                                    detail={
                                        <>
                                            <SegmentsLine datalog={x.datalog} />
                                            <p className="font-mono text-[11px] text-slate-500">
                                                {t.sessions_counts(sum.faultCount, sum.sampleCount, sum.failureCount)}
                                            </p>
                                        </>
                                    }
                                />
                            );
                        })}
                    </DataList>
                )}
            </Section>

            {/* The account's sessions, for a signed-in person: they are restored in SESSION SYNC, so MEMORY says
                how many there are and opens it (round 1, 2026-12-17: MEMORY said only 「この端末 0」). */}
            <AccountSessions s={s} onOpen={onOpenSync} />

            <CrashRecords records={crashes} onOpen={onOpenCrash} />

            {/* The assistant and the ledger, one line each (canvas M8); they are set in SESSION SYNC. */}
            {assistantOn !== undefined && (
                <OneLine title={t.sessions_assistant} onOpen={onOpenSync} data="assistant">
                    {assistantOn ? 'ON' : 'OFF'}
                </OneLine>
            )}
            {movingOk !== undefined && (
                <OneLine title={t.sessions_movingOk} onOpen={onOpenSync} data="moving-ok">
                    {movingOk}
                </OneLine>
            )}

            {dialog}
        </Pane>
    );
});

/** 「アカウント」: how many sessions the account holds, how to open them, and the press that opens SYNC. */
function AccountSessions({ s, onOpen }: { s: MemoryViewState; onOpen?: () => void }) {
    const { t } = useLang();
    const a = accountSessions(s);
    if (!a) return null;
    return (
        <Section
            title={t.sessions_inAccount}
            count={a.total}
            actions={
                onOpen ? (
                    <TextButton onClick={onOpen} Icon={CloudDownload}>
                        {t.sessions_openSync}
                    </TextButton>
                ) : undefined
            }
        >
            <p className="py-2 text-xs text-slate-400" data-memory-account={a.total}>
                {a.total === 0 ? t.sessions_emptyCloud : t.sessions_accountHow(a.total, a.notHere)}
            </p>
        </Section>
    );
}

/** 落ちた記録: newest first, each with when, what was running, and how heavy the page was. */
function CrashRecords({ records, onOpen }: { records: readonly CrashRecord[]; onOpen?: (r: CrashRecord) => void }) {
    const { t } = useLang();
    return (
        <Section title={t.crash_title} count={records.length} info={t.crash_info}>
            {records.length === 0 ? (
                <p className="py-2 text-xs text-slate-500">{t.crash_empty}</p>
            ) : (
                <DataList>
                    {/* One line a record, 「[時刻] · [画面] · 直前の操作：[操作] · 開く ›」 (canvas M8, N5); its
                        details are MULTI's. */}
                    {[...records].reverse().map((r) => {
                        const x = crashText(r, t);
                        return (
                            <DataRow
                                key={r.page}
                                data={{ 'data-crash-row': r.page }}
                                name={humanName(t.crash_row(x.when, x.screen, x.doing))}
                                trailing={
                                    onOpen ? (
                                        <TextButton onClick={() => onOpen(r)}>{t.crash_open}</TextButton>
                                    ) : undefined
                                }
                            />
                        );
                    })}
                </DataList>
            )}
        </Section>
    );
}

/** A crash record on MULTI (canvas N5): when, the screen, the last action, what ran then, the memory. */
export function CrashDetail({ record }: { record: CrashRecord }) {
    const { t } = useLang();
    const x = crashText(record, t);
    const rows: [string, string][] = [
        [t.crash_rows.when, x.when],
        [t.crash_rows.screen, x.screen],
        [t.crash_rows.doing, x.doing],
        [t.crash_rows.running, x.detail],
        [t.crash_rows.memory, x.weight],
    ];
    return (
        <div className="p-4" data-crash-detail>
            <MultiTitle>{t.crash_detailTitle}</MultiTitle>
            <table className="w-full border-collapse text-left text-xs">
                <tbody>
                    {rows.map(([k, v]) => (
                        <tr key={k} className="border-b border-slate-800/60">
                            <td className="w-24 px-1 py-1.5 align-top text-slate-500">{k}</td>
                            <td className="px-1 py-1.5 text-slate-200">{v}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
        </div>
    );
}

function lastDatalog(ep: { events: readonly JournalEvent[] }): SavedSession['datalog'] {
    for (let i = ep.events.length - 1; i >= 0; i--) {
        const e = ep.events[i];
        if (e.kind === 'datalog') return e.datalog;
    }
    return null;
}

/** A recording's segments, one line: each stretch's channels, blocks and rate, where its channels changed. */
function SegmentsLine({ datalog }: { datalog: SavedSession['datalog'] }) {
    const { t } = useLang();
    const segs = datalog?.segments ?? [];
    if (segs.length === 0) return null;
    return (
        <p className="truncate font-mono text-[11px] text-slate-500">
            {t.sessions_segments(segs.map((x) => t.datalog_segmentLine(x.channels, x.blocks, x.rateHz)).join(' / '))}
        </p>
    );
}

/**
 * Days left for an undated episode: from when it was found, counted on the minute clock — which can
 * still read 0 in the minute after the page opened, so never more than the full week.
 */
function undatedDays(expiry: number | null, now: number): number | null {
    if (expiry === null) return null;
    return Math.ceil((expiry - Math.max(now, expiry - KEEP_MS)) / 86_400_000);
}

/** The newest fault read in an episode, counted as a saved session counts it; null when none was read. */
/** The faults an episode would be kept with: every module's from its last scan, as SAVE counts them (sessionFaultCount). */
function lastFaultCount(ep: Episode): number | null {
    const last = <K extends 'faults' | 'scan'>(kind: K) => [...ep.events].reverse().find((e): e is Extract<Episode['events'][number], { kind: K }> => e.kind === kind);
    const faults = last('faults');
    return sessionFaultCount({ faults: faults?.faults ?? null, faultsAt: faults?.t, scan: last('scan')?.scan ?? null });
}

/** This connection's row in 「まだ残していない」: from when, and the channels it recorded (canvas M8). */
function nowLabel(s: MemoryViewState, t: ReturnType<typeof useLang>['t']): string {
    const ep = s.episodeNow;
    const when = ep ? (ep.undated ? t.sessions_timeUnsure : new Date(ep.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })) : '—';
    const log = ep ? lastDatalog(ep) : null;
    const channels = log ? log.channels.map((c) => c.split(':').pop() ?? c) : [];
    return channels.length > 0 ? t.sessions_recordFrom(when, channels.join('・')) : t.sessions_readFrom(when);
}

/** A section that is one line: its title, and at the right what it holds, pressed to open where it is set. */
function OneLine({ title, children, onOpen, data }: { title: string; children: React.ReactNode; onOpen?: () => void; data: string }) {
    return (
        <Section
            title={title}
            actions={
                onOpen ? (
                    <button type="button" onClick={onOpen} className={`font-mono ${LABEL} text-slate-400 hover:text-blue-400`} data-memory-line={data}>
                        {children}
                    </button>
                ) : (
                    <span className={`font-mono ${LABEL} text-slate-400`} data-memory-line={data}>
                        {children}
                    </span>
                )
            }
        >
            {null}
        </Section>
    );
}

/**
 * 保存した故障 (canvas M8): every fault the sessions on this device kept, one line each — when, the module,
 * the code and its name — and 「詳細」 shows it on MULTI as DIAGNOSIS does (M3).
 */
function SavedFaults({ sessions, catalog }: { sessions: readonly SavedSession[]; catalog: EcuProfile | null }) {
    const { lang, t } = useLang();
    const { shown, show } = useFaultDetail();
    const showDetail = useShowDetail();
    const known = useMemo(() => new Map(catalog ? [[catalog.id, catalog] as const] : []), [catalog]);
    const ids = useMemo(
        () => [
            ...new Set(
                sessions.flatMap((x) => [
                    ...(x.faults ? ['mss54'] : []),
                    ...(x.rawFaults ? [x.ecu] : []),
                    ...(x.scan?.modules ?? []).flatMap((m) => (m.source ? [m.source.via === 'mss54-decoder' ? 'mss54' : (m.module ?? '')] : [])),
                ]),
            ),
        ].filter(Boolean),
        [sessions],
    );
    const catalogs = useCatalogs(ids, known);
    const rows = useMemo(() => {
        const out: Array<{ key: string; at: number; module: string; entry: FaultEntry; where: string; bytes?: FaultShown['bytes'] }> = [];
        const nameOf = (id: string) => {
            const p = catalogs.get(id);
            const n = p ? (lang === 'ja' ? p.name || p.name_en : p.name_en || p.name) : id;
            return n.split(/\s*[（(]/)[0];
        };
        for (const x of [...sessions].sort((a, b) => b.createdAt - a.createdAt)) {
            const at = x.faultsAt ?? x.createdAt;
            const add = (module: string, entries: readonly FaultEntry[], where: string, bytes?: FaultShown['bytes']) =>
                entries.forEach((entry, i) => out.push({ key: `${where}:${i}`, at, module, entry, where, bytes }));
            if (x.faults) add(nameOf('mss54'), faultEntries({ via: 'mss54-decoder', entries: x.faults }, catalogs.get('mss54') ?? null), `saved:${x.id}:mss54`);
            if (x.rawFaults) {
                const src = faultSourceOfRaw(x.rawFaults);
                if (src) add(nameOf(x.ecu), faultEntries(src, catalogs.get(x.ecu) ?? null), `saved:${x.id}:${x.ecu}`, x.rawFaults);
            }
            for (const m of x.scan?.modules ?? []) {
                if (!m.source) continue;
                const id = m.source.via === 'mss54-decoder' ? 'mss54' : (m.module ?? '');
                add(nameOf(id), faultEntries(m.source, catalogs.get(id) ?? null), `saved:${x.id}:${m.address}`, m.reads);
            }
        }
        return out;
    }, [sessions, catalogs, lang]);
    return (
        <Section title={t.sessions_savedFaults} count={rows.length}>
            {rows.length === 0 ? (
                <p className="py-2 text-xs text-slate-500">{t.sessions_emptySavedFaults}</p>
            ) : (
                <DataList>
                    {rows.map((r) => (
                        <DataRow
                            key={r.key}
                            data={{ 'data-saved-fault': r.entry.codeText }}
                            selected={isShown(shown, r.where, r.entry)}
                            name={humanName(`${when(r.at)} · ${r.module} · ${r.entry.codeText} ${faultTitle(r.entry, lang)?.text ?? t.fault_unnamed}`)}
                            onSelect={() => {
                                show({ entry: r.entry, where: r.where, bytes: r.bytes, module: r.module });
                                showDetail();
                            }}
                            trailing={<span className="shrink-0 text-[11px] text-blue-400">{t.fault_detail}</span>}
                        />
                    ))}
                </DataList>
            )}
        </Section>
    );
}

function CurrentCounts({ s }: { s: MemoryViewState }) {
    const { t } = useLang();
    const ep = s.episodeNow;
    // When it was recorded: the time, or that the time is not yet certain (a head unit's clock that woke
    // in 2006 has not been put right yet; lib/clock) — never the device's wrong date (SC11 step 1).
    const when = ep ? (ep.undated ? t.sessions_timeUnsure : new Date(ep.start).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })) : null;
    // 「保存するもの：故障の読み取り 2 · 記録 1」 (canvas M8): how many reads and recordings SAVE keeps.
    const reads = ep ? ep.events.filter((e) => e.kind === 'faults' || e.kind === 'rawFaults' || e.kind === 'scan').length : s.current.faults === null ? 0 : 1;
    const records = ep ? ep.events.filter((e) => e.kind === 'datalog').length : s.current.samples > 0 ? 1 : 0;
    return (
        <span data-memory-keeps>
            {t.sessions_keeps(reads, records, s.current.failures)}
            {when && ` · ${when}`}
        </span>
    );
}

/**
 * One saved session, read-only: the identity and faults as they were read, the datalog as the CSV
 * holds it, and each failure with the comms-log lines before it. Nothing here can send to a car —
 * it draws a record, and the record does not change by being looked at.
 */
function SessionViewer({
    session,
    catalog,
    onBack,
}: {
    session: SavedSession;
    catalog: EcuProfile | null;
    onBack: () => void;
}) {
    const { t } = useLang();
    // The catalogue of every module a kept fault is in, for its names (the session's own module given).
    const known = useMemo(() => new Map(catalog ? [[catalog.id, catalog] as const] : []), [catalog]);
    const ids = useMemo(
        () => [
            ...(session.faults ? ['mss54'] : []),
            ...(session.rawFaults ? [session.ecu] : []),
            ...(session.scan?.modules ?? []).flatMap((m) => (m.source ? [m.source.via === 'mss54-decoder' ? 'mss54' : (m.module ?? '')] : [])).filter(Boolean),
        ],
        [session],
    );
    const catalogs = useCatalogs(ids, known);
    const rawSource = session.rawFaults ? faultSourceOfRaw(session.rawFaults) : null;
    const rawEntries = rawSource ? faultEntries(rawSource, catalogs.get(session.ecu) ?? null) : null;
    const csv = session.datalog ? parseCsv(session.datalog.csv) : null;

    return (
        <Pane>
            <Section
                title={session.label}
                actions={
                    <TextButton onClick={onBack} tone="neutral" Icon={ArrowLeft}>
                        {t.back}
                    </TextButton>
                }
            >
                <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                    <Field label="ECU" value={session.ecu.toUpperCase()} />
                    <Field label="BUILD" value={session.appBuild ?? '—'} />
                    {session.mock && <Pill tone="secondary">{t.practice}</Pill>}
                </div>
            </Section>

            {session.ident && (
                <Section title="IDENT" note={t.ident_note(session.ident.length)}>
                    <Well className="max-w-[60ch]">
                        <p className="break-all font-mono text-xs text-slate-300">{session.ident.hex}</p>
                    </Well>
                </Section>
            )}

            {/* Every module's faults as the session's scan read them (SC02: kept before a clear), drawn by the
                same part as DIAGNOSIS draws a fresh read (views/shared/FaultEntries): the six questions under
                each, the kept bytes folded. A scan kept before its readings were (PR 5) shows its codes. */}
            {session.scan && (
                <Section title={t.scan_title} count={savedScanFaults(session.scan)}>
                    <DataList>
                        {session.scan.modules
                            .filter((m) => (m.faults?.length ?? 0) > 0 || m.cutShort)
                            .map((m) => (
                                <DataRow
                                    key={m.address}
                                    code={m.address}
                                    codeTone="danger"
                                    name={humanName('')}
                                    ident={m.module ?? '?'}
                                    trailing={<span className="shrink-0 font-mono text-[10px] text-slate-500">{t.scan_outcome.faults(m.faults?.length ?? 0)}</span>}
                                    below={
                                        <div className="space-y-1 pl-[52px]">
                                            {m.source ? (
                                                <FaultEntries
                                                    entries={faultEntries(m.source, catalogs.get(m.source.via === 'mss54-decoder' ? 'mss54' : (m.module ?? '')) ?? null)}
                                                    bytes={m.reads}
                                                    where={`memory:${m.address}`}
                                                />
                                            ) : (
                                                <p className="font-mono text-[11px] text-slate-400">
                                                    {(m.faults ?? []).map((f) => `${f.code}${f.present === null ? '' : ` ${f.present ? t.fault_present_now : t.fault_stored}`}`).join(' · ')}
                                                </p>
                                            )}
                                            {m.cutShort && <p className="text-[11px] text-amber-400">{t.scan_partial}</p>}
                                        </div>
                                    }
                                />
                            ))}
                    </DataList>
                </Section>
            )}

            <Section title={t.viewer_faults} count={session.faults?.length ?? (rawEntries ? rawEntries.length : undefined)}>
                {session.faults ? (
                    <FaultEntries entries={faultEntries({ via: 'mss54-decoder', entries: session.faults }, catalogs.get('mss54') ?? null)} emptyText={t.faults_none} />
                ) : rawEntries && session.rawFaults ? (
                    <FaultEntries entries={rawEntries} bytes={session.rawFaults} emptyText={t.faults_none} />
                ) : (
                    <p className="py-2 text-xs text-slate-500">{t.viewer_noFaultsRead}</p>
                )}
            </Section>

            {csv && session.datalog && <SavedValues header={csv.header} rows={csv.rows} count={session.datalog.samples} total={csv.rows.length} />}

            <Section title={t.viewer_failures} count={session.failures.length}>
                {session.failures.length === 0 ? (
                    <p className="py-2 text-xs text-slate-500">{t.viewer_noFailures}</p>
                ) : (
                    <div className="flex flex-col gap-3">
                        {session.failures.map((f, i) => (
                            <div key={i} className="flex flex-col gap-1">
                                <p className="text-xs text-slate-200">
                                    {f.job}
                                    <span className="ml-2 font-mono text-[11px] text-slate-500">{when(f.at)}</span>
                                </p>
                                <p className="break-all font-mono text-[11px] text-red-400">
                                    {f.error}
                                    {f.errorKind ? ` (${f.errorKind})` : ''}
                                </p>
                                <Well>
                                    <pre className="whitespace-pre-wrap break-all font-mono text-[11px] text-slate-400">
                                        {f.excerpt.join('\n')}
                                    </pre>
                                </Well>
                            </div>
                        ))}
                    </div>
                )}
            </Section>
        </Pane>
    );
}

/**
 * The right column on MEMORY: how many sessions this device holds, and, for a signed-in person, how many the
 * account holds (null: not signed in, or the account has not answered — then only the device's).
 */
export function SessionsViz({ count, account = null }: { count: number; account?: number | null }) {
    const { t } = useLang();
    return (
        <div className="flex h-full flex-col p-4">
            <MultiTitle>{t.viz_saved}</MultiTitle>
            <div className="flex min-h-0 flex-1 items-center justify-center gap-10">
                <CountReadout value={count} tone="text-slate-200" caption={t.viz_sessions} />
                {account !== null && <CountReadout value={account} tone="text-slate-200" caption={t.viz_account} />}
            </div>
        </div>
    );
}
