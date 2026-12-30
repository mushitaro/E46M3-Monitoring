/**
 * What this tab answers when its owner's assistant asks: one handler per tool in tools.ts.
 *
 * The page supplies a facade (hooks/useMonitoringFacade) and this file holds the rules that do not
 * depend on React, so vitest can hold them: which record a call means, who an entry is written as,
 * what a moment and a run look like to the assistant. Every answer is built from what the tab
 * already holds; the only one that adds a frame to the K-line is `monitoring_faults` with
 * `refresh`, and that goes through the gate like the screen's READ.
 *
 * Who an entry is written as follows the CO-WORK rules (the engine's notebook/rules.ts): the assistant relays
 * the owner's words as the driver's — a mandate, a note, an answer, withdrawing a mandate — and
 * writes its own work as `chat` — a plan, a fact, a reading, a question, a step mark.
 *
 * Never write or flash, deploy a safety device, or allow a new device: there is no tool for those.
 * Tests, procedures, adjustments, clears and the like go through `monitoring_actuate` and
 * `monitoring_procedure` where the owner's table opens them to the assistant (policy.ts, 2026-11-16),
 * parked, after the read-back, through the same gate and measurements as the screen. A scan is each
 * module's own fault read, a module switch is the screen's DISCONNECT and CONNECT, and a PROBE run
 * sends reads through runGate. What the assistant can do is `monitoring_capabilities` (capabilities.ts),
 * built from the code — say that, not this comment.
 */
import { loggedHandlers } from '../aiLog';
import { boardLine, place, setShow, type Board, type pictureLine } from '@tsunagi/monitoring-engine';
import { compareRuns, trend } from '@tsunagi/monitoring-engine';
import { faultEntries, type ProbeExchange, type ProbeFault, type ProbeSample } from '@tsunagi/monitoring-engine';
import { describeFault } from '../faultWords';
import { runStats } from '@tsunagi/monitoring-engine';
import type { ProbeLive, StoredRun } from '../probe/runStore';
import { formOf, lineage, nextSession, type NextRefusal } from '@tsunagi/monitoring-engine';
import { TAB_ORDER, type Mode, type Tab } from '../tabs';
import {
    INVESTIGATION_MODES,
    currentPlan,
    liveMandate,
    nextPlanVersion,
    notebookLine,
    openAsks,
    statusOf,
    type InvestigationMode,
    type NotebookAuthor,
    type NotebookBody,
    type NotebookEntry,
} from '@tsunagi/monitoring-engine';
import type { MonitoringToolName } from './tools';
import { capabilitiesNow } from './capabilities';


/**
 * A fault step's faults as every other fault read gives them to the assistant (`describeFault`): what,
 * present or stored, at what odometer reading, under what conditions, how many times. One the module's
 * own job did not read (the MSS54's layout, the MK60 estimate) keeps the code, text and kinds it has.
 */
const stepFaults = (faults: readonly ProbeFault[]) =>
    faults.map((x) => (x.values && typeof x.code !== 'string' ? describeFault(faultEntries({ via: 'sgbd-job', faults: [{ code: x.code, text: x.text, kinds: x.kinds ?? [], values: x.values }] }, null)[0]) : x));

/**
 * The last exchanges of a run, as sent and as answered, with the values read from them where the
 * module's SGBD code ships (lib/sgbd/results). What went on the wire is what the assistant reasons
 * from; a count of outcomes alone could not say which frame a module refused.
 */
/**
 * The last `n` exchanges of a run, and the last of every step that is not among them: a step whose read
 * sends many frames (SMG II's own FS_LESEN sends 16) must not push the other steps' answers out of view.
 * In the order they happened.
 */
function recentExchanges(xs: readonly ProbeExchange[], n = 12) {
    const keep = new Set<number>();
    for (let i = Math.max(0, xs.length - n); i < xs.length; i++) keep.add(i);
    const lastOfStep = new Map<number, number>();
    xs.forEach((x, i) => lastOfStep.set(x.step, i));
    for (const i of lastOfStep.values()) keep.add(i);
    return [...keep].sort((a, b) => a - b).map((i) => xs[i]).map((x) => ({
        t: Math.round(x.t * 10) / 10,
        step: x.step,
        module: x.module,
        what: x.what,
        outcome: x.outcome,
        request: x.request,
        response: x.response,
        ...(x.reason ? { reason: x.reason } : {}),
        ...(x.values ? { values: x.values.slice(0, 60) } : {}),
        // An empty list is the module saying it holds none; absent, nothing could read the answer.
        ...(x.faults ? { faults: stepFaults(x.faults) } : {}),
    }));
}

export type Handler = (args: Record<string, unknown>) => Promise<unknown>;

/** A fault read as it came back: decoded entries for the MSS54, the frames and bytes for the rest. */
export interface FreshFaults {
    faults: unknown[] | null;
    raw: Array<{ request: string; response: string; source: string }> | null;
}

export interface TabFacade {
    now(): number;
    newId(): string;
    /** The tab now, without the CO-WORK line (added here). */
    status(): Record<string, unknown>;
    /**
     * The job rows a tab shows (lib/rows), as the screen draws them: the tab on the screen under the
     * screen's filter, or the tab and filter asked. `unchanged` when nothing differs from the rows this
     * call returned last (the weight check: what has not changed is not sent again), unless `full`.
     */
    rows?(ask: { tab?: string; filter?: string; offset?: number; full?: boolean }): Record<string, unknown> | null;
    /** Put a filter on the screen's job rows (MAIN's head); '' clears it. */
    filter?(text: string): void;
    /** The module in session, or — with no module named and a scan kept — every module. `fresh` is
     *  what a refresh just read, which the screen's state may not hold yet. */
    faults(module: string | undefined, fresh?: FreshFaults): unknown;
    /** Read the module in session again, through the gate: why it was not sent (a sentence), or what it read. */
    refreshFaults(): Promise<string | { fresh: FreshFaults | null }>;
    catalog(q: { module: string; query?: string; kind?: string; limit: number }): Promise<unknown>;
    entries(): Promise<NotebookEntry[]>;
    /** Throws the CO-WORK rule's sentence when an entry is refused. */
    add(entries: NotebookEntry[]): Promise<void>;
    /** The PROBE run in progress, or null. */
    live(): ProbeLive | null;
    lastRun(): StoredRun | null;
    ledger(module: string | undefined): unknown;
    sessions(limit: number): Promise<unknown>;
    display(tab: Tab): void;
    /** LIST or VISU, the window that shares the screen with HUB below 900. */
    pane(pane: 'list' | 'visu'): void;
    /** Read one job of the module on the screen through the gate: its values as its own SGBD reads them, no bytes. */
    read(q: { module: string; job: string; values?: string[] }): Promise<unknown>;
    stage(module: string, job: string): Promise<unknown>;
    /**
     * Start a job the owner's table opens to the assistant (policy `who: 'ai'`), after the owner's OK:
     * the same gate, permit, measurement and arming as ACTUATOR's RUN. Says why not otherwise.
     */
    actuate(q: { module: string; job: string; phase: 'start' | 'pulse'; ownerSaid: string; values?: string[]; query?: string }): Promise<unknown>;
    procedure(q: { procedure: string; gear?: string; ownerSaid: string }): Promise<unknown>;
    /** The owner's words on which module answers at an address several share (0x56 and others): recorded, nothing sent. */
    variant(q: { module: string; ownerSaid: string }): unknown;
    /** Stop every output that is on. Not gated: anyone, any time. */
    stopOutputs(): Promise<unknown>;
    /** Null when it started; otherwise why not. */
    startLog(): string | null;
    /** DATALOG: what is selected and recording now, and the run summed up (lib/datalogQuery). */
    datalog(opts: { channels?: string[]; seconds?: number; max?: number }): unknown;
    /**
     * A moment of the DATALOG recording (`secondsAgo` before now, `windowS` wide), with the screen's
     * cursor put there; null when there is no recording, or a PROBE run that ended after `after`
     * (`appNow()`) is the newer record.
     */
    datalogMoment(q: { secondsAgo: number; windowS: number; channels?: string[]; after: number | null }): unknown | null;
    /** DATALOG's channels: find them by words, or choose them (while recording too: a new segment; refused during a PROBE run). */
    logChannels(q: { query?: string; channels?: string[] }): unknown;
    /** What was stopped, or null when nothing was running. */
    stopLog(): 'recording' | 'probe' | null;
    /** The episode in progress, or the not-kept one starting at `episode`. */
    save(episode?: number): Promise<unknown>;
    sync(): Promise<unknown>;
    /** Leave for TUNER ACW, or say why not (running, unsaved). */
    openTuner(discardUnsaved: boolean): unknown;
    /** Connect again through an already-allowed cable, or say why not. */
    connect(): Promise<unknown>;
    /** Let the cable go, or say why not (a recording to stop first). */
    disconnect(stopRecording: boolean): Promise<unknown>;
    /** Start reading every module's fault memory; the answer says it began, or why not. */
    scan(): Promise<unknown>;
    /** Put another module on the screen, opening the link again for it if it was open. */
    switchModule(id: string): Promise<unknown>;
    /** Start a PROBE run of a record's plan (the newest runnable one when none is named). */
    probe(record: string | undefined): Promise<unknown>;
    /** The PROBE runs kept for a record, oldest first. */
    runs(record: string): Promise<StoredRun[]>;
    /** MANUAL or PROBE: the mode the screen is in. */
    mode(): Mode;
    /** The PROBE session opened on the screen (STARTUP, the board), or null when none was opened. */
    session(): string | null;
    /** Open a session on STARTUP and the board. */
    openSession(record: string): void;
    /**
     * A session saved on MEMORY (monitoring_sessions' `saved`), opened on MEMORY's viewer; null when no
     * saved session has that id (it may be a PROBE record).
     */
    openSaved(id: string): Promise<{ opened: string; label: string; screen: 'memory' } | null>;
    /** NEW SESSION: an empty session opened on the screen; its id. */
    newSession(): string;
    /** A session's PROBE board, and keeping it (the engine's probe/board). */
    board(record: string): Promise<Board>;
    putBoard(board: Board): Promise<void>;
    /**
     * What PROBE's MULTI draws for the session on the screen, with its numbers — the board's own graph
     * and value cards while a run goes with nothing placed included (#16) — or null with no session.
     */
    picture?(): (ReturnType<typeof pictureLine> & { record: string }) | null;
    /** Bring the delegated records level with the account now (a sync round), so a write sees what the desk wrote. Best effort. */
    pullShared?(): Promise<void>;
    /** Plans this page wrote that did not stand: the account held a newer version first (lib/sync/investigations). */
    plansNotKept?(record: string): Array<{ v: number; by: NotebookAuthor; purpose: string; at: number; reason: string }>;
}

const DAY_MS = 86_400_000;
const TABS: readonly Tab[] = TAB_ORDER;

/** Why NEXT did not carry a session on, as the assistant relays it. */
const NEXT_WHY: Record<NextRefusal, string> = {
    'no-mandate': 'This session has no mandate: there is nothing of the owner’s to carry on. monitoring_investigate starts it.',
    'no-plan': 'This session has no form yet (no plan): write one with monitoring_plan, take data, then carry it on.',
    'no-data': 'This session has taken no data yet (no PROBE run): NEXT carries on a form that has been measured with. Run it first (monitoring_probe).',
};
/** Samples a moment returns at most; thinned evenly beyond this. */
const MOMENT_SAMPLES = 120;
/** How long monitoring_stop_log's answer waits for the render that puts the recording's last part in the journal. */
const STOP_SETTLE_MS = 300;

const text = (v: unknown, name: string): string => {
    if (typeof v !== 'string' || !v.trim()) throw new Error(`${name} is required`);
    return v.trim();
};
const optText = (v: unknown): string | undefined => (typeof v === 'string' && v.trim() ? v.trim() : undefined);
const clamp = (v: unknown, lo: number, hi: number, dflt: number) =>
    typeof v === 'number' && Number.isFinite(v) ? Math.min(hi, Math.max(lo, v)) : dflt;

function bySession(entries: readonly NotebookEntry[]): Map<string, NotebookEntry[]> {
    const out = new Map<string, NotebookEntry[]>();
    for (const e of entries) out.set(e.sessionId, [...(out.get(e.sessionId) ?? []), e]);
    return out;
}

/**
 * The record a call means: the one named, or — when none is — the one whose current plan was
 * written last, else the one written to last.
 */
export function pickRecord(entries: readonly NotebookEntry[], named: unknown): { id: string; entries: NotebookEntry[] } {
    const records = bySession(entries);
    if (typeof named === 'string' && named) {
        const r = records.get(named);
        if (!r) throw new Error(`There is no record ${named} on this device. monitoring_cowork lists them.`);
        return { id: named, entries: r };
    }
    let best: { id: string; entries: NotebookEntry[]; at: number; planned: boolean } | null = null;
    for (const [id, r] of records) {
        const plan = currentPlan(r).plan;
        const at = plan ? plan.at : r[r.length - 1].at;
        const planned = plan !== null;
        if (!best || (planned && !best.planned) || (planned === best.planned && at > best.at)) best = { id, entries: r, at, planned };
    }
    if (!best) throw new Error('There is no investigation on this device yet. monitoring_investigate starts one with the owner’s words.');
    return { id: best.id, entries: best.entries };
}

function summary(id: string, r: readonly NotebookEntry[], now: number) {
    const mandates = r.filter((e) => e.body.kind === 'mandate');
    const m = mandates[mandates.length - 1];
    const { plan } = currentPlan(r);
    return {
        record: id,
        mandate: m && m.body.kind === 'mandate'
            ? {
                  id: m.id,
                  words: m.body.words,
                  mode: m.body.mode ?? null,
                  focus: m.body.focus ?? [],
                  modules: m.body.modules,
                  until: new Date(m.body.until).toISOString(),
                  standing: liveMandate(r, m.id, now) !== null,
              }
            : null,
        plan: plan ? { id: plan.id, v: plan.body.v, by: plan.by, purpose: plan.body.purpose } : null,
        // What the next plan writes on: the plans of a record are one line of versions (#15).
        nextPlan: { on: plan?.body.v ?? 0, v: nextPlanVersion(r) },
        openQuestions: openAsks(r).length,
        entries: r.length,
        line: notebookLine(r),
    };
}

/** Evenly thinned to at most `max`, first and last kept. */
/** Channel names the assistant passed, or null for none: up to 12, as a run records them. */
function channelList(v: unknown): string[] | null {
    if (v === undefined) return null;
    if (!Array.isArray(v) || v.length === 0 || v.length > 12 || !v.every((c) => typeof c === 'string' && /^[A-Za-z0-9_:.*]{1,140}$/.test(c))) {
        throw new Error('channels names 1-12 channels as a run records them (3:ub, 35:evan1_ist).');
    }
    return [...new Set(v as string[])];
}

function thin<T>(xs: readonly T[], max: number): T[] {
    if (xs.length <= max) return [...xs];
    const out: T[] = [];
    for (let i = 0; i < max; i++) out.push(xs[Math.round((i * (xs.length - 1)) / (max - 1))]);
    return out;
}

/**
 * The handlers, each leaving one line in the >_ log as it is called (lib/aiLog; canvas N4): which tool,
 * what it named, and whether it was not started and why. The relay and the test build's door both come
 * through here, so the log says the same for either.
 */
export function bridgeHandlers(f: TabFacade): Record<MonitoringToolName, Handler> {
    return loggedHandlers(handlersOf(f));
}

function handlersOf(f: TabFacade): Record<MonitoringToolName, Handler> {
    const write = async (record: string, by: NotebookAuthor, body: NotebookBody) => {
        const entry: NotebookEntry = { id: f.newId(), sessionId: record, at: f.now(), by, body };
        await f.add([entry]);
        return entry;
    };
    /**
     * The record a call means when it names none: the session opened on the screen, else the one
     * with the newest plan. A session NEW SESSION opened has nothing in it until the owner's words
     * start it, so a call that needs a record refuses it rather than writing beside the screen.
     */
    const resolve = async (named: unknown, fresh: 'accept' | 'refuse' = 'refuse'): Promise<{ id: string; entries: NotebookEntry[] }> => {
        const entries = await f.entries();
        if (typeof named === 'string' && named) return pickRecord(entries, named);
        const open = f.session();
        if (open) {
            const r = entries.filter((e) => e.sessionId === open);
            if (r.length > 0 || fresh === 'accept') return { id: open, entries: r };
            throw new Error(`The session on the screen (${open}) is new and empty: monitoring_investigate starts it with the owner’s words.`);
        }
        return pickRecord(entries, undefined);
    };
    /** The clock of the run in progress, when it is this record's. */
    const clock = (record: string) => {
        const live = f.live();
        return live && live.sessionId === record ? { run: live.n, t: Math.round((f.now() - live.startedAt) / 100) / 10 } : null;
    };

    return {
        monitoring_status: async (args = {}) => {
            let cowork: string | null = null;
            let session: string | null = null;
            try {
                const r = await resolve(undefined, 'accept');
                session = r.id;
                cowork = notebookLine(r.entries);
            } catch {
                /* no record yet */
            }
            const board = session ? boardLine(await f.board(session).catch(() => ({ record: session!, parts: [], seq: 0 }))) : [];
            const ask = {
                tab: optText(args.tab),
                filter: typeof args.filter === 'string' ? args.filter : undefined,
                offset: typeof args.offset === 'number' ? Math.max(0, Math.round(args.offset)) : undefined,
                full: args.full === true,
            };
            // What the board's picture shows, as drawn: the screen's own choice, numbers and all (#16).
            const shown = f.picture?.() ?? null;
            return { ...f.status(), mode: f.mode(), cowork, session, board, ...(shown ? { shown } : {}), rows: f.rows ? f.rows(ask) : null };
        },

        monitoring_faults: async (args) => {
            const moduleId = optText(args.module);
            if (args.refresh === true) {
                const r = await f.refreshFaults();
                if (typeof r === 'string') return { refreshed: false, reason: r, faults: await f.faults(moduleId) };
                // What was just read, not what the screen held when this call began: its state
                // reaches the next render, after this answer has gone.
                return { refreshed: true, faults: await f.faults(moduleId, r.fresh ?? undefined) };
            }
            return { refreshed: args.refresh === true, faults: await f.faults(moduleId) };
        },

        monitoring_catalog: async (args) =>
            f.catalog({
                module: text(args.module, 'module'),
                query: optText(args.query),
                kind: optText(args.kind),
                limit: Math.round(clamp(args.limit, 1, 40, 12)),
            }),

        monitoring_cowork: async (args) => {
            const entries = await f.entries();
            const now = f.now();
            if (typeof args.record !== 'string' || !args.record) {
                return { records: [...bySession(entries)].map(([id, r]) => summary(id, r, now)) };
            }
            const r = pickRecord(entries, args.record);
            return {
                ...summary(r.id, r.entries, now),
                // A plan written here that the account refused as written on an older version (#15).
                ...(() => {
                    const gone = f.plansNotKept?.(r.id) ?? [];
                    return gone.length ? { notKept: gone.map((x) => ({ v: x.v, by: x.by, purpose: x.purpose, at: new Date(x.at).toISOString(), reason: x.reason })) } : {};
                })(),
                list: r.entries.map((e) => ({ id: e.id, at: new Date(e.at).toISOString(), by: e.by, status: statusOf(r.entries, e.id), ...e.body })),
            };
        },

        monitoring_moment: async (args) => {
            const secondsAgo = clamp(args.seconds_ago, 0, 3600, 8);
            const windowS = clamp(args.window_s, 2, 180, 20);
            const live = f.live();
            // A recording on DATALOG answers too: the newer of it and the last PROBE run, unless PROBE is running.
            if (!live) {
                const fromLog = f.datalogMoment({ secondsAgo, windowS, channels: channelList(args.channels) ?? undefined, after: f.lastRun()?.endedAt ?? null });
                if (fromLog) return fromLog;
            }
            const run = live ?? f.lastRun();
            if (!run) return { recorded: false, reason: 'Nothing has been recorded on this tab yet: neither a DATALOG recording nor a PROBE run.' };
            const n = run.n;
            const record = run.sessionId;
            const centre = (f.now() - secondsAgo * 1000 - run.startedAt) / 1000;
            const from = centre - windowS / 2;
            const to = centre + windowS / 2;
            const inWindow = run.samples.filter((s) => s.t >= from && s.t <= to);
            const captures = live ? [] : (run as StoredRun).captures.filter((c) => c.to >= from && c.from <= to);
            const notes = (await f.entries()).filter(
                (e) => e.sessionId === record && e.body.kind === 'note' && e.body.run === n && e.body.t !== null && e.body.t >= from && e.body.t <= to,
            );
            if (inWindow.length === 0) {
                return {
                    recorded: false,
                    run: n,
                    reason: centre < 0 ? 'That moment is before the run began.' : 'No samples in that window: the link may have been down, or PROBE stopped.',
                };
            }
            const only = channelList(args.channels);
            const picked = thin(inWindow, MOMENT_SAMPLES);
            return {
                recorded: true,
                run: n,
                running: live !== null,
                window: { from: Math.max(0, Math.round(from)), to: Math.round(to), centre: Math.round(centre) },
                samples: only ? picked.map((s) => ({ ...s, values: Object.fromEntries(only.filter((c) => c in s.values).map((c) => [c, s.values[c]])) })) : picked,
                captures,
                driverWords: notes.map((e) => ({ t: e.body.kind === 'note' ? e.body.t : null, text: e.body.kind === 'note' ? e.body.text : '' })),
            };
        },

        monitoring_run_overview: async (args) => {
            const live = f.live();
            const asked = channelList(args.channels);
            const span = { from: typeof args.from_s === 'number' ? args.from_s : undefined, to: typeof args.to_s === 'number' ? args.to_s : undefined };
            const spread = (samples: readonly ProbeSample[]) => (asked ? { stats: runStats(samples, asked, span), ...(span.from !== undefined || span.to !== undefined ? { span } : {}) } : {});
            if (live) {
                const seconds = (f.now() - live.startedAt) / 1000;
                return {
                    running: true,
                    record: live.sessionId,
                    run: live.n,
                    planV: live.planV,
                    seconds: Math.round(seconds),
                    samples: live.samples.length,
                    rateHz: seconds > 0 ? Math.round((live.samples.length / seconds) * 10) / 10 : null,
                    ...spread(live.samples),
                    // Each step's state, and for one that is due but held, why (`waiting`): a run whose
                    // reads all wait for a stationary car used to look the same as a stuck one.
                    ...(live.run ? { steps: live.run.steps, recent: recentExchanges(live.run.exchanges), ...(live.run.timing ? { timing: live.run.timing } : {}) } : {}),
                };
            }
            const r = f.lastRun();
            if (!r) return { running: false, reason: 'No PROBE run on this tab yet.' };
            const seconds = (r.endedAt - r.startedAt) / 1000;
            const outcomes: Record<string, number> = {};
            for (const x of r.exchanges) outcomes[x.outcome] = (outcomes[x.outcome] ?? 0) + 1;
            return {
                running: false,
                record: r.sessionId,
                run: r.n,
                planV: r.planV,
                end: r.end,
                seconds: Math.round(seconds),
                samples: r.samples.length,
                rateHz: seconds > 0 ? Math.round((r.samples.length / seconds) * 10) / 10 : null,
                steps: r.steps,
                exchanges: outcomes,
                recent: recentExchanges(r.exchanges),
                captures: r.captures.length,
                judges: r.judges,
                ...(r.timing ? { timing: r.timing } : {}),
                ...spread(r.samples),
            };
        },

        monitoring_capabilities: async () => capabilitiesNow(),

        monitoring_ledger: async (args) => f.ledger(optText(args.module)),

        monitoring_sessions: async (args) => f.sessions(Math.round(clamp(args.limit, 1, 50, 10))),

        monitoring_investigate: async (args) => {
            const words = text(args.words, 'words');
            const modules = Array.isArray(args.modules) ? args.modules.filter((m): m is string => typeof m === 'string') : [];
            const days = clamp(args.days, 1, 30, 7);
            const mode = INVESTIGATION_MODES.includes(args.mode as InvestigationMode) ? (args.mode as InvestigationMode) : undefined;
            const focus = Array.isArray(args.focus) ? args.focus.filter((x): x is string => typeof x === 'string') : [];
            // Named: the same record carries on — a periodic observation, or a mandate run out —
            // so its plans and runs stay one history. Otherwise a new one.
            const named = optText(args.record);
            // A session NEW SESSION opened on the screen is started by these words; otherwise a new one.
            const open = f.session();
            const fresh = open && !(await f.entries()).some((e) => e.sessionId === open) ? open : null;
            const record = named ? pickRecord(await f.entries(), named).id : (fresh ?? f.newId());
            const at = f.now();
            // The owner's words handing it over: written as theirs, which is what lets it stand.
            const mandate: NotebookEntry = {
                id: f.newId(),
                sessionId: record,
                at,
                by: 'driver',
                body: { kind: 'mandate', words, modules, until: at + days * DAY_MS, ...(mode ? { mode } : {}), ...(focus.length ? { focus } : {}) },
            };
            await f.add([mandate]);
            f.openSession(record);
            return { record, mandate: mandate.id, mode: mode ?? null, focus, modules, until: new Date(at + days * DAY_MS).toISOString(), continued: !!named };
        },

        monitoring_plan: async (args) => {
            // What the account holds first: a plan the desk wrote a moment ago is the one this rewrites.
            await f.pullShared?.();
            const r = await resolve(args.record);
            // A record's plans are one line of versions (#15): a plan says which version it was written
            // on (`on`), and one written on an older version is refused with what the plan is now.
            const { plan: head } = currentPlan(r.entries);
            const on = args.on;
            if (on !== undefined && !(typeof on === 'number' && Number.isInteger(on) && on >= 0)) throw new Error('on is the plan version you read and write on: 0 when the record has no plan yet');
            if (head && on === undefined && !optText(args.re)) {
                throw new Error(`This record's plan is v${head.body.v} (by ${head.by}). Read it (monitoring_cowork with the record), then write on it with on: ${head.body.v}.`);
            }
            const onPlan = on === undefined ? head : (r.entries.find((e) => e.body.kind === 'plan' && e.body.v === on) ?? null);
            if (typeof on === 'number' && on > 0 && !onPlan) throw new Error(`There is no plan v${on} in this record; ${head ? `the plan is v${head.body.v}` : 'it has no plan yet (on: 0)'}.`);
            const body: NotebookBody = {
                kind: 'plan',
                v: nextPlanVersion(r.entries),
                re: optText(args.re) ?? onPlan?.id,
                mandate: optText(args.mandate),
                purpose: text(args.purpose, 'purpose'),
                hypotheses: Array.isArray(args.hypotheses) ? (args.hypotheses as never) : undefined,
                criteria: optText(args.criteria),
                judge: Array.isArray(args.judge) ? (args.judge as never) : undefined,
                steps: (Array.isArray(args.steps) ? args.steps : []) as never,
            };
            const e = await write(r.id, 'chat', body);
            const runs = (await f.runs(r.id)).length;
            return {
                record: r.id,
                id: e.id,
                v: body.v,
                taken: 'when PROBE is next started on the screen',
                // The form a run took data under never changes: this version counts from the next run.
                ...(runs > 0 ? { form: `v${body.v} is a new version: runs 1-${runs} keep the form they ran; its items count from run ${runs + 1}.` } : {}),
            };
        },

        monitoring_finding: async (args) => {
            const r = await resolve(args.record);
            const kind = text(args.kind, 'kind');
            let by: NotebookAuthor = 'chat';
            let body: NotebookBody;
            switch (kind) {
                case 'fact':
                    body = { kind: 'fact', text: text(args.text, 'text'), evidence: args.evidence as never };
                    break;
                case 'read':
                    body = { kind: 'read', text: text(args.text, 'text'), sure: args.sure as never, evidence: (args.evidence ?? undefined) as never, re: optText(args.re) };
                    break;
                case 'ask':
                    body = { kind: 'ask', to: args.to as never, text: text(args.text, 'text') };
                    break;
                case 'answer':
                    // The answer is the person's words, relayed.
                    by = 'driver';
                    body = { kind: 'answer', re: text(args.re, 're'), text: text(args.text, 'text') };
                    break;
                case 'status': {
                    const re = text(args.re, 're');
                    // Withdrawing a mandate is the owner's decision, as giving it was.
                    if (r.entries.find((e) => e.id === re)?.body.kind === 'mandate') by = 'driver';
                    body = { kind: 'status', re, to: args.status as never };
                    break;
                }
                default:
                    throw new Error('kind must be fact, read, ask, answer or status');
            }
            const e = await write(r.id, by, body);
            return { record: r.id, id: e.id, kind };
        },

        monitoring_note: async (args) => {
            const r = await resolve(args.record, 'accept');
            const c = clock(r.id);
            const e = await write(r.id, 'driver', { kind: 'note', run: c?.run ?? null, t: c?.t ?? null, text: text(args.text, 'text'), via: 'voice' });
            return { record: r.id, id: e.id, run: c?.run ?? null, t: c?.t ?? null };
        },

        monitoring_mark: async (args) => {
            const r = await resolve(args.record);
            const c = clock(r.id);
            if (!c) throw new Error('No PROBE run of this record is in progress; a step is marked on a run’s clock.');
            const n = typeof args.n === 'number' ? args.n : NaN;
            const e = await write(r.id, 'chat', { kind: 'step', run: c.run, t: c.t, n });
            return { record: r.id, id: e.id, run: c.run, t: c.t, n };
        },

        monitoring_display: async (args) => {
            const pane = args.pane;
            if (pane !== undefined && pane !== 'list' && pane !== 'visu') throw new Error('pane must be list or visu');
            if (args.show === undefined && pane === undefined && typeof args.filter !== 'string') throw new Error(`say show (${TABS.join(', ')}), pane (list, visu), filter, or more than one`);
            const out: { shown?: Tab; pane?: 'list' | 'visu'; filter?: string } = {};
            if (typeof args.filter === 'string' && f.filter) {
                f.filter(args.filter.slice(0, 80));
                out.filter = args.filter.slice(0, 80);
            }
            if (args.show !== undefined) {
                const tab = args.show as Tab;
                if (!TABS.includes(tab)) throw new Error(`show must be one of ${TABS.join(', ')}`);
                f.display(tab);
                out.shown = tab;
            }
            if (pane !== undefined) {
                f.pane(pane);
                out.pane = pane;
            }
            return out;
        },

        monitoring_read: async (args) =>
            f.read({
                module: text(args.module, 'module'),
                job: text(args.job, 'job'),
                values: Array.isArray(args.values) ? args.values.map((v) => String(v)) : undefined,
            }),

        monitoring_stage: async (args) => f.stage(text(args.module, 'module'), text(args.job, 'job')),

        monitoring_actuate: async (args) =>
            f.actuate({
                module: text(args.module, 'module'),
                job: text(args.job, 'job'),
                phase: args.phase === 'start' ? 'start' : 'pulse',
                ownerSaid: typeof args.owner_said === 'string' ? args.owner_said : '',
                values: Array.isArray(args.values) ? args.values.map((v) => String(v)) : undefined,
                query: typeof args.query === 'string' && args.query.trim() ? args.query : undefined,
            }),

        monitoring_procedure: async (args) =>
            f.procedure({
                procedure: text(args.procedure, 'procedure'),
                gear: typeof args.gear === 'string' ? args.gear : undefined,
                ownerSaid: typeof args.owner_said === 'string' ? args.owner_said : '',
            }),

        monitoring_variant: async (args) => f.variant({ module: text(args.module, 'module'), ownerSaid: typeof args.owner_said === 'string' ? args.owner_said : '' }),

        monitoring_stop_outputs: async () => f.stopOutputs(),

        monitoring_start_log: async () => {
            const refused = f.startLog();
            if (refused) throw new Error(refused);
            // Started: the recording is on from here, whatever the link's state says a render later.
            return { started: true, ...(f.datalog({ max: 0 }) as Record<string, unknown>), running: true };
        },

        monitoring_datalog: async (args) =>
            f.datalog({
                channels: Array.isArray(args.channels) ? args.channels.filter((c): c is string => typeof c === 'string') : undefined,
                seconds: typeof args.seconds === 'number' && args.seconds > 0 ? args.seconds : undefined,
                max: Math.round(clamp(args.max, 0, 240, 60)),
            }),

        monitoring_log_channels: async (args) =>
            f.logChannels({
                query: optText(args.query),
                channels: Array.isArray(args.channels) ? args.channels.filter((c): c is string => typeof c === 'string') : undefined,
            }),

        monitoring_stop_log: async (args) => {
            if (args.confirmed !== true) {
                throw new Error('Read the request back to the driver, and call again with confirmed: true only after a clear yes.');
            }
            const stopped = f.stopLog();
            // The recording's last part reaches MEMORY's journal on the render after the stop. An
            // assistant that asks to save straight after (「止めて、保存して」) must find it there, so the
            // answer waits for that render rather than racing it (SC12, SC13 step 12).
            if (stopped === 'recording') await new Promise((r) => setTimeout(r, STOP_SETTLE_MS));
            return stopped ? { stopped } : { stopped: null, reason: 'Nothing was recording.' };
        },

        monitoring_save: async (args) => {
            if (args.confirmed !== true) throw new Error('Save when the owner asks for it, with confirmed: true.');
            return f.save(typeof args.episode === 'number' ? args.episode : undefined);
        },

        monitoring_sync_upload: async (args) => {
            if (args.confirmed !== true) throw new Error('Send when the owner asks for it, with confirmed: true.');
            return f.sync();
        },

        monitoring_connect: async (args) => {
            if (args.confirmed !== true) throw new Error('Connect when the owner asks for it, with confirmed: true.');
            return f.connect();
        },

        monitoring_disconnect: async (args) => {
            if (args.confirmed !== true) throw new Error('Disconnect when the owner asks for it, with confirmed: true.');
            return f.disconnect(args.stop_recording === true);
        },

        monitoring_open_tuner: async (args) => {
            if (args.confirmed !== true) throw new Error('Open TUNER when the owner asks for it, with confirmed: true.');
            return f.openTuner(args.discard_unsaved === true);
        },

        monitoring_scan: async () => f.scan(),

        monitoring_module: async (args) => f.switchModule(text(args.module, 'module')),

        monitoring_probe: async (args) => {
            const named = optText(args.record);
            // Resolve a named record here, so a typo is said as such rather than as "no plan"; with
            // none named, the session on the screen, else the newest runnable plan.
            const open = f.session();
            const record = named ? pickRecord(await f.entries(), named).id : (open ?? undefined);
            return f.probe(record);
        },

        monitoring_session: async (args) => {
            const action = text(args.action, 'action');
            if (action === 'open') {
                // A session saved on MEMORY (SC12 step 1: "open the earlier record"), else a PROBE record.
                const saved = await f.openSaved(text(args.record, 'record'));
                if (saved) return saved;
                const r = pickRecord(await f.entries(), text(args.record, 'record'));
                f.openSession(r.id);
                f.display('startup');
                return { opened: r.id, screen: 'startup' };
            }
            if (action !== 'new' && action !== 'next') throw new Error('action must be new, next or open');
            if (args.confirmed !== true) throw new Error('Start or carry on a session when the owner asks for it, with confirmed: true.');
            if (action === 'new') {
                const id = f.newSession();
                f.display('startup');
                return { record: id, fresh: true, screen: 'startup', then: 'monitoring_investigate with the owner’s words starts it.' };
            }
            const r = await resolve(args.record);
            const runs = (await f.runs(r.id)).length;
            const next = nextSession(await f.entries(), r.id, runs, { now: f.now(), newId: f.newId, by: 'driver' });
            if (!next.ok) throw new Error(NEXT_WHY[next.reason]);
            await f.add(next.entries);
            f.openSession(next.record);
            f.display('startup');
            const [m, p] = next.entries;
            return {
                record: next.record,
                follows: r.id,
                mandate: m.id,
                until: m.body.kind === 'mandate' ? new Date(m.body.until).toISOString() : null,
                plan: p.body.kind === 'plan' ? { id: p.id, v: p.body.v } : null,
                screen: 'startup',
                then: 'Its runs are compared with the series before it (monitoring_compare). Items added or removed are a new plan version (monitoring_plan).',
            };
        },

        monitoring_show: async (args) => {
            const r = await resolve(args.record);
            const parts = Array.isArray(args.parts) ? args.parts : [];
            const remove = Array.isArray(args.remove) ? args.remove.filter((x): x is string => typeof x === 'string') : [];
            const set = Array.isArray(args.set) ? args.set : [];
            if (parts.length === 0 && remove.length === 0 && set.length === 0 && args.replace !== true) {
                throw new Error('parts is required: what to place on the board (monitoring_guide board).');
            }
            // Changes first, to the parts already there; then what is placed, removed or replaced.
            const before = set.length ? setShow(await f.board(r.id), set) : await f.board(r.id);
            const { board, placed } = place(before, parts, { replace: args.replace === true, remove, now: f.now() });
            await f.putBoard(board);
            f.openSession(r.id);
            f.display('probe');
            return { record: r.id, placed, board: boardLine(board), screen: 'probe' };
        },

        monitoring_compare: async (args) => {
            const r = await resolve(args.record);
            const entries = await f.entries();
            const runs = await f.runs(r.id);
            const series = lineage(entries, r.id);
            const channels = Array.isArray(args.channels) ? args.channels.filter((c): c is string => typeof c === 'string').slice(0, 40) : [];
            if (args.trend === true) {
                if (channels.length === 0) throw new Error('trend needs channels: the values to follow across the runs.');
                // The whole series: every session NEXT linked to this one, oldest first.
                const all = (await Promise.all(series.map((id) => (id === r.id ? Promise.resolve(runs) : f.runs(id))))).flat();
                return { record: r.id, series, runs: all.length, trend: trend(all, channels) };
            }
            const byN = (list: StoredRun[], n: unknown, from: string) => {
                const run = typeof n === 'number' ? list.find((x) => x.n === n) : list[list.length - 1];
                if (!run) throw new Error(typeof n === 'number' ? `There is no run ${n} in ${from}.` : `${from} has no PROBE run yet.`);
                return run;
            };
            const base = args.baseline as { record?: unknown; run?: unknown } | undefined;
            let a: StoredRun;
            let b: StoredRun;
            if (base && typeof base === 'object') {
                const other = pickRecord(await f.entries(), base.record).id;
                a = byN(await f.runs(other), base.run, `record ${other}`);
                b = byN(runs, args.run, `record ${r.id}`);
            } else {
                b = byN(runs, args.run, `record ${r.id}`);
                const before = runs.filter((x) => x.n < b.n);
                const prevSession = series.length > 1 ? series[series.length - 2] : null;
                if (typeof args.against === 'number') a = byN(runs, args.against, `record ${r.id}`);
                else if (before.length > 0) a = before[before.length - 1];
                // The first run of a session NEXT started: against the last run of the one it follows.
                else if (prevSession) a = byN(await f.runs(prevSession), undefined, `record ${prevSession}`);
                else throw new Error(`Run ${b.n} is the first of record ${r.id}, and it follows no session; name a baseline.`);
            }
            const forms = { a: formOf(entries, a.sessionId, a.planV), b: formOf(entries, b.sessionId, b.planV) };
            return compareRuns(a, b, { channels, limit: Math.round(clamp(args.limit, 1, 80, 30)), forms });
        },
    };
}
