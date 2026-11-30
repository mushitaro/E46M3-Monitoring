'use client';

/**
 * One tab's job rows, from `rowsOf()` (lib/rows) — the same rows the assistant reads in
 * `monitoring_status`, under the same filter (MAIN's head), with the same count at the head of the tab.
 *
 * Each row is one of the four parts in ui.tsx, chosen by lib/surface. The press at the end of a row
 * asks the page to run it (`onRun`), which asks the same gate the row's word came from: a read goes
 * straight away, while moving too where the gate says so; anything that does something opens the
 * confirmation with its read-back first (GateDialog). A row whose values are chosen on it (PickReadRow)
 * offers only the sets its own SGBD code and EdiabasLib build alike (lib/agreedChoices).
 */
import { useEffect, useMemo, useState } from 'react';
import { humanName, jobReturnsVin, type EcuProfile } from '@tsunagi/monitoring-engine';
import { useLang } from '../lib/i18n';
import { loadChoices, type AgreedChoice } from '../lib/agreedChoices';
import type { JobRow } from '../lib/rows';
import type { JobTab } from '../lib/surface';
import { DataList, LABEL, OutputRow, PickReadRow, Pill, SearchInput, Section, StepRow, TextButton, ValueRow } from './ui';
import { ReasonTag } from '../views/shared/RunReason';

/** What a row last read, as the screen shows it: its first value, or how many bytes came back. */
export interface RowValue {
    text: string;
    at: number;
}

/** Every value a row last read, for MULTI (canvas J1, G), and whether the car was moving then. */
export interface RowResult {
    values: ReadonlyArray<{ name: string; value: number | string; unit: string | null }>;
    at: number;
    moving: boolean;
}

/** What a tab hands its JobRows: everything but which tab it is (page.tsx `rowProps`). */
export type JobRowsProps = Omit<Parameters<typeof JobRows>[0], 'tab' | 'title'>;

export function JobRows({
    tab,
    profile,
    rows,
    total,
    filter,
    values,
    selectedId,
    onSelect,
    onRun,
    busy = false,
    title,
    folds = [],
    below,
    noRisk = false,
    extra,
    note,
    info,
    refusedNow = null,
}: {
    /**
     * The job a press just refused (the link's not-sent). Its row shows why (canvas G). Before a press, a
     * row only the moment holds back (the car moves, S1) shows what it needs, 停車中, and the HUB's line
     * says the moment (canvas N2). The status's rows keep the gate's answer as it is.
     */
    refusedNow?: string | null;
    /** The explanation behind the head's ⓘ (tsunagi-m-ux §17: never a line on the main screen). */
    info?: React.ReactNode;
    /** The head's count in place of this list's own (ADAPTATION: the tab's, over its two lists; T7). */
    note?: string;
    /** No weight tag on the rows (canvas G: ADAPTATION's rows carry none). */
    noRisk?: boolean;
    /** Something beside a row's press (canvas J1: 「記録」, the row into the recording). */
    extra?: (row: JobRow) => React.ReactNode;
    tab: JobTab;
    profile: EcuProfile;
    /** This tab's rows under the filter (lib/rows `rowsOn`). */
    rows: readonly JobRow[];
    /** This tab's rows without the filter: the head says shown of total. */
    total: number;
    filter: string;
    values: ReadonlyMap<string, RowValue>;
    selectedId: string | null;
    onSelect: (job: string) => void;
    onRun: (job: string, choice?: AgreedChoice) => void;
    /** The link is busy: the presses wait. */
    busy?: boolean;
    title?: React.ReactNode;
    /**
     * Rows kept folded under the others, each fold said by what it holds (SERVICE's memory reads, canvas
     * M6: 「メモリを読む（SPEICHER_LESEN ほか）」). Open while the filter finds one. A row is in the first fold
     * that names it.
     */
    folds?: ReadonlyArray<{ key: string; rows: readonly JobRow[]; summary: (first: string, n: number) => React.ReactNode }>;
    /** Lines under the chosen row (canvas G: 「このジョブは舵角センサ（0x57）にも送ります」). */
    below?: (row: JobRow) => React.ReactNode;
}) {
    const { lang, t } = useLang();
    // The module by its short name, as the narrow head says it (canvas N2: 「SERVICE · SMG II」).
    const shortName = (lang === 'ja' ? profile.name || profile.name_en : profile.name_en || profile.name).split(/\s*[（(]/)[0];
    const [choices, setChoices] = useState<ReadonlyMap<string, AgreedChoice[]>>(new Map());
    const [chosen, setChosen] = useState<ReadonlyMap<string, number>>(new Map());

    // The sets each row that takes values may read with: loaded for this tab's rows only.
    const pickJobs = useMemo(() => rows.filter((r) => r.part === 'pick').map((r) => r.job), [rows]);
    const pickKey = pickJobs.join(',');
    useEffect(() => {
        if (!pickJobs.length) return;
        let live = true;
        void Promise.all(
            pickJobs.map(async (id) => {
                const job = profile.jobs.find((j) => j.id === id);
                return [id, job ? await loadChoices(profile.id, profile.address, job, profile.jobs).catch(() => []) : []] as const;
            }),
        ).then((list) => {
            if (live) setChoices(new Map(list.filter(([, c]) => c.length > 0)));
        });
        return () => {
            live = false;
        };
        // eslint-disable-next-line react-hooks/exhaustive-deps -- keyed by the jobs' names
    }, [pickKey, profile.id, profile.address, profile.jobs]);

    const when = (r: JobRow) =>
        r.when === 'refused' && r.reason === 'run_block_moving' && r.job !== refusedNow ? (
            <span className={`${LABEL} text-slate-500`}>{t.row_when.parked}</span>
        ) : r.when === 'refused' && r.reason ? (
            <ReasonTag reason={r.reason} />
        ) : (
            <span className={`${LABEL} ${r.when === 'moving' ? 'text-blue-400' : 'text-slate-500'}`}>{t.row_when[r.when as 'moving' | 'parked' | 'choose']}</span>
        );
    const risk = (r: JobRow) => (r.risk === 'high' ? <Pill tone="danger">{t.risk_label.high}</Pill> : r.risk === 'medium' ? <Pill tone="caution">{t.risk_label.medium}</Pill> : null);

    // Rows that read a VIN: the screen shows its last 7 only, and the bytes go nowhere else (session.ts's vinJob).
    const vinJobs = useMemo(() => new Set(profile.jobs.filter((j) => jobReturnsVin(j)).map((j) => j.id)), [profile.jobs]);

    const inFold = new Map<string, string>();
    for (const f of folds) for (const r of f.rows) if (!inFold.has(r.job)) inFold.set(r.job, f.key);
    const open = rows.filter((r) => !inFold.has(r.job));

    const row = (r: JobRow) => {
        const name = humanName(lang === 'en' ? r.name.en : r.name.ja);
        const value = values.get(r.job);
        const shown = value ? <span title={t.row_readAt(new Date(value.at).toLocaleTimeString())}>{value.text}</span> : undefined;
        const base = {
            job: r.job,
            name,
            selected: r.job === selectedId,
            onSelect: () => onSelect(r.job),
            leading: noRisk ? null : risk(r),
            when: when(r),
            nameTag: t.name_tag[r.words],
            flag: vinJobs.has(r.job) ? t.row_vinOnly : undefined,
            below: r.job === selectedId && below ? (below(r) ?? undefined) : undefined,
        };
        const go = r.when === 'moving' || r.when === 'parked';
        if (r.part === 'pick') {
            const list = choices.get(r.job) ?? [];
            const i = chosen.get(r.job);
            const choice = i === undefined ? undefined : list[i];
            return (
                <PickReadRow
                    key={r.job}
                    {...base}
                    value={shown}
                    picker={
                        list.length ? (
                            <select
                                aria-label={t.row_pick}
                                value={i ?? ''}
                                onChange={(e) => setChosen((m) => new Map(m).set(r.job, Number(e.target.value)))}
                                className="max-w-[12rem] rounded bg-slate-800 px-1 py-0.5 font-mono text-[11px] text-slate-200"
                            >
                                <option value="" disabled>
                                    {t.row_pick}
                                </option>
                                {list.map((c, k) => (
                                    <option key={c.label} value={k}>
                                        {c.label}
                                    </option>
                                ))}
                            </select>
                        ) : (
                            <span className="text-[11px] text-slate-600">—</span>
                        )
                    }
                    action={
                        <TextButton disabled={busy || !choice || r.when === 'refused'} onClick={() => choice && onRun(r.job, choice)}>
                            {t.hub_read}
                        </TextButton>
                    }
                />
            );
        }
        if (r.part === 'value') {
            return (
                <ValueRow
                    key={r.job}
                    {...base}
                    value={shown}
                    action={
                        <>
                            {extra?.(r)}
                            <TextButton disabled={busy || !go} onClick={() => onRun(r.job)}>
                                {t.hub_read}
                            </TextButton>
                        </>
                    }
                />
            );
        }
        if (r.part === 'output') {
            return <OutputRow key={r.job} {...base} action={<TextButton disabled={busy || !go} onClick={() => onRun(r.job)}>{t.op_run}</TextButton>} />;
        }
        return (
            <StepRow
                key={r.job}
                {...base}
                steps={shown}
                action={
                    <TextButton tone={r.risk === 'high' ? 'destructive' : 'primary'} disabled={busy || !go} onClick={() => onRun(r.job)}>
                        {t.op_run}
                    </TextButton>
                }
            />
        );
    };

    return (
        <Section
            title={
                <>
                    <span className="max-[899px]:hidden">{title ?? t.rows_title[tab]}</span>
                    {/* A head unit's width: 「ADAPTATION · DSC MK60」 and the count at the right (canvas N2). */}
                    <span className="min-[900px]:hidden" data-narrow-head>
                        {tab.toUpperCase()} · {shortName}
                    </span>
                </>
            }
            actions={<span className="font-mono text-[11px] tabular-nums text-slate-600 min-[900px]:hidden">{rows.length}</span>}
            note={<span className="max-[899px]:hidden">{note ?? t.rows_count(rows.length, total)}</span>}
            info={info}
        >
            {rows.length === 0 ? (
                <p className="py-2 text-[11px] text-slate-500">{filter.trim() && total > 0 ? t.rows_noneFiltered(filter.trim()) : t.rows_none}</p>
            ) : (
                <>
                    {open.length > 0 && <DataList>{open.map(row)}</DataList>}
                    {folds.map((f) => {
                        const shut = rows.filter((r) => inFold.get(r.job) === f.key);
                        if (!shut.length) return null;
                        return (
                            <details key={f.key} data-rows-fold={f.key} open={filter.trim() ? true : undefined} className="border-b border-slate-800/60">
                                <summary className="flex cursor-pointer items-baseline justify-between gap-3 px-2 py-2 text-xs text-slate-400 hover:bg-slate-800/40">
                                    <span className="min-w-0 truncate">{f.summary(shut[0].job, shut.length)}</span>
                                    <span className="shrink-0 font-mono text-[11px] tabular-nums text-slate-500">{shut.length}</span>
                                </summary>
                                <DataList>{shut.map(row)}</DataList>
                            </details>
                        );
                    })}
                </>
            )}
        </Section>
    );
}

/** The filter at the head of MAIN: one box for every job tab, the assistant's filter too. */
export function RowFilter({ value, onChange }: { value: string; onChange: (v: string) => void }) {
    const { t } = useLang();
    return (
        <div className="flex items-center gap-2 border-b border-slate-800 px-3 py-1.5" role="search">
            <label className="flex min-w-0 flex-1 items-center gap-2">
                <span className="shrink-0 text-[11px] font-bold text-slate-400">⌕ {t.filter_label}</span>
                <SearchInput value={value} onChange={onChange} placeholder={t.filter_placeholder} className="min-w-0 flex-1" />
            </label>
            {value && (
                <TextButton tone="neutral" onClick={() => onChange('')}>
                    {t.filter_clear}
                </TextButton>
            )}
        </div>
    );
}
