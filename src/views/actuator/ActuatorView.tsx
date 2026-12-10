'use client';

import { Play, Square } from 'lucide-react';
import { startTransition, useEffect, useMemo, useState } from 'react';
import { GateDialog } from '../../components/gate/GateDialog';
import { DataList, LABEL, PLAIN_LABEL, ListControls, OutputRow, Pill, Section, TextButton, humanName } from '../../components/ui';
import type { Arming } from '../../hooks/useActuatorArming';
import { mayActuate, telegramOfAgreed, type ActuationMode, type ActuationPermit } from '@tsunagi/monitoring-engine';
import { startActuation } from '../../lib/actuation';
import { loadChoices, type AgreedChoice } from '../../lib/agreedChoices';
import { nameStatus, operationFor } from '@tsunagi/monitoring-engine';
import type { Phase } from '../../lib/actuatorArgs';
import type { CatalogJob, EcuProfile } from '@tsunagi/monitoring-engine';
import { execStyleOf } from '../../lib/execStyle';
import { useLang } from '../../lib/i18n';
import { cautionFor, type JobTextTable } from '../../lib/jobText';
import { placeOf } from '../../lib/surface';
import { actuatorGroups, rowId, type JobRow } from '../../lib/rows';
import { partWords, valueOf, type ActuatorItem } from '../../lib/actuatorItems';
import type { Ledger } from '@tsunagi/monitoring-engine';
import type { RunVerdict, SendRequirement } from '@tsunagi/monitoring-engine';
import { TEST_ID, tid } from '../../lib/testIds';
import { bestTelegram, type TelegramTable } from '@tsunagi/monitoring-engine';
import type { Motion } from '@tsunagi/monitoring-engine';
import { ReasonGlossary, ReasonTag } from '../shared/RunReason';
import { useNow } from '../../hooks/useNow';
import { decidedByYear, type VariantState } from '../../lib/variantChoice';

/** The parts a module's own data names (lib/partName `partTable`), by the value that selects them. */
type PartTable = ReadonlyMap<string, { ja: string; en: string }>;

/**
 * ACTUATOR — the jobs that make the car do something.
 *
 * ## Why the RUN button is absent rather than greyed on most rows
 *
 * On this module most rows cannot fire, and the reasons are structural: the job
 * is not a read and the vehicle gate refuses every non-read, or the extraction
 * never recovered a frame belonging to that job alone. None of those change by
 * pressing anything, so a disabled control is a thing to try. Each row states its
 * reason instead, in a slot that keeps its height so the list does not reflow as
 * the gate's answer changes. A job the owner keeps off altogether (a safety
 * device's deployment, a write) is not listed at all: a row with a button that
 * can never be pressed is a promise the screen does not keep (MM02 F26).
 *
 * ## A job that takes values offers whole sets of them
 *
 * Its frame is built for the chosen values by its own SGBD code, and only the sets
 * where EdiabasLib builds the same frame are offered (lib/agreedChoices) — for a
 * start that leaves something on, only where its stop is agreed too. The row
 * chooses one set, listed under the part's own name (油圧ポンプ, not HYDROPUMPE
 * alone); the gate is asked with that set and its frame.
 *
 * ## STOP is not a sub-action
 *
 * It sits in the row, beside START, and it is pressable for exactly as long as
 * the output is energised — never disabled by the busy lock, never behind the
 * gate dialog, no confirmation. An armed actuator is a physical thing that is
 * on, and every route to turning it off has to stay open. `lib/arming` holds
 * that as `stopIsPressable`, whose signature has nothing to condition on. While it
 * is on, the row says what it drives and the seconds left until it stops by itself.
 */
export interface ActuatorRequest {
    job: CatalogJob;
    phase: Exclude<Phase, 'stop'>;
    verdict: Extract<RunVerdict, { allowed: true }>;
    choice?: AgreedChoice;
}

export function ActuatorView(props: Omit<ActuatorPanelProps, 'execute' | 'arming'> & {
    arming: Arming;
    onSentOnce(module: string, job: string, args: readonly string[] | null): void;
    onRun(job: string, hex: string, requires?: SendRequirement, permit?: ActuationPermit): Promise<unknown>;
}) {
    return <ActuatorPanel {...props} execute={async p => {
        const r = await startActuation({
            moduleId: props.profile.id, job: p.job, phase: p.phase, verdict: p.verdict,
            telegrams: props.telegrams, args: p.choice?.start.args, stop: p.choice?.stop,
            send: props.onRun, arm: props.arming.arm, now: Date.now(),
        });
        if (r.sent && !r.armed) props.onSentOnce(props.profile.id, p.job.id, p.choice?.start.args ?? null);
    }} />;
}

interface ActuatorPanelProps {
    profile: EcuProfile;
    telegrams: TelegramTable | null;
    ledger: Ledger;
    /** As last measured (lib/vehicleState) — the gate is asked with it. */
    motion: Motion;
    jobText: JobTextTable | null;
    mode: ActuationMode;
    arming: { anyArmed: boolean; armed: ReadonlyMap<string, { at: number; timeoutS?: number; args?: readonly string[] }>; stop(jobId: string): void };
    /** The parts this module's own data names. */
    parts: PartTable;
    /** A set the assistant chose for a row (its monitoring_actuate), shown on that row. */
    pick: { moduleId: string; jobId: string; args: readonly string[] | null; at: number } | null;
    /** Whether the module at this address is known to be this one (lib/variantChoice). */
    variant: VariantState;
    /** ACTUATOR's rows under MAIN's filter (lib/rows), the same the assistant reads; absent, its own search. */
    rows?: readonly JobRow[];
    /** The items of the jobs that split into them (lib/actuatorItems), by job: one row each. */
    items?: ReadonlyMap<string, readonly ActuatorItem[]>;
    /** Its rows without the filter, for the head's count. */
    rowsTotal?: number;
    filter?: string;
    /** The owner says which module answers at this address (once per car). */
    onConfirmVariant: (address: number, moduleId: string) => void;
    execute(request: ActuatorRequest): Promise<void>;
    /**
     * The hub's RUN (canvas M7): the panel puts the press of the row chosen in the list in `run`, and says
     * through `onAvailable` whether one is chosen that may go now.
     */
    hub?: { setRun: (press: (() => void) | null) => void; onAvailable: (ok: boolean) => void };
    /** The job the screen has chosen (the assistant's monitoring_stage, a press elsewhere): its row is chosen here. */
    selectedJobId?: string | null;
    /** The job of the row chosen here, for MULTI's scene (canvas V1): said each time it changes. */
    onPicked?: (job: string | null) => void;
}

export function ActuatorPanel({
    profile, telegrams, ledger, motion, jobText, mode, arming, parts, pick, variant, onConfirmVariant, execute, rows, filter, items, hub, selectedJobId, onPicked,
}: ActuatorPanelProps) {
    const { lang, t } = useLang();
    const [query, setQuery] = useState('');
    const [onlyRunnable, setOnlyRunnable] = useState(false);
    const [pending, setPending] = useState<{ job: CatalogJob; phase: Phase; verdict: Extract<RunVerdict, { allowed: true }>; choice?: AgreedChoice } | null>(null);
    // The value chosen on an item's row, where it has more than one (a position), by row.
    const [itemChosen, setItemChosen] = useState<ReadonlyMap<string, number>>(new Map());
    // The seconds left on what is on, counted down while something is.
    const now = useNow(arming.anyArmed ? 500 : null);

    // The jobs this tab is about: the module's rows placed here (lib/surface), whatever their class — a
    // RAM write that switches the blower (D2) is driven here as any part is. The same rows the other job
    // tabs and the assistant's status read (lib/rows), so one the owner's table keeps off is a row that
    // says so (S6), not a row missing from the screen that the status lists.
    const jobs = useMemo(
        () => profile.jobs.filter((j) => placeOf(profile.id, j, { group: profile.group, telegram: bestTelegram(telegrams, j.id) }).tab === 'actuator'),
        [profile.jobs, profile.id, profile.group, telegrams],
    );

    // The sets of values each job that takes them may run with, and the one chosen on its row (by
    // module and job, so another module's choice never stands for this one's).
    const [choices, setChoices] = useState<ReadonlyMap<string, AgreedChoice[]>>(new Map());
    const [chosen, setChosen] = useState<ReadonlyMap<string, number>>(new Map());
    useEffect(() => {
        let live = true;
        const withValues = jobs.filter((j) => j.args.length > 0);
        void Promise.all(
            withValues.map(async (j) => {
                return [j.id, await loadChoices(profile.id, profile.address, j, profile.jobs)] as const;
            }),
        ).then((rows) => {
            if (live) setChoices(new Map(rows.filter(([, c]) => c.length > 0)));
        });
        return () => {
            live = false;
        };
    }, [jobs, profile.id, profile.address, profile.jobs]);

    // The assistant's set, shown on its row: the screen says what it was asked to run (and, if the car
    // refused it at the wire, why — on that row). Keyed by when it was asked, so each ask shows once.
    const [pickedAt, setPickedAt] = useState(0);
    if (pick && pick.at !== pickedAt && pick.moduleId === profile.id && choices.size > 0) {
        setPickedAt(pick.at);
        const list = choices.get(pick.jobId);
        const i = pick.args && list ? list.findIndex((c) => c.start.args.length === pick.args!.length && c.start.args.every((x, k) => x === pick.args![k])) : -1;
        if (i >= 0) setChosen((m) => new Map(m).set(`${profile.id}:${pick.jobId}`, i));
    }

    const choiceOf = (jobId: string): AgreedChoice | undefined => {
        const i = chosen.get(`${profile.id}:${jobId}`);
        return i === undefined ? undefined : choices.get(jobId)?.[i];
    };

    /**
     * The gate's answer for every row, from the SAME function the press uses.
     *
     * Computed over all actuator jobs rather than the filtered view, so the
     * count in the header is true about the module and not about the search box.
     */
    const verdicts = useMemo(() => {
        const out = new Map<string, RunVerdict>();
        for (const job of jobs) {
            const c = job.args.length > 0 ? choiceOf(job.id) : undefined;
            out.set(
                job.id,
                mayActuate(job, c ? telegramOfAgreed(c.start) : bestTelegram(telegrams, job.id), ledger, {
                    moduleId: profile.id,
                    mode,
                    motion,
                    group: profile.group,
                    ...(c ? { args: c.start.args, agreed: c.start } : {}),
                }),
            );
        }
        return out;
        // eslint-disable-next-line react-hooks/exhaustive-deps -- choiceOf reads `chosen` and `choices`
    }, [jobs, telegrams, ledger, profile.id, profile.group, mode, motion, chosen, choices]);

    const moduleShort = (lang === 'ja' ? profile.name || profile.name_en : profile.name_en || profile.name).split(/\s*[（(]/)[0];

    const inRows = useMemo(() => (rows ? new Set(rows.map((r) => r.job)) : null), [rows]);
    const shown = useMemo(() => {
        const q = query.trim().toLowerCase();
        return jobs.filter((j) => {
            if (onlyRunnable && !verdicts.get(j.id)?.allowed) return false;
            // MAIN's filter, the assistant's too (lib/rows matchesFilter): the rows it kept.
            if (inRows) return inRows.has(j.id);
            if (!q) return true;
            return (
                j.id.toLowerCase().includes(q) ||
                j.ja.toLowerCase().includes(q) ||
                j.en.toLowerCase().includes(q)
            );
        });
    }, [jobs, query, onlyRunnable, verdicts, inRows]);

    const open = (job: CatalogJob, phase: Phase) => {
        const v = verdicts.get(job.id);
        // The hard gate fires HERE, before the dialog exists — and the dialog's
        // prop type is the allowed shape, so this is not a courtesy check that
        // could be skipped. A refused verdict cannot be handed on.
        if (!v?.allowed) return;
        // Which module answers at this address is not settled: nothing that drives goes until it is.
        if (variant.state !== 'ok') return;
        // One thing driven at a time (the owner's rule, 2026-11-15): stop the one that is on first.
        if (arming.anyArmed && !arming.armed.has(job.id)) return;
        setPending({ job, phase, verdict: v, choice: job.args.length > 0 ? choiceOf(job.id) : undefined });
    };

    // An item's set (its chosen value, or its one), the gate's answer for it, and whether it is the one on.
    const itemChoice = (r: JobRow, it: ActuatorItem) => it.choices[itemChosen.get(rowId(r)) ?? 0] ?? it.choices[0];
    const itemVerdict = (job: CatalogJob, c: AgreedChoice) =>
        mayActuate(job, telegramOfAgreed(c.start), ledger, { moduleId: profile.id, mode, motion, group: profile.group, args: c.start.args, agreed: c.start });
    const itemOn = (job: CatalogJob, it: ActuatorItem) => {
        const e = arming.armed.get(job.id);
        return !!e && e.args?.[0] === it.part && e.args?.[1] === it.mode;
    };
    const openItem = (job: CatalogJob, it: ActuatorItem, c: AgreedChoice) => {
        const v = itemVerdict(job, c);
        if (!v.allowed || variant.state !== 'ok') return;
        if (arming.anyArmed) return;
        setPending({ job, phase: it.phase, verdict: v, choice: c });
    };

    // The row chosen in the list: the hub's RUN presses it (canvas M7). Until one is chosen, the first the
    // design draws first, so the ring has something to run.
    const [picked, setPicked] = useState<string | null>(null);
    // A job chosen on the screen from elsewhere (the assistant staged it): its first row becomes the chosen one,
    // and the fold it is in opens (ItemList), so the row a person is to press is in sight.
    const [stagedSeen, setStagedSeen] = useState<string | null>(null);
    if (selectedJobId && selectedJobId !== stagedSeen && rows) {
        setStagedSeen(selectedJobId);
        const r = rows.find((x) => x.job === selectedJobId);
        if (r) setPicked(rowId(r));
    }
    const firstFeatured = rows?.find((r) => r.item?.featured);
    const pickedRow = rows?.find((r) => rowId(r) === picked) ?? firstFeatured ?? null;
    const pickedId = pickedRow ? rowId(pickedRow) : null;
    const pickedJob = pickedRow?.job ?? null;
    useEffect(() => {
        onPicked?.(pickedJob);
    }, [pickedJob, onPicked]);
    const pressPicked = (): (() => void) | null => {
        if (!pickedRow) return null;
        const job = jobs.find((j) => j.id === pickedRow.job);
        if (!job) return null;
        const it = pickedRow.item ? items?.get(pickedRow.job)?.find((x) => x.key === pickedRow.item!.key) : undefined;
        if (it) {
            const c = itemChoice(pickedRow, it);
            return itemVerdict(job, c).allowed && variant.state === 'ok' && !arming.anyArmed ? () => openItem(job, it, c) : null;
        }
        const v = verdicts.get(job.id);
        const style = execStyleOf(operationFor(job));
        return v?.allowed && variant.state === 'ok' && !arming.anyArmed ? () => open(job, style === 'hold' ? 'start' : 'pulse') : null;
    };
    const press = pressPicked();
    const available = press !== null;
    const setRun = hub?.setRun;
    useEffect(() => {
        setRun?.(press);
    });
    const onAvailable = hub?.onAvailable;
    useEffect(() => {
        onAvailable?.(available);
    }, [available, onAvailable]);

    // The parts of the folded items, said in their summary (canvas M7: 「… ほか（電磁弁・スタータ・表示）」).
    const partsIn = (rs: readonly JobRow[]) => {
        const out: string[] = [];
        for (const r of rs) {
            const it = r.item ? items?.get(r.job)?.find((x) => x.key === r.item!.key) : undefined;
            const n = it ? parts.get(it.part) : undefined;
            const w = n ? partWords(lang === 'ja' ? n.ja : n.en) : null;
            if (w && !out.includes(w)) out.push(w);
        }
        return out.slice(0, 3);
    };

    const confirm = async () => {
        const p = pending;
        if (!p) return;
        setPending(null);
        if (p.phase === 'stop') return;
        await execute({ ...p, phase: p.phase });
    };

    const renderRow = (job: CatalogJob, id?: string) => {
        const entry = arming.armed.get(job.id);
        const c = choiceOf(job.id);
        const left = entry?.timeoutS ? Math.min(entry.timeoutS, Math.max(0, Math.ceil((entry.at + entry.timeoutS * 1000 - now) / 1000))) : null;
        return (
            <Row
                key={job.id}
                picked={!!id && pickedId === id}
                onPick={id ? () => setPicked(id) : undefined}
                job={job}
                verdict={verdicts.get(job.id) ?? null}
                motion={motion}
                variantOk={variant.state === 'ok'}
                armed={!!entry}
                secondsLeft={left}
                part={partOf(entry?.args ?? c?.start.args)}
                otherOn={arming.anyArmed && !arming.armed.has(job.id)}
                choices={choices.get(job.id)}
                parts={parts}
                chosen={chosen.get(`${profile.id}:${job.id}`)}
                onChoose={(i) =>
                    setChosen((m) => {
                        const n = new Map(m);
                        if (i === undefined) n.delete(`${profile.id}:${job.id}`);
                        else n.set(`${profile.id}:${job.id}`, i);
                        return n;
                    })
                }
                lang={lang}
                onStart={() => open(job, 'start')}
                onRunOnce={() => open(job, 'pulse')}
                onStop={() => void arming.stop(job.id)}
            />
        );
    };

    const partOf = (args: readonly string[] | undefined) => {
        const part = args?.[0];
        if (!part) return null;
        const n = parts.get(part);
        return n ? (lang === 'ja' ? n.ja : n.en) : part;
    };

    return (
        <>
            {/* 「ACTUATOR SMG II · 名前つき項目 n 件」 (canvas M7): the module, and how many rows the list holds. */}
            <Section
                title={
                    <>
                        {t.tab_actuator}{' '}
                        <span className="normal-case tracking-normal text-slate-400 max-[899px]:hidden">{t.actuator_head(moduleShort, rows ? rows.length : shown.length)}</span>
                        {/* A head unit's width: 「ACTUATOR · SMG II」 and the count at the right (canvas N2). */}
                        <span className="min-[900px]:hidden" data-narrow-head>
                            · {moduleShort}
                        </span>
                    </>
                }
                actions={<span className="font-mono text-[11px] tabular-nums text-slate-600 min-[900px]:hidden">{rows ? rows.length : shown.length}</span>}
                info={<ReasonGlossary lead={t.actuator_info} reasons={jobs.map((j) => verdicts.get(j.id))} />}
            >
                {variant.state !== 'ok' && <VariantRow variant={variant} onConfirm={onConfirmVariant} />}
                {/* Nothing to list: why, in a sentence, rather than an empty list (MM01, MM04). */}
                {jobs.length === 0 && (
                    <p className="py-2 text-[11px] leading-relaxed text-slate-400">
                        {t.actuator_noneInSgbd}
                    </p>
                )}
                {filter !== undefined && filter.trim() && shown.length === 0 && jobs.length > 0 && (
                    <p className="py-2 text-[11px] text-slate-500">{t.rows_noneFiltered(filter.trim())}</p>
                )}
                {/* Without the shared rows, its own search and the runnable-only switch (a host that lays
                    the tab out itself). With them, MAIN's filter is the one filter (design v20, M7). */}
                {!rows && (
                    <ListControls
                        query={rows ? '' : query}
                        onQuery={rows ? undefined : setQuery}
                        placeholder={t.search}
                        shown={shown.length}
                        total={jobs.length}
                    >
                        <label className={`flex cursor-pointer items-center gap-1.5 ${LABEL} text-slate-500`}>
                            <input
                                type="checkbox"
                                checked={onlyRunnable}
                                onChange={() => setOnlyRunnable((v) => !v)}
                                className="size-3 accent-blue-500"
                            />
                            {t.actuator_onlyRunnable}
                        </label>
                    </ListControls>
                )}

                {rows ? (
                    <ItemList
                        rows={rows}
                        filter={filter ?? ''}
                        group={t.actuator_group(moduleShort)}
                        moduleId={profile.id}
                        chosen={pickedId}
                        partsOf={(rs) => partsIn(rs)}
                        render={(r) => {
                            const job = jobs.find((j) => j.id === r.job);
                            if (!job) return null;
                            const it = r.item ? items?.get(r.job)?.find((x) => x.key === r.item!.key) : undefined;
                            if (it) {
                                const c = itemChoice(r, it);
                                const on = itemOn(job, it);
                                const entry = arming.armed.get(job.id);
                                const left = on && entry?.timeoutS ? Math.min(entry.timeoutS, Math.max(0, Math.ceil((entry.at + entry.timeoutS * 1000 - now) / 1000))) : null;
                                return (
                                    <ItemRow
                                        key={rowId(r)}
                                        picked={pickedId === rowId(r)}
                                        onPick={() => setPicked(rowId(r))}
                                        row={r}
                                        item={it}
                                        job={job}
                                        verdict={itemVerdict(job, c)}
                                        motion={motion}
                                        on={on}
                                        secondsLeft={left}
                                        blocked={(arming.anyArmed && !on) || variant.state !== 'ok'}
                                        chosen={itemChosen.get(rowId(r)) ?? 0}
                                        onChoose={(i) => setItemChosen((m) => new Map(m).set(rowId(r), i))}
                                        lang={lang}
                                        onRun={() => openItem(job, it, c)}
                                        onStop={() => void arming.stop(job.id)}
                                    />
                                );
                            }
                            return renderRow(job, rowId(r));
                        }}
                    />
                ) : (
                    <DataList>{shown.map((job) => renderRow(job))}</DataList>
                )}
            </Section>

            {pending && (
                <GateDialog
                    job={pending.job}
                    sgbd={profile.sgbd}
                    address={profile.address}
                    mode={mode}
                    verdict={pending.verdict}
                    phase={pending.phase}
                    argValues={pending.choice?.values ?? {}}
                    part={partOf(pending.choice?.start.args) ?? undefined}
                    caution={cautionFor(jobText, pending.job.id, lang) ?? undefined}
                    onRun={() => void confirm()}
                    onCancel={() => setPending(null)}
                />
            )}
        </>
    );
}

/**
 * Which module answers at this address, asked of the owner once per car: an address two of this app's
 * modules share with no group rule to tell them apart (0x56: ASC MK20 on an early car, DSC on a late
 * one) gets nothing that drives until the owner has said (IJ F01). Reads go on as before.
 */
function VariantRow({ variant, onConfirm }: { variant: Exclude<VariantState, { state: 'ok' }>; onConfirm: (address: number, moduleId: string) => void }) {
    const { lang, t } = useLang();
    return (
        <div className="mb-2 border-b border-slate-800 pb-2">
            <p className="text-[11px] leading-relaxed text-amber-400">
                {variant.state === 'ruledOut'
                    ? variant.absent
                        ? t.variant_absent(variant.hex)
                        : t.variant_ruledOut(variant.hex, variant.other)
                    : t.variant_ask(variant.hex, decidedByYear(variant.candidates))}
            </p>
            {variant.state === 'ask' && (
                <div className="mt-1.5 flex flex-wrap gap-4">
                    {variant.candidates.map((c) => (
                        <TextButton key={c.id} onClick={() => onConfirm(variant.address, c.id)}>
                            {lang === 'ja' ? (c.nameJa ?? c.name) : c.name}
                        </TextButton>
                    ))}
                </div>
            )}
        </div>
    );
}

function Row({
    picked = false,
    onPick,
    job,
    verdict,
    motion,
    variantOk,
    armed,
    secondsLeft,
    part,
    otherOn,
    choices,
    parts,
    chosen,
    onChoose,
    lang,
    onStart,
    onRunOnce,
    onStop,
}: {
    picked?: boolean;
    onPick?: () => void;
    job: CatalogJob;
    verdict: RunVerdict | null;
    motion: Motion;
    variantOk: boolean;
    armed: boolean;
    /** Seconds until it stops by itself, while it is on. */
    secondsLeft: number | null;
    /** The part it drives (the chosen set's, in the owner's words), or null. */
    part: string | null;
    /** Another output is on: one at a time. */
    otherOn: boolean;
    /** For a job that takes values: the agreed sets, and the one chosen. */
    choices?: AgreedChoice[];
    parts: PartTable;
    chosen?: number;
    onChoose: (i: number | undefined) => void;
    lang: 'ja' | 'en';
    onStart: () => void;
    onRunOnce: () => void;
    onStop: () => void;
}) {
    const { t } = useLang();
    const style = execStyleOf(operationFor(job));
    const allowed = verdict?.allowed === true && !otherOn && variantOk;
    // A car measured moving is the row's reason before any other that a choice could clear (IJ F09).
    const drives = job.class !== 'read';
    const reason = verdict && !verdict.allowed ? (motion === 'moving' && drives && verdict.reason === 'run_block_needsArgs' ? 'run_block_moving' : verdict.reason) : null;
    const name = lang === 'ja' ? job.ja : job.en;

    return (
        <OutputRow
            job={job.id}
            selected={picked}
            onSelect={onPick}
            below={picked && verdict?.allowed && verdict.actuation ? <span className="block text-[11px] text-slate-500">{t.actuator_pickedMeasures}</span> : undefined}
            leading={
                <>
                    <Pill tone={job.risk === 'high' ? 'danger' : job.risk === 'medium' ? 'caution' : 'neutral'}>
                        {job.risk === 'high' ? t.risk_high : job.risk === 'medium' ? t.risk_medium : t.risk_low}
                    </Pill>
                    {/* Reserved, but only on rows that can arm: the badge and the seconds left
                        appear in place rather than pushing the name sideways — and a pulse row,
                        which can never wear them, does not pay for the space. */}
                    {style === 'hold' && (
                        <span className={`flex shrink-0 items-baseline gap-1.5 ${armed ? '' : 'invisible'}`} aria-hidden={!armed}>
                            <Pill tone="caution">{t.actuator_armed}</Pill>
                            <span className="w-[4.5rem] font-mono text-[11px] tabular-nums text-amber-400">{t.actuator_left(secondsLeft ?? 10)}</span>
                        </span>
                    )}
                </>
            }
            name={humanName(part ? `${name} · ${part}` : name)}
            nameTag={t.name_tag[nameStatus(job)]}
            state={
                // On a head unit's width the choice and the presses take the row's second line, and shrink
                // or wrap there rather than run past the pane's edge (the STOP has to stay in sight).
                <span className="flex min-w-0 flex-wrap items-center gap-x-3 gap-y-1">
                    {/* Why it cannot run, in a word, beside the control it disables; touching the word
                        says the sentence (views/shared/RunReason). */}
                    {reason && <ReasonTag reason={reason} />}
                    {choices && (
                        <ChoiceSelect choices={choices} parts={parts} lang={lang} chosen={chosen} onChoose={onChoose} disabled={armed} label={t.actuator_values} />
                    )}
                    {style === 'hold' ? (
                        <>
                            <TextButton
                                onClick={onStart}
                                disabled={!allowed || armed}
                                Icon={Play}
                                {...tid(TEST_ID.actuatorStart)}
                            >
                                {t.op_start}
                            </TextButton>
                            {/* Never disabled while armed, and it takes no busy
                                lock — see the note at the top of this file. */}
                            <TextButton
                                onClick={onStop}
                                disabled={!armed}
                                tone="destructive"
                                Icon={Square}
                                {...tid(TEST_ID.actuatorStop)}
                            >
                                {t.op_stop}
                            </TextButton>
                        </>
                    ) : (
                        <TextButton
                            onClick={onRunOnce}
                            disabled={!allowed}
                            Icon={Play}
                            {...tid(TEST_ID.actuatorRun)}
                        >
                            {t.op_run}
                        </TextButton>
                    )}
                </span>
            }
        />
    );
}

/**
 * The agreed sets of values for one job, under the part they drive (the first value), named in the
 * owner's words where the module's data names it — a heading line per part, not to be chosen. Whole
 * sets only: a set chosen value by value could be one nobody compared. Locked while the part is on,
 * so the stop that is armed is the stop of what is running.
 */
function ChoiceSelect({
    choices,
    parts,
    lang,
    chosen,
    onChoose,
    disabled,
    label,
}: {
    choices: AgreedChoice[];
    parts: PartTable;
    lang: 'ja' | 'en';
    chosen?: number;
    onChoose: (i: number | undefined) => void;
    disabled: boolean;
    label: string;
}) {
    const groups = new Map<string, { i: number; c: AgreedChoice }[]>();
    choices.forEach((c, i) => {
        const k = c.start.args[0] ?? '';
        groups.set(k, [...(groups.get(k) ?? []), { i, c }]);
    });
    const heading = (part: string) => {
        const n = parts.get(part);
        return n ? `— ${lang === 'ja' ? n.ja : n.en}（${part}）` : `— ${part}`;
    };
    return (
        <span className="min-w-0 max-w-[15rem] shrink rounded bg-slate-800 px-1.5 py-0.5">
            <select
                aria-label={label}
                title={label}
                value={chosen ?? ''}
                disabled={disabled}
                onChange={(e) => onChoose(e.target.value === '' ? undefined : Number(e.target.value))}
                className="w-full cursor-pointer bg-transparent font-mono text-[11px] text-slate-200 outline-none disabled:cursor-not-allowed disabled:opacity-50"
            >
                <option value="" className="bg-slate-900">
                    {label}
                </option>
                {[...groups].flatMap(([part, rows]) => [
                    // A heading, in a line of its own: an optgroup's label is not read by every head unit's picker.
                    <option key={`h:${part}`} disabled className="bg-slate-900 text-slate-400">
                        {heading(part)}
                    </option>,
                    ...rows.map(({ i, c }) => (
                        <option key={i} value={i} className="bg-slate-900">
                            {c.label}
                        </option>
                    )),
                ])}
            </select>
        </span>
    );
}

/**
 * The rows of ACTUATOR: the plain rows and the items the design draws first (canvas M7), then the module's
 * other items folded under 「ほか」. The fold opens while the filter is on, so a row looked for is shown; the
 * rows stay in the page either way, so the assistant's status and the screen list the same rows (T7).
 */
function ItemList({
    rows,
    filter,
    render,
    group,
    moduleId,
    chosen,
    partsOf,
}: {
    /** The row chosen in the list: the fold that holds it is open. */
    chosen: string | null;
    rows: readonly JobRow[];
    filter: string;
    render: (r: JobRow) => React.ReactNode;
    /** The heading the design's rows sit under (canvas M7: 「部品を動かす（SMG II の作動テスト）」). */
    group: string;
    /** Whose rows: its design's items and the jobs drawn after the fold (canvas M7: TESTPRG_STOP). */
    moduleId: string;
    partsOf: (rows: readonly JobRow[]) => string[];
}) {
    const { t } = useLang();
    // The same groups the status lists the rows in (lib/rows `actuatorGroups`, T7).
    const { first, rest, last } = actuatorGroups(moduleId, rows);
    const featured = first.filter((r) => r.item?.featured);
    // The folded rows come in a transition after the first paint: React renders them in slices, so the
    // MSS54's long list does not hold the page in one long task (T13, design D10). They are in the page a
    // moment later, closed or open, as before.
    const [restReady, setRestReady] = useState(false);
    useEffect(() => {
        startTransition(() => setRestReady(true));
    }, []);
    const words = partsOf(rest);
    return (
        <>
            {featured.length > 0 ? (
                <details open data-actuator-group>
                    <summary className={`cursor-pointer select-none px-2 py-1.5 ${PLAIN_LABEL} text-slate-300 max-[899px]:hidden`}>{group}</summary>
                    <DataList>{first.map(render)}</DataList>
                </details>
            ) : (
                <DataList>{first.map(render)}</DataList>
            )}
            {rest.length > 0 && (
                <details open={!!filter.trim() || rest.some((r) => rowId(r) === chosen) || undefined} data-items-more>
                    <summary className={`cursor-pointer select-none px-2 py-1.5 ${PLAIN_LABEL} text-slate-500`}>{t.actuator_moreOf(rest.length, words)}</summary>
                    {restReady && <DataList>{rest.map(render)}</DataList>}
                </details>
            )}
            {last.length > 0 && <DataList>{last.map(render)}</DataList>}
        </>
    );
}

/**
 * One item (lib/actuatorItems): its name in the owner's words, the part and mode small beside it, the
 * gate's word for now (停車中, or why not), its value where one is chosen, and RUN. While it is on, the
 * seconds left in place of the word and STOP in place of RUN: never disabled, no confirmation.
 */
function ItemRow({
    picked,
    onPick,
    row,
    item,
    job,
    verdict,
    motion,
    on,
    secondsLeft,
    blocked,
    chosen,
    onChoose,
    lang,
    onRun,
    onStop,
}: {
    /** The row chosen in the list: the hub's RUN presses it, and it says how it stops and what is measured. */
    picked: boolean;
    onPick: () => void;
    row: JobRow;
    item: ActuatorItem;
    job: CatalogJob;
    verdict: RunVerdict;
    motion: Motion;
    on: boolean;
    secondsLeft: number | null;
    /** Another part is on (one at a time), or the module at this address is not settled. */
    blocked: boolean;
    chosen: number;
    onChoose: (i: number) => void;
    lang: 'ja' | 'en';
    onRun: () => void;
    onStop: () => void;
}) {
    const { t } = useLang();
    const drives = job.class !== 'read';
    const reason = !verdict.allowed ? (motion === 'moving' && drives && verdict.reason === 'run_block_needsArgs' ? 'run_block_moving' : verdict.reason) : null;
    const word = on ? (
        <span className={`${LABEL} text-amber-400`}>{t.actuator_left(secondsLeft ?? 10)}</span>
    ) : reason ? (
        <ReasonTag reason={reason} />
    ) : (
        <span className={`${LABEL} ${verdict.allowed && !verdict.actuation && verdict.requires !== 'parked' ? 'text-blue-400' : 'text-slate-500'}`}>
            {verdict.allowed && !verdict.actuation && verdict.requires !== 'parked' ? t.row_when.moving : t.row_when.parked}
        </span>
    );
    return (
        <OutputRow
            job={rowId(row)}
            selected={picked}
            onSelect={onPick}
            below={
                picked ? (
                    <span className="block space-y-0.5 text-[11px] text-slate-500" data-picked-lines>
                        <span className="block">{t.actuator_pickedStops}</span>
                        <span className="block">{t.actuator_pickedMeasures}</span>
                    </span>
                ) : undefined
            }
            ident={item.key}
            name={humanName(lang === 'ja' ? item.name.ja : item.name.en)}
            nameTag={t.name_tag.draft}
            leading={
                <Pill tone={job.risk === 'high' ? 'danger' : job.risk === 'medium' ? 'caution' : 'neutral'}>
                    {job.risk === 'high' ? t.risk_high : job.risk === 'medium' ? t.risk_medium : t.risk_low}
                </Pill>
            }
            state={
                item.choices.length > 1 ? (
                    <span className="min-w-0 max-w-[8rem] shrink rounded bg-slate-800 px-1.5 py-0.5">
                        <select
                            aria-label={t.actuator_values}
                            title={t.actuator_values}
                            value={chosen}
                            disabled={on}
                            onChange={(e) => onChoose(Number(e.target.value))}
                            className="w-full cursor-pointer bg-transparent font-mono text-[11px] text-slate-200 outline-none disabled:cursor-not-allowed disabled:opacity-50"
                        >
                            {item.choices.map((c, i) => (
                                <option key={c.start.hex} value={i} className="bg-slate-900">
                                    {valueOf(c)}
                                </option>
                            ))}
                        </select>
                    </span>
                ) : undefined
            }
            when={word}
            action={
                on ? (
                    <TextButton onClick={onStop} tone="destructive" Icon={Square} {...tid(TEST_ID.actuatorStop)}>
                        {t.op_stop}
                    </TextButton>
                ) : (
                    <TextButton onClick={onRun} disabled={!verdict.allowed || blocked} Icon={Play} {...tid(TEST_ID.actuatorRun)}>
                        {t.op_run}
                    </TextButton>
                )
            }
        />
    );
}
