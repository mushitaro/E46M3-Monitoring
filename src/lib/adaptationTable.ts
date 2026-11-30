/**
 * The learnt values as one table, for the screen and the assistant alike (design v20, canvas M5; owner's
 * OK 2026-11-29): each value by its name, its symbol, its value and unit, under one head that says where
 * the reading comes from and when it was read.
 *
 * The MSS54's adaptation blocks are decoded by the ported table (ds2-mss54: positions and scales from
 * karter16's tool, names and units from the SGBD). A value's name is the module's own text for the SGBD
 * result it joins to — the catalogue's, as every other result is named — and the SGBD's German, then the
 * table's English, where there is none.
 *
 * Pure, so vitest (node) holds it.
 */
import { text, type AdaptationRead, type EcuProfile, type TextRef } from '@tsunagi/monitoring-engine';

export interface AdaptationEntry {
    symbol: string;
    /** The live-block selection it was read from. */
    block: number;
    /** The SGBD result it joins to, where one does. */
    sgbdResult: string | null;
    name: { ja: string; en: string };
    de: string | null;
    value: number | null;
    unit: string;
}

export interface AdaptationTable {
    entries: AdaptationEntry[];
    /** When the last block was read; null where no block says. */
    at: number | null;
    /** Blocks the module did not answer, with why. */
    failed: Array<{ block: number; error: string }>;
    /** Blocks that came back shorter than their fields need (their last values are null). */
    short: number[];
}

/** The module's own text for each SGBD result, by the result's name. */
function resultTexts(profile: EcuProfile | null): Map<string, TextRef> {
    const out = new Map<string, TextRef>();
    for (const job of profile?.jobs ?? []) for (const r of job.results ?? []) if (r.comment !== undefined && !out.has(r.name)) out.set(r.name, r.comment);
    return out;
}

export function adaptationTable(blocks: readonly AdaptationRead[] | null, profile: EcuProfile | null): AdaptationTable | null {
    if (!blocks) return null;
    const texts = resultTexts(profile);
    const named = (ref: TextRef | undefined, lang: 'ja' | 'en') => (profile && ref !== undefined ? String(text(profile, ref, lang).text) : '');
    const entries: AdaptationEntry[] = [];
    for (const b of blocks) {
        if (b.error) continue;
        for (const v of b.values) {
            const ref = v.sgbdResult ? texts.get(v.sgbdResult) : undefined;
            entries.push({
                symbol: v.symbol,
                block: b.selection,
                sgbdResult: v.sgbdResult ?? null,
                name: { ja: named(ref, 'ja') || v.de || v.name, en: named(ref, 'en') || v.name },
                de: v.de ?? null,
                value: v.value,
                unit: v.unit,
            });
        }
    }
    const times = blocks.map((b) => b.at).filter((t): t is number => typeof t === 'number');
    return {
        entries,
        at: times.length ? Math.max(...times) : null,
        failed: blocks.filter((b) => b.error).map((b) => ({ block: b.selection, error: b.error! })),
        short: blocks.filter((b) => !b.error && b.short).map((b) => b.selection),
    };
}

/** A value as the table writes it: whole numbers whole, the rest to three places. */
export function adaptationValue(v: number | null): string {
    if (v === null) return '—';
    return Number.isInteger(v) ? String(v) : v.toFixed(3);
}
