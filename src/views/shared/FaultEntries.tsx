'use client';

import { useEffect, useMemo, useState } from 'react';
import { DataList, DataRow, Field, Fold, LABEL, MicroLabel, Pill, Provenance, humanName } from '../../components/ui';
import { useLang } from '../../lib/i18n';
import { kindsJa } from '../../lib/faultKinds';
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
 * A fault memory, drawn one way everywhere (要望 #14, PR 5; canvas M2・M3): DIAGNOSIS of one module, ALL
 * MODULES opened under an address, and a saved session on MEMORY all hand their entries (engine
 * `faultEntries`) to this one part, so a fault reads the same in all three and the same as the assistant
 * hears it (lib/faultWords `describeFault`).
 *
 * The row is the code, the name in the reader's language, present or stored, the count and what the SGBD
 * marks it with. Under it, the six questions: what (with the SGBD's own German, small), present or stored,
 * when (the odometer reading), the conditions record by record (each named from the module's own table,
 * with the SGBD's name beside it), how many times, the marks. A question the read does not answer says
 * so (分からない) and is not filled in; there is no severity (D5).
 *
 * The bytes are the answer: they are folded at the foot (バイトを見る), never dropped (audit K4, U10).
 */
export function FaultEntries({
    entries,
    bytes,
    unverified,
    emptyText,
}: {
    entries: readonly FaultEntry[];
    /** The read's frames as sent and the bytes that came back, folded under the list. */
    bytes?: ReadonlyArray<{ request: string; response: string | null; source?: string }>;
    /** Said beside the list: the reading is not yet confirmed on a car. */
    unverified?: string;
    /** Said where the read holds no fault; omitted, nothing is said. */
    emptyText?: string;
}) {
    const { t } = useLang();
    const via = entries[0]?.via;
    return (
        <div className="space-y-1" data-fault-list>
            {entries.length > 0 ? (
                <DataList>
                    {entries.map((e, i) => (
                        <FaultEntryRow key={`${e.codeText}-${i}`} entry={e} />
                    ))}
                </DataList>
            ) : emptyText ? (
                <p className="py-2 text-xs text-emerald-400">{emptyText}</p>
            ) : null}
            <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
                {via && <Provenance>{t.fault_via[via]}</Provenance>}
                {entries.some((e) => e.unverified) && <Pill tone="caution">{t.fault_unverifiedTag}</Pill>}
            </div>
            {unverified && <p className="text-[11px] text-slate-500">{unverified}</p>}
            {bytes && bytes.some((b) => b.response !== null) && (
                <Fold label={t.fault_bytes} note={bytes.filter((b) => b.response !== null).length}>
                    {bytes
                        .filter((b) => b.response !== null)
                        .map((b, i) => (
                            <p key={`${b.request}-${i}`} className="break-all font-mono text-[11px] text-slate-400">
                                {b.request} → {b.response || '—'}
                                {b.source && <span className="ml-2 text-slate-600">{b.source}</span>}
                            </p>
                        ))}
                </Fold>
            )}
        </div>
    );
}

/** One fault: its row, and the six questions under it. */
export function FaultEntryRow({ entry: e }: { entry: FaultEntry }) {
    const { lang, t } = useLang();
    const title = faultTitle(e, lang);
    const state = e.present === null ? null : e.present ? t.fault_present_now : t.fault_stored;
    return (
        <DataRow
            code={e.codeText}
            codeTone="danger"
            name={title?.text ?? humanName(t.fault_unnamed)}
            trailing={
                <span className="flex shrink-0 items-baseline gap-x-2 font-mono text-[10px] text-slate-500">
                    {state && <span>{state}</span>}
                    {e.count !== null && <span>{t.fault_times(e.count)}</span>}
                    {e.lamp === true && <Pill tone="danger">{t.fault_lamp(true)}</Pill>}
                </span>
            }
            detail={<SixQuestions entry={e} />}
        />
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
        ...(lang === 'ja' ? kindsJa(e.kinds) : e.kinds),
    ].filter((x, i, all): x is string => !!x && all.indexOf(x) === i);
    const unknown = <span className="text-slate-600">{t.fault_unknown}</span>;
    return (
        <dl className="space-y-0.5 pl-[52px] text-[11px]" data-six-questions>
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
        <div className="flex items-baseline gap-x-3">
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
