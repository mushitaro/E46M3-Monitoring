'use client';

import { AlertTriangle, ChevronRight, Play } from 'lucide-react';
import { useMemo, useState } from 'react';
import { DialogFrame } from '../DialogFrame';
import { DialogButton, LABEL, MicroLabel, Pill, Well, emphasise } from '../ui';
import { planLines, type Phase } from '../../lib/actuatorArgs';
import type { CatalogJob } from '@tsunagi/monitoring-engine';
import { execStyleOf } from '../../lib/execStyle';
import { allChecked, requiredChecks } from '../../lib/gateChecks';
import { TEST_ID, tid } from '../../lib/testIds';
import { useLang } from '../../lib/i18n';
import { operationFor } from '@tsunagi/monitoring-engine';
import type { RunVerdict } from '@tsunagi/monitoring-engine';
import type { ActuationMode } from '@tsunagi/monitoring-engine';

/**
 * The confirmation between pressing RUN and bytes leaving.
 *
 * ## The hard gates are not in here
 *
 * `verdict` is typed `Extract<RunVerdict, { allowed: true }>` — the refused
 * shape cannot be passed. So a caller that has not consulted the gate cannot
 * open this dialog, and one whose verdict is a refusal cannot either: the
 * compiler stops it, and the refusal has to be handled where the press happened
 * (log it, say why, return). The predecessor checked inside the opener and
 * returned early, which works right up until a second opener is added.
 *
 * That is also why the frame is a prop and not something this component derives.
 * It shows the exact bytes the verdict authorised. If it re-derived them there
 * would be two frames — the one disclosed and the one sent — and the disclosure
 * would be describing its own guess.
 *
 * ## What the press measures is said, not ticked (canvas N3, PR 6)
 *
 * The SGBD's preconditions used to be boxes ("前提（すべて確認）"). They are not the person's to
 * vouch for: the link measures the speed, the battery and the engine just before the bytes go
 * (session.ts `preflight`, `preflightRun`), and a measurement that fails is a frame not sent. So the
 * dialog lists what the press will measure, in the order it does, and a precondition the press does
 * not measure is said as the SGBD's, shown only (NO-STOP §2: no gate is added for it).
 *
 * ## START is locked until each acknowledgement is ticked
 *
 * What is left to tick is what cannot be measured: that it cannot be undone, and that there is no
 * job to release it. Each is a separate box because they are separate statements; one combined
 * "I understand" is a single click that means nothing. The button's disabled state is derived from
 * the boxes on every render, never stored.
 */
export function GateDialog({
    job,
    sgbd,
    address,
    mode,
    verdict,
    phase,
    argValues,
    part,
    caution,
    onRun,
    onCancel,
}: {
    job: CatalogJob;
    sgbd: string;
    address: number;
    mode: ActuationMode;
    /** Only the permitted shape exists. A refusal cannot reach this component. */
    verdict: Extract<RunVerdict, { allowed: true }>;
    phase: Phase;
    argValues: Readonly<Record<string, string>>;
    /** The part it drives, in the owner's words (油圧ポンプ), for a job that takes values. */
    part?: string;
    /** The one written sentence this job carries, if it has one. */
    caution?: string;
    onRun: () => void;
    onCancel: () => void;
}) {
    const { t, lang } = useLang();
    const op = useMemo(() => operationFor(job), [job]);
    const style = execStyleOf(op);
    const irreversible = op.irreversible;

    // One box per statement, from `lib/gateChecks` — the same function the test
    // asserts against, so the boxes rendered and the readiness test cannot be
    // two different ideas of one list.
    const boxes = useMemo(() => requiredChecks(op), [op]);

    const [ticked, setTicked] = useState<ReadonlySet<string>>(new Set());
    const ready = allChecked(boxes, ticked);

    const toggle = (key: string) =>
        setTicked((prev) => {
            const next = new Set(prev);
            if (next.has(key)) next.delete(key);
            else next.add(key);
            return next;
        });

    const lines = planLines(job, op, argValues, phase, { start: t.op_start, stop: t.op_stop });
    const where = [sgbd, `0x${address.toString(16).toUpperCase().padStart(2, '0')}`]
        .filter(Boolean)
        .join(' · ');

    const others = verdict.actuation?.others ?? [];
    // What the link measures as the press goes (session.ts `preflight`, `preflightRun`): the speed for
    // anything that goes parked only; the battery and the engine for anything that drives a part.
    const engine = verdict.actuation?.engine ?? null;
    const measures = [
        ...(verdict.requires === 'parked' || verdict.actuation ? [t.gate_measure_speed] : []),
        ...(verdict.actuation ? [t.gate_measure_voltage, t.gate_measure_engine[engine ?? 'none']] : []),
    ];
    // What the SGBD states first and the press does not measure here: said, not asked (M6's 「表示だけ」).
    const measured = new Set([
        ...(verdict.requires === 'parked' || verdict.actuation ? ['stationary'] : []),
        ...(verdict.actuation ? ['voltage_ok'] : []),
        ...(engine === 'off' ? ['engine_off'] : []),
    ]);
    const statedOnly = job.preconditions.filter((p) => !measured.has(p)).map((p) => t[`precond_${p}` as 'precond_voltage_ok'] ?? p);

    return (
        <DialogFrame
            title={job.ja}
            tone={job.risk === 'high' ? 'danger' : 'neutral'}
            Icon={job.risk === 'high' ? AlertTriangle : Play}
            // A decision: CANCEL and RUN are its answers, Escape is CANCEL, and there is no X — a
            // third way out of the step before bytes leave (components/ConfirmDialog, the same rule).
            onEscape={onCancel}
            testId={TEST_ID.gateDialog}
            footer={
                <>
                    <DialogButton onClick={onCancel} tone="neutral" {...tid(TEST_ID.gateCancel)}>
                        {t.cancel}
                    </DialogButton>
                    <DialogButton
                        onClick={onRun}
                        disabled={!ready}
                        tone={job.risk === 'high' ? 'danger' : 'primary'}
                        Icon={Play}
                        {...tid(TEST_ID.gateRun)}
                    >
                        {phase === 'start' ? t.op_start : t.op_run}
                    </DialogButton>
                </>
            }
        >
            <div className="flex items-center gap-2">
                <Pill tone={mode === 'practice' ? 'secondary' : 'danger'}>
                    {mode === 'practice' ? t.mode_practice : t.mode_vehicle}
                </Pill>
                <span className="font-mono text-[11px] text-slate-500">{job.id}</span>
            </div>

            {/* --- what happens: read first (D3-3), in the owner's words ---- */}
            <MicroLabel className="mt-4">{t.gate_happens}</MicroLabel>
            <p className="mt-1 text-sm text-slate-100">{part ? `${part} · ${job.ja}` : job.ja}</p>

            {/* --- what it does at other modules, from its own frames (D1, audit M1) --- */}
            {others.length > 0 && (
                <>
                    <MicroLabel className="mt-4">{t.gate_others}</MicroLabel>
                    {others.map((o) => (
                        <p key={o.address} className="mt-1 text-xs leading-relaxed text-slate-300">
                            {t.gate_alsoTo(lang === 'ja' ? o.part.ja : o.part.en, `0x${o.address.toString(16).toUpperCase().padStart(2, '0')}`, o.frames.length)}
                        </p>
                    ))}
                </>
            )}

            {/* --- what the press measures, the link's own preflight (session.ts) ---
                Not boxes to tick: the link measures these just before the bytes go, and a measurement
                that fails is a frame not sent, said on the notice line (NO-STOP §2, canvas N3). */}
            <MicroLabel className="mt-4">{t.gate_measures}</MicroLabel>
            <ul className="mt-1 flex flex-col gap-1" data-gate-measures>
                {measures.length === 0 ? (
                    <li className="text-xs text-slate-500">{t.gate_measure_none}</li>
                ) : (
                    measures.map((m) => (
                        <li key={m} className="flex items-baseline gap-2 text-xs text-slate-300">
                            <span className="size-1.5 shrink-0 translate-y-[-1px] rounded-full bg-slate-500" aria-hidden="true" />
                            {m}
                        </li>
                    ))
                )}
            </ul>
            {statedOnly.length > 0 && <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{t.gate_statedOnly(statedOnly.join('・'))}</p>}

            {/* --- how it stops -------------------------------------------- */}
            <MicroLabel className="mt-4">{t.gate_stopping}</MicroLabel>
            <p className="mt-1 text-xs leading-relaxed text-slate-300">
                {phase === 'start' && style === 'hold' && verdict.actuation ? t.gate_stopsAfter(verdict.actuation.timeoutS) : t.gate_once}
                {lang === 'ja' ? '' : ' '}
                {t.gate_oneAtATime}
            </p>

            {/* --- the sentence this job carries ------------------------- */}
            {caution && (
                <>
                    <MicroLabel className="mt-4">{t.gate_caution}</MicroLabel>
                    <p className="mt-1 text-xs leading-relaxed text-slate-300">{emphasise(caution)}</p>
                </>
            )}

            {/* --- what cannot be taken back ----------------------------- */}
            {irreversible && (
                <Callout
                    title={t.op_irreversible[irreversible]}
                    ackLabel={t.gate_ack_irreversible}
                    checked={ticked.has('ack:irreversible')}
                    onToggle={() => toggle('ack:irreversible')}
                />
            )}
            {style === 'pulse-unreleasable' && (
                <Callout
                    title={t.gate_unreleasable_title}
                    body={t.gate_unreleasable_body}
                    ackLabel={t.gate_ack_unreleasable}
                    checked={ticked.has('ack:unreleasable')}
                    onToggle={() => toggle('ack:unreleasable')}
                />
            )}

            {/* --- what is about to go out: folded (audit U10, K4) ---------
                The bytes are the verdict's own, the frame its code and EdiabasLib build alike; the
                record and the ledger keep them whatever this shows. */}
            <details className="group mt-4" data-gate-bytes>
                <summary className={`flex cursor-pointer list-none items-center gap-1.5 ${LABEL} text-slate-500 hover:text-slate-300`}>
                    <ChevronRight className="size-3 transition-transform group-open:rotate-90" aria-hidden="true" />
                    {t.gate_bytes}
                    {/* Only a frame the job's own code and EdiabasLib build alike reaches this dialog (sgbd/agreedFrame). */}
                    {verdict.telegram.basis === 'agreed' && <span className="normal-case tracking-normal">{t.gate_bytesAgreed}</span>}
                </summary>
                <Well className="mt-1">
                    {lines.map((l) => (
                        <div key={l} className="font-mono text-[11px] break-words text-blue-400">
                            {l}
                        </div>
                    ))}
                    <div className="mt-1 font-mono text-[11px] text-slate-500">{where}</div>
                    <div className="mt-1 font-mono text-[11px] break-words text-slate-500">{verdict.telegram.hex}</div>
                </Well>
                {/* How much the frame is to be trusted, in words, every time. A grade
                    shown only when it is bad teaches nobody what the good one means. */}
                <p className="mt-1 text-[11px] leading-relaxed text-slate-500">{emphasise(t.gate_telegram[verdict.telegram.confidence])}</p>
            </details>

            <p className="mt-4 text-[11px] leading-relaxed text-slate-500">{t.gate_postNote}</p>
        </DialogFrame>
    );
}

function Check({
    label,
    checked,
    onToggle,
}: {
    label: string;
    checked: boolean;
    onToggle: () => void;
}) {
    return (
        <label className="flex cursor-pointer items-center gap-2 text-xs text-slate-300">
            <input
                type="checkbox"
                checked={checked}
                onChange={onToggle}
                {...tid(TEST_ID.gateCond)}
                className="size-3.5 accent-blue-500"
            />
            {label}
        </label>
    );
}

function Callout({
    title,
    body,
    ackLabel,
    checked,
    onToggle,
}: {
    title: string;
    body?: string;
    ackLabel: string;
    checked: boolean;
    onToggle: () => void;
}) {
    return (
        <div className="mt-4 border-l-2 border-red-500/60 pl-3">
            <div className={`${LABEL} text-red-400`}>{title}</div>
            {body && <p className="mt-1 text-xs leading-relaxed text-slate-300">{body}</p>}
            <div className="mt-2">
                <Check label={ackLabel} checked={checked} onToggle={onToggle} />
            </div>
        </div>
    );
}
