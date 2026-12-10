'use client';

import { Zap } from 'lucide-react';
import { DataList, DataRow, Field, MultiTitle, humanName } from '../../components/ui';
import type { ArmedJob, Stopped } from '../../lib/arming';
import type { JobRunResult } from '@tsunagi/monitoring-engine';
import { label, type EcuProfile } from '@tsunagi/monitoring-engine';
import { useLang } from '../../lib/i18n';
import { partName } from '../../lib/partName';
import type { Smg2Workflows } from '../../lib/smg2Workflows';
import { useNow } from '../../hooks/useNow';
import { Awaiting } from '../../views/shared/Awaiting';
import { SceneViz } from '../../views/shared/SceneViz';
import { jobsAt, sceneOf, type SceneTable } from '../../lib/scenes';

/**
 * What is energised, right now.
 *
 * The right column used to show this tab a risk-mix bar and a class breakdown —
 * statistics about the module that nobody acts on, in the region whose job is to
 * answer the question the left pane is currently about. On ACTUATOR that
 * question has exactly one answer worth having from across a garage: **is
 * anything still on.** So it says what (the part, in the owner's words), how long
 * until it stops by itself, and what went out and what came back (SC06 F28).
 *
 * Empty is the normal state and it says so plainly. A dashboard that is always
 * full teaches the eye to stop reading it, and this is the one readout that
 * must still be believed at the moment it is not empty.
 */
export function ActuatorViz({
    profile,
    arming,
    workflows,
    lastRun,
    scenes,
}: {
    profile: EcuProfile | null;
    arming: { armed: ReadonlyMap<string, Pick<ArmedJob, 'jobId' | 'at' | 'timeoutS' | 'args' | 'moduleId'>>; last?: Stopped | null };
    workflows: Smg2Workflows | null;
    /** The link's last run: the start that went out, and its answer. */
    lastRun: JobRunResult | null;
    /**
     * Where the item is (canvas V1): the scene table, the row chosen in MAIN, this tab's rows by job and name,
     * and the press that chooses one of them. Without it, or for an item no scene names, the tab's own readout.
     */
    scenes?: {
        table: SceneTable | null;
        picked: string | null;
        rows: readonly { job: string; name: string }[];
        onChoose: (job: string) => void;
    };
}) {
    const { lang, t } = useLang();
    const armed = [...arming.armed.values()];
    const now = useNow(armed.length ? 500 : null);

    // An item that is on lights its places in violet with its seconds; else the chosen one, in blue.
    if (scenes && profile) {
        const nameOf = (job: string) => scenes.rows.find((r) => r.job === job)?.name ?? label(profile.jobs.find((j) => j.id === job) ?? { id: job }, lang);
        const on = armed.find((e) => (e.moduleId ?? profile.id) === profile.id && sceneOf(scenes.table, profile.id, e.jobId));
        const job = on ? on.jobId : armed.length === 0 ? scenes.picked : null;
        const scene = sceneOf(scenes.table, profile.id, job);
        if (job && scene) {
            const left = on?.timeoutS ? Math.min(on.timeoutS, Math.max(0, Math.ceil((on.at + on.timeoutS * 1000 - now) / 1000))) : null;
            return (
                <SceneViz
                    shown={{ ...scene, state: on ? 'run' : 'sel', title: nameOf(job), left }}
                    itemsAt={(sc, spot) => {
                        const at = new Set(jobsAt(scenes.table, profile.id, sc, spot));
                        return scenes.rows.filter((r, i, all) => at.has(r.job) && all.findIndex((x) => x.job === r.job) === i);
                    }}
                    onChoose={scenes.onChoose}
                />
            );
        }
    }

    // Nothing on: says so, and what was on last — the part, how long it ran, when and how it stopped
    // (design v20, M7: 「直前：油圧ポンプ [秒] 秒・03:20・止まった」). The status says the same (lastStop).
    if (armed.length === 0 || !profile) {
        const last = arming.last;
        const part = last ? partName(last.entry.moduleId ?? profile?.id ?? '', profile?.jobs.find((j) => j.id === last.entry.jobId) ?? { id: last.entry.jobId }, last.entry.args, workflows) : null;
        return (
            <div className="flex h-full flex-col">
                <div className="px-4 pt-4">
                    <MultiTitle>{t.actuator_title}</MultiTitle>
                </div>
                <div className="min-h-0 flex-1">
                    <Awaiting icon={Zap} label={t.actuator_none} />
                </div>
                {/* Reserved: the line keeps its height whether or not anything has stopped yet. */}
                <p className="min-h-[2.5rem] border-l border-slate-700 px-4 py-2 text-center text-[11px] text-slate-400" data-actuator-last>
                    {last && part
                        ? t.actuator_last({
                              part: lang === 'ja' ? part.ja : part.en,
                              seconds: Math.max(0, Math.round((last.at - last.entry.at) / 1000)),
                              at: new Date(last.at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
                              how: t.actuator_how[last.how],
                          })
                        : ''}
                </p>
            </div>
        );
    }

    const byId = new Map(profile.jobs.map((j) => [j.id, j]));
    return (
        <div className="p-4">
            <MultiTitle count={armed.length}>{t.actuator_title}</MultiTitle>
            <DataList>
                {armed.map((e) => {
                    const job = byId.get(e.jobId);
                    const part = e.args ? partName(e.moduleId ?? profile.id, job ?? { id: e.jobId }, e.args, workflows) : null;
                    const left = e.timeoutS ? Math.min(e.timeoutS, Math.max(0, Math.ceil((e.at + e.timeoutS * 1000 - now) / 1000))) : null;
                    const run = lastRun && lastRun.jobId.startsWith(e.jobId) ? lastRun : null;
                    return (
                        <DataRow
                            key={e.jobId}
                            name={humanName(`${part ? `${lang === 'ja' ? part.ja : part.en} · ` : ''}${job ? label(job, lang) : e.jobId}`)}
                            leading={<span className="size-1.5 shrink-0 animate-pulse rounded-full bg-amber-400" />}
                            detail={
                                <div className="flex flex-wrap items-baseline gap-x-6 gap-y-1">
                                    {left !== null && <Field label={t.actuator_left(left)} value={left} unit="s" />}
                                    {/* The bytes are the >_ log's (canvas N2: 「油圧ポンプ · 残り [値] 秒」); only a refusal is said here. */}
                                    {run?.error && <Field label={t.run_response} value={run.error} />}
                                </div>
                            }
                        />
                    );
                })}
            </DataList>
        </div>
    );
}
