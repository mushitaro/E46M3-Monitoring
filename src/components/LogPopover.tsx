'use client';

import { useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { createPortal } from 'react-dom';
import { Download, Terminal, X } from 'lucide-react';
import { Chip, LABEL } from './ui';
import type { CommsLogLine } from '../hooks/useDs2Link';
import { useLang } from '../lib/i18n';
import { useAiLog } from '../lib/aiLog';
import { LOG_FILTERS, filterCounts, filterLog, foldHex, mergeLog, type LogFilter, type LogKind, type LogLine } from '../lib/logView';
import { logWords } from '../lib/logWords';

/**
 * The comms log as an on-demand popover, not a tab.
 *
 * It was a tab in my rebuild, which was wrong twice: it spent one of four tab
 * slots on a diagnostic, and it made the log something you navigate AWAY from
 * your work to read. The point of a comms log is that it is available while you
 * are doing the thing that is failing.
 *
 * Full-screen invisible backdrop to catch outside clicks, then an absolutely
 * positioned panel — the same idiom the modal uses, expressed as a sibling
 * rather than a wrapper.
 *
 * ## Two instances, one per layout
 *
 * From 900px up the trigger sits in the tab bar and the panel hangs below it.
 * Below 900 there is no tab bar — the views are the M menu's — so the trigger
 * is in the footer's right-hand slot, where the family puts the triggers of an
 * app's panels (tsunagi-m-mobile references/mobile-chrome.md §2), and it is
 * reachable from either window below 900. Hung off the bottom edge, `top-10` would
 * open the panel off the screen, so `openUp` pins it to the viewport above the
 * footer instead (tsunagi-m-mobile §13): `bottom-[60px]` is the 53px footer
 * and a gap, and `100svh - 72px` keeps a 12px gap at the top too. 420 is the
 * panel's height on the desk, kept where it fits: at 683x400 it is 328.
 *
 * Opened up, the panel and its backdrop are portalled together. The footer is a
 * z-30 flex item, which makes it a stacking context, so a panel left inside it
 * would sit under the portalled z-40 backdrop and every tap on it would close
 * it. The backdrop is tinted there, and closes on pointerDOWN: an invisible open
 * state on a phone looks like a frozen app, and the swipe that tries to scroll
 * should dismiss rather than be swallowed (tsunagi-m-mobile §13).
 */
export function LogPopover({
    log,
    pinned = null,
    pinnedAfter = null,
    onExport,
    openUp = false,
    nameOf,
}: {
    /** A module's short name by its id, for the lines' words (smg2 → SMG II). */
    nameOf?: (id: string) => string | null;
    log: CommsLogLine[];
    /**
     * A line held above the log, the first row: a page before this one died without closing (落ちた
     * 記録, lib/crashRecord). It is not a line of this page's comms, so it is not counted with them.
     */
    pinned?: string | null;
    /** Under it, the app's own line that this page opened again and what was kept. */
    pinnedAfter?: string | null;
    onExport: () => void;
    /**
     * Not used: the log has no clear any more (audit U6, canvas N4). Kept in the props for a host
     * (packages/monitoring-ui) that still passes it, so its build does not break on the change.
     */
    onClear?: () => void;
    /** The footer's instance below 900px. */
    openUp?: boolean;
}) {
    const { lang, t } = useLang();
    const [open, setOpen] = useState(false);
    const [filter, setFilter] = useState<LogFilter>('all');
    const bodyRef = useRef<HTMLDivElement>(null);
    const ai = useAiLog();
    // The link's lines and the assistant's, one column by time (lib/logView; canvas N4).
    const all = useMemo(() => mergeLog(log, ai), [log, ai]);
    const shown = useMemo(() => filterLog(all, filter), [all, filter]);
    // Each line in the reader's words, with the module's name (lib/logWords; canvas N4). The bytes are
    // folded first, and open from the line as the link wrote them.
    const words = useMemo(() => {
        // Only while the log is open: closed, nothing reads them, and the link writes a line a frame.
        if (!open) return new Map<LogLine, string>();
        const folded = all.map((l) => ({ ...l, text: foldHex(l.text, t.log_bytes).text }));
        const said = logWords(folded, lang, nameOf ?? (() => null));
        return new Map(all.map((l, i) => [l, said[i]]));
    }, [open, all, lang, nameOf, t]);
    const counts = useMemo(() => filterCounts(all), [all]);

    // Follow the tail while open. A log you have to scroll to see the newest
    // line of is a log you stop reading.
    useEffect(() => {
        if (open && bodyRef.current) bodyRef.current.scrollTop = bodyRef.current.scrollHeight;
    }, [open, shown.length, filter]);

    useEffect(() => {
        if (!open) return;
        const onKey = (e: KeyboardEvent) => {
            if (e.key === 'Escape') setOpen(false);
        };
        window.addEventListener('keydown', onKey);
        return () => window.removeEventListener('keydown', onKey);
    }, [open]);

    const errors = log.filter((l) => l.kind === 'error').length;

    // No clear: the log is the evidence of what was sent and what failed, and the last one before a
    // page died is what #17 is read from (audit U6, canvas N4). It ends with the page, as it always did.
    const panel = (place: string) => (
        <div data-log-panel className={`${place} z-50 flex flex-col rounded-lg border border-slate-700 bg-slate-900 shadow-xl duration-200 animate-in fade-in zoom-in-95`}>
            {/* The head: ">_ ログ", the four filters (each with how many lines it would show), export and close,
                on one row (canvas N4). */}
            <div className="flex h-[44px] shrink-0 items-center gap-3 border-b border-slate-800 px-4">
                <span className={`flex shrink-0 items-center gap-1.5 ${LABEL} text-slate-300`}>
                    <Terminal className="size-3.5" aria-hidden="true" />
                    {t.log_title}
                </span>
                <span className="flex min-w-0 items-center gap-1 overflow-x-auto" role="group" aria-label={t.tab_log}>
                    {LOG_FILTERS.map((f) => (
                        <Chip key={f} active={filter === f} count={counts[f]} onClick={() => setFilter(f)}>
                            {t.log_filter[f]}
                        </Chip>
                    ))}
                </span>
                <span className="ml-auto flex shrink-0 items-center gap-4">
                    <button
                        type="button"
                        onClick={onExport}
                        disabled={log.length === 0}
                        title={t.exportLog}
                        aria-label={t.exportLog}
                        className="text-slate-500 transition-colors hover:text-blue-400 disabled:cursor-not-allowed disabled:opacity-30 disabled:hover:text-slate-500"
                    >
                        <Download className="size-3.5" />
                    </button>
                    <button
                        type="button"
                        onClick={() => setOpen(false)}
                        title={t.log_close}
                        aria-label={t.log_close}
                        className="text-slate-500 transition-colors hover:text-slate-300"
                    >
                        <X className="size-3.5" />
                    </button>
                </span>
            </div>

            <div ref={bodyRef} className="min-h-0 flex-1 overflow-auto px-4 py-3 font-mono text-[11px] leading-relaxed">
                {pinned && (
                    <>
                        <p data-crash-record className="mb-1 flex gap-2 whitespace-pre-wrap text-amber-400">
                            <span className={`w-12 shrink-0 ${LABEL}`}>{t.log_crashed}</span>
                            <span className="min-w-0">{pinned}</span>
                        </p>
                        {/* And this page opened again, the record kept (canvas N5: 「開き直した · 記録は … まで残っている」). */}
                        {pinnedAfter && (
                            <p data-reopened className="mb-1 flex gap-2 whitespace-pre-wrap text-slate-400">
                                <span className={`w-12 shrink-0 ${LABEL}`}>{t.log_kind.info}</span>
                                <span className="min-w-0">{pinnedAfter}</span>
                            </p>
                        )}
                    </>
                )}
                {shown.length === 0 ? (
                    <p className="text-slate-600">{all.length === 0 ? '—' : t.log_noneFiltered}</p>
                ) : (
                    shown.map((l, i) => <Line key={`${l.t}:${i}`} line={l} words={words.get(l)} />)
                )}
            </div>
        </div>
    );

    return (
        <div className="relative">
            <button
                type="button"
                onClick={() => setOpen(!open)}
                title={t.tab_log}
                aria-label={t.tab_log}
                aria-expanded={open}
                className={`relative rounded p-2 text-slate-400 transition-colors hover:text-blue-400 ${
                    open ? 'bg-slate-800 text-blue-400' : 'hover:bg-slate-800'
                }`}
            >
                {openUp ? (
                    <Terminal className="size-4" />
                ) : (
                    // The right column's bar: ">_ AI" (canvas v20, every board) — the log holds the assistant's acts too.
                    <span className="font-mono text-[11px] font-bold tracking-wider">
                        &gt;_ <span className="text-blue-400">AI</span>
                    </span>
                )}
                {/* A count, not a dot: "3 errors" is actionable, a dot is not. A ///M badge: square-ish, not a pill. */}
                {errors > 0 && (
                    <span className="absolute right-0 top-0 min-w-3 rounded-sm bg-red-500 px-1 text-center font-mono text-[10px] leading-3 text-red-100">
                        {errors}
                    </span>
                )}
            </button>

            {open &&
                (openUp ? (
                    <Portal>
                        <div className="fixed inset-0 z-40 bg-slate-950/60" onPointerDown={() => setOpen(false)} />
                        {panel('fixed inset-x-3 bottom-[60px] h-[min(calc(100svh-72px),420px)]')}
                    </Portal>
                ) : (
                    // From the right column's bar, hung at the right under the bars and over both columns (canvas
                    // N4). Portalled with its catcher: the column scrolls, and an absolute panel in it would be cut.
                    <Portal>
                        <div className="fixed inset-0 z-40" onClick={() => setOpen(false)} />
                        {panel('fixed right-5 top-[92px] h-[420px] w-[min(620px,90vw)]')}
                    </Portal>
                ))}
        </div>
    );
}

/**
 * One line: its time, what kind it is in the reader's words, and what it says with the bytes folded
 * (lib/logView `foldHex`). A line that carried bytes opens to show them as the link wrote them.
 */
function Line({ line, words }: { line: LogLine; words?: string }) {
    const { t } = useLang();
    const folded = foldHex(line.text, t.log_bytes);
    const raw = folded.raw;
    const text = words ?? folded.text;
    const head = (
        <>
            <span className="shrink-0 text-slate-600">{new Date(line.t).toLocaleTimeString(undefined, { hour12: false })}</span>
            <span className={`w-12 shrink-0 ${LABEL} ${TAG[line.kind]}`}>{t.log_kind[line.kind]}</span>
            <span className={`min-w-0 whitespace-pre-wrap break-words ${LINE[line.kind]}`}>{text}</span>
        </>
    );
    if (!raw) {
        return (
            <div data-log-kind={line.kind} className="flex gap-2">
                {head}
            </div>
        );
    }
    return (
        <details data-log-kind={line.kind} className="group">
            <summary className="flex cursor-pointer list-none gap-2 hover:bg-slate-800/40" title={t.log_openBytes}>
                {head}
            </summary>
            <div className="whitespace-pre-wrap break-all pl-[7.5rem] text-slate-500">{raw}</div>
        </details>
    );
}

/**
 * Portalled to the body: the click-outside catcher always, and the panel too
 * when it opens up.
 *
 * The catcher cannot be a plain child. On the desk this popover's trigger lives
 * in the 44px bar, and the bar carries `backdrop-blur-sm` — a backdrop-filter
 * makes an element a containing block for its `position: fixed` descendants, so
 * `fixed inset-0` resolved against the bar instead of the viewport. Measured:
 * the "full-screen" backdrop was 926x43. Click-outside-to-dismiss only ever
 * worked if you clicked inside the tab bar; everywhere else the click fell
 * through to whatever was under it — including the hub, so trying to close the
 * log could drop the link.
 *
 * The desk's panel stays in place: it is `absolute` against its own `relative`
 * wrapper, which is the behaviour we want, and the bar's z-30 already carries it
 * over the right column's z-20. The footer's panel cannot (see LogPopover).
 */
function Portal({ children }: { children: React.ReactNode }) {
    const mounted = useSyncExternalStore(
        () => () => {},
        () => true,
        () => false,
    );
    if (!mounted) return null;
    return createPortal(children, document.body);
}

/** The words of a line, by kind: the tricolour's meanings only (red fails, violet cautions, blue sends). */
const LINE: Record<LogKind, string> = {
    error: 'text-red-400',
    warn: 'text-amber-400',
    tx: 'text-blue-400',
    rx: 'text-slate-300',
    info: 'text-slate-500',
    ai: 'text-indigo-300',
    refused: 'text-red-400',
};

/** Its kind's tag, a step quieter than its words. */
const TAG: Record<LogKind, string> = {
    error: 'text-red-400',
    warn: 'text-amber-500',
    tx: 'text-blue-500',
    rx: 'text-slate-400',
    info: 'text-slate-600',
    ai: 'text-indigo-400',
    refused: 'text-red-400',
};
