/**
 * What the >_ log shows (canvas N4, PR 6): the link's lines and the assistant's, in one column by time,
 * under one of four filters, with the bytes folded away until a line is opened.
 *
 * Pure, so the merge, the filters and the fold are tested without a page. The link's lines are the
 * engine's (`CommsLogLine`); the assistant's are this app's (lib/aiLog), one per tool call. The VIN
 * never reaches either: the link redacts it (session.ts `vinJob`), and a tool call is logged by its
 * name and its outcome, never by its answer.
 */
import type { CommsLogLine } from '@tsunagi/monitoring-engine';

/** One of the assistant's tool calls, as the log keeps it. */
export interface AiLogLine {
    t: number;
    /** `refused`: what the assistant asked for and the gate did not send, by its stop (canvas N4: 「断り S1 …」). */
    kind: 'ai' | 'refused';
    text: string;
    /** A refusal's stop, S1 to S7, and the speed measured when it was S1. */
    stop?: string;
    kmh?: number | null;
}

export type LogLine = CommsLogLine | AiLogLine;
export type LogKind = LogLine['kind'];

/** すべて・AI・エラー・送受. */
export type LogFilter = 'all' | 'ai' | 'error' | 'comms';
export const LOG_FILTERS: readonly LogFilter[] = ['all', 'ai', 'error', 'comms'];

/** Which kinds each filter keeps. A refusal (`warn`: not sent, and why) is counted with the errors. */
const KEPT: Record<LogFilter, ReadonlySet<LogKind> | null> = {
    all: null,
    ai: new Set(['ai', 'refused']),
    error: new Set(['error', 'warn', 'refused']),
    comms: new Set(['tx', 'rx']),
};

/** Both logs as one, oldest first. Lines of the same millisecond keep the link's before the assistant's. */
export function mergeLog(link: readonly CommsLogLine[], ai: readonly AiLogLine[]): LogLine[] {
    const out: LogLine[] = [...link, ...ai];
    return out
        .map((l, i) => [l, i] as const)
        .sort((a, b) => a[0].t - b[0].t || a[1] - b[1])
        .map(([l]) => l);
}

export function filterLog(lines: readonly LogLine[], filter: LogFilter): LogLine[] {
    const kept = KEPT[filter];
    return kept ? lines.filter((l) => kept.has(l.kind)) : [...lines];
}

/** How many lines each filter would show, for the count beside its chip. */
export function filterCounts(lines: readonly LogLine[]): Record<LogFilter, number> {
    return Object.fromEntries(LOG_FILTERS.map((f) => [f, filterLog(lines, f).length])) as Record<LogFilter, number>;
}

/**
 * A run of bytes as the link writes them: three or more two-digit hex tokens, one space apart
 * (`toHex`, `12 04 00 16`). Two tokens are left alone, because "10 ms" and an "ab cd" in a name
 * are words, and no frame is that short.
 */
const HEX_RUN = /(?<![0-9A-Za-z])(?:[0-9a-fA-F]{2} ){2,}[0-9a-fA-F]{2}(?![0-9A-Za-z])/g;

/**
 * A line with its bytes folded: `text` says how many bytes stood where each run was (「‹4 B›」), and
 * `raw` is the line as the link wrote it, shown when the line is opened. `raw` is null when there was
 * nothing to fold.
 */
export function foldHex(text: string, bytes: (n: number) => string): { text: string; raw: string | null } {
    let folded = false;
    const out = text.replace(HEX_RUN, (run) => {
        folded = true;
        return bytes(run.split(' ').length);
    });
    return { text: out, raw: folded ? text : null };
}
