/**
 * The words that are the same in both languages, written once.
 *
 * The tabs, the hub's verbs, PRACTICE, DISCONNECT: English in the Japanese UI
 * too, on purpose. They are instrument tokens rather than prose — the ///M
 * idiom — and they sit in rows with machine identity (`MSS54`, a DS2 address, a
 * job id) where a Japanese common noun would break the row's vocabulary without
 * telling the reader anything the glyph beside it had not already said.
 *
 * The point of the file is that two spellings are now UNREPRESENTABLE. The
 * catalogs are typed as `Localised`, which does not declare these keys, so
 * writing `tab_diagnosis: '診断'` into ja.ts is an excess-property error rather
 * than a divergence nobody notices until both spellings appear in one
 * screenshot. There are 29 of them and they had been kept in step by hand.
 *
 * What is NOT here: any sentence that explains a consequence. The safety copy —
 * what a confirmation destroys, why a control refuses — is language-switched
 * and lives in ja.ts and en.ts, like everything else the reader has to READ
 * rather than recognise.
 */
export const CHROME = {
    /** The header's button while a newer build waits (ACW). */
    update_now: 'UPDATE',
    // The product name's second half (tsunagi-m-release §3: <target> /// <function word>). The
    // function word is MONITORING — it is also the M ICON mark this app wears — and the tab that
    // reads fault memory keeps its own name, DIAGNOSIS, beside it.
    appRole: 'MONITORING',
    tab_diagnosis: 'DIAGNOSIS',
    tab_datalog: 'DATALOG',
    tab_log: 'COMMS LOG',
    // Sub-action row, under the hub. Same vocabulary as the hub itself.
    disconnect: 'Disconnect',
    // The module select's first choice on DIAGNOSIS: every module's fault memory, one after another.
    module_all: 'ALL MODULES',
    // Beside the ALL MODULES list's title: the one module the link opens on (and single-module tools act on).
    module_link: 'LINK',
    // The sub-action under the scan: put the chosen module on the screen.
    open_module: 'Open',
    practice: 'PRACTICE',
    // PRACTICE's simulated engine, on the module row while connected: what an engine-off or engine-on job is practised against.
    practice_engine: 'ENGINE',
    practice_engine_title: 'Practice car engine — running when ticked, stopped when not',
    probe: 'PROBE',
    exportCsv: 'Export CSV',
    retry: 'Retry',
    tab_calibration: 'CALIBRATION',
    tab_testjobs: 'ACTUATOR TEST',
    tab_actuator: 'ACTUATOR',
    // --- The hub cluster's verbs. English in BOTH languages. ---
    //
    // These are the labels ON the controls: the hub's own verb and the
    // sub-action row under it. They join DIAGNOSIS / DATALOG / SERVICE /
    // PRACTICE / MODULE as one chrome vocabulary, the same one the
    // reference tuner uses (CONNECTION / READ / WRITE).
    //
    // The boundary is deliberate and it is NOT "English everywhere":
    // anything that explains, warns or asks for consent stays in the
    // reader's language — the notice line, the run-block reasons, every
    // dialog body and its confirm/cancel buttons. A verb on a button is
    // chrome; a sentence about what it will destroy is safety copy.
    hub_connect: 'Connect',
    hub_connecting: 'Linking',
    hub_relinking: 'Relinking',
    hub_connected: 'Linked',
    hub_read: 'Read',
    hub_reading: 'Reading',
    hub_record: 'Record',
    hub_stop: 'Stop',
    hub_recording: 'Recording',
    pane_visualization: 'VISUALIZATION & CONTROLS',
    // This app's labels for MAIN and MULTI, the two windows the footer turns over below 900px (HUB
    // is always up). A label says what the window shows and is the app's own — TUNER's are MAP and
    // GRAPH — not the development names MAIN / MULTI / HUB (tsunagi-m-design §5.12). Only HUB is
    // labelled HUB in every app. Here MAIN holds rows, so LIST. VISU, not GRAPH: the picture is a trace on one tab, a count on
    // another, a module's numbers on a third. Not VIEW, which is already MEMORY's verb for
    // opening a saved session.
    pane_list: 'LIST',
    pane_visu: 'VISU',
    // The M menu below 900px (components/MobileMenu.tsx): the button's and the close's names, the
    // bands' titles and the readouts' labels — TUNER's words, and IDENT / LEN as the header has them.
    menu_open: 'Menu',
    menu_close: 'Close',
    menu_vehicle: 'VEHICLE',
    menu_session: 'SESSION',
    // The panel behind SYNC (views/sessions/SyncPanel): TUNER's title, the same words in both languages.
    sync_panel: 'SESSION SYNC',
    menu_view: 'VIEW',
    field_ident: 'IDENT',
    field_len: 'LEN',
    field_link: 'LINK',
    field_faults: 'FAULTS',
    field_log: 'LOG',
    // The header's last control and the menu's. What reloading costs is prose, in ja.ts / en.ts.
    reload: 'Reload',
    install: 'Install',
    details: 'Details',

    // The hub's verb in the SERVICE tab, and the STOP/ABORT beside it.
    // Same rule as hub_* above: the label on the control is English, the
    // reason it is blocked (op_blocked_*, runBlock) is not.
    // Column heads are instrument words too (tsunagi-m-ux §13: tabs, buttons, column heads), the same in
    // both languages. The fault columns are the canvas's words (v20 J2) in the label's capitals.
    col_code: 'CODE',
    col_name: 'NAME',
    col_state: 'NOW OR PAST',
    col_count: 'COUNT',
    col_lamp: 'LAMP',
    col_module: 'MODULE',
    col_part: 'PART NO.',
    col_sw: 'SOFTWARE',
    col_made: 'MADE (WK/YR)',
    // Buttons are chrome as well (tsunagi-m-ux §13: one word in both languages; the consent button is the
    // one exception). What a dialog's CANCEL leaves undone is said in the dialog's body, in the reader's language.
    cancel: 'Cancel',
    // DATALOG's sub-action under the hub: the job chosen in MAIN goes into the recording, or out of it.
    datalog_recordIn: 'Add to log',
    datalog_recordOut: 'Remove from log',
    // DSC MK60's hydraulics: every valve and the pump released at once.
    dsc_allOutputsOff: 'All outputs off',
    assistant_turnOn: 'Turn on',
    assistant_switchHere: 'Switch here',
    crash_open: 'Open ›',
    filter_clear: 'Clear filter',
    // The empty state's words (tsunagi-m-design §2: the dashed ring and terse uppercase `AWAITING …`).
    awaiting_read: 'AWAITING READ…',
    awaiting_samples: 'AWAITING SAMPLES…',
    awaiting_catalog: 'AWAITING CATALOG…',
    awaiting_scan: 'AWAITING SCAN…',
    awaiting_parts: 'AWAITING PARTS…',
    op_run: 'Run',
    op_stop: 'Stop',
    op_abort: 'Abort',
    op_start: 'Start',
    // ACTUATOR: the sub-action under the hub that stops whatever is on, drawn whether or not anything is (design M7).
    stop_all: 'STOP ALL',
    tab_adaptation: 'ADAPTATION',
    adaptations_read: 'Read adaptations',
    // The BUTTON is English like the rest of the row. Everything the dialog
    // then says — what is destroyed, that it cannot be undone — stays
    // Japanese. That is the line: chrome in one vocabulary, consent in the
    // reader's language.
    clearFaults: 'Clear faults',

    tab_service: 'SERVICE',
    // The wizard's navigation. Verbs, like every other verb in this file; the
    // sentences they move between are language-switched.
    // The frame's byte roles. Machine identity, like every hex value beside
    // them; translating ADDR would put a Japanese common noun under a byte.
    byte_addr: 'ADDR',
    byte_len: 'LEN',
    byte_cmd: 'CMD',
    byte_ck: 'CK',
    credits_open: 'Credits',
    wiz_next: 'Next',
    wiz_back: 'Back',
    wiz_close: 'Close',
    // MEMORY and SESSION SYNC (preview only). Verbs and state tokens on controls — English in both languages,
    // like every other control label here. What SYNC sends, and what a delete loses, is safety
    // copy and lives in ja.ts / en.ts.
    tab_memory: 'MEMORY',
    save: 'Save',
    // MEMORY: an episode joined to the one before it (lib/journal `joins`).
    join: 'Join',
    sync: 'Sync',
    // SAVE and SYNC say their state in the label, one or two words, TUNER's
    // (lib/sync/status.ts): a phone has no hover, so the cell's word is all a
    // finger can read. The sentence behind each is language-switched.
    save_nothing: 'Nothing yet',
    save_busy: 'Saving…',
    save_done: 'Saved',
    sync_busy: 'Syncing…',
    sync_done: 'Synced',
    sync_offline: 'Offline',
    sync_signedOut: 'Signed out',
    // SYNC on a device where nobody has ever signed in: an ACW visitor (lib/sync/status `needsSignIn`).
    sync_needsSignIn: 'Not signed in',
    sync_unreachable: 'Unreachable',
    // The assistant bridge's switch (hooks/useAssistantBridge). TUNER's word for it too.
    assistant: 'ASSISTANT',
    // The owner allowing a read while the car moves (lib/ledger `grantMovingOk`), and its button.
    // Allow, not Clear: on DIAGNOSIS, Clear is what the fault memory gets (clearFaults).
    movingOk: 'WHILE MOVING',
    movingOk_grant: 'Allow',
    restore: 'Restore',
    view: 'View',
    back: 'Back',
    remove: 'Delete',
    privacy: 'Privacy',
    // The repository's name for itself, in the header's group and the sheet's strip.
    github: 'GitHub',
    reauth: 'Sign in again',
    // The first sign-in, where a visitor meets something that needs one (components/AcwSignIn).
    signIn: 'Sign in',
    pill_synced: 'Synced',
    pill_local: 'Local',
    // The two modes (lib/tabs `Mode`) and the corner that switches them, bottom-left of HUB — TUNER's
    // MODE corner. PROBE's two tabs: STARTUP (its sessions) and PROBE (the board).
    mode_corner: 'MODE',
    mode_manual: 'MANUAL',
    mode_probe: 'PROBE',
    tab_startup: 'STARTUP',
    tab_probe: 'PROBE',
    new_session: 'New session',
    next_session: 'Next',
    // The board's parts (the engine's probe/board), named as instrument tokens like the tabs.
    part_message: 'AI',
    part_faults: 'FAULTS',
    part_scan: 'ALL MODULES',
    part_plan: 'FORM',
    part_judges: 'JUDGEMENTS',
    part_compare: 'COMPARE',
    part_values: 'VALUES',
    part_graph: 'GRAPH',
    item_added: 'ADDED',
    item_removed: 'REMOVED',
    series: 'SERIES',
    run_tag: 'RUN',
    pass: 'PASS',
    fail: 'FAIL',
} as const;

export type Chrome = typeof CHROME;
