'use client';

import { memo } from 'react';
import { MousePointerClick } from 'lucide-react';
import { DscHydraulicsPane } from '../../components/DscHydraulics';
import { JobDetail, SequenceView } from '../../components/JobDetail';
import { JobRows, type JobRowsProps } from '../../components/JobRows';
import { DataList, DataRow, LABEL, MultiTitle, Pane, Pill, Section, humanName } from '../../components/ui';
import type { JobRunResult } from '../../hooks/useDs2Link';
import type { DscHydraulics } from '../../lib/dscHydraulics';
import { jobIndex, type CatalogJob, type EcuProfile } from '@tsunagi/monitoring-engine';
import { useLang } from '../../lib/i18n';
import type { JobTextTable } from '../../lib/jobText';
import { PROCEDURE_OP, PROCEDURE_PREFIX } from '@tsunagi/monitoring-engine';
import type { Motion, RunBlockKey, RunVerdict, VehicleState } from '@tsunagi/monitoring-engine';
import { conditionsOf, currentStep, stepsOf, type Condition, type ProcedureStep } from '../../lib/procedureConditions';
import { ReasonTag } from '../shared/RunReason';
import type { Smg2Procedure, Smg2Workflows } from '../../lib/smg2Workflows';
import { bestTelegram, type TelegramTable } from '@tsunagi/monitoring-engine';
import { Awaiting } from '../shared/Awaiting';
import { JobFrameViz } from './JobFrameViz';

/**
 * SERVICE — what goes in steps: the checks, the test programs, the modes and setups, a reset of the
 * module, and the reads of its memory (運営者の計画 2026-11-29, PR 4), with SMG II's guided procedures
 * and the DSC's hydraulics above them.
 *
 * Its rows are the module's rows placed here (`lib/surface`), from the same `rowsOf()` the other job
 * tabs and the assistant's status read (`lib/rows`); each row asks the gate its press will ask.
 */
export const ServiceView = memo(function ServiceView({
    profile,
    ecuId,
    workflows,
    hydraulics,
    selectedId,
    onSelect,
    jobRows,
    car,
    procedureGate,
    onToActuator,
}: {
    /** SERVICE's rows: the steps (checks, test programs, modes, resets) and the memory reads (lib/rows). */
    jobRows?: JobRowsProps | null;
    /** The car as last measured, for the conditions under a chosen procedure (canvas M6). */
    car: { motion: Motion; vehicle: VehicleState | null };
    /** The gate's refusal of a procedure (runGate.mayRunProcedure), or null where it may run. */
    procedureGate: (programId: string) => RunBlockKey | null;
    /** To ACTUATOR, where what moves a part is (canvas M6). */
    onToActuator: () => void;
    profile: EcuProfile;
    ecuId: string;
    workflows: Smg2Workflows | null;
    hydraulics: DscHydraulics | null;
    selectedId: string | null;
    onSelect: (job: CatalogJob) => void;
}) {
    const { t } = useLang();
    // One row a job, from the same rows the assistant reads (PR 4). Before them, SERVICE was every job
    // but the actuators, behind facets of class, audience and system; the filter at MAIN's head took
    // their place, and the tabs took the classes.
    const above = (
        <>
            {/* SMG II's guided procedures sit above the job list because that is
                what they are: the gearbox controller's own adaptation programs,
                and not SGBD jobs. The other modules genuinely have none. */}
            <ProcedureSection
                ecuId={ecuId}
                workflows={workflows}
                selectedId={selectedId}
                onSelect={onSelect}
                car={car}
                gate={procedureGate}
               
                filter={jobRows?.filter ?? ''}
            />
            {/* DSC's per-wheel hydraulics. Above the job list for the same
                reason the SMG II procedures are: these are what someone opens
                this module to do. */}
            {hydraulics && (
                <DscHydraulicsPane
                    hydraulics={hydraulics}
                    jobs={jobIndex(profile)}
                    selectedId={selectedId}
                    onSelect={onSelect}
                />
            )}
        </>
    );
    // The memory reads are folded under one line (canvas M6: 「メモリを読む（SPEICHER_LESEN ほか）」): on
    // SERVICE a read is one only where it reads the module's memory (lib/surface). Where the module's own
    // procedures lead the tab (SMG II), its other jobs are folded too, under a line of their own: the
    // procedures are what the tab is opened for, and every job stays one press away.
    // In the order the rows come (lib/rows `rowsOn`: the steps, then the memory reads).
    const isRead = (r: { part: string }) => r.part === 'value' || r.part === 'pick';
    const led = ecuId === 'smg2' && !!workflows;
    const folds = [
        ...(led ? [{ key: 'other', rows: jobRows?.rows.filter((r) => !isRead(r)) ?? [], summary: t.svc_other }] : []),
        { key: 'memory', rows: jobRows?.rows.filter(isRead) ?? [], summary: t.svc_memory },
    ];
    return (
        <Pane>
            {above}
            {jobRows && <JobRows tab="service" {...jobRows} title={t.svc_jobs} folds={folds} />}
            <div>
                <button type="button" onClick={onToActuator} data-to-actuator className="inline-flex items-center gap-1 px-2 py-1 text-[11px] text-blue-400 hover:text-blue-300">
                    {t.svc_toActuator} ›
                </button>
            </div>
        </Pane>
    );
});

/**
 * What happens if you press the button.
 *
 * With a job selected the right column's question is no longer "what is in this
 * list" but "what will this send" — so it answers that, telegram and gate
 * verdict and all. With nothing selected it falls back to what the module is.
 */
export function ServiceViz({
    lastRun,
    catalog,
    selectedJob,
    telegrams,
    jobText,
    workflows,
    runVerdict,
    car,
}: {
    /** The car as last measured: a chosen procedure's steps start from its conditions (canvas M6). */
    car?: { motion: Motion; vehicle: VehicleState | null };
    /** The last job this app sent, whichever job it was. */
    lastRun: JobRunResult | null;
    catalog: EcuProfile | null;
    selectedJob: CatalogJob | null;
    telegrams: TelegramTable | null;
    jobText: JobTextTable | null;
    workflows: Smg2Workflows | null;
    runVerdict: RunVerdict | null;
}) {
    const { t } = useLang();
    const procedure = selectedJob ? procedureForJob(selectedJob, workflows) : null;
    if (procedure && car) return <ProcedureProgress procedure={procedure} car={car} />;
    if (selectedJob && catalog) {
        return (
            // One scroller, and the order is the point: the frame and the
            // verdict are above the fold, the reference reading is what you
            // scroll to. It used to be the other way round.
            <div className="flex h-full flex-col gap-4 overflow-y-auto pr-1">
                <JobFrameViz
                    job={selectedJob}
                    telegram={bestTelegram(telegrams, selectedJob.id)}
                    verdict={runVerdict}
                />
                <JobDetail
                    profile={catalog}
                    job={selectedJob}
                    jobText={jobText}
                    workflows={workflows}
                    procedure={procedureForJob(selectedJob, workflows)}
                    lastRun={lastRun?.jobId === selectedJob.id ? lastRun : null}
                />
            </div>
        );
    }
    // Nothing focused. The canonical empty state, not a statistics dashboard:
    // this region is about the job you are looking at, and a risk-mix bar
    // nobody acts on was filling it with something to read instead of saying
    // what it is waiting for.
    return <Awaiting icon={MousePointerClick} label={t.plan_selectHint} />;
}

/**
 * SMG II's guided procedures, above the calibration jobs.
 *
 * They are presented as rows in the same list idiom as the jobs — same
 * selection, same right-hand panel — because from the operator's side they are
 * the same kind of thing: a named operation with preconditions and a result. The
 * difference is that these carry the ECU's own progress and result vocabularies,
 * and the panel shows those.
 *
 * A procedure is not a `CatalogJob`, so it is adapted into one. The adaptation
 * is lossless in the direction that matters — the panel looks the real procedure
 * back up by id (see `procedureForJob`) rather than reading the adapted shell.
 */
function ProcedureSection({
    ecuId,
    workflows,
    selectedId,
    onSelect,
    car,
    gate,
    filter,
}: {
    ecuId: string;
    workflows: Smg2Workflows | null;
    selectedId: string | null;
    onSelect: (job: CatalogJob) => void;
    car: { motion: Motion; vehicle: VehicleState | null };
    gate: (programId: string) => RunBlockKey | null;
    filter: string;
}) {
    const { lang, t } = useLang();
    if (ecuId !== 'smg2') return null;
    if (!workflows) return null;

    // The filter at MAIN's head finds procedures too, by number and name.
    const words = filter.trim().toLowerCase().split(/\s+/).filter(Boolean);
    const found = workflows.procedures.filter((p) => {
        if (!words.length) return true;
        const hay = `${p.id} ${p.name.ja} ${p.name.en}`.toLowerCase();
        return words.every((w) => hay.includes(w));
    });
    const first = found.filter((p) => FIRST_PROCEDURES.includes(p.id));
    const rest = found.filter((p) => !FIRST_PROCEDURES.includes(p.id));
    const chosenInRest = rest.some((p) => procedureAsJob(p).id === selectedId);

    const row = (p: Smg2Procedure) => {
        const job = procedureAsJob(p);
        const selected = job.id === selectedId;
        return (
            <DataRow
                key={p.id}
                data={{ 'data-procedure': p.id }}
                selected={selected}
                onSelect={() => onSelect(job)}
                // A head unit's width draws the short row (canvas N2: 名前 · 時間 · 停車中): no weight, no number.
                leading={
                    <span className="contents max-[899px]:hidden">
                        <Pill tone={p.risk === 'high' ? 'danger' : 'caution'}>{p.risk === 'high' ? t.risk_high : t.risk_medium}</Pill>
                        <span className="w-10 shrink-0 text-right font-mono text-[11px] tabular-nums text-slate-600">{p.id}</span>
                    </span>
                }
                name={humanName(lang === 'en' ? p.name.en : p.name.ja)}
                trailing={
                    <>
                        <span className="shrink-0 font-mono text-[11px] text-slate-500">{p.durMax}</span>
                        {/* Every procedure goes parked only (mayRunProcedure); the narrow row says so (canvas N2). */}
                        <span className={`shrink-0 ${LABEL} text-slate-500 min-[900px]:hidden`}>{t.row_when.parked}</span>
                    </>
                }
                below={selected ? <ProcedureConditions procedure={p} car={car} refused={gate(p.id)} /> : undefined}
            />
        );
    };

    return (
        <Pane>
            {/* At the head unit's width the head is 「SERVICE · SMG II 14」 (canvas N2). */}
            <Section
                title={
                    <>
                        <span className="min-[900px]:hidden">SERVICE · SMG II</span>
                        <span className="max-[899px]:hidden">{t.proc_title}</span>
                    </>
                }
                count={workflows.procedures.length}
            >
                {found.length === 0 ? (
                    <p className="py-2 text-[11px] text-slate-500">{t.rows_noneFiltered(filter.trim())}</p>
                ) : (
                    <>
                        <DataList>{first.map(row)}</DataList>
                        {rest.length > 0 && (
                            // The rest under one line (canvas M6: 「ほか 8 件」), open while the filter or the choice is in it.
                            <details data-procedures-more open={words.length > 0 || chosenInRest ? true : undefined}>
                                <summary className="cursor-pointer px-2 py-2 text-[11px] text-slate-500 hover:text-slate-300">{t.proc_more(rest.length)}</summary>
                                <DataList>{rest.map(row)}</DataList>
                                {/* The recommended orders after clutch or gearbox work: kept with the rest. */}
                                {workflows.sequences.map((s) => (
                                    <SequenceView
                                        key={s.id}
                                        sequence={s}
                                        procedures={workflows.procedures}
                                        onPick={(id) => {
                                            const p = workflows.procedures.find((x) => x.id === id);
                                            if (p) onSelect(procedureAsJob(p));
                                        }}
                                    />
                                ))}
                            </details>
                        )}
                    </>
                )}
            </Section>
        </Pane>
    );
}

/** The procedures drawn first, in the design's order (canvas M6); the others are under 「ほか」. */
const FIRST_PROCEDURES: readonly string[] = ['0x01', '0x02', '0x03', '0x04', '0x05', '0x07'];

/** A condition's dot: measured and met, not met, not measured yet, or said only. */
const DOT: Record<Condition['state'], string> = {
    met: 'bg-blue-300',
    unmet: 'bg-indigo-400',
    unmeasured: 'bg-slate-500',
    shown: 'bg-slate-600',
};

/**
 * Under the chosen procedure (canvas M6): what it does, each condition with what the DME says now, and
 * what is left before it can start. The measured three are measured again right before the start goes
 * (the link's preflight); neutral is the procedure's own sentence, shown and not gated.
 */
function ProcedureConditions({
    procedure: p,
    car,
    refused,
}: {
    procedure: Smg2Procedure;
    car: { motion: Motion; vehicle: VehicleState | null };
    refused: RunBlockKey | null;
}) {
    const { lang, t } = useLang();
    const { list, next } = conditionsOf(p, car);
    const text = (c: Condition) => {
        switch (c.key) {
            case 'stationary':
                return t.cond_stationary(c.kmh, c.state === 'shown' ? 'unmeasured' : c.state);
            case 'voltage':
                return t.cond_voltage(c.volts);
            case 'engine':
                return t.cond_engine(c.wanted, c.rpm, c.rpm !== null && (c.wanted === 'run' ? c.state === 'met' : c.state === 'unmet'));
            case 'neutral':
                return (
                    <>
                        {t.cond_neutral}
                        <span className="ml-2 text-slate-500">{t.cond_neutralNote}</span>
                    </>
                );
        }
    };
    return (
        <div data-proc-conditions className="ml-6 space-y-1.5 rounded-r border-l-2 border-indigo-400/70 bg-slate-900/60 px-3 py-2">
            <p className="text-[11px] text-slate-400">{lang === 'en' ? p.desc.en : p.desc.ja}</p>
            <ul className="space-y-1">
                {list.map((c) => (
                    <li key={c.key} data-condition={c.key} data-state={c.state} className={`flex items-baseline gap-2 text-xs ${c.state === 'shown' ? 'text-slate-400' : 'text-slate-200'}`}>
                        <span className={`size-1.5 shrink-0 translate-y-[-1px] rounded-full ${DOT[c.state]}`} aria-hidden />
                        <span>{text(c)}</span>
                    </li>
                ))}
            </ul>
            <div className="flex items-baseline justify-between gap-3">
                {refused ? <ReasonTag reason={refused} /> : <p data-proc-next className="text-[11px] text-indigo-300">{t.cond_next[next]}</p>}
            </div>
        </div>
    );
}

/**
 * MULTI with a procedure chosen (canvas M6, 「手順の進み」): its steps, the next one marked. Before it
 * starts, the next is where its conditions leave it; the run itself is in the procedure's dialog.
 */
function ProcedureProgress({ procedure: p, car }: { procedure: Smg2Procedure; car: { motion: Motion; vehicle: VehicleState | null } }) {
    const { lang, t } = useLang();
    const steps = stepsOf(p);
    const now = currentStep(steps, conditionsOf(p, car).list);
    const label = (s: ProcedureStep) => (s.key === 'work' ? `${t.proc_work[s.verb]}${s.duration ? `（${s.duration}）` : ''}` : t.proc_step[s.key]);
    return (
        <div className="flex h-full flex-col gap-4 overflow-y-auto pr-1">
            <div>
                <MultiTitle>{t.proc_progress}</MultiTitle>
                <div data-proc-progress className="flex flex-col items-center gap-3 py-5">
                    <p className="text-sm text-slate-100">
                        <span className="mr-2 font-mono">{p.id}</span>
                        {lang === 'en' ? p.name.en : p.name.ja}
                    </p>
                    <ol className="space-y-1.5 border-l-2 border-indigo-400/70 pl-3">
                        {steps.map((s, i) => (
                            <li key={s.key} data-step={s.key} data-state={i < now ? 'done' : i === now ? 'now' : 'later'} className="flex items-baseline gap-2 text-xs">
                                <span className={`size-1.5 shrink-0 translate-y-[-1px] rounded-full ${i < now ? 'bg-blue-300' : i === now ? 'bg-indigo-400' : 'bg-slate-600'}`} aria-hidden />
                                <span className={i <= now ? 'text-slate-200' : 'text-slate-500'}>
                                    <span className="mr-1.5 font-mono">{i + 1}</span>
                                    {label(s)}
                                </span>
                            </li>
                        ))}
                    </ol>
                </div>
            </div>
        </div>
    );
}

/**
 * Adapts a test program into the job shape the list and the panel already speak.
 *
 * PROCEDURE_PREFIX lives in jobOps.ts beside the classifier that has to
 * recognise it — the ledger, the risk classifier and the telegram lookup are all
 * keyed on job id, and none of them should match a procedure by accident.
 */
export function procedureAsJob(p: Smg2Procedure): CatalogJob {
    return {
        id: `${PROCEDURE_PREFIX}${p.id}`,
        ja: p.name.ja,
        en: p.name.en,
        class: 'calibration',
        audience: 'owner',
        system: 'gearbox',
        // The SGBD-derived table states this; do not let a name heuristic
        // downgrade a 3-minute full gearbox adaptation to "medium".
        risk: p.risk === 'high' ? 'high' : p.risk === 'low' ? 'low' : 'medium',
        riskProvenance: 'sgbd-comment',
        // One definition, in jobOps. This used to be a second copy of the same
        // object; it drifted, and the panel rendered the stale one.
        op: PROCEDURE_OP,
        // The engine state is the procedure's own, from the SGBD table. Asserting
        // `engine_off` for a program that requires the engine RUNNING would be a
        // precondition that makes the job impossible.
        preconditions: p.engine === 'run' ? ['voltage_ok', 'stationary'] : ['voltage_ok', 'stationary', 'engine_off'],
        // Both arguments TESTPRG_STARTEN takes. AUSWAHLBYTE only where the
        // procedure actually selects something — 0x0A "engage arbitrary gear"
        // is the one that does.
        args: p.auswahl
            ? [
                  { name: 'TESTPRG_NR', type: 'int', kind: 'enum' },
                  { name: 'AUSWAHLBYTE', type: 'int', kind: 'enum' },
              ]
            : [{ name: 'TESTPRG_NR', type: 'int', kind: 'enum' }],
        results: [],
    };
}

export function procedureForJob(job: CatalogJob, workflows: Smg2Workflows | null): Smg2Procedure | null {
    if (!job.id.startsWith(PROCEDURE_PREFIX)) return null;
    const id = job.id.slice(PROCEDURE_PREFIX.length);
    return workflows?.procedures.find((p) => p.id === id) ?? null;
}
