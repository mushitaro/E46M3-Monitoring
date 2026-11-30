'use client';

import { useEffect, useMemo, useState } from 'react';
import { DataList, DataRow, Field, Fold, LABEL, MicroLabel, Pill, Provenance, Section, humanName } from '../../components/ui';
import { useShowDetail } from '../../components/shell/ShowDetail';
import { isShown, useFaultDetail, type FaultShown } from './FaultDetail';
import { useLang } from '../../lib/i18n';
import { kindsIn } from '../../lib/faultKinds';
import { conditionTitle, faultTitle, recordsAlike, recordsOf, valueText } from '../../lib/faultWords';
import { loadEcuCatalog, type EcuProfile, type FaultCondition, type FaultEntry } from '@tsunagi/monitoring-engine';

/**
 * The catalogues of the modules whose faults a screen names, loaded as it needs them; `known` are ones the
 * caller already has (the module on the screen). A module whose catalogue does not load is named by its
 * SGBD's own German.
 */
export function useCatalogs(ids: readonly string[], known?: ReadonlyMap<string, EcuProfile>): ReadonlyMap<string, EcuProfile> {
    const key = [...new Set(ids)].filter((id) => !known?.has(id)).sort().join(',');
    const [loaded, setLoaded] = useState<ReadonlyMap<string, EcuProfile>>(new Map());
    useEffect(() => {
        if (!key) return;
        let live = true;
        void Promise.all(key.split(',').map((id) => loadEcuCatalog(id).then((p) => [id, p] as const, () => null))).then((xs) => {
            if (live) setLoaded(new Map(xs.filter((x): x is readonly [string, EcuProfile] => x !== null)));
        });
        return () => {
            live = false;
        };
    }, [key]);
    return useMemo(() => new Map([...loaded, ...(known ?? [])]), [loaded, known]);
}

/**
 * A fault memory, drawn one way everywhere (要望 #14, PR 5; canvas M2・M3・N1): DIAGNOSIS of one module, ALL
 * MODULES opened under an address, and a saved session on MEMORY all hand their entries (engine
 * `faultEntries`) to this one part, so a fault reads the same in all three and the same as the assistant
 * hears it (lib/faultWords `describeFault`).
 *
 * The list is one line a fault (design v20, 2026-11-29): the code, the name in the reader's language,
 * present or stored, the count, what the SGBD marks it with, and 「詳細」. The six questions are MULTI's
 * (`FaultDetailPanel`, chosen through ./FaultDetail): what (with the SGBD's own German, small), present or
 * stored, when (the odometer reading), the conditions record by record, how many times, the marks. A
 * question the read does not answer says so (分からない) and is not filled in; there is no severity (D5).
 * Below 900 present-or-stored and the count stand down from the row (canvas N1) and are in the detail.
 *
 * The bytes are the answer: folded in the detail (バイトを見る), never dropped (audit K4, U10). A read that
 * nothing names has only its bytes, and they are folded here, under the list.
 */
export function FaultEntries({
    entries,
    bytes,
    unverified,
    emptyText,
    where = '',
}: {
    entries: readonly FaultEntry[];
    /** The read's frames as sent and the bytes that came back, folded in the detail. */
    bytes?: ReadonlyArray<{ request: string; response: string | null; source?: string }>;
    /** Said beside the list: the reading is not yet confirmed on a car. */
    unverified?: string;
    /** Said where the read holds no fault; omitted, nothing is said. */
    emptyText?: string;
    /** Which list this is (the scan row's address), so the same code in two modules stays two faults. */
    where?: string;
}) {
    const { t } = useLang();
    const via = entries[0]?.via;
    return (
        <div className="space-y-1" data-fault-list={entries.length > 0 ? 'rows' : 'bytes'}>
            {entries.length > 0 ? (
                <>
                    <FaultColumns />
                    <DataList>
                        {entries.map((e, i) => (
                            <FaultEntryRow key={`${e.codeText}-${i}`} entry={e} where={where} bytes={bytes} unverified={unverified} />
                        ))}
                    </DataList>
                </>
            ) : emptyText ? (
                <p className="py-2 text-xs text-emerald-400">{emptyText}</p>
            ) : null}
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                {via && <Provenance>{t.fault_via[via]}</Provenance>}
                {entries.some((e) => e.unverified) && <Pill tone="caution">{t.fault_unverifiedTag}</Pill>}
            </div>
            {unverified && <p className="text-[11px] text-slate-500">{unverified}</p>}
            {entries.length === 0 && bytes && <BytesFold bytes={bytes} />}
        </div>
    );
}

/** The fold that holds a read's bytes. */
function BytesFold({ bytes }: { bytes: ReadonlyArray<{ request: string; response: string | null; source?: string }> }) {
    const { t } = useLang();
    const answered = bytes.filter((b) => b.response !== null);
    if (answered.length === 0) return null;
    return (
        <Fold label={t.fault_bytes} note={answered.length}>
            {answered.map((b, i) => (
                <p key={`${b.request}-${i}`} className="break-all font-mono text-[11px] text-slate-400">
                    {b.request} → {b.response || '—'}
                    {b.source && <span className="ml-2 text-slate-600">{b.source}</span>}
                </p>
            ))}
        </Fold>
    );
}

// The row's columns after the name, the same widths in the heading and in every row (canvas M2).
const COL_STATE = 'hidden w-24 shrink-0 text-right min-[900px]:inline-block';
const COL_COUNT = 'hidden w-12 shrink-0 text-right min-[900px]:inline-block';
const COL_MARKS = 'w-24 shrink-0 text-right';
const COL_DETAIL = 'w-10 shrink-0 text-right';

/** The heading over the fault rows: what each column is. From 900 up; below it the row is code, name, mark. */
function FaultColumns() {
    const { t } = useLang();
    return (
        <div className={`hidden items-baseline gap-x-3 px-2 ${LABEL} normal-case tracking-normal text-slate-600 min-[900px]:flex`} aria-hidden>
            <span className="w-10 shrink-0 text-right">{t.fault_cols.code}</span>
            <span className="min-w-0 flex-1">{t.fault_cols.name}</span>
            <span className={COL_STATE}>{t.fault_cols.state}</span>
            <span className={COL_COUNT}>{t.fault_cols.count}</span>
            <span className={COL_MARKS}>{t.fault_cols.marks}</span>
            <span className={COL_DETAIL} />
        </div>
    );
}

/** One fault, one line. Pressed, its six questions go to MULTI (and below 900, VISU comes up). */
export function FaultEntryRow({
    entry: e,
    where = '',
    bytes,
    unverified,
}: {
    entry: FaultEntry;
    where?: string;
    bytes?: FaultShown['bytes'];
    unverified?: string;
}) {
    const { lang, t } = useLang();
    const { shown, show } = useFaultDetail();
    const showDetail = useShowDetail();
    const title = faultTitle(e, lang);
    const state = e.present === null ? null : e.present ? t.fault_present_now : t.fault_stored;
    return (
        <DataRow
            code={e.codeText}
            codeTone="danger"
            name={title?.text ?? humanName(t.fault_unnamed)}
            selected={isShown(shown, where, e)}
            onSelect={() => {
                show({ entry: e, where, bytes, unverified });
                showDetail();
            }}
            data={{ 'data-fault': e.codeText }}
            trailing={
                <>
                    <span className={`${COL_STATE} font-mono text-[10px] text-slate-400`}>{state}</span>
                    <span className={`${COL_COUNT} font-mono text-[10px] text-slate-500`}>{e.count !== null ? t.fault_times(e.count) : ''}</span>
                    <span className={COL_MARKS}>{e.lamp !== null && <Pill tone={e.lamp ? 'danger' : 'neutral'}>{t.fault_lamp(e.lamp)}</Pill>}</span>
                    <span className={`${COL_DETAIL} text-[11px] text-blue-400`}>
                        <span>{t.fault_detail}</span>
                    </span>
                </>
            }
        />
    );
}

/**
 * MULTI with a fault chosen (canvas M3): its code and name, where it was read from, the six questions, the
 * bytes folded, and what clearing it takes. The heading says which fault, its code as the module writes it.
 */
export function FaultDetailPanel({ shown }: { shown: FaultShown }) {
    const { lang, t } = useLang();
    const e = shown.entry;
    const title = faultTitle(e, lang);
    const records = recordsOf(e);
    return (
        <div className="space-y-3 p-4" data-fault-list="detail" data-fault-detail={e.codeText}>
            <Section
                title={
                    <>
                        {t.fault_detailTitle[0]}
                        <span className="normal-case">{e.codeText}</span>
                        {t.fault_detailTitle[1]}
                    </>
                }
            >
                <p className="flex items-baseline gap-x-2">
                    <span className="font-mono text-sm text-red-400">{e.codeText}</span>
                    <span className="min-w-0 text-sm font-bold text-slate-100">{title?.text ?? t.fault_unnamed}</span>
                </p>
                <div className="mt-1.5 flex flex-wrap items-baseline gap-1.5">
                    <Pill>{t.fault_via[e.via]}</Pill>
                    {records.length > 0 && <Pill>{t.fault_records(records.length)}</Pill>}
                    {e.unverified && <Pill tone="caution">{t.fault_unverifiedTag}</Pill>}
                </div>
            </Section>
            <Section title={t.fault_six} actions={<span className="text-[10px] text-slate-600">{t.fault_sixFrom}</span>}>
                <SixQuestions entry={e} />
            </Section>
            {shown.unverified && <p className="text-[11px] text-slate-500">{shown.unverified}</p>}
            {shown.bytes && <BytesFold bytes={shown.bytes} />}
            <p className="text-[11px] text-slate-500">{t.fault_clearNote}</p>
        </div>
    );
}

function SixQuestions({ entry: e }: { entry: FaultEntry }) {
    const { lang, t } = useLang();
    const title = faultTitle(e, lang);
    const records = recordsOf(e);
    const alike = recordsAlike(records);
    // Records that hold the same values are said once, the rest folded; records that differ are all shown.
    const shown = alike ? records.slice(0, 1) : records;
    const more = alike ? records.slice(1) : [];
    const marks = [
        e.lamp === null ? null : t.fault_lamp(e.lamp),
        e.sporadic === null ? null : t.fault_sporadic(e.sporadic),
        ...kindsIn(e.kinds, lang),
    ].filter((x, i, all): x is string => !!x && all.indexOf(x) === i);
    const unknown = <span className="text-slate-600">{t.fault_unknown}</span>;
    return (
        <dl className="text-[11px]" data-six-questions>
            <Q label={t.fault_q.what}>
                <span className="text-slate-300">{title?.text || t.fault_unnamed}</span>
                {title && !title.translated && <span className="ml-2 text-slate-600">{t.fault_untranslated}</span>}
                {e.sgbdText && title?.translated && <span className="ml-2 font-mono text-[10px] text-slate-600">{e.sgbdText}</span>}
            </Q>
            <Q label={t.fault_q.state}>{e.present === null ? <span className="text-slate-500">{t.fault_notSaid}</span> : <span className="text-slate-300">{e.present ? t.fault_present_now : t.fault_stored}</span>}</Q>
            <Q label={t.fault_q.when}>{records[0]?.when ? <ConditionValue c={records[0].when} /> : unknown}</Q>
            <Q label={t.fault_q.conditions}>
                {records.length === 0
                    ? unknown
                    : shown.map((r) => (
                          <div key={r.set} className="space-y-0.5">
                              {records.length > 1 && <MicroLabel>{t.fault_record(r.set)}</MicroLabel>}
                              {!alike && r.set !== records[0].set && r.when && <ConditionLine c={r.when} />}
                              <Record record={r} label={null} />
                          </div>
                      ))}
            </Q>
            {more.length > 0 && (
                <div className="pl-24">
                    <Fold label={t.fault_moreRecords(more.length, alike)}>
                        {more.map((r) => (
                            <div key={r.set} className="space-y-0.5">
                                <MicroLabel>{t.fault_record(r.set)}</MicroLabel>
                                {r.when && <ConditionLine c={r.when} />}
                                <Record record={r} label={null} />
                            </div>
                        ))}
                    </Fold>
                </div>
            )}
            <Q label={t.fault_q.count}>{e.count === null ? unknown : <span className="font-mono text-slate-300">{t.fault_times(e.count)}</span>}</Q>
            <Q label={t.fault_q.marks}>{marks.length ? <span className="text-slate-300">{marks.join(' · ')}</span> : unknown}</Q>
            {e.other.length > 0 && (
                <div className="pl-24">
                    <Fold label={t.fault_other} note={e.other.length}>
                        <p className="break-all font-mono text-[10px] text-slate-500">{e.other.map((v) => `${v.name}=${v.value}${v.unit ? ` ${v.unit}` : ''}`).join(' · ')}</p>
                    </Fold>
                </div>
            )}
        </dl>
    );
}

/** One question and its answer. */
function Q({ label, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="flex items-baseline gap-x-3 border-b border-slate-800/60 py-1.5 last:border-b-0">
            <dt className={`w-20 shrink-0 ${LABEL} text-slate-600`}>{label}</dt>
            <dd className="min-w-0 flex-1">{children}</dd>
        </div>
    );
}

function ConditionValue({ c }: { c: FaultCondition }) {
    const v = valueText(c);
    return (
        <span className="font-mono tabular-nums text-slate-200">
            {v.value}
            {v.unit && <span className="text-slate-500">{' '}{v.unit}</span>}
        </span>
    );
}

/** A condition: its name in the reader's language, its value with the unit, and the SGBD's own name. */
function ConditionLine({ c }: { c: FaultCondition }) {
    const { lang, t } = useLang();
    const name = conditionTitle(c, lang);
    const v = valueText(c);
    return (
        <span className="flex flex-wrap items-baseline gap-x-2">
            <Field label={name?.text ?? t.fault_unknown} labelKind="data" value={v.value} unit={v.unit} />
            {c.sgbd && name?.translated && <span className="font-mono text-[10px] text-slate-600">{c.sgbd}</span>}
            {name && !name.translated && <span className="text-[10px] text-slate-600">{t.fault_untranslated}</span>}
        </span>
    );
}

function Record({ record, label }: { record: ReturnType<typeof recordsOf>[number]; label: string | null }) {
    return (
        <div className="space-y-0.5">
            {label && <MicroLabel>{label}</MicroLabel>}
            {record.conditions.map((c, i) => (
                <ConditionLine key={`${c.number}-${c.sgbd}-${i}`} c={c} />
            ))}
        </div>
    );
}
