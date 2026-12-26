'use client';

import { LayoutGrid } from 'lucide-react';
import { Awaiting } from '@/views/shared/Awaiting';
import { BoardLayout } from './BoardLayout';
import { ValueCards, channelLabel } from './ValueCards';
export { ValueCards, latestValues } from './ValueCards';
import { formatErrorCode, type ErrorMemoryEntry } from '@tsunagi/ds2-mss54';
import type { RawFaultRead } from '@/hooks/useDs2Link';
import type { ProbeProgress } from '@/hooks/useProbe';
import { DataList, DataRow, Field, MultiTitle, Pane, Pill, Provenance, Section, humanName } from '@/components/ui';
import { text as resolveText, type EcuProfile } from '@tsunagi/monitoring-engine';
import { normCode } from '@/lib/faultCode';
import { useLang } from '@/lib/i18n';
import { currentPlan } from '@tsunagi/monitoring-engine';
import { boardPicture, plannedChannels as plannedChannelsOf, type BoardPicture, type Part, type PartKind, type ProbeSample } from '@tsunagi/monitoring-engine';
import { ComparePanel } from './ComparePanel';
import { channelStats, compareRuns, type Comparison } from '@tsunagi/monitoring-engine';
import { ProbeGraph } from './ProbeGraph';
import type { ProbeLive, StoredRun } from '@/lib/probe/runStore';
import type { ScanRun } from '@tsunagi/monitoring-engine';
import { formOf } from '@tsunagi/monitoring-engine';
import { standing } from '@/views/diagnosis/ScanView';
import type { ProbeSessions } from './useProbeSessions';

/** What the board draws from besides the session: the screen's own reads. */
export interface BoardData {
    ecuId: string;
    moduleName: (id: string) => string;
    faults: ErrorMemoryEntry[] | null;
    rawFaults: RawFaultRead[] | null;
    /** The module in session's catalogue, for the text of its fault codes. */
    catalog: EcuProfile | null;
    scan: ScanRun | null;
    progress: ProbeProgress | null;
    /** The run in progress (its samples grow in place; `progress` changing is what redraws). */
    live?: ProbeLive | null;
}

type T = ReturnType<typeof useLang>['t'];

const KIND_LABEL: Record<PartKind, (t: T) => string> = {
    message: (t) => t.part_message,
    faults: (t) => t.part_faults,
    scan: (t) => t.part_scan,
    plan: (t) => t.part_plan,
    judges: (t) => t.part_judges,
    compare: (t) => t.part_compare,
    values: (t) => t.part_values,
    graph: (t) => t.part_graph,
};

const num = (v: number | null | undefined) => (v === null || v === undefined ? '—' : String(Math.round(v * 100) / 100));
const day = (ms: number) => new Date(ms).toLocaleDateString();
/** When a run started, to the minute: the compare line says when the earlier run was (SC04 step 2, F19). */
const when = (ms: number) => new Date(ms).toLocaleString([], { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit' });
/** M/D HH:MM — a run's start, read at a glance. */
const clock = (ms: number) => {
    const d = new Date(ms);
    return `${d.getMonth() + 1}/${d.getDate()} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
};

/**
 * PROBE — the board (operator, 2026-11-02): the parts the assistant placed for the session on the
 * screen, in the owner's order. Each part is drawn from the tab's own data (the engine's probe/board says
 * why); the owner opens, closes and moves them. With nothing placed, nothing is drawn.
 */
export function BoardView({ s, data }: { s: ProbeSessions; data: BoardData }) {
    const { t } = useLang();
    const parts = s.board?.parts ?? [];
    // The plan's steps over the board (canvas P2: 「計画 第 3 版 · 1 / n 段」, each step done or now).
    const steps = <PlanSteps s={s} />;
    if (!s.current || parts.length === 0) {
        // Nothing placed yet: the values the plan reads, shown by themselves and read by the assistant too
        // (canvas P2: 「自動で表示中・AI も読んでいます」); before any run, what comes here.
        const live = data.live && data.live.sessionId === s.current && data.live.samples.length > 0 ? data.live : null;
        const last = !live ? (s.runs[s.runs.length - 1] ?? null) : null;
        const source = live ?? (last && last.samples.length ? last : null);
        return (
            <Pane>
                {steps}
                <Section title={t.board_title}>
                    {source ? (
                        <div data-board-auto>
                            <p className="pb-1 text-[11px] text-indigo-300">{t.board_autoShown}</p>
                            <ValueCards source={source} only={plannedChannels(s, source)} />
                        </div>
                    ) : (
                        <div className="h-40">
                            <Awaiting icon={LayoutGrid} label={t.awaiting_parts} />
                        </div>
                    )}
                </Section>
            </Pane>
        );
    }
    return (
        <>
            {steps}
            <Section title={t.board_title}>
                <BoardLayout parts={parts.map(p => ({
                    id: p.id, title: KIND_LABEL[p.kind](t), note: p.title, open: p.open,
                    body: () => <PartBody part={p} s={s} data={data} />,
                }))} onMove={s.move} onToggle={s.toggle} />
            </Section>
        </>
    );
}

/**
 * The plan's steps (canvas P2): 「計画 第 n 版」 and how far, each step 済み (with who marked it) or いま. A step is
 * done when the session's last run marked it (the notebook's step entries).
 */
function PlanSteps({ s }: { s: ProbeSessions }) {
    const { t } = useLang();
    if (!s.current) return null;
    const mine = s.entries.filter((e) => e.sessionId === s.current);
    const plan = currentPlan(mine).plan;
    if (!plan || plan.body.kind !== 'plan') return null;
    const lastRun = Math.max(0, ...mine.map((e) => (e.body.kind === 'step' ? e.body.run : 0)));
    const marked = new Map(mine.filter((e) => e.body.kind === 'step' && e.body.run === lastRun).map((e) => [(e.body as { n: number }).n, e.by]));
    const now = plan.body.steps.find((x) => !marked.has(x.n))?.n ?? null;
    const done = plan.body.steps.filter((x) => marked.has(x.n)).length;
    return (
        <Section title={t.board_planHead(plan.body.v)} note={t.board_planCount(done, plan.body.steps.length)}>
            <DataList>
                {plan.body.steps.map((x) => {
                    const by = marked.get(x.n);
                    return (
                        <DataRow
                            key={x.n}
                            data={{ 'data-plan-step': String(x.n) }}
                            selected={x.n === now}
                            name={humanName(`${x.n} ${x.do}`)}
                            trailing={
                                <span className="shrink-0 text-[11px] text-slate-500">
                                    {by ? t.board_stepDone(t.author[by]) : x.n === now ? t.board_stepNow : ''}
                                </span>
                            }
                        />
                    );
                })}
            </DataList>
        </Section>
    );
}

function Empty({ children }: { children: React.ReactNode }) {
    return <p className="py-2 text-xs text-slate-500">{children}</p>;
}

/** The run a part means in this session: the one named, or the last. */
function runOf(s: ProbeSessions, n: number | undefined): StoredRun | null {
    const runs = s.runs;
    if (n === undefined) return runs[runs.length - 1] ?? null;
    return runs.find((r) => r.n === n) ?? null;
}

/**
 * The two runs a compare part means: the later one in this session, and the earlier — named, or the
 * run before it, or else the last run of the session this one carries on (NEXT).
 */
export function comparedRuns(s: ProbeSessions, p: Part): { a: StoredRun; b: StoredRun } | null {
    const b = runOf(s, p.run);
    if (!b) return null;
    const own = p.against?.record ? s.runsOf(p.against.record) : null;
    if (own) {
        const a = p.against?.run ? own.find((r) => r.n === p.against!.run) : own[own.length - 1];
        return a ? { a, b } : null;
    }
    if (p.against?.run) {
        const a = s.runs.find((r) => r.n === p.against!.run);
        return a ? { a, b } : null;
    }
    const before = s.runs.filter((r) => r.n < b.n);
    if (before.length) return { a: before[before.length - 1], b };
    const prev = s.series.length > 1 ? s.series[s.series.length - 2] : null;
    const prevRuns = prev ? s.runsOf(prev) : [];
    return prevRuns.length ? { a: prevRuns[prevRuns.length - 1], b } : null;
}

export function compareOf(s: ProbeSessions, p: Part): Comparison | null {
    const pair = comparedRuns(s, p);
    if (!pair) return null;
    const forms = { a: formOf(s.entries, pair.a.sessionId, pair.a.planV), b: formOf(s.entries, pair.b.sessionId, pair.b.planV) };
    return compareRuns(pair.a, pair.b, { channels: p.channels, limit: 12, forms });
}

function PartBody({ part: p, s, data }: { part: Part; s: ProbeSessions; data: BoardData }) {
    const { lang, t } = useLang();
    const runLabel = (r: { record: string; n: number; planV: number; startedAt: number }) =>
        // When it was taken, always: 「前回と比べて」 is answered with the day and time of the run before.
        `${r.record === s.current ? '' : `${day(r.startedAt)} `}${clock(r.startedAt)} ${t.run_tag} ${r.n} · v${r.planV}`;

    switch (p.kind) {
        case 'message':
            return (
                <div className="space-y-1">
                    <p className="whitespace-pre-line text-sm leading-relaxed text-slate-200">{p.text}</p>
                    <Provenance>{t.board_aiWords}</Provenance>
                </div>
            );

        case 'faults': {
            const wanted = p.module ?? data.ecuId;
            if (wanted !== data.ecuId) return <Empty>{t.board_otherModule(data.moduleName(data.ecuId))}</Empty>;
            if (data.faults !== null) {
                if (data.faults.length === 0) return <p className="py-2 text-xs text-emerald-400">{t.faults_none}</p>;
                const text = new Map((data.catalog?.faultText ?? []).map((f) => [normCode(f.code), f]));
                return (
                    <DataList>
                        {data.faults.map((f) => {
                            const code = formatErrorCode(f.errorCode);
                            const known = text.get(normCode(code));
                            return (
                                <DataRow
                                    key={`${f.number}-${f.errorCode}`}
                                    code={code}
                                    codeTone="danger"
                                    name={known && data.catalog ? resolveText(data.catalog, known.text, lang).text : humanName('')}
                                    trailing={<span className="shrink-0 font-mono text-[11px] text-slate-500">×{f.frequencyCounter}</span>}
                                />
                            );
                        })}
                    </DataList>
                );
            }
            if (data.rawFaults !== null) {
                return (
                    <DataList>
                        {data.rawFaults.map((r, i) => (
                            <DataRow key={i} name={humanName('')} ident={r.source} detail={<p className="break-all font-mono text-[11px] text-slate-400">{r.response}</p>} />
                        ))}
                    </DataList>
                );
            }
            return <Empty>{t.board_notRead}</Empty>;
        }

        case 'scan': {
            if (!data.scan) return <Empty>{t.board_noScan}</Empty>;
            const rows = data.scan.results.map((r) => ({ r, st: standing(r, t) })).sort((x, y) => x.st.rank - y.st.rank);
            return (
                <DataList>
                    {rows.map(({ r, st }) => (
                        <DataRow
                            key={r.address}
                            code={r.address}
                            name={humanName(r.modules.map((m) => data.moduleName(m)).join(' / '))}
                            trailing={<span className={`shrink-0 text-[11px] ${st.tone}`}>{st.word}</span>}
                        />
                    ))}
                </DataList>
            );
        }

        case 'plan': {
            const plan = currentPlan(s.entries.filter((e) => e.sessionId === s.current)).plan;
            if (!plan || plan.body.kind !== 'plan') return <Empty>{t.board_noPlan}</Empty>;
            const b = plan.body;
            return (
                <div className="space-y-3">
                    <div className="flex flex-wrap items-baseline gap-x-4 gap-y-1">
                        <Field label="FORM" value={`v${b.v}`} />
                        <Field label={t.run_tag} value={s.runs.length} />
                        {data.progress && <Field label="PROBE" value={`${data.progress.settled}/${data.progress.total} · ${data.progress.samples}`} tone="text-amber-400" />}
                    </div>
                    <p className="text-sm text-slate-200">{b.purpose}</p>
                    {b.hypotheses && b.hypotheses.length > 0 && (
                        <DataList>
                            {b.hypotheses.map((h) => (
                                <DataRow key={h.id} code={h.id} name={humanName(h.text)} detail={<p className="text-[11px] text-slate-500">{h.refutedBy}</p>} />
                            ))}
                        </DataList>
                    )}
                    <DataList>
                        {b.steps.map((st) => (
                            <DataRow key={st.n} code={String(st.n)} name={humanName(st.do)} ident={st.kind} />
                        ))}
                    </DataList>
                    <Readings s={s} />
                </div>
            );
        }

        case 'judges': {
            const run = runOf(s, p.run);
            if (!run) return <Empty>{p.run ? t.board_noRunN(p.run) : t.board_noRun}</Empty>;
            const defs = new Map((formOf(s.entries, run.sessionId, run.planV)?.judge ?? []).map((j) => [j.id, j]));
            return (
                <div className="space-y-1">
                    <p className="font-mono text-[11px] text-slate-500">{runLabel({ record: run.sessionId, n: run.n, planV: run.planV, startedAt: run.startedAt })}</p>
                    <DataList>
                        {run.judges.map((j) => {
                            const d = defs.get(j.id);
                            // A threshold without a source is not a standard, in a run kept from before that rule too.
                            const unsourced = j.provenance === 'authored';
                            const pass = unsourced ? null : j.pass;
                            return (
                                <DataRow
                                    key={j.id}
                                    leading={<Pill tone={pass === null ? 'neutral' : pass ? 'ok' : 'danger'}>{pass === null ? '—' : pass ? t.pass : t.fail}</Pill>}
                                    name={humanName('')}
                                    ident={j.id}
                                    trailing={
                                        <span className="flex shrink-0 items-baseline gap-2">
                                            <span className="font-mono text-[11px] tabular-nums text-slate-200">
                                                {num(j.value)}
                                                {unsourced
                                                    ? ` ${t.board_noStandard}`
                                                    : d
                                                      ? ` ${d.op} ${d.value}${d.unit ? ` ${d.unit}` : ''}`
                                                      : ''}
                                            </span>
                                            {!unsourced && <Provenance>{j.provenance}</Provenance>}
                                        </span>
                                    }
                                />
                            );
                        })}
                    </DataList>
                </div>
            );
        }

        case 'compare': {
            const c = compareOf(s, p);
            if (!c) return <Empty>{s.runs.length === 0 ? t.board_noRun : t.board_noCompare}</Empty>;
            return <ComparePanel values={c}
                before={`${when(c.a.startedAt)} ${runLabel({ record: s.current ?? c.a.record, n: c.a.n, planV: c.a.planV, startedAt: c.a.startedAt })}`}
                after={`${when(c.b.startedAt)} ${runLabel({ record: s.current ?? c.b.record, n: c.b.n, planV: c.b.planV, startedAt: c.b.startedAt })}`} />;
        }

        case 'values': {
            // While a run is going and the part does not name another run, the values are the live
            // ones: the latest sample of each channel, with the spread so far. Otherwise the stored run.
            const { live, run } = sourceOf(s, p, data.live);
            if (!live && !run) return <Empty>{p.run ? t.board_noRunN(p.run) : t.board_noRun}</Empty>;
            return (
                <div className="space-y-1">
                    <p className="font-mono text-[11px] text-slate-500">
                        {live
                            ? `${t.run_tag} ${live.n} · v${live.planV} · LIVE`
                            : runLabel({ record: run!.sessionId, n: run!.n, planV: run!.planV, startedAt: run!.startedAt })}
                    </p>
                    <ValueCards source={live ?? run!} only={p.channels} />
                </div>
            );
        }

        case 'graph':
            return <GraphPart part={p} s={s} live={data.live} />;
    }
}

/**
 * The channels a run in progress shows by itself: the ones its plan names (its samples, its captures'
 * conditions, its judgements), not every value of the blocks read for them. `3:*` and `smg2:JOB:*`
 * name a whole read. With no plan to go by, everything recorded.
 */
function plannedChannels(s: ProbeSessions, live: Pick<ProbeLive, 'samples'>): string[] {
    return plannedChannelsOf(planOf(s), [...channelStats(live)].map(([k]) => k));
}

/** The session's current plan's form, or null. */
function planOf(s: ProbeSessions) {
    return s.current ? (currentPlan(s.entries.filter((e) => e.sessionId === s.current)).plan?.body ?? null) : null;
}

/** The record's readings (the assistant's and the desk's), each with how sure it is: 確か・可能性・未確認. */
function Readings({ s }: { s: ProbeSessions }) {
    const { t } = useLang();
    const reads = s.entries.filter((e) => e.sessionId === s.current && e.body.kind === 'read');
    if (reads.length === 0) return null;
    return (
        <Section title={t.board_readings} count={reads.length}>
            <DataList>
                {reads.map((e) =>
                    e.body.kind === 'read' ? (
                        <DataRow key={e.id} leading={<Pill tone={e.body.sure === 'high' ? 'ok' : 'neutral'}>{t.sure[e.body.sure]}</Pill>} name={humanName(e.body.text)} />
                    ) : null,
                )}
            </DataList>
        </Section>
    );
}

/** The run a values or graph part draws: the one in progress when it is this session's and the part names no other. */
function sourceOf(s: ProbeSessions, p: Part, live: ProbeLive | null | undefined): { live: ProbeLive | null; run: StoredRun | null } {
    const l = live && live.sessionId === s.current && (p.run === undefined || p.run === live.n) ? live : null;
    return { live: l, run: l ? null : runOf(s, p.run) };
}

const samplesOf = (src: { live: ProbeLive | null; run: StoredRun | null }) => (src.live ? src.live.samples : src.run!.samples);

export function GraphPart({ part, s, live, large = false }: { part: Part; s: ProbeSessions; live: ProbeLive | null | undefined; large?: boolean }) {
    const { t } = useLang();
    const src = sourceOf(s, part, live);
    if (!part.channels?.length) return null;
    if (!src.live && !src.run) return <Empty>{part.run ? t.board_noRunN(part.run) : t.board_noRun}</Empty>;
    return <ProbeGraph part={part} samples={samplesOf(src)} run={src.live?.n ?? src.run!.n} live={!!src.live} large={large} />;
}

/**
 * PROBE's MULTI: the picture of the board, as the engine's `boardPicture` decides it — the same
 * answer monitoring_status gives the assistant.
 */
/**
 * What PROBE's MULTI draws for the session on the screen, and the samples its numbers come from:
 * the one decision the picture and monitoring_status both use (the engine's `boardPicture`; #16).
 */
export function pictureOf(s: ProbeSessions, live: ProbeLive | null | undefined): { picture: BoardPicture; samples: ProbeSample[] | null } {
    const recording = live && live.sessionId === s.current && live.samples.length > 0 ? live : null;
    const picture = boardPicture(s.board, {
        recording,
        plan: planOf(s),
        compares: (p) => (compareOf(s, p)?.channels.length ?? 0) > 0,
        hasRun: (p) => sourceOf(s, p, live).run !== null,
    });
    if (picture.kind === 'auto') return { picture, samples: recording!.samples };
    if (picture.kind === 'graph' || picture.kind === 'values') {
        const src = sourceOf(s, picture.part, live);
        return { picture, samples: src.live || src.run ? samplesOf(src) : null };
    }
    return { picture, samples: null };
}

/** MULTI on PROBE's board, under its title (canvas P2: 「自動のグラフ · AI も読んでいます」 when nothing is placed). */
export function BoardViz({ s, live }: { s: ProbeSessions; live?: ProbeLive | null }) {
    const { t } = useLang();
    // Once: it goes through every sample of the recording (design D10's weight).
    const { picture } = pictureOf(s, live);
    return (
        <div className="flex h-full flex-col p-4">
            <MultiTitle>{picture.kind === 'auto' ? t.board_autoTitle : t.board_vizTitle}</MultiTitle>
            <div className="min-h-0 flex-1">
                <Picture s={s} live={live} pic={picture} />
            </div>
        </div>
    );
}

function Picture({ s, live, pic }: { s: ProbeSessions; live?: ProbeLive | null; pic: BoardPicture }) {
    const { t } = useLang();
    const recording = live && live.sessionId === s.current && live.samples.length > 0 ? live : null;
    switch (pic.kind) {
        case 'graph':
            // A graph is what a driver glances at: the first open one, large.
            return <GraphPart part={pic.part} s={s} live={live} large />;
        case 'compare': {
            const c = compareOf(s, pic.part)!;
            const rows = c.channels.slice(0, 8);
            return (
                <div className="flex h-full flex-col justify-center gap-2">
                    <p className="font-mono text-[11px] text-slate-500">
                        {t.compare_runs(`${t.run_tag} ${c.a.n} · v${c.a.planV}`, `${t.run_tag} ${c.b.n} · v${c.b.planV}`)}
                    </p>
                    {rows.map((x) => (
                        <div key={x.channel} className="grid grid-cols-[6rem_minmax(0,1fr)] items-center gap-2">
                            <span className="truncate font-mono text-[11px] text-slate-400">{x.channel}</span>
                            <div className="h-1.5 bg-slate-900">
                                <div className="h-full bg-blue-500/70" style={{ width: `${Math.min(100, Math.round((x.relative ?? 0) * 100))}%` }} />
                            </div>
                        </div>
                    ))}
                </div>
            );
        }
        case 'auto': {
            // A run in progress with no graph placed: its own channels, a graph of the first and the rest
            // as cards (operator, 2026-11-12: VISU went black while recording).
            const auto = { id: 'auto', kind: 'graph', open: true, at: 0, channels: [pic.graph] } as Part;
            // The graph keeps half the pane.
            return (
                <div className="flex h-full flex-col gap-3">
                    <div className="h-1/2 min-h-0 shrink-0">
                        <GraphPart part={auto} s={s} live={recording} large />
                    </div>
                    {pic.cards.length > 0 ? (
                        <div className="min-h-0 flex-1 overflow-hidden">
                            <ValueCards source={recording!} only={pic.cards} />
                        </div>
                    ) : null}
                </div>
            );
        }
        case 'message':
            return (
                <div className="flex h-full flex-col justify-center gap-2">
                    <p className="whitespace-pre-line text-base leading-relaxed text-slate-200">{pic.part.text}</p>
                    <Provenance>{t.board_aiWords}</Provenance>
                </div>
            );
        case 'values':
            return <ValueCards source={sourceOf(s, pic.part, live).run!} only={pic.part.channels} large />;
        default:
            return (
                <div className="flex h-full items-center justify-center">
                    <p className="text-sm text-slate-500">{t.board_vizEmpty}</p>
                </div>
            );
    }
}
