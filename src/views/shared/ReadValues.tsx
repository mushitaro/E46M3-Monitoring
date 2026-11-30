'use client';

import { MultiTitle } from '../../components/ui';
import type { RowResult } from '../../components/JobRows';
import { useLang } from '../../lib/i18n';
import { Awaiting } from './Awaiting';
import { Activity, Crosshair } from 'lucide-react';

/** HH:MM:SS, as MULTI says when a value was read. */
const clock = (at: number) => new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit', second: '2-digit' });

/** A value as the screen shows it: a number to two places at most, a word as it is. */
const shown = (v: number | string) => (typeof v === 'number' ? String(Math.round(v * 100) / 100) : v);

/** The four wheels' results of one read, by where the SGBD's names put them (VL, VR, HL, HR). */
function wheels(values: RowResult['values']) {
    const at = (k: string) => values.find((v) => new RegExp(`_${k}(_|$)`).test(v.name));
    const vl = at('VL');
    const vr = at('VR');
    const hl = at('HL');
    const hr = at('HR');
    return vl && vr && hl && hr ? { vl, vr, hl, hr } : null;
}

/**
 * MULTI on a tab whose rows are another module's reads (canvas J1: 「車輪の速さ · MULTI」, the four wheels'
 * values, 「[時刻] に読取・走行中」): every value the chosen row last read, by its name. The four wheels of a
 * wheel-speed read are laid out as the car is (front above). The car's picture is the moving-pictures
 * project's; these are its numbers.
 */
export function ReadValuesViz({
    title,
    result,
    nameOf,
}: {
    /** The chosen row's name. */
    title: string;
    result: RowResult | null;
    /** A result's name in the reader's words, or null. */
    nameOf: (result: string) => string | null;
}) {
    const { t } = useLang();
    if (!result) {
        return (
            <div className="flex h-full flex-col p-4">
                <MultiTitle>{title}</MultiTitle>
                <div className="min-h-0 flex-1">
                    <Awaiting icon={Activity} label={t.values_notRead} />
                </div>
            </div>
        );
    }
    const w = wheels(result.values);
    const unit = (v: { unit: string | null }) => (v.unit ? ` ${v.unit}` : '');
    const foot = t.values_readAt(clock(result.at), result.moving);
    const cell = (v: RowResult['values'][number], where: string, right: boolean) => (
        <div className={`flex flex-col ${right ? 'items-start' : 'items-end'}`}>
            <span className="font-mono text-lg font-bold tabular-nums text-slate-100">{shown(v.value)}</span>
            <span className="text-[10px] text-slate-500">
                {where}
                {unit(v)}
            </span>
        </div>
    );
    return (
        <div className="flex h-full flex-col p-4" data-read-values>
            <MultiTitle>{title}</MultiTitle>
            {w ? (
                <div className="flex flex-1 flex-col items-center justify-center gap-3" data-wheels>
                    <span className="text-[10px] text-slate-500">{t.values_front}</span>
                    <div className="grid grid-cols-[1fr_auto_1fr] items-center gap-x-6 gap-y-8">
                        {cell(w.vl, t.values_wheel.vl, false)}
                        <span className="row-span-2 h-32 w-16 rounded-2xl bg-slate-900" aria-hidden />
                        {cell(w.vr, t.values_wheel.vr, true)}
                        {cell(w.hl, t.values_wheel.hl, false)}
                        {cell(w.hr, t.values_wheel.hr, true)}
                    </div>
                    <span className="text-[10px] text-slate-500">{t.values_rear}</span>
                </div>
            ) : (
                <table className="w-full border-collapse text-left text-xs">
                    <tbody>
                        {result.values.map((v) => (
                            <tr key={v.name} className="border-b border-slate-800/60">
                                <td className="px-1 py-1.5 text-slate-300">{nameOf(v.name) ?? v.name}</td>
                                <td className="px-1 py-1.5 text-right font-mono tabular-nums text-slate-100">
                                    {shown(v.value)}
                                    <span className="text-slate-500">{unit(v)}</span>
                                </td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
            <p className="pt-2 text-center text-[11px] text-slate-500" data-read-at>
                {foot}
            </p>
        </div>
    );
}

/**
 * MULTI beside an adjustment (canvas G: 「舵角センサ · MULTI」, 「ズレ [値]°」, 「STATUS_SENSOREN_OFFSET の舵角 ·
 * [時刻] に読取」): what the chosen zeroing sets, as the module's own read of it last said. Nothing is read
 * here; the read is the row's on DATALOG (値を見る). The dial is the moving-pictures project's; this is its number.
 */
export function MeasuredViz({
    part,
    job,
    value,
    at,
}: {
    part: string;
    /** The read that says it, by its SGBD name. */
    job: string;
    value: { value: number | string; unit: string | null } | null;
    at: number | null;
}) {
    const { t } = useLang();
    return (
        <div className="flex h-full flex-col p-4" data-measured>
            <MultiTitle>{part}</MultiTitle>
            <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-2">
                <Crosshair className="size-6 text-slate-700" aria-hidden />
                <span className="font-mono text-[22px] font-bold tabular-nums text-slate-100">
                    {t.measured_offset(value ? `${shown(value.value)}${value.unit ?? ''}` : '—')}
                </span>
                <span className="text-[11px] text-slate-500">{at !== null ? t.measured_readAt(job, clock(at)) : t.measured_notRead(job)}</span>
            </div>
        </div>
    );
}
