/**
 * The rows of every job tab — one function the screen draws and the assistant's status reads
 * (PR 4, 2026-11-29: 「画面と status を同じ rowsOf() から組む」, audit H4).
 *
 * The screen and `monitoring_status` used to say different things about the same module (#13, #15,
 * #16): SERVICE listed what its facets let through, ACTUATOR its own search, and the status said
 * neither. Now the page builds `rowsOf()` once per render and hands the same object to every tab and
 * to the facade, so what the assistant reads is what the screen shows — row for row, with the same
 * filter, the same count at the head of the tab, and the same gate answer on each row.
 *
 * The gate answer on a row is the gate's own (`mayRun`; on ACTUATOR, and anywhere on PRACTICE,
 * `mayActuate`, as the press asks it), never a second opinion: a row that says 「走行中も」 goes when
 * pressed while moving, and one that says why not says the gate's reason with its S number.
 *
 * Pure, so vitest (node) holds it.
 */
import {
    bestTelegram,
    label,
    nameStatus,
    mayActuate,
    mayRun,
    RUN_BLOCK_STOP,
    type CatalogJob,
    type EcuProfile,
    type Ledger,
    type Motion,
    type NameStatus,
    type RunBlockKey,
    type RunVerdict,
    type StopId,
    type TelegramTable,
} from '@tsunagi/monitoring-engine';
import { JOB_TABS, HIDDEN, placeOf, type Hidden, type JobTab, type RowPart } from './surface';

/**
 * What a row says about sending it now:
 *   moving  — goes now, the car moving too (a read)
 *   parked  — goes parked, after the read-back where it moves something
 *   choose  — its values are chosen on the row first
 *   refused — the gate's reason (`reason`, `stop`)
 */
export type RowWhen = 'moving' | 'parked' | 'choose' | 'refused';

export interface JobRow {
    job: string;
    tab: JobTab;
    part: RowPart;
    name: { ja: string; en: string };
    /** Where the name came from (J4): the owner's word, a draft (訳案), the dictionary's, or none (未訳). */
    words: NameStatus;
    when: RowWhen;
    reason: RunBlockKey | null;
    stop: StopId | 'route' | null;
    risk: CatalogJob['risk'];
}

export interface ModuleRows {
    module: string;
    rows: readonly JobRow[];
    /** How many jobs have no row, by why (surface.ts). */
    hidden: Readonly<Record<Hidden, number>>;
}

export interface RowsInput {
    profile: EcuProfile;
    telegrams: TelegramTable | null;
    ledger: Ledger;
    motion: Motion;
    /** The link: on PRACTICE every tab asks `mayActuate`, as SERVICE's press does (page.tsx). */
    mode: 'practice' | 'vehicle';
}

/** The verdict a row's press asks for: the same function, so the row and the press cannot disagree. */
export function verdictFor(tab: JobTab, job: CatalogJob, input: Omit<RowsInput, 'profile'> & { moduleId: string; group?: string }): RunVerdict {
    const telegram = bestTelegram(input.telegrams, job.id);
    if (tab === 'actuator' || input.mode === 'practice') {
        return mayActuate(job, telegram, input.ledger, { moduleId: input.moduleId, mode: input.mode, motion: input.motion, group: input.group });
    }
    return mayRun(job, telegram, input.ledger, { moduleId: input.moduleId, motion: input.motion, group: input.group });
}

function whenOf(v: RunVerdict): Pick<JobRow, 'when' | 'reason' | 'stop'> {
    if (v.allowed) return { when: v.actuation || v.requires === 'parked' ? 'parked' : 'moving', reason: null, stop: null };
    if (v.reason === 'run_block_needsArgs') return { when: 'choose', reason: null, stop: null };
    return { when: 'refused', reason: v.reason, stop: RUN_BLOCK_STOP[v.reason] ?? null };
}

export function rowsOf(input: RowsInput): ModuleRows {
    const { profile } = input;
    const hidden = Object.fromEntries(HIDDEN.map((h) => [h, 0])) as Record<Hidden, number>;
    const rows: JobRow[] = [];
    for (const job of profile.jobs) {
        const place = placeOf(profile.id, job, { group: profile.group, telegram: bestTelegram(input.telegrams, job.id) });
        if (place.tab === null) {
            hidden[place.hidden]++;
            continue;
        }
        const v = verdictFor(place.tab, job, { ...input, moduleId: profile.id, group: profile.group });
        rows.push({
            job: job.id,
            tab: place.tab,
            part: place.part,
            name: { ja: label(job, 'ja'), en: label(job, 'en') },
            words: nameStatus(job),
            ...whenOf(v),
            risk: job.risk,
        });
    }
    return { module: profile.id, rows, hidden };
}

/** Folded to one form: full-width to half, case and the separators people type differently. */
const fold = (s: string) => s.normalize('NFKC').toLowerCase().replace(/[\s_\-・／/]+/g, '');

/**
 * The filter at the head of MAIN, and the assistant's (monitoring_status filter, monitoring_display
 * filter): the same test on the same fields — the name in either language and the SGBD's job name.
 * Every word must match somewhere; an empty filter keeps every row.
 */
export function matchesFilter(row: Pick<JobRow, 'job' | 'name'>, filter: string): boolean {
    const words = filter.normalize('NFKC').trim().split(/\s+/).filter(Boolean).map(fold);
    if (!words.length) return true;
    const hay = [row.job, row.name.ja, row.name.en].map(fold);
    return words.every((w) => hay.some((h) => h.includes(w)));
}

/** The rows one tab shows, filtered as the screen filters them, in the module's own order. */
export function rowsOn(all: ModuleRows | null, tab: JobTab, filter = ''): JobRow[] {
    if (!all) return [];
    return all.rows.filter((r) => r.tab === tab && matchesFilter(r, filter));
}

/** The count each tab shows at its head: its rows under the filter, over how many it has. */
export function tabCounts(all: ModuleRows | null, filter = ''): Record<JobTab, { shown: number; total: number }> {
    const out = Object.fromEntries(JOB_TABS.map((t) => [t, { shown: 0, total: 0 }])) as Record<JobTab, { shown: number; total: number }>;
    for (const r of all?.rows ?? []) {
        out[r.tab].total++;
        if (matchesFilter(r, filter)) out[r.tab].shown++;
    }
    return out;
}

export const isJobTab = (tab: string): tab is JobTab => (JOB_TABS as readonly string[]).includes(tab);
