'use client';

import { memo, useMemo, useState } from 'react';
import { ScanLine } from 'lucide-react';
import { formatErrorCode } from '@tsunagi/ds2-mss54';
import {
    DataList,
    DataRow,
    Field,
    LABEL,
    ListControls,
    MicroLabel,
    Pane,
    Provenance,
    Section,
    Well,
    humanName,
} from '../../components/ui';
import type { ErrorMemoryEntry } from '@tsunagi/ds2-mss54';
import type { RawFaultRead } from '@tsunagi/monitoring-engine';
import { normCode } from '../../lib/faultCode';
import { useLang } from '../../lib/i18n';
import { JobRows, type JobRowsProps } from '../../components/JobRows';
import { text as resolveText, type EcuProfile } from '@tsunagi/monitoring-engine';
import { Awaiting } from '../shared/Awaiting';
import { CountReadout } from '../shared/CountReadout';
import { FreezeFrame } from '../shared/FreezeFrame';
import { codeText, faultName } from '../../lib/faultText';
import { isUnnamedLocation, kindsJa } from '../../lib/faultKinds';
import { mss54Present, presentFromKinds } from '@tsunagi/monitoring-engine';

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

    // Code-keyed now. The old table was an unindexed bag of strings scraped by
    // XOR-ing the .prg and truncated at exactly 250, so a fault could be looked
    // up only by reading German. FORTTEXTE is the SGBD's real mapping.
    const faultByCode = useMemo(
        () => new Map((catalog?.faultText ?? []).map((f) => [normCode(f.code), f])),
        [catalog],
    );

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
                    <Well className="max-w-[60ch]">
                        <p className="break-all font-mono text-xs text-slate-300">{ident.hex}</p>
                    </Well>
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
                count={faults?.length}
                note={rawFaults ? t.faults_raw_note(rawFaults.length) : undefined}
            >
            {rawFaults ? (
                // No decoder for this module: what went out and what came back, nothing read into it.
                <div className="flex flex-col gap-2">
                    {rawFaults.map((r) => (
                        <Well key={r.request} className="max-w-[60ch]">
                            <p className="break-all font-mono text-xs text-slate-300">
                                {r.request} → {r.response || '—'}
                            </p>
                            <p className="font-mono text-[10px] text-slate-600">{r.source}</p>
                        </Well>
                    ))}
                    {/* The module's own FS_LESEN, run here (lib/sgbd/faultRead): its entries with its own text,
                        or the catalogue's translation of the same code where there is one. */}
                    {rawFaults.some((r) => r.jobFaults) ? (
                        <>
                            <DataList>
                                {rawFaults.flatMap((r) =>
                                    (r.jobFaults?.faults ?? []).map((d, i) => {
                                        const meaning = faultName(catalog, d.code, lang);
                                        const present = presentFromKinds(d.kinds);
                                        return (
                                            <DataRow
                                                key={`${r.request}-${d.code ?? i}`}
                                                code={codeText(catalog, d.code)}
                                                codeTone="danger"
                                                name={meaning?.text ?? humanName(isUnnamedLocation(d.text) ? t.fault_unnamed : (d.text ?? ''))}
                                                trailing={
                                                    present === null ? undefined : (
                                                        <span className="shrink-0 font-mono text-[10px] text-slate-600">{present ? t.fault_present_now : t.fault_stored}</span>
                                                    )
                                                }
                                                detail={
                                                    <>
                                                        {d.kinds.length > 0 && lang === 'ja' && <p className="text-[10px] text-slate-400">{kindsJa(d.kinds).join(' · ')}</p>}
                                                        <p className="font-mono text-[10px] text-slate-500">{[d.text, ...d.kinds].filter(Boolean).join(' · ')}</p>
                                                    </>
                                                }
                                            />
                                        );
                                    }),
                                )}
                            </DataList>
                            {rawFaults.some((r) => r.jobFaults?.status === 'OKAY') && rawFaults.every((r) => !r.jobFaults || (r.jobFaults.status === 'OKAY' && r.jobFaults.stopped === null && r.jobFaults.faults.length === 0)) ? <p className="py-2 text-xs text-emerald-400">{t.faults_none}</p> : null}
                            <Provenance>{t.faults_jobRead}</Provenance>
                        </>
                    ) : null}
                    {/* DSC MK60 (lib/kwpOnDs2): the codes, read as ISO 14230 lays a $58 answer out —
                        not yet confirmed on a MK60, and said so; the bytes above stay the answer. */}
                    {/* Another module's codes, read where its own SGBD reads them (engine faultLayouts) —
                        checked against EDIABAS in simulation, not yet on a car, and said so. */}
                    {rawFaults.some((r) => r.decoded) ? (
                        <>
                            <DataList>
                                {rawFaults.flatMap((r) =>
                                    (r.decoded ?? []).map((d, i) => {
                                        const known = faultByCode.get(normCode(d.code));
                                        const meaning = known && catalog ? resolveText(catalog, known.text, lang) : null;
                                        const state = d.present === true ? t.fault_present_now : d.present === false ? t.fault_stored : null;
                                        return (
                                            <DataRow
                                                key={`${r.request}-${d.code}-${i}`}
                                                code={d.code}
                                                codeTone="danger"
                                                name={meaning?.text ?? humanName('')}
                                                trailing={
                                                    <span className="shrink-0 font-mono text-[10px] text-slate-600">
                                                        {[state, d.count === null ? null : `×${d.count}`].filter(Boolean).join(' ')}
                                                    </span>
                                                }
                                            />
                                        );
                                    }),
                                )}
                            </DataList>
                            {rawFaults.every((r) => !r.decoded || r.decoded.length === 0) ? <p className="py-2 text-xs text-emerald-400">{t.faults_none}</p> : null}
                            <Provenance>{t.faults_layout_unverified}</Provenance>
                        </>
                    ) : null}
                    {rawFaults.some((r) => r.kwpDtcs) ? (
                        <>
                            <DataList>
                                {rawFaults.flatMap((r) =>
                                    (r.kwpDtcs ?? []).map((d) => {
                                        const known = faultByCode.get(normCode(d.code));
                                        const meaning = known && catalog ? resolveText(catalog, known.text, lang) : null;
                                        return (
                                            <DataRow
                                                key={`${r.request}-${d.code}`}
                                                code={d.code.toUpperCase().replace('0X', '0x')}
                                                codeTone="danger"
                                                name={meaning?.text ?? humanName('')}
                                                trailing={<span className="shrink-0 font-mono text-[10px] text-slate-600">{`0x${d.status.toString(16).padStart(2, '0')}`}</span>}
                                            />
                                        );
                                    }),
                                )}
                            </DataList>
                            {rawFaults.every((r) => r.kwpDtcs?.length === 0) ? <p className="py-2 text-xs text-emerald-400">{t.faults_none}</p> : null}
                            <Provenance>{t.faults_kwp_estimated}</Provenance>
                        </>
                    ) : null}
                </div>
            ) : faults === null ? (
                <p className="py-2 font-mono text-xs uppercase text-slate-600">{t.awaiting_read}</p>
            ) : faults.length === 0 ? (
                <p className="py-2 text-xs text-emerald-400">{t.faults_none}</p>
            ) : (
                <DataList>
                    {faults.map((f) => {
                        const code = formatErrorCode(f.errorCode);
                        const known = faultByCode.get(normCode(code));
                        const meaning = known && catalog ? resolveText(catalog, known.text, lang) : null;
                        return (
                            <DataRow
                                key={`${f.number}-${f.errorCode}`}
                                code={code}
                                codeTone="danger"
                                name={meaning?.text ?? humanName('')}
                                trailing={
                                    <span className="shrink-0 font-mono text-[10px] text-slate-600">
                                        {mss54Present(f.errorType) ? t.fault_present_now : t.fault_stored} {formatErrorCode(f.errorType)}
                                    </span>
                                }
                                detail={
                                    <>
                                        {meaning?.original && meaning.original !== meaning.text && (
                                            <p className="font-mono text-[10px] text-slate-500">{meaning.original}</p>
                                        )}
                                        <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                                            <Field label={t.faults_frequency} value={f.frequencyCounter} />
                                            <Field label={t.faults_logistics} value={f.logisticsCounter} />
                                        </div>
                                        <MicroLabel>{t.faults_freezeFrames}</MicroLabel>
                                        {f.environmentSets.map((s, i) => (
                                            <FreezeFrame
                                                key={i}
                                                index={i}
                                                code={code}
                                                bytes={[s.condition1, s.condition2, s.condition3, s.condition4]}
                                                counter={s.counter}
                                                profile={catalog}
                                                lang={lang}
                                            />
                                        ))}
                                    </>
                                }
                            />
                        );
                    })}
                </DataList>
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
