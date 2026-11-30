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
    natureOf,
    RUN_BLOCK_STOP,
    telegramOfAgreed,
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
import { tailOf, type ActuatorItem } from './actuatorItems';
import { inBoardOrder } from './rowOrder';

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
    /**
     * One item of a job that takes values (lib/actuatorItems; design v20, M7): the part and what is done to
     * it. The row is `job:key` on the screen and in the status; the job is still the SGBD's.
     */
    item?: { key: string; args: readonly string[]; featured: boolean; values: number };
    /** On ADAPTATION: a clear of what was learnt, drawn under 「学習値のリセット」 first (canvas M5). */
    reset?: true;
}

/** A row's own name: its job, or its job and item (`STEUERN_STELLGLIED:HYDROPUMPE/AKTIV`). */
export const rowId = (r: Pick<JobRow, 'job' | 'item'>) => (r.item ? `${r.job}:${r.item.key}` : r.job);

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
    /** The items of the jobs that split into them, by job (lib/actuatorItems), once their sets are loaded. */
    items?: ReadonlyMap<string, readonly ActuatorItem[]>;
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
        const items = place.tab === 'actuator' ? input.items?.get(job.id) : undefined;
        if (items?.length) {
            for (const it of items) {
                const c = it.choices[0];
                const v = mayActuate(job, telegramOfAgreed(c.start), input.ledger, {
                    moduleId: profile.id,
                    mode: input.mode,
                    motion: input.motion,
                    group: profile.group,
                    args: c.start.args,
                    agreed: c.start,
                });
                const when = whenOf(v);
                rows.push({
                    job: job.id,
                    tab: place.tab,
                    part: place.part,
                    name: it.name,
                    words: 'draft',
                    ...(when.when !== 'refused' && it.choices.length > 1 ? { ...when, when: 'choose' as const } : when),
                    risk: job.risk,
                    item: { key: it.key, args: c.start.args, featured: it.featured, values: it.choices.length },
                });
            }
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
            ...(place.tab === 'adaptation' && isReset(profile.id, job) ? { reset: true as const } : {}),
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
export function matchesFilter(row: Pick<JobRow, 'job' | 'name'> & Pick<Partial<JobRow>, 'item'>, filter: string): boolean {
    const words = filter.normalize('NFKC').trim().split(/\s+/).filter(Boolean).map(fold);
    if (!words.length) return true;
    const hay = [row.job, row.item?.key ?? '', row.name.ja, row.name.en].map(fold);
    return words.every((w) => hay.some((h) => h.includes(w)));
}

/** The rows one tab shows, filtered as the screen filters them, in the module's own order. */
export function rowsOn(all: ModuleRows | null, tab: JobTab, filter = ''): JobRow[] {
    if (!all) return [];
    const rows = all.rows.filter((r) => r.tab === tab && matchesFilter(r, filter));
    // SERVICE: the steps, then the memory reads, folded under them (canvas M6) — the screen's order.
    if (tab === 'service') return [...rows.filter((r) => !isRead(r)), ...rows.filter(isRead)];
    // The boards' orders, so that the status lists the rows as the tab draws them (T7).
    if (tab === 'adaptation') return [...rows.filter((r) => r.reset), ...inBoardOrder(tab, all.module, rows.filter((r) => !r.reset))];
    if (tab === 'actuator') {
        const { first, rest, last } = actuatorGroups(all.module, rows);
        return [...first, ...rest, ...last];
    }
    if (tab === 'datalog') return inBoardOrder(tab, all.module, rows);
    return rows;
}

/**
 * A clear of what was learnt: by its nature, or by its name (「…_LOESCHEN」, ADAPT_LOESCHEN). ADAPTATION
 * draws these first, under their own heading (canvas M5).
 */
const isReset = (moduleId: string, job: CatalogJob) => natureOf(moduleId, job) === 'c_clear' || /LOESCHEN/.test(job.id);

/**
 * ACTUATOR's order (canvas M7): the design's own items open, the rest folded, then the jobs drawn by
 * themselves after the fold (the SMG II's TESTPRG_STOP). Without the design's items, the rows that are
 * not items come first.
 */
export function actuatorGroups(moduleId: string, rows: readonly JobRow[]): { first: JobRow[]; rest: JobRow[]; last: JobRow[] } {
    const tail = tailOf(moduleId);
    const last = rows.filter((r) => !r.item && tail.includes(r.job));
    const featured = rows.filter((r) => r.item?.featured);
    const first = (featured.length > 0 ? featured : rows.filter((r) => !r.item)).filter((r) => !last.includes(r));
    const rest = rows.filter((r) => !first.includes(r) && !last.includes(r));
    return { first, rest, last };
}

/** On SERVICE a read is one of the module's memory (lib/surface). */
const isRead = (r: JobRow) => r.part === 'value' || r.part === 'pick';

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
