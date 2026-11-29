'use client';

import { memo, useMemo, useState } from 'react';
import { ScanLine } from 'lucide-react';
import {
    DataList,
    DataRow,
    Fold,
    LABEL,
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
import { FaultEntries } from '../shared/FaultEntries';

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
    ident: { hex: string; length: number } | null;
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
    ident,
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

    return (
        <Pane>
            {ident && (
                <Section title="IDENT" note={t.ident_note(ident.length)}>
                    {/* The identity's bytes, folded: off the main screen, one press away (audit U10). */}
                    <Fold label={t.fault_bytes}>
                        <p className="max-w-[60ch] break-all font-mono text-xs text-slate-300">{ident.hex}</p>
                    </Fold>
                </Section>
            )}

            {/* The module's own jobs on DIAGNOSIS (its identity, coding and fault reads, the clear), folded
                under the faults: the faults are what this tab is for (audit H6, canvas M2). Opened, they are
                the same rows the assistant reads (lib/rows). The fold opens by itself for a row someone
                chose or put here (monitoring_stage), and while the filter is on: a row looked for is shown. */}
            {jobRows && (
                <details
                    data-rows-fold="diagnosis"
                    open={!folded}
                    onToggle={(e) => {
                        const open = e.currentTarget.open;
                        if (open === !folded) return;
                        setFoldOpen(open);
                        setShutFor(open ? null : foldKey);
                    }}
                >
                    <summary className={`cursor-pointer select-none py-1 ${LABEL} text-slate-500`}>{t.rows_title.diagnosis}</summary>
                    <JobRows tab="diagnosis" {...jobRows} />
                </details>
            )}

            {/* The ECU's learned values used to be a section here, read from a
                sub-action button. They have their own tab now — see
                `views/adaptation`. They are not a footnote to the fault memory:
                after a repair they are the thing you came to look at, and the
                ECU's reset for them needed somewhere to be refused out loud. */}

            <Section
                title={t.faults_read}
                count={entries?.length ?? faults?.length}
                note={rawFaults && !source ? t.faults_raw_note(rawFaults.length) : undefined}
            >
                {/* One part for every reading (views/shared/FaultEntries): the MSS54's decoder, the module's own
                    FS_LESEN run here (lib/sgbd/faultRead), where its SGBD reads the records (faultLayouts, not
                    yet confirmed on a car), the MK60's $58 estimate. The six questions under each row; the bytes
                    folded at the foot, the answer still (audit K4, U10). */}
                {entries ? (
                    <FaultEntries
                        entries={entries}
                        bytes={rawFaults ?? undefined}
                        unverified={source?.via === 'fault-layout' ? t.faults_layout_unverified : source?.via === 'kwp-iso14230' ? t.faults_kwp_estimated : undefined}
                        emptyText={t.faults_none}
                    />
                ) : rawFaults ? (
                    // Nothing reads this answer: its bytes are all there is, one press away.
                    <FaultEntries entries={[]} bytes={rawFaults} />
                ) : (
                    <p className="py-2 font-mono text-xs uppercase text-slate-600">{t.awaiting_read}</p>
                )}
            </Section>

            {catalog && (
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
            )}
        </Pane>
    );
});

/**
 * How many faults are stored — the one number this tab is about.
 *
 * Nothing read yet is an EMPTY state, not a zero. Rendering "—" put a barely
 * visible dash in the middle of a 460px void; the canonical placeholder says
 * what the instrument is waiting for instead.
 */
export function DiagnosisViz({ faults }: Pick<FaultRead, 'faults'>) {
    const { t } = useLang();
    const n = faults?.length;
    if (n === undefined) return <Awaiting icon={ScanLine} label={t.awaiting_read} />;
    return (
        <CountReadout
            value={n}
            tone={n === 0 ? 'text-emerald-400' : 'text-red-400'}
            caption={n === 0 ? t.viz_clean : t.viz_faults}
        />
    );
}
