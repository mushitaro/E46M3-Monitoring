import type { Audience, JobClass, ResultDelivery, ResultRole, Actor, Termination, Risk } from '@tsunagi/monitoring-engine';
import type { IrreversibleKey, OpKind, WhyKey } from '@tsunagi/monitoring-engine';
import type { RunBlockKey } from '@tsunagi/monitoring-engine';
import type { Chrome } from './chrome';

/**
 * Everything the reader has to READ rather than recognise, in one shape.
 *
 * Structural, so a missing or renamed key in one language is a compile error
 * rather than a runtime `undefined` in the UI. It deliberately does not declare
 * the chrome tokens: those live in `chrome.ts` as one value serving both
 * languages, and leaving them out here is what makes a per-language spelling of
 * them impossible rather than merely discouraged.
 */
export interface Localised {
    connect: string;
    connecting: string;
    connected: string;
    disconnected: string;
    mode: string;
    mode_vehicle: string;
    mode_practice: string;
    ecu: string;
    readIdent: string;
    readFaults: string;
    startLog: string;
    stopLog: string;
    exportLog: string;
    faults_none: string;
    faults_count: (n: number) => string;
    faults_code: string;
    faults_type: string;
    faults_frequency: string;
    faults_logistics: string;
    faults_freezeFrames: string;
    channels: string;
    /** Another module's read values as DATALOG channels (lib/sgbd/logChannels). */
    channels_other: string;
    channels_otherNote: string;
    channels_module: string;
    /** How many channels are chosen, at the right of DATALOG's head at a head unit's width (canvas N2). */
    datalog_channelsN: (n: number) => string;
    channels_now: string;
    datalog_recordingAt: (elapsed: string) => string;
    datalog_graph: string;
    channels_pick: string;
    datalog_run: string;
    channels_search: string;
    channels_block: string;
    channels_blockNote: (selection: number) => string;
    channels_alsoIn: (blocks: string) => string;
    channels_alsoInNote: string;
    datalog_exportsRun: (n: number) => string;
    faults_read: string;
    faultRef_search: string;
    channels_selected: (n: number, blocks: number) => string;
    datalog_elapsed: string;
    datalog_gearNote: string;
    datalog_otherEmpty: string;
    datalog_segments: string;
    datalog_segmentWhy: Record<'start' | 'channels' | 'part', string>;
    datalog_part: (k: number) => string;
    datalog_segmentLine: (channels: number, blocks: number, hz: number | null) => string;
    datalog_plan: string;
    datalog_planCaught: (n: number) => string;
    datalog_planWaiting: string;
    datalog_planRecording: string;
    datalog_planProbe: string;
    datalog_compare: string;
    datalog_compareRun: (k: number) => string;
    datalog_window: (s: number) => string;
    datalog_wholeRun: string;
    datalog_standards: (outside: number, within: number, open: number, none: number) => string;
    datalog_standardOut: (name: string, value: string, side: 'low' | 'high', limit: string, atLimit: boolean) => string;
    datalog_cursorLine: (at: string, gear: number | null) => string;
    datalog_markLabel: (why: string) => string;
    datalog_cursorLabel: string;
    datalog_hubLine: (elapsed: string, rpm: string, kmh: string, samples: number) => string;
    sessions_segments: (lines: string) => string;
    rate: string;
    samples: string;
    notSupported_title: string;
    notSupported_body: string;
    error_electrical_title: string;
    error_electrical_body: string;
    error_desync_body: string;
    provenance_title: string;
    search: string;
    run: string;
    risk_all: string;
    risk_high: string;
    risk_medium: string;
    risk_low: string;
    /** The one-time acknowledgement. Safety copy: language-switched, always. */
    disclaimer_title: string;
    disclaimer_lede: string;
    disclaimer_points: string[];
    /**
     * The one exit from the disclaimer, in the reader's language — not a chrome verb. Pressing it
     * IS the agreement, and the note under the points names it word for word, so the two have to be
     * one string in one language (TUNER's 同意して続ける / Agree & Continue).
     */
    disclaimer_agree: string;
    /** What the press means, said once, under the points. */
    disclaimer_agreeNote: string;
    /** The checkbox beside the answer (TUNER's 今後表示しない). Ticked, the agreement is kept. */
    disclaimer_dontShow: string;
    /**
     * What the preview sends, and why: a section under the points, in the preview build only
     * (lib/previewNotice.ts). m3's notice for `monitoring-preview` — its NOTICE_COPY with
     * NOTICE_APPS' `sessions` and `records`, field names kept — moved here when the operator retired
     * m3's /preview-notice page (2026-09-24). Verbatim but for two lines, made true of this app
     * (2026-09-24): `recordsWhen` says a record goes when a job fails, which is the only time this app
     * sends one, and `alsoSent` names the app version alone, because nothing here keeps the browser
     * type. `lead` also names the build as the operator renamed it for its users (2026-09-25): this
     * ACW build / この ACW 版, where m3 said preview. What it lists must stay what lib/sync/
     * sends, and what m3's privacy policy (#preview) says of this app.
     *
     * `reads` and `investigations` were added with v2 of the notice (2026-10-28), when the build
     * began to send what the policy's 「読み取りの記録」 and 「調査の記録」 had already said it would
     * (lib/sync/readRecords, lib/sync/investigations); `lead`, `alsoSent`, `purpose`, `where` and
     * `deleteBody` grew to match.
     */
    disclaimer_preview: {
        /** ACW (operator 2026-12-02): who may use it, and that nothing is sent without a sign-in (lib/acwCopy). */
        open: string;
        /** Who uses the AI features (lib/acwCopy `ai`, with `acw_features`). */
        who: string;
        /** The module tables go to signed-in owners only (m3 ledger §3a decision 18). */
        tables: string;
        lead: string;
        sessionsTitle: string;
        sessions: string;
        sessionsWhen: string;
        recordsTitle: string;
        records: string;
        recordsWhen: string;
        readsTitle: string;
        reads: string;
        readsWhen: string;
        investigationsTitle: string;
        investigations: string;
        investigationsWhen: string;
        alsoSent: string;
        purposeTitle: string;
        purpose: string;
        whereTitle: string;
        where: string;
        deleteTitle: string;
        deleteBody: string;
        policy: string;
    };
    /** The SMG II guided procedure. */
    wiz_title: (name: string) => string;
    wiz_step: Record<'prereq' | 'safety' | 'run' | 'result', string>;
    wiz_prereq_note: string;
    wiz_safety_ack: string;
    wiz_gear: string;
    wiz_gear_neutral: string;
    wiz_gear_reverse: string;
    wiz_run_note: string;
    wiz_elapsed: string;
    wiz_of: (max: string) => string;
    wiz_status: string;
    wiz_activity: string;
    wiz_raw: string;
    wiz_polls: (n: number) => string;
    wiz_abortOnly: string;
    wiz_result_ok: string;
    wiz_result_bad: string;
    /** The module refused a step, with its status. */
    wiz_result_refused: (status: string) => string;
    /** It ended without finishing, for a reason the link gave. */
    wiz_result_failed: string;
    /** What the owner does while it runs. */
    wiz_owner: string;
    wiz_result_aborted: string;
    /** ABORT pressed, before the module has answered the stop. */
    wiz_result_aborting: string;
    wiz_stop: Record<'pending' | 'answered', string>;
    /** The ending's stop had no answer. `ended`: the module itself had said that the program ended. */
    wiz_stopUnanswered: (ended: boolean, ecuTimeoutS: number | null) => string;
    wiz_offsetsInferred: string;
    procBlock: Record<'proc_block_vehicle' | 'proc_block_noJob' | 'proc_block_selection' | 'proc_block_frame', string>;
    /** The visual frame block: what goes out, and whether it will. */
    viz_willSend: string;
    viz_wontSend: string;
    viz_response: string;
    viz_responseNone: string;
    actuator_none: string;
    /** The seconds left on an output that is on, on its row. */
    actuator_left: (s: number) => string;
    /** The notice line while something is on, after it stopped, and when a page before this one left it on. */
    actuation_running: (part: string, left: number | null) => string;
    actuation_stopped: (part: string) => string;
    actuation_timedOut: (part: string, s: number) => string;
    actuation_switched: (part: string) => string;
    actuation_lineBack: (part: string) => string;
    /** A stop no OK came back to: not known to have stopped, and what ends it (the ECU's own time-out, where its SGBD states one). */
    actuation_unconfirmed: (part: string, ecuTimeoutS: number | null) => string;
    actuation_sentOnce: (part: string) => string;
    actuation_leftRunning: (part: string, ecuTimeoutS: number | null) => string;
    /** The module stopped answering its heartbeat. */
    link_lost: string;
    /** The car refusing at the wire, with what was measured (lib/notSentText). */
    notSent_moving: (kmh: string) => string;
    notSent_voltage: (v: string, min: string) => string;
    notSent_voltageUnread: (min: string) => string;
    notSent_engineOff: (rpm: string) => string;
    notSent_engineOn: (rpm: string) => string;
    notSent_link: string;
    notSent_permission: string;
    /** Which module answers at a shared address (lib/variantChoice). */
    /** A read or a run not sent: which module answers at the address is not known on this car (SC10). */
    variant_identOnly: (hex: string) => string;
    /** Not sent: the address's IDENT chose a module whose SGBD this app does not carry. */
    variant_notCarried: (hex: string, sgbd: string) => string;
    /** Not sent: the address's IDENT chose another module. */
    variant_otherHere: (hex: string, sgbd: string) => string;
    variant_ask: (hex: string, byYear: boolean) => string;
    variant_ruledOut: (hex: string, other: string) => string;
    variant_absent: (hex: string) => string;
    /** The confirmation, in the order it is read: what moves, what it needs, how long, what pressing does. */
    gate_what: string;
    gate_stopsAfter: (s: number) => string;
    gate_once: string;
    /** What else the job sends to another module's address (D1): the part, the address, how many frames. */
    gate_alsoTo: (part: string, address: string, frames: number) => string;
    /** The credits dialog. Reachable always; never inside the disclaimer. */
    credits_title: string;
    credits_lede: string;
    credits_entries: Array<{ name: string; what: string; url: string; licence?: string }>;
    credits_notices: string;
    /** The colophon: where the work continues, and the people who carry it. */
    credits_meshLead: string;
    credits_meshTail: string;
    credits_supportersLead: string;
    credits_supportersOthers: string;
    credits_supportersAsOf: (date: string) => string;
    gate_verified: string;
    stop_nothingOn: string;
    stop_notAJob: string;
    args_required: (names: string) => string;
    precond_voltage_ok: string;
    precond_stationary: string;
    precond_engine_off: string;
    module: string;
    /** ALL MODULES chosen: what the readout beside it means — the one module the link opens on. */
    module_linkTitle: (name: string) => string;
    faultRef: string;
    faultRef_info: string;
    catalog_jobs: (n: number) => string;
    /** The ⓘ beside a section title that opens its explanation (ui.tsx `Section` `info`). */
    info_show: string;
    info_hide: string;
    /** How few of a module's actuator jobs this app can actually send. */
    actuator_runnable: (n: number, total: number) => string;
    actuator_onlyRunnable: string;
    /** ACTUATOR with nothing listed: the module's own SGBD has no job that drives a part (MM01, MM04). */
    actuator_noneInSgbd: string;
    /** ACTUATOR with nothing listed: every job that drives a part is one the owner's table keeps off. */
    /** The placeholder of a job's value sets: the sets the app and EdiabasLib build alike. */
    actuator_values: string;
    actuator_armed: string;
    gate_plan: string;
    gate_preconditions: string;
    gate_caution: string;
    /** The acknowledgement beside an irreversible job. Its own checkbox. */
    gate_ack_irreversible: string;
    gate_unreleasable_title: string;
    gate_unreleasable_body: string;
    gate_ack_unreleasable: string;
    /** What the operator should do after it runs, whatever the answer was. */
    gate_postNote: string;
    /** How certain the frame about to go out is. */
    gate_telegram: Record<'single' | 'multiple' | 'shared', string>;
    viz_faults: string;
    viz_clean: string;
    riskMix: string;
    /** Empty-state copy. Terse, uppercase-technical: what the instrument is
     *  waiting for, not an apology for having nothing. */
    ident_note: (bytes: number) => string;
    /** Said beside a fault read from a module with no decoder: its bytes, as they came back. */
    faults_raw_note: (frames: number) => string;
    /** DIAGNOSIS with ALL MODULES: every module's fault memory, one address after another (lib/probe/scan). */
    scan_title: string;
    /** When the last scan ended. */
    scan_note: (time: string) => string;
    /** Behind the ⓘ: how the scan asks, what it can decode, what silence means. */
    scan_info: string;
    /** The one or two words a row ends with. */
    scan_outcome: { faults: (n: number) => string; partial: (n: number) => string; clean: string; undecoded: string; faultsUnverified: (n: number) => string; cleanUnverified: string; identified: string; silent: string; rejected: string; refused: string; noFaultRead: string; skipped: string };
    /**
     * Which module an address's IDENT chose (lib/variants), under its opened row: the SGBD, or `?`;
     * and when nothing but the IDENT went, why.
     */
    /** Under an opened row whose IDENT chose no module the app carries: nothing else was sent (IJ15). */
    scan_identOnly: (sgbd: string | null) => string;
    scan_variant: (sgbd: string | null, carried: boolean) => string;
    /** A shared address: which of its SGBDs is fitted is chosen on the select. */
    scan_shared: string;
    /** The scan in one line: how many modules answered, how many faults their reads hold (SC01 step 3). */
    scan_summary: (modules: number, faults: number) => string;
    /** A row whose module is not decided: its candidates, never joined as if all were fitted (IJ15, F03). */
    scan_undecided: (names: string[], byYear: boolean) => string;
    /** Under a read that stopped part of the way (IJ16). */
    scan_partial: string;
    /** The scan engine's reasons, in the reader's words; undefined: none to say (the row says it already). */
    scan_reason: (reason: string) => string | null | undefined;
    /** What the list says while nothing is connected: what to do first (SC01 step 1). */
    /** Under the disconnected sentence: what to press (owner 2026-11-02). */
    start_do: string;
    start_hint: string;
    hub_vehicleOff: string;
    scan_disconnected: string;
    /** Under a module read by its own SGBD's FS_LESEN: whose code read it, and whether it read to the end. */
    scan_sgbdRead: (sgbd: string, done: boolean) => string;
    /** The hub's notice while it runs. */
    scan_progress: (done: number, total: number) => string;
    viz_scanAnswered: string;
    /** The hub's notice where a module's own SGBD carries no short IDENT or fault-read frame. */
    faults_notEstablished: string;
    /** The hub's notice on DATALOG for a module whose live-block layout this app does not have. */
    datalog_noDecoder: string;
    /** PROBE (chrome.ts) runs the plan of an investigation the owner handed over (lib/probe). ACW only. */
    probe_title: string;
    /** The hub's notice while a plan runs: version, one-shot steps settled of all, samples kept. */
    probe_line: (v: number, settled: number, total: number, samples: number) => string;
    probe_reading: (module: string) => string;
    board_readings: string;
    sure: Record<'high' | 'mid' | 'low', string>;
    probe_refused: (n: number) => string;
    /** The line dropped and PROBE begins the plan again (lib useProbe RESUME_AFTER_MS). */
    probe_resuming: (v: number, resumes: number) => string;
    /** MEMORY and SESSION SYNC — the preview's saved sessions and SYNC (lib/features.ts `sessionSync`). */
    sessions_keeps: (reads: number, records: number, failures: number) => string;
    viz_saved: string;
    sessions_current: string;
    /** The explanation behind this connection's ⓘ: what SAVE and SYNC each do. */
    sessions_current_info: string;
    /** What a press of SAVE / SYNC would do, or why it cannot — `title`, beside the one-word label. */
    save_title: Record<'nothing' | 'ready' | 'busy' | 'saved', string>;
    sync_title: Record<'signedOut' | 'needsSignIn' | 'unreachable' | 'offline' | 'busy' | 'clean', string> & { ready: (n: number) => string };
    /**
     * ASSISTANT (chrome.ts) — the owner's assistant reaching this tab through TSUNAGI///Matrix. ACW
     * only. What turning it on sends, by where, to whom, and what it can and cannot do: the notice
     * shown before it turns on, item by item rather than as one paragraph (tsunagi-m-ux §17). Each
     * item says what m3's privacy policy (#preview, アシスタント連携) says of MONITORING, shorter.
     */
    assistant_consent: {
        title: string;
        lead: string;
        items: { title: string; body: string }[];
        off: string;
    };
    assistant_turnOff: string;
    /** When the switch cannot be used yet: the ACW notice is not confirmed, or this is not the ACW build. */
    assistant_unavailable: string;
    /** This app's AI features, for the family's ACW sentences (lib/acwCopy). */
    acw_features: string;
    /** ASSISTANT and the header's ACW, for an ACW visitor (nobody signed in on this device). */
    assistant_needsSignIn: string;
    /** The notice line, when the module tables are not this page's (lib/ecuDataAccess). */
    tables_signIn: string;
    /** The hub's line once the ring is pressed while the tables are locked: why nothing came. */
    tables_readRefused: string;
    /** In the panes, the same at more length: why, and that nothing is sent. */
    tables_why: string;
    assistant_state: Record<'off' | 'connecting' | 'live' | 'retrying' | 'held' | 'offline' | 'stopped', string>;
    /** The header's ACW switch: what a press does, for its title. */
    ai_pressToTurnOn: string;
    ai_pressToTurnOff: string;
    /** In SESSION SYNC: where the switch is now that it is not here. */
    assistant_whereSwitch: string;
    /** The name a device answers as when the owner gave it none: the head unit, a phone, a computer. */
    assistant_defaultDevice: Record<'nav' | 'phone' | 'pc', string>;
    assistant_calls: (n: number) => string;
    assistant_catalogOk: string;
    assistant_catalogRefused: (reason: string) => string;
    assistant_device: string;
    /** WHILE MOVING (chrome.ts) — the owner allows a read while the car moves (lib/ledger `grantMovingOk`). ACW only. */
    movingOk_info: string;
    movingOk_none: string;
    movingOk_answered: (n: number) => string;
    /** What a read brings back: how many values, and the first of them. */
    movingOk_reads: (first: string[], total: number) => string;
    movingOk_cleared: (at: string) => string;
    movingOk_blocked: string;
    movingOk_confirmTitle: string;
    /** `what` is movingOk_reads, or the read's description, or '' when both only repeat its name. */
    movingOk_consequence: (name: string, what: string, n: number) => string;
    sessions_nothing: string;
    sessions_onDevice: string;
    /** MEMORY: episodes the journal recorded and SAVE has not kept (lib/journal). */
    sessions_savedFaults: string;
    sessions_emptySavedFaults: string;
    sessions_assistant: string;
    sessions_movingOk: string;
    sessions_recordFrom: (time: string, channels: string) => string;
    sessions_readFrom: (time: string) => string;
    sessions_unkept: string;
    sessions_unkept_info: string;
    sessions_emptyUnkept: string;
    sessions_expiresIn: (days: number) => string;
    /** The time of the episode in progress is not certain yet (the device clock not put right). */
    sessions_timeUnsure: string;
    sessions_undated: (days: number | null) => string;
    sessions_inAccount: string;
    sessions_openSync: string;
    sessions_accountHow: (total: number, notHere: number) => string;
    viz_account: string;
    sessions_errors: string;
    sessions_errors_info: string;
    sessions_account: (label: string) => string;
    sessions_account_unknown: string;
    sessions_account_expired: string;
    sessions_noCloud: string;
    sessions_saved: string;
    sessions_saveFailed: string;
    sessions_sent: (n: number) => string;
    sessions_nothingToSend: string;
    sessions_sendFailed: string;
    /** A send that stopped, by what the server answered (0: no answer; 404: nothing to send to on this build). */
    sessions_sendFailedAt: (status: number) => string;
    /** Asked to send with no network: kept, and sent once by itself when the network is back. */
    sessions_sendWhenOnline: string;
    sessions_sendExpired: string;
    sessions_tooLarge: (label: string) => string;
    sessions_restored: string;
    sessions_restoreFailed: string;
    sessions_restoreNewer: string;
    sessions_emptyLocal: string;
    sessions_emptyCloud: string;
    sessions_emptyErrors: string;
    sessions_outbox: (n: number) => string;
    sessions_counts: (faults: number | null, samples: number, failures: number) => string;
    sessions_deleteLocal_title: string;
    sessions_deleteLocal_consequence: (label: string, synced: boolean) => string;
    sessions_deleteCloud_title: string;
    sessions_deleteCloud_consequence: (label: string) => string;
    sessions_deleteError_title: string;
    sessions_deleteError_consequence: string;
    sessions_delete_confirm: string;
    reauth_title: string;
    reauth_consequence: string;
    reauth_confirm: string;
    /** RELOAD (header and M menu). Asked only when something would be lost: a link, a read, a run. */
    reload_confirm: string;
    /** UPDATE pressed while a recording or a PROBE run goes: it is not cut (SC11). */
    reload_stopRecordingFirst: string;
    reload_title: string;
    reload_running: string;
    /** The header's sign-in notice (lib/signInLapse), ACW only. Short enough to stand in the header
     *  at the head unit's 683px; the `_title` forms are the long ones, for a mouse. */
    signIn_lapsed: string;
    signIn_lapsed_title: string;
    signIn_clock: string;
    signIn_clock_title: string;
    /** INSTALL (M menu): one sentence per state of hooks/useInstallPrompt, since the greyed glyph cannot say why. */
    install_ready: string;
    install_ios: string;
    install_dismissed: string;
    install_unavailable: string;
    viewer_faults: string;
    viewer_noFaultsRead: string;
    viewer_datalog: string;
    viewer_rows: (shown: number, total: number) => string;
    viewer_failures: string;
    viewer_noFailures: string;
    viz_sessions: string;
    mode_probeLocked: string;
    startup_sessions: string;
    startup_info: string;
    startup_empty: string;
    startup_fresh: string;
    startup_freshNote: string;
    startup_follows: (date: string) => string;
    startup_carried: string;
    startup_until: (when: string) => string;
    startup_plan: string;
    startup_planV: (v: number) => string;
    startup_planNow: string;
    startup_planLine: (purpose: string, steps: number, by: string, when: string) => string;
    startup_planBefore: (vs: number[]) => string;
    startup_noPlan: string;
    startup_noCowork: string;
    /** Who wrote an entry: the driver is the owner, their words relayed by voice; chat is the assistant. */
    author: { driver: string; chat: string; desk: string; owner: string };
    board_title: string;
    board_autoShown: string;
    board_planHead: (v: number) => string;
    board_planCount: (done: number, n: number) => string;
    board_stepDone: (by: string) => string;
    board_stepNow: string;
    startup_runs: (n: number) => string;
    startup_ended: string;
    startup_new_title: string;
    startup_next_title: string;
    next_why: Record<'no-mandate' | 'no-plan' | 'no-data', string>;
    series_info: string;
    series_none: string;
    board_session: (date: string) => string;
    board_autoTitle: string;
    board_vizTitle: string;
    series_title: string;
    board_vizEmpty: string;
    faults_jobRead: string;
    board_noRun: string;
    /** On a judgement whose threshold has no source: no verdict is given. */
    board_noStandard: string;
    board_noRunN: (n: number) => string;
    board_notRead: string;
    board_otherModule: (name: string) => string;
    board_noScan: string;
    board_noPlan: string;
    board_noCompare: string;
    board_aiWords: string;
    /** graph: the band the colour changes at is the assistant's number, not a specification. */
    graph_band: (band: string) => string;
    graph_target: string;
    readout_value: string;
    readout_max: string;
    readout_min: string;
    readout_mean: string;
    graph_noValue: string;
    /** The head unit's settings, through the launcher (lib/launcherDoors). */
    /** DSC MK60's codes read as ISO 14230's $58 layout, not yet confirmed on the car (lib/kwpOnDs2). */
    faults_kwp_estimated: string;
    /** Another module's codes, read where its own SGBD reads them (fault-layouts.json), not yet confirmed on a car. */
    faults_layout_unverified: string;
    /** The code is present now / stored from before, as the module's own record says. */
    fault_present_now: string;
    fault_stored: string;
    /** A code its module's own table does not name. */
    fault_unnamed: string;
    /**
     * One fault's six questions (要望 #14, PR 5): what, present now or stored, when, under what conditions,
     * how many times, and what its SGBD marks it with. No severity: the SGBDs hold none (D5).
     */
    fault_q: { what: string; state: string; when: string; conditions: string; count: string; marks: string };
    /** A question the read does not answer. */
    fault_unknown: string;
    /** Present now or stored is not said by the module's SGBD. */
    fault_notSaid: string;
    fault_times: (n: number) => string;
    fault_lamp: (on: boolean) => string;
    /** The lamp chip when the SGBD does not say (canvas M2: the chip is always there). */
    fault_narrowNote: string;
    fault_lampUnknown: string;
    /** After 「いつ」 when it is the odometer (canvas M3). */
    fault_whenOdo: string;
    /** After the marks (canvas M3). */
    fault_marksNote: string;
    fault_moreValues: (n: number) => string;
    /** The SGBD's own words for the fault, in the folded rest of the detail. */
    fault_sgbdText: string;
    /** The faults' head: how many, when read, from where (canvas M2, J2). */
    fault_readAt: (n: number, at: string | null, source: string | null) => string;
    /** Where the faults were read from, named by the module (canvas M2 head). */
    fault_source: (via: 'mss54-decoder' | 'sgbd-job' | 'fault-layout' | 'kwp-iso14230', module: string) => string;
    /** The same, short, for the detail's chip (canvas M3). */
    fault_sourceShort: (via: 'mss54-decoder' | 'sgbd-job' | 'fault-layout' | 'kwp-iso14230', module: string) => string;
    fault_sporadic: (on: boolean) => string;
    /** One record of the conditions a fault was stored with (F_UW_SATZ, a freeze frame). */
    fault_record: (n: number) => string;
    /** The records after the first, folded. */
    fault_moreRecords: (n: number, alike: boolean) => string;
    /** A name the catalogue has no translation for: the SGBD's German is shown. */
    fault_untranslated: string;
    /** The fold that holds the answer's bytes (audit K4, U10: off the main screen, kept in the record). */
    fault_bytes: string;
    /** What else the read reported, by the SGBD's names, folded with the bytes. */
    fault_other: string;
    /** The press at the end of a fault's row that opens its six questions in MULTI (canvas M2, M3, N1). */
    fault_detail: string;
    /** MULTI's heading on one module's DIAGNOSIS (canvas M2: 「SMG II の識別」). */
    ident_of: (module: string) => string;
    ident_count: (n: number) => string;
    ident_more: (n: number) => string;
    ident_rows: Record<'part' | 'hw' | 'sw' | 'coding' | 'diag' | 'made' | 'supplier', string>;
    /** On ALL MODULES' opened rows (canvas M1). */
    fault_detailMore: string;
    /** ACTUATOR: the module's other items, folded under those the design draws first (canvas M7). */
    actuator_head: (module: string, n: number) => string;
    /** Under ACTUATOR's list at a head unit's width (canvas N2). */
    actuator_group: (module: string) => string;
    actuator_moreOf: (n: number, parts: readonly string[]) => string;
    actuator_pickedStops: string;
    actuator_pickedMeasures: string;
    actuator_more: (n: number) => string;
    /** ACTUATOR's MULTI heading (design v20, M7). */
    actuator_title: string;
    actuator_how: Record<'stop' | 'timeout' | 'switch' | 'lineBack' | 'leave', string>;
    actuator_howUnconfirmed: string;
    /** ACTUATOR's MULTI: the part stopped last, how long it ran, when, and how it stopped. */
    actuator_last: (o: { part: string; seconds: number | null; at: string; how: string }) => string;
    /** The hub's line while a part is on: the part and the seconds left. */
    actuator_hubLine: (part: string, left: number | null) => string;
    /** The heading over the fault rows, column by column (canvas M2). */
    /** MULTI's heading for one fault: before and after its code (the code is drawn as it is, not upper-cased). */
    fault_detailTitle: [string, string];
    /** Over the six questions in MULTI, and where they come from. */
    fault_six: string;
    fault_sixFrom: string;
    /** How many records of the conditions the fault was stored with. */
    fault_records: (n: number) => string;
    /** Under the six questions: a clear is the HUB's, parked and read back. */
    fault_clearNote: string;
    /** MULTI on one module's DIAGNOSIS before a fault is chosen: how many, now and stored. */
    fault_summary: (n: number, now: number | null, past: number | null) => string;
    /** MULTI on ALL MODULES after a scan: each module's identity (canvas M1). */
    ident_title: string;
    /** A row of that table opens the module's row in the list. */
    ident_open: string;
    /** How the fault was read (engine FaultVia), said beside it. */
    fault_via: Record<'mss54-decoder' | 'sgbd-job' | 'fault-layout' | 'kwp-iso14230', string>;
    /** The reading is not yet confirmed on a car (layout, $58 estimate). */
    fault_unverifiedTag: string;
    /** Present now or stored only, as the fault's SGBD says ('null': it does not say). */
    fault_state: Record<'true' | 'false' | 'null', string>;
    /**
     * The SGBDs' own fault-kind texts (`FArtTexte`: the `F_ARTn_TEXT` and `F_VORHANDEN_TEXT` a module's
     * FS_LESEN reports) in this language, keyed by the SGBD's German (U5, F13). The generated catalogues
     * carry no translation of them (they live in each module's results table), so the translation is
     * here, one line per text the shipped SGBDs hold (collected from public/ecu-data/*.results.json,
     * 2026-11-20). A text not listed is shown as the SGBD wrote it, never guessed.
     */
    fault_kind: Readonly<Record<string, string>>;
    /** What a fault-memory clear takes with it, read back before it is sent (SC02 step 4). */
    clear_consequence: string;
    /** The read-back of a job on the car, said to the owner before the yes (monitoring_actuate). */
    say_actuate: (o: { what: string; seconds: number | null; minV: number; engine: 'off' | 'run' | null; others: Array<{ part: string; address: string; frames: number }> }) => string;
    /** Said once a held job is on: it stops by itself after `seconds`. */
    say_actuated: (part: string, seconds: number | null) => string;
    /** Said once a job that ends by itself in the module was sent. */
    say_sentOnce: (part: string) => string;
    adapt_rawBytes: string;
    adapt_noReading: string;
    /**
     * The quiet tag after a job's or result's name, by where the name came from (J4): none for the owner's
     * word, 訳案 for a draft or the dictionary's (not yet confirmed), 未訳 where the SGBD's own name stands in.
     */
    name_tag: Record<'confirmed' | 'draft' | 'machine' | 'none', string>;
    door_wifi: string;
    door_datetime: string;
    board_up: string;
    board_down: string;
    board_open: string;
    board_close: string;
    board_hypotheses: string;
    board_steps: string;
    item_since: (v: number) => string;
    item_until: (v: number) => string;
    compare_runs: (a: string, b: string) => string;
    compare_common: (n: number) => string;
    probe_notRunnable: string;
    /** 落ちた記録 (lib/crashRecord): MEMORY's section, the notice line once, the first row of `>_`. */
    crash_title: string;
    crash_info: string;
    crash_empty: string;
    crash_activity: (kind: 'actuator' | 'procedure' | 'probe' | 'scan' | 'datalog' | 'read' | 'connected' | 'idle') => string;
    crash_notice: (when: string, doing: string) => string;
    crash_row: (when: string, screen: string, doing: string) => string;
    crash_detailTitle: string;
    crash_rows: { when: string; screen: string; doing: string; running: string; memory: string };
    crash_logLine: (when: string, what: string) => string;
    /** The app's line under it in >_: this page opened again, the record kept up to when (canvas N5). */
    crash_reopened: (when: string) => string;
    crash_detail: (running: string, open: string, gap: string, down: string) => string;
    crash_weight: (task: string, heap: string) => string;
    crash_duration: (s: number) => string;
    /** The job tabs' rows (lib/surface, lib/rows; PR 4). */
    rows_title: Record<'diagnosis' | 'datalog' | 'adaptation' | 'service' | 'actuator', string>;
    /** The whole tab's count, where a tab draws its rows in two lists (ADAPTATION: the resets and the rest). */
    row_vinOnly: string;
    hub_moving: (kmh: number | null) => string;
    gate_bytesAgreed: string;
    series_count: string;
    rows_tabCount: (shown: number, total: number) => string;
    rows_count: (shown: number, total: number) => string;
    rows_none: string;
    rows_noneFiltered: (filter: string) => string;
    row_when: Record<'moving' | 'parked' | 'choose', string>;
    row_pick: string;
    row_readAt: (time: string) => string;
    filter_label: string;
    filter_placeholder: string;
    datalog_rate: (perSecond: string, modules: number) => string;
    /** The physical checklist for an electrical fault. Safety copy lives here,
     *  in the reader's language — not as English literals at the call site. */
    error_electrical_steps: string[];

    // --- The job-operation vocabulary ------------------------------------
    // Every one of these is safety copy: it tells the operator whether the
    // thing they are about to press ends by itself, has to be stopped by hand,
    // or cannot be undone at all.
    plan_kind: string;
    plan_steps: string;
    plan_optional: string;
    plan_needsStop: string;
    plan_ecuTimeout: string;
    plan_maxHold: string;
    plan_args: string;
    plan_telegram: string;
    plan_noTelegram: string;
    plan_selectHint: string;
    opKind: Record<OpKind, string>;
    opKindNote: Record<OpKind, string>;
    confidence: Record<'single' | 'multiple' | 'shared', string>;
    confidenceNote: Record<'single' | 'multiple' | 'shared', string>;

    // --- SMG II procedures ------------------------------------------------
    proc_title: string;
    proc_duration: string;
    proc_engine: string;
    proc_engineRun: string;
    proc_engineOff: string;
    proc_results: string;
    proc_status: string;
    proc_activity: string;
    proc_faults: string;
    proc_none: string;
    proc_expectedReading: string;
    proc_band: string;
    proc_readingFrom: string;
    det_sgbdComment: string;
    proc_steps: string;
    /** SERVICE's procedures (canvas M6): the ones under 「ほか」. */
    proc_more: (n: number) => string;
    /** The conditions under a chosen procedure, each with what the DME says now. */
    cond_stationary: (kmh: number | null, state: 'met' | 'unmet' | 'unmeasured') => string;
    cond_voltage: (volts: number | null) => string;
    cond_engine: (wanted: 'run' | 'off', rpm: number | null, running: boolean) => string;
    cond_neutral: string;
    cond_neutralNote: string;
    cond_remeasure: string;
    /** What is left before it can start. */
    cond_next: Record<'start' | 'measure' | 'stop' | 'charge' | 'engineOn' | 'engineOff', string>;
    /** MULTI's heading on SERVICE with a procedure chosen, and its steps. */
    proc_progress: string;
    proc_step: Record<'measure' | 'engine' | 'prepare' | 'read', string>;
    proc_work: Record<'bleed' | 'learn' | 'adapt' | 'measure' | 'check' | 'run', string>;
    /** SERVICE's job rows (canvas M6): the head, the fold of memory reads, the way to ACTUATOR. */
    svc_jobs: string;
    svc_memory: (first: string, n: number) => string;
    svc_other: (first: string, n: number) => string;
    svc_toActuator: string;
    /** ADAPTATION's table (canvas M5): where the values come from and when they were read; MULTI's heading and count. */
    adapt_step: { ident: (module: string) => string; clear: string; zero: string; run: string; otherIdent: (part: string, address: number) => string; otherClear: (part: string) => string; otherSend: (part: string) => string };
    values_notRead: string;
    values_readAt: (time: string, moving: boolean) => string;
    values_front: string;
    values_rear: string;
    values_wheel: { vl: string; vr: string; hl: string; hr: string };
    measured_offset: (value: string) => string;
    measured_readAt: (job: string, time: string) => string;
    measured_notRead: (job: string) => string;
    datalog_recordMark: string;
    datalog_moreReads: (n: number, names: string) => string;
    adapt_alsoTo: (part: string, address: number) => string;
    adapt_resets: string;
    adapt_resetNote: string;
    adapt_more: (n: number) => string;
    adapt_source: (time: string | null) => string;
    adapt_title: string;
    adapt_valuesRead: string;
    adapt_blockFailed: (block: number, error: string) => string;
    adapt_blocksShort: (blocks: string) => string;
    det_blockInferred: (job: string, arg: string, value: string) => string;
    gear_windows: string;
    gear_noSpec: string;
    gear_name: Record<'1' | '2' | '3' | '4' | '5' | '6' | 'R', string>;
    gear_measure: Record<'SW' | 'WW_TOUCH_L' | 'WW_TOUCH_R', string>;
    gear_gate: string;
    gear_gateNote: string;

    // --- DSC hydraulics ----------------------------------------------------
    dsc_title: string;
    dsc_stop: string;
    dsc_appConstruct: string;
    dsc_drivesNote: string;
    dsc_absenceHint: string;
    dsc_runnerUp: (list: string) => string;
    seq_title: string;
    seq_pickHint: string;
    op_blocked_telegram: string;
    op_blocked_args: string;
    op_blocked_practice: string;
    /** Why a run control will not fire. One key per RunBlockKey — see runGate.ts. */
    runBlock: Record<RunBlockKey, string>;
    /**
     * The same refusals in a word or two, for the row: the reason has to be drawn where the control
     * is (a phone has no hover), and a sentence repeated down eighty-five rows is a wall. The row
     * says which; the sentence is where the job's detail is, and in the list's ⓘ.
     */
    runBlockShort: Record<RunBlockKey, string>;
    /** ACTUATOR's explanation, behind its ⓘ, before the glossary of the reasons its rows carry. */
    actuator_info: string;
    run_result: string;
    run_request: string;
    run_response: string;
    /** A read whose answer the module's own SGBD code read (lib/sgbd/results). */
    run_decoded: string;
    run_decodedBy: string;
    run_decodedStopped: (why: string) => string;
    run_undecoded: string;
    adaptations: string;
    adaptations_info: string;
    adaptations_short: (got: number, need: number) => string;
    /** Said where the module has adaptation data but this app has no decoder for it. */
    adaptations_noDecoder: string;
    /** Why, behind the ⓘ: which module has a table, and where SMG II’s values can be read instead. */
    adaptations_noDecoderInfo: string;
    adaptationsReset: string;
    adaptationsReset_info: string;
    adaptationsReset_none: string;
    /** A module this app has not surveyed. Never shown as "there are none". */
    adaptationsReset_unknown: string;
    viz_adaptationBlocks: string;
    /** The state of a control that will not fire. Shorter than the reason, which sits under it. */
    op_blocked: string;
    clearFaults_title: string;
    clearFaults_consequence: string;
    /** The clear's confirmation, naming the module it clears and what goes with it (F10). */
    clearFaults_named: (module: string, lastSpeedKmh: number | null) => string;
    /** Beside a CLEAR FAULTS that cannot be pressed: the car is measured moving. */
    clearFaults_moving: string;
    clearFaults_confirm: string;
    /** Why each plan step exists. Safety copy — see jobOps.ts WhyKey. */
    op_why: Record<WhyKey, string>;
    /** Why an operation cannot be taken back. */
    op_irreversible: Record<IrreversibleKey, string>;

    // --- Steps -------------------------------------------------------------
    step_order: Record<'ecu-defined' | 'app-recommended' | 'unordered-set', string>;
    step_orderNote: Record<'ecu-defined' | 'app-recommended' | 'unordered-set', string>;
    step_state: Record<'running' | 'passed' | 'done' | 'failed' | 'unknown', string>;
    step_meta: Record<string, string>;
    /** The facet axes. Named, because a filter whose axis is unlabelled is a mystery toggle. */
    facet_purpose: string;
    facet_audience: string;
    facet_system: string;
    facet_all: string;
    facet_runnable: string;
    facet_runnableNow: string;
    facet_runnableNote: string;
    facet_hidden: (n: number) => string;
    jobClass: Record<JobClass, string>;
    /** One line saying what the class IS — the answer to "what is different
     *  between the jobs under CALIBRATION and the ones under ACTUATOR TEST". */
    jobClassInfo: Record<JobClass, string>;
    audience: Record<Audience, string>;
    audienceNote: Record<Audience, string>;
    system: Record<string, string>;

    // --- The operation shape, in four independent axes ---------------------
    op_actor: string;
    op_termination: string;
    op_delivery: string;
    op_prerequisites: string;
    actor: Record<Actor, string>;
    termination: Record<Termination, string>;
    delivery: Record<ResultDelivery, string>;
    /** Where the answer to a companion-job test is read. */
    op_resultJob: (job: string) => string;

    // --- The job's contents -------------------------------------------------
    det_results: string;
    det_resultCount: (n: number) => string;
    det_results_info: string;
    det_args: string;
    det_values: string;
    det_noValues: string;
    det_whenArg: (arg: string, values: string) => string;
    det_inferred: string;
    det_optionsDropped: (list: string) => string;
    det_optionsFromComment: string;
    det_argBindsNoResults: (arg: string, value: string) => string;
    resultRole: Record<ResultRole, string>;

    // --- Calibration values -------------------------------------------------
    spec_current: string;
    spec_min: string;
    spec_max: string;
    spec_default: string;
    spec_always: string;
    /** The correction that matters most: Default is the FACTORY value, not a target. */
    spec_defaultNote: string;
    spec_verdict: Record<'in-range' | 'out-of-range' | 'unknown', string>;
    spec_needsRun: string;
    spec_crossField: (a: string, b: string) => string;
    risk_label: Record<Risk, string>;
    provenance: Record<'sgbd-comment' | 'sgbd-args' | 'name-heuristic' | 'authored' | 'inferred', string>;
    // --- PR 6: the >_ log, the confirmation, the narrow screen, the reconnect (canvas N1〜N6) ---
    log_filter: Record<'all' | 'ai' | 'error' | 'comms', string>;
    log_kind: Record<'tx' | 'rx' | 'info' | 'warn' | 'error' | 'ai' | 'refused', string>;
    log_bytes: (n: number) => string;
    log_openBytes: string;
    log_close: string;
    log_title: string;
    log_crashed: string;
    log_noneFiltered: string;
    gate_happens: string;
    gate_others: string;
    gate_measures: string;
    gate_measure_speed: string;
    gate_measure_voltage: string;
    gate_measure_engine: Record<'off' | 'run' | 'none', string>;
    gate_measure_none: string;
    gate_statedOnly: (list: string) => string;
    gate_stopping: string;
    gate_oneAtATime: string;
    gate_bytes: string;
    link_reconnecting: string;
}

/** What `t` is: the chrome, plus this language's prose. */
export type Catalog = { [K in keyof Chrome]: string } & Localised;
