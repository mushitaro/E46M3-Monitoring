/**
 * Tier 2 of the hub: what the CURRENT VIEW would offer, if the link let it.
 *
 * `lib/hub.ts` owns tiers 1 and 3 — the link's own answers, and the "nothing to
 * do" fallback. This is the middle, and it lived inline in the shell where the
 * five branches sat under one `if (tab === …)` chain that nothing could test.
 *
 * ## The running log outranks the tab
 *
 * One rule here is not "whatever tab is up". While a log is running the hub is
 * the datalog view's STOP, on every tab. The predecessor got this by putting
 * `logging` in the link tier, which worked but put a view's stop handler in the
 * layer that is supposed to know nothing about views. Stated here instead, where
 * the reason is visible: a recording is a thing that is HAPPENING, and its stop
 * has to stay one press away from wherever the operator wandered to. Exactly the
 * argument that keeps ACTUATOR's STOP out of the sub-action row.
 *
 * ## Why ACTUATOR supplies nothing — until something is on
 *
 * While a part is on, the ring is its STOP, with the seconds left beside it (canvas N2, PR 6): below
 * 900 the rows and their STOPs are a footer's turn away, and HUB is the one window always up. The
 * ring stops what is on; it never starts anything here.
 *
 * It has 85 independently-runnable rows and a START and a STOP on each. Routing
 * them through one ring would be an extra click and a re-derived label, and the
 * ring cannot say WHICH solenoid it would energise. `Hub.tsx`'s own contract
 * note says views like this supply none; it falls through to tier 3.
 *
 * Pure, and the caller passes the strings, the glyphs and the handlers, so
 * vitest checks it under `environment: 'node'`.
 */
import type { LucideIcon } from 'lucide-react';
import type { HubConfig } from '@/components/Hub';
import type { LinkState } from '@/hooks/useDs2Link';
import type { RunVerdict } from '@tsunagi/monitoring-engine';
import type { Tab } from '@/lib/tabs';

export interface ViewHubStrings {
    save_hub: string;
    hub_read: string;
    hub_record: string;
    hub_stop: string;
    hub_connected: string;
    op_run: string;
    op_start: string;
    samples: string;
    plan_selectHint: string;
    adaptations_noDecoder: string;
    faults_notEstablished: string;
    datalog_noDecoder: string;
    probe: string;
    probe_notRunnable: string;
    /** The refusal, already resolved to a sentence — `t.runBlock[reason]`. */
    runBlock: (reason: Extract<RunVerdict, { allowed: false }>['reason']) => string;
}

export interface ViewHubIcons {
    read: LucideIcon;
    record: LucideIcon;
    stop: LucideIcon;
    idle: LucideIcon;
    run: LucideIcon;
    start: LucideIcon;
    probe: LucideIcon;
    save: LucideIcon;
}

export interface ViewHubState {
    tab: Tab;
    linkState: LinkState;
    t: ViewHubStrings;
    icons: ViewHubIcons;
    /** DIAGNOSIS: read the identity, then the fault memory. */
    readFaults: () => void;
    /** The module's own SGBD gives the app an IDENT or a fault-read frame to send it. */
    faultsAvailable: boolean;
    /**
     * DIAGNOSIS with ALL MODULES chosen: READ is every module's fault read, one address at a time
     * (lib/probe/scan), and `line` says how far one in progress has got.
     */
    scan?: { run: () => void; line?: string };
    /** A PROBE plan is running on the link. Its STOP and its line, while it does. */
    probe?: { line: string; stop: () => void };
    /**
     * The PROBE tab: run the plan of the session on the screen. `runnable` is false when the
     * session has no plan that may run now (none, or its mandate ended).
     */
    probeRun?: { runnable: boolean; run: () => void };
    /** ACTUATOR with something on: the ring stops it, and `line` says what and how long it has left. */
    actuator?: {
        on: boolean;
        stop: () => void;
        line?: string;
        /** Nothing on: the ring is RUN for the row chosen in the list (canvas M7), or null while none may go. */
        run?: (() => void) | null;
    };
    datalog: {
        /** This module's live-block layout is ported. Only the MSS54's is. */
        decoded: boolean;
        sampleCount: number;
        /** While recording: the mark, how long, and the engine speed and road speed now, read at a glance. */
        recordingLine?: string;
        /** One round trip per BLOCK, not per channel — the view words it. */
        costNotice: string;
        start: () => void;
        stop: () => void;
        /** Without the DME's blocks: READ for the row chosen in 「値を見る」, when it may go (canvas J1). */
        readRow?: (() => void) | null;
    };
    /** MEMORY: SAVE this connection's record, when there is something to save (canvas M8). */
    memory?: { save: (() => void) | null };
    adaptation: {
        /** A ported decoder exists for this module. Absent is not "none". */
        decoded: boolean;
        read: () => void;
        /** Without a decoder: the adjustment chosen in the list, when it may go (canvas G: RUN · STOP). */
        run?: (() => void) | null;
    };
    service: {
        /** Null when nothing is selected: a verb with no object. */
        selected: { isProcedure: boolean; risk: 'high' | 'medium' | 'low' } | null;
        /** From `mayRun`. The hub RENDERS this answer; it never derives one. */
        verdict: RunVerdict | null;
        run: () => void;
        /**
         * Open the guided procedure. Present only when the selection IS one.
         *
         * A procedure does not go out when the hub is pressed — the SMG II test
         * program is a sequence with a mandatory stop-before-start, a ten-second
         * ECU timeout and a status that has to be read by re-asking, so what the
         * hub opens is the wizard that runs it. Which means the GATE's answer is
         * not the right question for this button: opening a dialog sends
         * nothing, and the dialog is where "may I, and why not" gets a full
         * answer instead of a one-line refusal.
         */
        openProcedure?: () => void;
    };
}

export function viewHubFor(s: ViewHubState): HubConfig | null {
    // The log is running. Which tab is up does not change what the one primary
    // control should be — see the note at the top.
    // A PROBE run is the same kind of thing to the link, and is stopped the same way; what it reports
    // is its own. It holds the hub between its runs too, while it waits to begin the plan again
    // after the line dropped (useProbe): STOP there ends the wait.
    if (s.probe) return { label: s.t.hub_stop, Icon: s.icons.stop, tone: 'armed', onClick: s.probe.stop, notice: s.probe.line };
    if (s.linkState === 'logging') {
        return {
            label: s.t.hub_stop,
            Icon: s.icons.stop,
            tone: 'armed',
            onClick: s.datalog.stop,
            notice: s.datalog.recordingLine ?? `${s.datalog.sampleCount} ${s.t.samples}`,
        };
    }

    switch (s.tab) {
        case 'diagnosis':
            if (s.scan) return { label: s.t.hub_read, Icon: s.icons.read, tone: 'ready', onClick: s.scan.run, notice: s.scan.line };
            return s.faultsAvailable
                ? { label: s.t.hub_read, Icon: s.icons.read, tone: 'ready', onClick: s.readFaults }
                : {
                      label: s.t.hub_read,
                      Icon: s.icons.read,
                      tone: 'idle',
                      disabled: true,
                      notice: s.t.faults_notEstablished,
                  };

        case 'datalog':
            // Without the DME's blocks the tab is the module's 「値を見る」 rows: the ring reads the one chosen
            // (canvas J1: READ), and says nothing about the MSS54.
            if (!s.datalog.decoded) {
                const run = s.datalog.readRow ?? null;
                return run
                    ? { label: s.t.hub_read, Icon: s.icons.read, tone: 'ready', onClick: run }
                    : { label: s.t.hub_read, Icon: s.icons.read, tone: 'idle', disabled: true, notice: s.t.plan_selectHint };
            }
            return {
                label: s.t.hub_record,
                Icon: s.icons.record,
                tone: 'ready',
                onClick: s.datalog.start,
                notice: s.datalog.costNotice,
            };

        // The read is the hub here, not a sub-action. It is the one thing this
        // tab does, and a tab whose entire purpose sat in the row BELOW the
        // primary control had the hub saying LINKED with nothing to press.
        case 'adaptation':
            return s.adaptation.decoded
                ? { label: s.t.hub_read, Icon: s.icons.read, tone: 'ready', onClick: s.adaptation.read }
                : // No learnt values to read here: the tab is its adjustments, and the ring runs the one chosen
                  // (canvas G). The notice line keeps a refusal only; MAIN does not draw an unreadable section.
                  s.adaptation.run
                  ? { label: s.t.op_run, Icon: s.icons.run, tone: 'ready', onClick: s.adaptation.run }
                  : { label: s.t.op_run, Icon: s.icons.run, tone: 'idle', disabled: true, notice: s.t.plan_selectHint };

        case 'service': {
            const sel = s.service.selected;
            if (!sel) {
                return {
                    label: s.t.hub_connected,
                    Icon: s.icons.idle,
                    tone: 'idle',
                    disabled: true,
                    notice: s.t.plan_selectHint,
                };
            }
            // A procedure opens its wizard. Not `armed-danger`, whatever its
            // risk: nothing is armed, because pressing this sends no frame.
            if (sel.isProcedure && s.service.openProcedure) {
                return {
                    label: s.t.op_start,
                    Icon: s.icons.start,
                    tone: 'ready',
                    onClick: s.service.openProcedure,
                };
            }
            const v = s.service.verdict;
            const allowed = v?.allowed === true;
            return {
                label: sel.isProcedure ? s.t.op_start : s.t.op_run,
                Icon: sel.isProcedure ? s.icons.start : s.icons.run,
                // Red only when the control is armed to do something
                // irreversible AND could actually go. An armed-looking ring on a
                // button that cannot fire is theatre.
                tone: !allowed ? 'idle' : sel.risk === 'high' ? 'armed-danger' : 'ready',
                disabled: !allowed,
                notice: v && !v.allowed ? s.t.runBlock(v.reason) : undefined,
                onClick: allowed ? s.service.run : undefined,
            };
        }

        // On: the ring is the part's STOP (canvas N2). Off: RUN for the row chosen in the list (canvas M7).
        case 'actuator':
            if (!s.actuator) return null;
            if (s.actuator.on) return { label: s.t.hub_stop, Icon: s.icons.stop, tone: 'armed', onClick: s.actuator.stop, notice: s.actuator.line };
            return s.actuator.run
                ? { label: s.t.op_run, Icon: s.icons.run, tone: 'ready', onClick: s.actuator.run }
                : { label: s.t.op_run, Icon: s.icons.run, tone: 'idle', disabled: true, notice: s.t.plan_selectHint };

        // SAVE and SYNC work with or without a link, and the hub's first tier is the link's own
        // (CONNECT while disconnected). Put there, SAVE would vanish exactly when the cable is
        // unplugged — which is when an owner sits down to look back at a session. They live in
        // the pane, beside the thing they save.
        // SAVE is the ring, SYNC the word under it (canvas M8).
        case 'memory':
            if (!s.memory) return null;
            return { label: s.t.save_hub, Icon: s.icons.save, tone: s.memory.save ? 'ready' : 'idle', disabled: !s.memory.save, onClick: s.memory.save ?? undefined };

        // PROBE's board: the one thing to do here is run the session's form. Present only with the
        // link up (the link tier answers CONNECT before this), and said plainly when it may not.
        case 'probe':
            if (!s.probeRun) return null;
            return s.probeRun.runnable
                ? { label: s.t.probe, Icon: s.icons.probe, tone: 'ready', onClick: s.probeRun.run }
                : { label: s.t.probe, Icon: s.icons.probe, tone: 'idle', disabled: true, notice: s.t.probe_notRunnable };

        // STARTUP's actions are on the sessions, in the sub-action row (NEW SESSION, NEXT).
        case 'startup':
            return null;
    }
}
