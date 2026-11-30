'use client';

import { memo, useMemo, useState } from 'react';
import { ScanLine } from 'lucide-react';
import {
    DataList,
    DataRow,
    LABEL,
    MicroLabel,
    ListControls,
    Pane,
    Section,
} from '../../components/ui';
import type { ErrorMemoryEntry } from '@tsunagi/ds2-mss54';
import type { RawFaultRead } from '@tsunagi/monitoring-engine';
import { useLang } from '../../lib/i18n';
import { JobRows, type JobRowsProps } from '../../components/JobRows';
import { faultEntries, faultSourceOfRaw, text as resolveText, type EcuProfile } from '@tsunagi/monitoring-engine';
import { Awaiting } from '../shared/Awaiting';
import { CountReadout } from '../shared/CountReadout';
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

    return (
        <Pane>
            {/* The module, by its name and address (canvas M2). Its identity's bytes are not on the main
                screen or in the header any more (design v20: 「ヘッダは IDENT の16進をやめ、モジュール名だけ」);
                they are in the record, and its parts are MULTI's on ALL MODULES. */}
            {name && (
                <div className="flex items-baseline justify-between gap-3">
                    <MicroLabel className="normal-case tracking-normal text-slate-300">{name}</MicroLabel>
                    <span className="shrink-0 font-mono text-[11px] text-slate-500">{hex}</span>
                </div>
            )}

            <Section
                title={t.faults_read}
                count={entries?.length ?? faults?.length}
                note={rawFaults && !source ? t.faults_raw_note(rawFaults.length) : undefined}
            >
                {/* One part for every reading (views/shared/FaultEntries): the MSS54's decoder, the module's own
                    FS_LESEN run here (lib/sgbd/faultRead), where its SGBD reads the records (faultLayouts, not
                    yet confirmed on a car), the MK60's $58 estimate. One line a fault; its six questions and the
                    bytes are MULTI's, behind 「詳細」 (canvas M2, M3; audit K4, U10). */}
                {entries ? (
                    <FaultEntries
                        entries={entries}
                        bytes={rawFaults ?? undefined}
                        unverified={source?.via === 'fault-layout' ? t.faults_layout_unverified : source?.via === 'kwp-iso14230' ? t.faults_kwp_estimated : undefined}
                        emptyText={t.faults_none}
                        where={hex ?? ''}
                    />
                ) : rawFaults ? (
                    // Nothing reads this answer: its bytes are all there is, one press away.
                    <FaultEntries entries={[]} bytes={rawFaults} />
                ) : (
                    <p className="py-2 font-mono text-xs uppercase text-slate-600">{t.awaiting_read}</p>
                )}
            </Section>

            {/* The ECU's learned values have their own tab (views/adaptation). */}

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
                    <summary className={`cursor-pointer select-none py-1.5 ${LABEL} text-slate-500`}>{t.rows_title.diagnosis}</summary>
                    <JobRows tab="diagnosis" {...jobRows} />
                </details>
            )}

            {/* The whole fault table the SGBD publishes, folded at the foot (canvas M2): a code you have not
                got is still one you may look up, and it is the evidence that the names above are read from a
                table rather than invented. */}
            {catalog && (
                <details className="border-t border-slate-800/60" data-fault-table>
                    <summary className={`cursor-pointer select-none py-1.5 ${LABEL} text-slate-500`}>
                        {t.faultRef} <span className="font-mono normal-case tracking-normal text-slate-600">({catalog.faultText.length})</span>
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
        </Pane>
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
export function DiagnosisViz({ faults, rawFaults = null }: Pick<FaultRead, 'faults'> & Partial<Pick<FaultRead, 'rawFaults'>>) {
    const { t } = useLang();
    const { shown } = useFaultDetail();
    const entries = useMemo(() => {
        const source = faults ? ({ via: 'mss54-decoder', entries: faults } as const) : rawFaults ? faultSourceOfRaw(rawFaults) : null;
        return source ? faultEntries(source, null) : null;
    }, [faults, rawFaults]);
    if (shown) return <FaultDetailPanel shown={shown} />;
    if (!entries) return <Awaiting icon={ScanLine} label={t.awaiting_read} />;
    const n = entries.length;
    const said = entries.filter((e) => e.present !== null);
    const now = said.length ? said.filter((e) => e.present).length : null;
    const past = said.length ? said.filter((e) => !e.present).length : null;
    return (
        <div className="flex h-full flex-col">
            <div className="min-h-0 flex-1">
                <CountReadout value={n} tone={n === 0 ? 'text-emerald-400' : 'text-red-400'} caption={n === 0 ? t.viz_clean : t.viz_faults} />
            </div>
            <p className="px-4 pb-3 text-center text-[11px] text-slate-500">{t.fault_summary(n, now, past)}</p>
        </div>
    );
}
