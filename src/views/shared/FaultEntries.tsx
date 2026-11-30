'use client';

import { useEffect, useMemo, useState } from 'react';
import { DataList, DataRow, Field, Fold, LABEL, MicroLabel, MultiTitle, Pill, Section, humanName } from '../../components/ui';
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
    module,
    columns = true,
    more = false,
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
    /** The module's name, for the detail's source chip. */
    module?: string;
    /** The heading over the rows: on DIAGNOSIS, not under an opened row of ALL MODULES (canvas M1). */
    columns?: boolean;
    /** 「詳細 ›」 rather than 「詳細」 (ALL MODULES, canvas M1). */
    more?: boolean;
}) {
    const { t } = useLang();
    // Where the read came from is said by the list's head (DIAGNOSIS) and the detail's chip, not under the rows
    // (canvas M1, M2). What is not yet confirmed on a car is still said here.
    return (
        <div className="space-y-1" data-fault-list={entries.length > 0 ? 'rows' : 'bytes'}>
            {entries.length > 0 ? (
                <>
                    {columns && <FaultColumns />}
                    <DataList>
                        {entries.map((e, i) => (
                            <FaultEntryRow key={`${e.codeText}-${i}`} entry={e} where={where} bytes={bytes} unverified={unverified} module={module} more={more} />
                        ))}
                    </DataList>
                </>
            ) : emptyText ? (
                <p className="py-2 text-xs text-emerald-400">{emptyText}</p>
            ) : null}
            {entries.some((e) => e.unverified) && (
                <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                    <Pill tone="caution">{t.fault_unverifiedTag}</Pill>
                </div>
            )}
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
const COL_STATE = 'hidden w-28 shrink-0 text-right min-[900px]:inline-block';
const COL_COUNT = 'hidden w-12 shrink-0 text-right min-[900px]:inline-block';
const COL_MARKS = 'w-28 shrink-0 text-right';
const COL_DETAIL = 'w-12 shrink-0 text-right';

/** The heading over the fault rows: what each column is. From 900 up; below it the row is code, name, mark. */
function FaultColumns() {
    const { t } = useLang();
    return (
        <div className={`hidden items-baseline gap-x-3 px-2 ${LABEL} text-slate-600 min-[900px]:flex`} aria-hidden>
            <span className="w-10 shrink-0 text-right">{t.col_code}</span>
            <span className="min-w-0 flex-1">{t.col_name}</span>
            <span className={COL_STATE}>{t.col_state}</span>
            <span className={COL_COUNT}>{t.col_count}</span>
            <span className={COL_MARKS}>{t.col_lamp}</span>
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
    module,
    more = false,
}: {
    entry: FaultEntry;
    where?: string;
    bytes?: FaultShown['bytes'];
    unverified?: string;
    module?: string;
    more?: boolean;
}) {
    const { lang, t } = useLang();
    const { shown, show } = useFaultDetail();
    const showDetail = useShowDetail();
    const title = faultTitle(e, lang);
    // Both chips are always there, and say 分からない where the SGBD does not say (canvas M2).
    const state = e.present === null ? t.fault_unknown : e.present ? t.fault_present_now : t.fault_stored;
    const lamp = e.lamp === null ? t.fault_lampUnknown : t.fault_lamp(e.lamp);
    return (
        <DataRow
            code={e.codeText}
            codeTone="danger"
            name={title?.text ?? humanName(t.fault_unnamed)}
            selected={isShown(shown, where, e)}
            onSelect={() => {
                show({ entry: e, where, bytes, unverified, module });
                showDetail();
            }}
            data={{ 'data-fault': e.codeText }}
            trailing={
                <>
                    <span className={COL_STATE}>
                        <Pill plain>{state}</Pill>
                    </span>
                    <span className={`${COL_COUNT} font-mono text-[10px] text-slate-500`}>{e.count !== null ? t.fault_times(e.count) : t.fault_unknown}</span>
                    <span className={COL_MARKS}>
                        <Pill plain tone={e.lamp ? 'danger' : 'neutral'}>{lamp}</Pill>
                    </span>
                    <span className={`${COL_DETAIL} text-[11px] text-blue-400`}>
                        <span>{more ? t.fault_detailMore : t.fault_detail}</span>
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
            <MultiTitle>
                {t.fault_detailTitle[0]}
                {e.codeText}
                {t.fault_detailTitle[1]}
            </MultiTitle>
            <section>
                <p className="flex items-baseline gap-x-2">
                    <span className="font-mono text-sm text-red-400">{e.codeText}</span>
                    <span className="min-w-0 text-sm font-bold text-slate-100">{title?.text ?? t.fault_unnamed}</span>
                </p>
                <div className="mt-1.5 flex flex-wrap items-baseline gap-1.5">
                    <Pill>{shown.module ? t.fault_sourceShort(e.via, shown.module) : t.fault_via[e.via]}</Pill>
                    {records.length > 0 && <Pill>{t.fault_records(records.length)}</Pill>}
                    {e.unverified && <Pill tone="caution">{t.fault_unverifiedTag}</Pill>}
                </div>
            </section>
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
    // The lamp is always said, as on the row: 分からない where the SGBD does not say (canvas M2, M3).
    const marks = [
        e.lamp === null ? t.fault_lampUnknown : t.fault_lamp(e.lamp),
        e.sporadic === null ? null : t.fault_sporadic(e.sporadic),
        ...kindsIn(e.kinds, lang),
    ].filter((x, i, all): x is string => !!x && all.indexOf(x) === i);
    const unknown = <span className="text-slate-600">{t.fault_unknown}</span>;
    const when = records[0]?.when ?? null;
    // The SGBD's own words for the fault are kept, folded with the rest of what it said (canvas M3 shows the
    // name alone).
    const sgbdWords = e.sgbdText && title?.translated ? [{ name: t.fault_sgbdText, value: e.sgbdText, unit: '' }] : [];
    const rest = [...sgbdWords, ...e.other.map((v) => ({ name: v.name, value: String(v.value), unit: v.unit ?? '' }))];
    return (
        <dl className="text-[11px]" data-six-questions>
            <Q label={t.fault_q.what}>
                <span className="text-slate-300">{title?.text || t.fault_unnamed}</span>
                {title && !title.translated && <span className="ml-2 text-slate-600">{t.fault_untranslated}</span>}
            </Q>
            <Q label={t.fault_q.state}>{e.present === null ? unknown : <span className="text-slate-300">{e.present ? t.fault_present_now : t.fault_stored}</span>}</Q>
            <Q label={t.fault_q.when}>
                {when ? (
                    <>
                        <ConditionValue c={when} />
                        {valueText(when).unit === 'km' && <span className="text-slate-500">{t.fault_whenOdo}</span>}
                    </>
                ) : (
                    unknown
                )}
            </Q>
            <Q label={t.fault_q.conditions}>
                {records.length === 0
                    ? unknown
                    : shown.map((r) => (
                          <div key={r.set} className="space-y-0.5">
                              {records.length > 1 && !alike && <MicroLabel>{t.fault_record(r.set)}</MicroLabel>}
                              {!alike && r.set !== records[0].set && r.when && <ConditionLine c={r.when} />}
                              <Record record={r} />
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
                                <Record record={r} />
                            </div>
                        ))}
                    </Fold>
                </div>
            )}
            <Q label={t.fault_q.count}>{e.count === null ? unknown : <span className="font-mono text-slate-300">{t.fault_times(e.count)}</span>}</Q>
            <Q label={t.fault_q.marks}>
                <span className="text-slate-300">{marks.join(' · ')}</span>
                <span className="text-slate-500">{t.fault_marksNote}</span>
            </Q>
            {rest.length > 0 && (
                <div className="pl-24">
                    <Fold label={t.fault_other} note={rest.length}>
                        <p className="break-all font-mono text-[10px] text-slate-500">{rest.map((v) => `${v.name}=${v.value}${v.unit ? ` ${v.unit}` : ''}`).join(' · ')}</p>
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

/**
 * A record's conditions: those that carry a unit on one line, name and value (canvas M3: 「温度 17 °C · 電圧
 * 11.35 V」), and the rest folded with their SGBD names. None is dropped.
 */
function Record({ record }: { record: ReturnType<typeof recordsOf>[number] }) {
    const { lang, t } = useLang();
    // On the line: what has a unit, and what has a name in the reader's words (S34: 「故障コード MU 5」);
    // what is still the SGBD's German folds under 「ほかの値」 (canvas M3: one line, no German).
    const onLine = (c: (typeof record.conditions)[number]) => !!valueText(c).unit || !!conditionTitle(c, lang)?.translated;
    const withUnit = [...record.conditions.filter((c) => !!valueText(c).unit), ...record.conditions.filter((c) => !valueText(c).unit && onLine(c))];
    const rest = record.conditions.filter((c) => !onLine(c));
    return (
        <div className="space-y-0.5">
            {withUnit.length > 0 && (
                <p className="text-slate-300" data-conditions-line>
                    {withUnit
                        .map((c) => {
                            const v = valueText(c);
                            return `${conditionTitle(c, lang)?.text ?? c.sgbd ?? t.fault_unknown} ${v.value}${v.unit ? ` ${v.unit}` : ''}`;
                        })
                        .join(' · ')}
                </p>
            )}
            {rest.length > 0 && (
                <Fold label={t.fault_moreValues(rest.length)}>
                    {rest.map((c, i) => (
                        <ConditionLine key={`${c.number}-${c.sgbd}-${i}`} c={c} />
                    ))}
                </Fold>
            )}
        </div>
    );
}
