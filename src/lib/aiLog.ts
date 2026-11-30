/**
 * The assistant's lines in the >_ log (canvas N4: 「道具を呼ぶと、アプリがここに一行残す」).
 *
 * One line per tool call that reaches this tab — by the relay or by the test build's door, both of
 * which go through `bridgeHandlers` — with the tool's name, the module or job it named, and how it
 * ended: answered, or not started and why (the refusal's stop, S1〜S7, and its sentence). Never the
 * answer itself: a tool's answer can be long, and the log is read on the head unit.
 *
 * Kept for this page only, like the link's own lines, and capped the same way.
 */
import { useSyncExternalStore } from 'react';
import type { AiLogLine } from './logView';

const MAX = 500;
let lines: AiLogLine[] = [];
const listeners = new Set<() => void>();

/**
 * One more line. The same call again straight after (an assistant asking monitoring_status every few
 * seconds) is counted on the line before rather than written again, so the column stays readable.
 */
export function noteAiLine(text: string, t = Date.now()): void {
    const last = lines[lines.length - 1];
    if (last && last.text.replace(/ ×\d+$/, '') === text) {
        const n = Number(/ ×(\d+)$/.exec(last.text)?.[1] ?? 1) + 1;
        lines = [...lines.slice(0, -1), { ...last, text: `${text} ×${n}` }];
    } else {
        lines = [...lines.slice(-(MAX - 1)), { t, kind: 'ai', text }];
    }
    listeners.forEach((l) => l());
}

/** A call the gate did not send: its own line, by its stop (canvas N4). */
export function noteRefusedLine(stop: string, reason: string, kmh: number | null = null, t = Date.now()): void {
    lines = [...lines.slice(-(MAX - 1)), { t, kind: 'refused', stop, kmh, text: `${stop} ${reason.slice(0, 160)} · not sent` }];
    listeners.forEach((l) => l());
}

/** For tests: start empty. */
export function resetAiLog(): void {
    lines = [];
    listeners.forEach((l) => l());
}

export function aiLines(): readonly AiLogLine[] {
    return lines;
}

const subscribe = (cb: () => void) => {
    listeners.add(cb);
    return () => {
        listeners.delete(cb);
    };
};
const EMPTY: AiLogLine[] = [];

export function useAiLog(): readonly AiLogLine[] {
    return useSyncExternalStore(subscribe, aiLines, () => EMPTY);
}

/** Short words from a call's arguments: which module, job or tab it named. Nothing longer, and no answer. */
function named(args: Record<string, unknown> | undefined): string {
    if (!args) return '';
    const words = ['module', 'job', 'show', 'pane', 'procedure']
        .map((k) => args[k])
        .filter((v): v is string => typeof v === 'string' && /^[\w.:-]{1,40}$/.test(v));
    return words.length ? ` (${words.join(', ')})` : '';
}

/** What a call ended with, in one clause. A refusal is `{ started: false, reason, stop }` (engine capabilities). */
function outcome(result: unknown): string {
    if (result && typeof result === 'object') {
        const r = result as { started?: unknown; reason?: unknown; stop?: unknown };
        if (r.started === false && typeof r.reason === 'string') {
            return ` — not started${typeof r.stop === 'string' ? ` [${r.stop}]` : ''}: ${r.reason.slice(0, 160)}`;
        }
    }
    return '';
}

/** Every handler, wrapped so its call leaves one line. */
export function loggedHandlers<H extends Record<string, (args: Record<string, unknown>) => Promise<unknown>>>(handlers: H): H {
    const out: Record<string, (args: Record<string, unknown>) => Promise<unknown>> = {};
    for (const [name, handler] of Object.entries(handlers)) {
        out[name] = async (args) => {
            try {
                const result = await handler(args);
                noteAiLine(`${name}${named(args)}${outcome(result)}`);
                const r = result as { started?: unknown; reason?: unknown; stop?: unknown; measured?: { speedKmh?: number | null } } | null;
                if (r && typeof r === 'object' && r.started === false && typeof r.stop === 'string' && /^S[1-7]$/.test(r.stop) && typeof r.reason === 'string')
                    noteRefusedLine(r.stop, r.reason, r.measured?.speedKmh ?? null);
                return result;
            } catch (e) {
                noteAiLine(`${name}${named(args)} — refused: ${(e instanceof Error ? e.message : String(e)).slice(0, 160)}`);
                throw e;
            }
        };
    }
    return out as H;
}
