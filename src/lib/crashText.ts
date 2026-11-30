import type { Catalog } from './i18n';
import type { CrashRecord } from './crashRecord';

/**
 * A value the page did not know, in both languages: written as such, never guessed. Not a catalog
 * string, because it is the same mark in Japanese and English (i18n.test keeps those out of the catalogs).
 */
export const UNKNOWN_VALUE = '[値]';

/** Kinds where a job is what runs: its name is said, or [値] where the page did not know it. */
const HAS_JOB = new Set(['actuator', 'procedure', 'read']);

/**
 * A crash record in the reader's words (lib/crashRecord), for the notice line, the first row of `>_`
 * and MEMORY's 落ちた記録. What the page did not know is said as [値], never guessed.
 */
export function crashText(r: CrashRecord, t: Catalog) {
    const unknown = UNKNOWN_VALUE;
    const when = r.undated
        ? unknown
        : new Date(r.at).toLocaleString([], { month: 'numeric', day: 'numeric', hour: '2-digit', minute: '2-digit', second: '2-digit' });
    const job = HAS_JOB.has(r.activity.kind) ? ` ${r.activity.job ?? unknown}` : '';
    const where = [r.screen?.toUpperCase() ?? unknown, r.module?.toUpperCase() ?? unknown].join('・');
    const doing = `${t.crash_activity(r.activity.kind)}${job}`;
    const what = `${doing}・${where}${r.practice ? `・${t.practice}` : ''}`;
    const dur = (ms: number | null) => (ms === null ? unknown : t.crash_duration(Math.round(ms / 1000)));
    return {
        when,
        /** What was running, short: the one-line notice. */
        doing,
        /** That, with the screen and the module: `>_` and MEMORY. */
        what,
        /** The screen it was on, as the tab says it (canvas N5: 「DIAGNOSIS」). */
        screen: r.screen?.toUpperCase() ?? unknown,
        detail: t.crash_detail(dur(r.runningMs), dur(r.pageAgeMs), dur(r.beatGapMs), dur(r.downMs)),
        weight: t.crash_weight(
            r.weight.longestTaskMs === null ? unknown : `${r.weight.longestTaskMs} ms`,
            r.weight.heapMB === null ? unknown : `${r.weight.heapMB} MB`,
        ),
    };
}
