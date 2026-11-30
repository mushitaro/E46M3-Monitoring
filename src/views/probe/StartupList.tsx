'use client';

import { DataList, DataRow, Pane, Pill, Section, humanName, PLAIN_LABEL } from '../../components/ui';
import { useLang } from '../../lib/i18n';
import { currentPlan, type NotebookEntry } from '../../lib/notebook/rules';

const when = (ms: number) => new Date(ms).toLocaleString();
const day = (ms: number) => new Date(ms).toLocaleDateString();

/**
 * STARTUP — PROBE's sessions (operator, 2026-11-02; TUNER's STARTUP, for the assistant's mode).
 *
 * Every session on the device, newest first: the owner's words that started it, its form's version,
 * how many runs it has taken, and the session it carries on. Choosing one puts it on the screen —
 * the board shows it, PROBE runs it, and the assistant's calls that name no session mean it. NEW
 * SESSION and NEXT are in the sub-action row under the hub.
 */
interface StartupRow {
    id: string;
    words: string | null;
    v: number | null;
    runs: number;
    startedAt: number;
    follows: string | null;
    purpose: string | null;
    standing: boolean | null;
}

const clock = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

export function StartupView({ s }: { s: { sessions: readonly StartupRow[]; current: string | null; open: (id: string) => void; entries?: readonly NotebookEntry[] } }) {
    const { t } = useLang();
    const startedOf = new Map(s.sessions.map((x) => [x.id, x.startedAt]));
    return (
        <Pane>
            <Section title={t.startup_sessions} count={s.sessions.length} info={t.startup_info}>
                {s.sessions.length === 0 ? (
                    <p className="py-2 text-xs text-slate-500">{t.startup_empty}</p>
                ) : (
                    <DataList>
                        {s.sessions.map((x) => {
                            const fresh = x.words === null && x.v === null && x.runs === 0;
                            const follows = x.follows ? startedOf.get(x.follows) : undefined;
                            const detail = fresh
                                ? t.startup_freshNote
                                : [
                                      when(x.startedAt),
                                      follows !== undefined ? t.startup_follows(day(follows)) : null,
                                      x.words !== null && x.standing === false ? t.startup_ended : null,
                                      x.purpose,
                                  ]
                                      .filter(Boolean)
                                      .join(' · ');
                            // Its mandate's end (canvas P1: 「任された期限：[日時]（時計を合わせた時刻）」).
                            const until = mandateOf(s.entries ?? [], x.id)?.until ?? null;
                            return (
                                <DataRow
                                    key={x.id}
                                    data={{ 'data-session-row': x.id }}
                                    selected={x.id === s.current}
                                    onSelect={() => s.open(x.id)}
                                    code={x.v !== null ? `v${x.v}` : '—'}
                                    codeTone={x.id === s.current ? 'primary' : 'neutral'}
                                    name={humanName(x.words ?? t.startup_fresh)}
                                    leading={x.follows ? <Pill plain>{t.startup_carried}</Pill> : undefined}
                                    trailing={<span className="shrink-0 font-mono text-[11px] text-slate-500">{t.startup_runs(x.runs)}</span>}
                                    detail={
                                        <>
                                            <p className="truncate text-[11px] text-slate-500">{detail}</p>
                                            {until !== null && (
                                                <p className="truncate text-[11px] text-slate-400" data-mandate-until>
                                                    {t.startup_until(when(until))}
                                                </p>
                                            )}
                                        </>
                                    }
                                />
                            );
                        })}
                    </DataList>
                )}
            </Section>
            {s.current && <PlanAndCowork entries={(s.entries ?? []).filter((e) => e.sessionId === s.current)} />}
        </Pane>
    );
}

/** The session's mandate (its words, its end), or null for an empty one. */
function mandateOf(entries: readonly NotebookEntry[], id: string) {
    const m = [...entries].reverse().find((e) => e.sessionId === id && e.body.kind === 'mandate');
    return m && m.body.kind === 'mandate' ? m.body : null;
}

/**
 * The session on the screen's plan and CO-WORK (canvas P1): 「計画 · 第 3 版 いまの計画 · [手順の要約] · [段数] 段 ·
 * 書いた：[机 か AI] · [日時]」 with the earlier versions folded, then the CO-WORK lines with their time and who.
 */
function PlanAndCowork({ entries }: { entries: readonly NotebookEntry[] }) {
    const { t } = useLang();
    const { plan } = currentPlan(entries);
    // Every earlier version, folded under the plan (canvas P1: 「▸ 前の版（第 1・2 版）」): the ones the line
    // rewrote and any a fork left, by their version.
    const folded = entries
        .filter((e) => e.body.kind === 'plan' && e.id !== plan?.id)
        .sort((a, b) => (a.body.kind === 'plan' && b.body.kind === 'plan' ? a.body.v - b.body.v : 0) || a.at - b.at);
    const cowork = entries.filter((e) => e.body.kind === 'note' || e.body.kind === 'ask' || e.body.kind === 'answer' || e.body.kind === 'fact' || e.body.kind === 'read');
    const said = (e: NotebookEntry) => {
        const b = e.body;
        return 'text' in b ? b.text : '';
    };
    return (
        <>
            <Section title={t.startup_plan}>
                {plan && plan.body.kind === 'plan' ? (
                    <div data-startup-plan>
                        <div className="flex items-baseline gap-2 px-2 py-1.5">
                            <span className="text-xs font-bold text-slate-100">{t.startup_planV(plan.body.v)}</span>
                            <Pill plain>{t.startup_planNow}</Pill>
                        </div>
                        <p className="px-2 pb-2 text-[11px] text-slate-400">
                            {t.startup_planLine(plan.body.purpose, plan.body.steps.length, t.author[plan.by], when(plan.at))}
                        </p>
                        {folded.length > 0 && (
                            <details className="border-t border-slate-800/60">
                                <summary className={`cursor-pointer select-none px-2 py-1.5 ${PLAIN_LABEL} text-slate-500`}>
                                    {t.startup_planBefore(folded.map((f) => (f.body.kind === 'plan' ? f.body.v : 0)))}
                                </summary>
                                <DataList>
                                    {folded.map((f) =>
                                        f.body.kind === 'plan' ? (
                                            <DataRow key={f.id} code={`v${f.body.v}`} name={humanName(f.body.purpose)} detail={<p className="text-[11px] text-slate-500">{when(f.at)}</p>} />
                                        ) : null,
                                    )}
                                </DataList>
                            </details>
                        )}
                    </div>
                ) : (
                    <p className="py-2 text-xs text-slate-500">{t.startup_noPlan}</p>
                )}
            </Section>
            <Section title="CO-WORK" count={cowork.length}>
                {cowork.length === 0 ? (
                    <p className="py-2 text-xs text-slate-500">{t.startup_noCowork}</p>
                ) : (
                    <DataList>
                        {cowork.map((e) => (
                            <DataRow key={e.id} data={{ 'data-cowork': e.id }} name={humanName(`${clock(e.at)} ${t.author[e.by]}「${said(e)}」`)} />
                        ))}
                    </DataList>
                )}
            </Section>
        </>
    );
}
