'use client';

import { memo, useMemo, useState } from 'react';
import { ScanLine } from 'lucide-react';
import {
    DataList,
    DataRow,
    LABEL, PLAIN_LABEL,
    MicroLabel,
    MultiTitle,
    ListControls,
    Section,
} from '../../components/ui';
import type { ErrorMemoryEntry } from '@tsunagi/ds2-mss54';
import type { RawFaultRead } from '@tsunagi/monitoring-engine';
import { useLang } from '../../lib/i18n';
import { JobRows, type JobRowsProps } from '../../components/JobRows';
import { appNow, faultEntries, faultSourceOfRaw, text as resolveText, type EcuProfile } from '@tsunagi/monitoring-engine';
import { ModuleIdentity } from './ModuleIdentity';
import { Awaiting } from '../shared/Awaiting';
import { FaultDetailPanel, FaultEntries } from '../shared/FaultEntries';
import { useFaultDetail } from '../shared/FaultDetail';

/**
 * What the link read, and nothing else about the link.
 *
 * The views take the DATA they render rather than the whole `useDs2Link` object.
 * That is not tidiness: the shell keeps every pane mounted and overlaid, so a
 * pane handed the link re-renders on every datalog sample flush — 226 rows of
 * fault table, twice a second, in the view that is not even up. Narrow props
 * make `memo` able to say no.
 */
export interface FaultRead {
    /** The identity's answer. Kept in the record; not drawn on the main screen (design v20). */
    ident?: { hex: string; length: number } | null;
    faults: ErrorMemoryEntry[] | null;
    /** A module with no decoder: the frames its own FS_LESEN sends, and the bytes that came back. */
    rawFaults: RawFaultRead[] | null;
}

/**
 * DIAGNOSIS — what the ECU is complaining about, and what the complaint means.
 *
 * Two sections that look alike and are not. The top one is what THIS car
 * answered. The bottom one is the whole fault table the SGBD publishes, and it
 * is here because a code you have not got is still a code you may be looking
 * up — and because it is the evidence that the names above are being resolved
 * from a table rather than invented.
 */
export const DiagnosisView = memo(function DiagnosisView({
    faults,
    rawFaults,
    catalog,
    jobRows,
}: FaultRead & { catalog: EcuProfile | null; jobRows?: JobRowsProps | null }) {
    const { lang, t } = useLang();
    const [query, setQuery] = useState('');
    // The job rows' fold: shut by default (the faults come first), open for a row chosen or placed here
    // and while the filter looks for rows — until someone shuts it for that row or that filter.
    const [foldOpen, setFoldOpen] = useState(false);
    const [shutFor, setShutFor] = useState<string | null>(null);
    const foldKey = `${jobRows?.selectedId ?? ''}|${jobRows?.filter ?? ''}`;
    const forced = (!!jobRows?.selectedId && jobRows.rows.some((r) => r.job === jobRows.selectedId)) || !!jobRows?.filter.trim();
    const folded = !(foldOpen || (forced && shutFor !== foldKey));

    // The fault read in the one shape every screen draws (engine faultEntry), named from this module's catalogue.
    const source = useMemo(
        () => (faults ? ({ via: 'mss54-decoder', entries: faults } as const) : rawFaults ? faultSourceOfRaw(rawFaults) : null),
        [faults, rawFaults],
    );
    const entries = useMemo(() => (source ? faultEntries(source, catalog) : null), [source, catalog]);
    const readAt = useReadClock(source);

    // No slice, and no empty-on-empty-query. Returning [] with no query made the
    // counter read `0 / 226`, which is what "no matches" looks like — on a list
    // that had simply not been asked anything yet. The jobs list renders 115 rows
    // without complaint; 226 is not the problem.
    const hits = useMemo(() => {
        if (!catalog) return [];
        const q = query.trim().toLowerCase();
        if (!q) return catalog.faultText;
        return catalog.faultText.filter((f) => {
            if (f.code.toLowerCase().includes(q)) return true;
            const x = catalog.texts[f.text];
            return !!x && [x.de, x.ja, x.en].some((s) => s.toLowerCase().includes(q));
        });
    }, [catalog, query]);

    const hex = catalog ? `0x${catalog.address.toString(16).toUpperCase().padStart(2, '0')}` : null;
    const name = catalog ? (lang === 'ja' ? catalog.name || catalog.name_en : catalog.name_en || catalog.name) : null;
    // The module's short name (before its parentheses), for 「出所 SMG II 自身の FS_LESEN」.
    const short = name ? name.split(/\s*[（(]/)[0] : '';
    const via = entries?.[0]?.via ?? source?.via ?? null;

    return (
        <div className="flex min-h-full flex-col gap-6">
            {/* The module, by its name and address (canvas M2). Its identity's bytes are not on the main
                screen or in the header any more (design v20: 「ヘッダは IDENT の16進をやめ、モジュール名だけ」);
                they are in the record, and its parts are MULTI's on ALL MODULES. */}
            {name && (
                <div className="flex items-baseline justify-between gap-3 max-[899px]:hidden">
                    <MicroLabel className="normal-case tracking-normal text-slate-300">{name}</MicroLabel>
                    <span className="shrink-0 font-mono text-[11px] text-slate-500">{hex}</span>
                </div>
            )}

            {/* 「故障」, and at its right how many, when read and where from (canvas M2, J2). */}
            <Section
                // At the head unit's width the module's line folds into the head: 「SMG II · 故障」 (canvas N1).
                title={
                    <>
                        {short && <span className="min-[900px]:hidden">{short} · </span>}
                        {t.faults_read}
                    </>
                }
                actions={
                    entries ? (
                        <span className="text-[11px] normal-case text-slate-500" data-faults-head>
                            <span className="max-[899px]:hidden">{t.fault_readAt(entries.length, readAt, via ? t.fault_source(via, short) : null)}</span>
                            {/* A head unit's width: how many and when, no source (canvas N1: 「故障 [数] 件 [時刻]」). */}
                            <span className="min-[900px]:hidden">{t.fault_readAt(entries.length, readAt, null)}</span>
                        </span>
                    ) : undefined
                }
                note={rawFaults && !source ? t.faults_raw_note(rawFaults.length) : undefined}
                // How a row reads, behind the ⓘ rather than under the list (tsunagi-m-ux §17).
                info={entries && entries.length > 0 ? t.fault_narrowNote : undefined}
            >
                {/* One part for every reading (views/shared/FaultEntries): the MSS54's decoder, the module's own
                    FS_LESEN run here (lib/sgbd/faultRead), where its SGBD reads the records (faultLayouts, not
                    yet confirmed on a car), the MK60's $58 estimate. One line a fault; its six questions and the
                    bytes are MULTI's, behind 「詳細」 (canvas M2, M3; audit K4, U10). */}
                {entries ? (
                    <>
                    <FaultEntries
                        entries={entries}
                        bytes={rawFaults ?? undefined}
                        unverified={source?.via === 'fault-layout' ? t.faults_layout_unverified : source?.via === 'kwp-iso14230' ? t.faults_kwp_estimated : undefined}
                        emptyText={t.faults_none}
                        where={hex ?? ''}
                        module={short}
                    />
                    </>
                ) : rawFaults ? (
                    // Nothing reads this answer: its bytes are all there is, one press away.
                    <FaultEntries entries={[]} bytes={rawFaults} />
                ) : (
                    <p className="py-2 font-mono text-xs uppercase text-slate-600">{t.awaiting_read}</p>
                )}
            </Section>

            {/* The ECU's learned values have their own tab (views/adaptation). The folds sit at the foot of the
                window (canvas M2). */}
            <div className="mt-auto">

            {/* The module's own jobs on DIAGNOSIS (its identity, coding and fault reads, the clear), folded
                under the faults: the faults are what this tab is for (audit H6, canvas M2). Opened, they are
                the same rows the assistant reads (lib/rows). The fold opens by itself for a row someone
                chose or put here (monitoring_stage), and while the filter is on: a row looked for is shown. */}
            {jobRows && (
                <details
                    data-rows-fold="diagnosis"
                    className="border-t border-slate-800/60"
                    open={!folded}
                    onToggle={(e) => {
                        const open = e.currentTarget.open;
                        if (open === !folded) return;
                        setFoldOpen(open);
                        setShutFor(open ? null : foldKey);
                    }}
                >
                    <summary className={`cursor-pointer select-none py-1.5 ${PLAIN_LABEL} text-slate-500`}>
                        {t.rows_title.diagnosis} <span className="font-mono text-slate-600">{jobRows.rows.length}</span>
                    </summary>
                    <JobRows tab="diagnosis" {...jobRows} />
                </details>
            )}

            {/* The whole fault table the SGBD publishes, folded at the foot (canvas M2): a code you have not
                got is still one you may look up, and it is the evidence that the names above are read from a
                table rather than invented. */}
            {catalog && (
                <details className="border-t border-slate-800/60" data-fault-table>
                    <summary className={`cursor-pointer select-none py-1.5 ${PLAIN_LABEL} text-slate-500`}>
                        {t.faultRef}
                        <span className="font-mono text-slate-600">（{catalog.faultText.length}）</span>
                    </summary>
                    <Section title={t.faultRef} count={catalog.faultText.length} info={t.faultRef_info}>
                        <ListControls
                            query={query}
                            onQuery={setQuery}
                            placeholder={t.faultRef_search}
                            shown={hits.length}
                            total={catalog.faultText.length}
                        />
                        <DataList className="mt-3">
                            {hits.map((f) => {
                                const x = resolveText(catalog, f.text, lang);
                                return (
                                    <DataRow
                                        key={f.code}
                                        code={f.code}
                                        name={x.text}
                                        detail={
                                            x.original !== x.text ? (
                                                <p className="font-mono text-[10px] text-slate-500">{x.original}</p>
                                            ) : undefined
                                        }
                                    />
                                );
                            })}
                        </DataList>
                    </Section>
                </details>
            )}
            </div>
        </div>
    );
});

/**
 * MULTI on one module's DIAGNOSIS. With a fault chosen, its six questions (canvas M3, views/shared
 * FaultDetail). Before one is, how many faults are stored, and how many of them are there now and how many
 * from before, as the module's own read says (canvas M2).
 *
 * Nothing read yet is an EMPTY state, not a zero: the canonical placeholder says what the instrument is
 * waiting for instead.
 */
export function DiagnosisViz({
    faults,
    rawFaults = null,
    ident = null,
    catalog = null,
}: Pick<FaultRead, 'faults'> & Partial<Pick<FaultRead, 'rawFaults' | 'ident'>> & { catalog?: EcuProfile | null }) {
    const { lang, t } = useLang();
    const { shown } = useFaultDetail();
    const entries = useMemo(() => {
        const source = faults ? ({ via: 'mss54-decoder', entries: faults } as const) : rawFaults ? faultSourceOfRaw(rawFaults) : null;
        return source ? faultEntries(source, null) : null;
    }, [faults, rawFaults]);
    if (shown) return <FaultDetailPanel shown={shown} />;
    const name = catalog ? (lang === 'ja' ? catalog.name || catalog.name_en : catalog.name_en || catalog.name) : null;
    const short = name ? name.split(/\s*[（(]/)[0] : '';
    if (!entries && !ident) return <Awaiting icon={ScanLine} label={t.awaiting_read} />;
    const n = entries?.length ?? 0;
    const said = entries?.filter((e) => e.present !== null) ?? [];
    const now = said.length ? said.filter((e) => e.present).length : null;
    const past = said.length ? said.filter((e) => !e.present).length : null;
    // The module's identity, read by its own IDENT job, and the fault count in one line (canvas M2, J2).
    return (
        <div className="flex h-full flex-col p-4" data-module-identity>
            <MultiTitle>{short ? t.ident_of(short) : t.ident_title}</MultiTitle>
            <ModuleIdentity moduleId={catalog?.id ?? null} ident={ident} />
            {/* Read and none is 「故障なし」, never a zero that reads like nothing was asked. */}
            {entries && <p className="mt-3 text-[11px] text-slate-500" data-fault-summary>{n === 0 ? t.viz_clean : t.fault_summary(n, now, past)}</p>}
        </div>
    );
}

/** The clock time a read came in (HH:MM), taken when its value changes: the faults' head says when it was read. */
function useReadClock(value: unknown): string | null {
    // Derived during render when the value changes (React's "adjusting state on a prop change"), not in an effect.
    const [stamp, setStamp] = useState<{ value: unknown; at: string | null }>({ value: null, at: null });
    if (stamp.value !== value) {
        const at = value ? new Date(appNow()).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : null;
        setStamp({ value, at });
        return at;
    }
    return stamp.at;
}
