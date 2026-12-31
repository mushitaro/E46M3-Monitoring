'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import { AlertTriangle, ArrowRight, Download, Plus, Radar, RotateCcw, SkipForward, Square } from 'lucide-react';
import { AppHeader } from '@/components/AppHeader';
import { ConfirmDialog } from '@/components/ConfirmDialog';
import { CreditsDialog } from '@/components/CreditsDialog';
import { DisclaimerDialog } from '@/components/DisclaimerDialog';
import { ElectricalFaultDialog } from '@/components/ElectricalFaultDialog';
import { LogPopover } from '@/components/LogPopover';
import { DiagnosticFooter } from '@/components/DiagnosticFooter';
import { MobileMenu } from '@/components/MobileMenu';
import { BAR, ModuleRow, TabBar, useTabLabels } from '@/components/shell/Chrome';
import { ControlPanel } from '@/components/shell/ControlPanel';
import { ModeCorner } from '@/components/shell/ModeCorner';
import { Overlaid } from '@/components/shell/Overlaid';
import { ShowDetailProvider } from '@/components/shell/ShowDetail';
import { FaultDetailProvider, type FaultShown } from '@/views/shared/FaultDetail';
import { FaultDetailPanel } from '@/views/shared/FaultEntries';
import { LABEL, TextButton } from '@/components/ui';
import { takeLeftRunning, useActuatorArming, type LeftRunning } from '@/hooks/useActuatorArming';
import type { Stopped } from '@/lib/arming';
import { partName, partTable } from '@/lib/partName';
import { notSentLine } from '@/lib/notSentText';
import { stopSentence } from '@/lib/stopWords';
import { carKey, choiceFor, decidedByYear, identifiedAt, readChoices, silentAt, variantRefusal, variantState, withChoice, VARIANT_CHOICE_KEY, type VariantChoices, type VariantState } from '@/lib/variantChoice';
import type { ProcedureEnd } from '@/lib/procedureEnd';
import { procedureReason } from '@/lib/procedureEnd';
import { loadVariantRules, ruleFor, type VariantRules } from '@tsunagi/monitoring-engine';
import { useNow } from '@/hooks/useNow';
import { adoptDownloaded, reloadForUpdate, useAppUpdate, useSignIn, useUpdateRunning } from '@/hooks/useAppUpdate';
import { ADOPT_AFTER_DISCONNECTED_MS, ADOPT_RETRY_MS, shouldAdoptBuild } from '@/lib/adoptBuild';
import { REPASS_AFTER_DISCONNECTED_MS, lapseAction, markRepass, repassAllowed } from '@/lib/signInLapse';
import { bridgeMayAsk, signInLapsed } from '@/lib/signInState';
import { sendGate, signedInBefore } from '@/lib/sync/ownerApi';
import { useDs2Link, type ParkedObservation } from '@/hooks/useDs2Link';
import { useHub } from '@/hooks/useHub';
import { useActuatorItems } from '@/hooks/useActuatorItems';
import { useProbe } from '@/hooks/useProbe';
import { useInvestigationSync } from '@/hooks/useInvestigationSync';
import { useAssistantBridge } from '@/hooks/useAssistantBridge';
import { useMonitoringFacade } from '@/hooks/useMonitoringFacade';
import { useInstallPrompt } from '@/hooks/useInstallPrompt';
import { useOnline } from '@/hooks/useOnline';
import { useUnloadGuard } from '@/hooks/useUnloadGuard';
import { useWideLayout } from '@/hooks/useWideLayout';
import { useBuildId, useBuildVariant, usePreviewSurfaces } from '@/lib/build-variant';
import { disclaimerStore } from '@/lib/disclaimer';
import { agreeToFirstRun, firstRunDialogUp, previewNoticeStore } from '@/lib/previewNotice';
import { exportCommsLog } from '@/lib/download';
import {
    jobIndex,
    loadEcuCatalog,
    loadEcuIndex,
    type CatalogJob,
    type EcuIndex,
    type EcuProfile,
} from '@tsunagi/monitoring-engine';
import { useLang } from '@/lib/i18n';
import { hasStopControl, operationFor } from '@tsunagi/monitoring-engine';
import { cautionFor, loadJobText, type JobTextTable } from '@/lib/jobText';
import { GateDialog } from '@/components/gate/GateDialog';
import { PRIVACY_PREVIEW } from '@/lib/links';
import { loadDscHydraulics, type DscHydraulics } from '@/lib/dscHydraulics';
import { enabledTabs, featureEnabled } from '@/lib/features';
import { EMPTY_LEDGER, applyKillList, fetchKillList, grantMovingOk, movingOkChoices, permitFor, readFramesOf, recordClear, recordParkedObservation, recordPracticeRun, recordVehicleRun, type KillList, type Ledger } from '@tsunagi/monitoring-engine';
import { mayActuate, mayRun, mayRunProcedure, practiceCar, telegramOfAgreed, type RunVerdict } from '@tsunagi/monitoring-engine';
import { isJobTab, rowsOf, rowsOn, tabCounts, verdictFor } from '@/lib/rows';
import { placeOf } from '@/lib/surface';
import { RowFilter, type RowResult, type RowValue } from '@/components/JobRows';
import { MeasuredViz, ReadValuesViz } from '@/views/shared/ReadValues';
import { MEASURED } from '@/lib/measured';
import type { AgreedChoice } from '@/lib/agreedChoices';
import { loadSmg2Workflows, type Smg2Workflows } from '@/lib/smg2Workflows';
import { MODE_HOME, TAB_MODE, TAB_ORDER, type Mode, type Tab } from '@/lib/tabs';
import { addEntries, watchNotebookClock } from '@/lib/notebook/store';
import { currentPlan, type NotebookEntry } from '@tsunagi/monitoring-engine';
import { bestTelegram, loadAgreedTelegrams, loadTelegrams, type TelegramTable } from '@tsunagi/monitoring-engine';
import { moduleProtocol, noProtocol } from '@tsunagi/monitoring-engine';
import { recordRead } from '@/lib/sync/readRecords';
import { ActuatorView } from '@/views/actuator/ActuatorView';
import { ActuatorViz } from '@/views/actuator/ActuatorViz';
import { AdaptationView, AdaptationViz, hasDecoder } from '@/views/adaptation/AdaptationView';
import { DiagnosisView, DiagnosisViz } from '@/views/diagnosis/DiagnosisView';
import { ScanList, ScanViz } from '@/views/diagnosis/ScanView';
import { rememberTab, takeRememberedTab } from '@/lib/returnTab';
import { loadScanTargets } from '@tsunagi/monitoring-engine';
import { ALL_MODULES } from '@tsunagi/monitoring-engine';
import { DatalogView, DatalogViz, jobChannels, jobRecorded, setJobRecorded } from '@/views/datalog/DatalogView';
import { useDatalog } from '@/views/datalog/useDatalog';
import { ServiceView, ServiceViz, procedureForJob } from '@/views/service/ServiceView';
import { WizardDialog } from '@/views/service/WizardDialog';
import { BoardView, BoardViz } from '@/views/probe/BoardView';
import { StartupView, StartupViz } from '@/views/probe/StartupView';
import { useProbeSessions } from '@/views/probe/useProbeSessions';
import { CrashDetail, SessionsView, SessionsViz, accountSessions } from '@/views/sessions/SessionsView';
import { SyncPanel } from '@/views/sessions/SyncPanel';
import { useJournal } from '@/views/sessions/useJournal';
import { useE2EDoor } from '@/lib/e2e';
import { useFailureNotes, useSessions } from '@/views/sessions/useSessions';
import { useCrashRecord } from '@/hooks/useCrashRecord';
import type { CrashRecord } from '@/lib/crashRecord';
import { crashText } from '@/lib/crashText';
import { readSpeedSourcesSeen, writeSpeedSourcesSeen } from '@/lib/speedSourcesSeen';
import { installEcuDataAccess, tablesLockedStore } from '@/lib/ecuDataAccess';
import { AcwSignIn } from '@/components/AcwSignIn';
import { reauthHref } from '@/lib/sync/owner-sync';

// The module tables are read through the gate's answer in the ACW build, before the first one is asked
// for: an owner gets them, a visitor is told what a sign-in adds (lib/ecuDataAccess).
installEcuDataAccess();

/** Below 900, the window that is not up: still laid out, neither seen nor touched. From 900 all are up. */
const NARROW_HIDDEN = 'invisible pointer-events-none min-[900px]:visible min-[900px]:pointer-events-auto';

/**
 * The three windows, by their development names (tsunagi-m-design §5.12; the README has what each
 * tab puts in each): MAIN, the tab's rows, where things are chosen, labelled LIST here; MULTI, the
 * tab's picture, labelled VISU; HUB, the status row, the notice, the hub ring and the sub-actions —
 * the next step.
 *
 * From 900 all three are up: MAIN on the left, MULTI over HUB on the right. Below 900 HUB stays up,
 * and the footer picks which of MAIN and MULTI shares the screen with it: beside it, at φ, when the
 * screen lies on its side (the head unit, a phone held landscape), above it when the screen stands.
 *
 * Spelled out because Tailwind generates only the class names it can read in the source. The two
 * orientations are written as two queries rather than a base and an override, so no rule depends
 * on the order Tailwind emits its variants in.
 */
const NARROW_GRID =
    'grid-cols-1 grid-rows-[minmax(0,1fr)_auto] [@media(max-width:899px)_and_(orientation:landscape)]:grid-cols-[minmax(0,61.8fr)_minmax(0,38.2fr)] [@media(max-width:899px)_and_(orientation:landscape)]:grid-rows-1';
const NARROW_HUB =
    'max-[900px]:h-auto max-[900px]:bg-slate-900/20 border-slate-900 [@media(max-width:899px)_and_(orientation:portrait)]:[grid-area:2/1] [@media(max-width:899px)_and_(orientation:portrait)]:border-t [@media(max-width:899px)_and_(orientation:landscape)]:[grid-area:1/2] [@media(max-width:899px)_and_(orientation:landscape)]:border-l';

/** The window the footer puts beside HUB below 900 (ids after its labels), in the footer's order. */
type NarrowPane = 'list' | 'visu';

/**
 * The shell.
 *
 * It owns the session — the link, the module, the selection, the recording — and
 * decides two things: which pane is up, and what the hub is. Everything else is
 * somewhere with a name. The views are in `views/`, the furniture in
 * `components/shell/Chrome.tsx`, the hub's decision in `lib/hub` (the link's
 * tiers) and `lib/viewHub` (the view's), and the file-saving in `lib/download`.
 * They left because a 1,880-line component is a place where a decision cannot be
 * found, let alone tested.
 *
 * ## Layout
 *
 * The ///M spatial system rather than something invented: a 48px app header
 * whose bottom rule is the tricolor stripe, then a phi (61.8 / 38.2) split. Each
 * column opens with its OWN 44px bar — tabs on the left, the module identity on
 * the right — so the two rules meet and form one continuous line across the
 * split. The right column then stacks a visualization region and a control panel
 * holding the status row, a RESERVED notice line, the hub cluster and a RESERVED
 * sub-action row.
 *
 * Two things this deliberately does NOT do, both of which it used to:
 *
 *   - It does not put a full-width tab bar above the split. That was a third
 *     bar (48 + 44 + 44), and it pushed a pane title into each column to say
 *     what the tab bar had just said.
 *   - It does not OUTLINE the columns, or pad and gap them apart. The columns
 *     are separated by one shared hairline, `border-r border-slate-900`, and
 *     they run to the edges. Boxing each and floating them on a 16px gutter is
 *     a card layout; this is an instrument, and the difference is entirely in
 *     whether regions are ruled or framed. See `components/ui.tsx` for the rule
 *     and the primitives that keep it.
 *
 * The reserved slots are the part that is easy to skip and shouldn't be:
 * transient text appears and disappears INSIDE them, so a state change
 * recolours and relabels without reflowing anything. A panel that twitches
 * every time the link state moves reads as untrustworthy on a tool that
 * commands a car.
 *
 * ## Below 900px: HUB always, MAIN and MULTI in turn
 *
 * The two columns do not stack on a phone: at 851x393 the list had 88px and the
 * right column 213.2, less than the control panel alone, so CONNECT sat below
 * the fold. MAIN and MULTI overlay one grid cell and the footer picks the one
 * that is up; HUB has a cell of its own and is always on screen (operator,
 * 2026-11-01; tsunagi-m-mobile §3). The note on the footer has the budget.
 *
 * The footer is the family's (tsunagi-m-mobile references/mobile-chrome.md),
 * copied from TUNER: the pane switch on the left, the M button at the centre
 * opening the M menu (components/MobileMenu.tsx), the comms log on the right.
 * What the header and the tab bar carry from 900 up is in that menu below it —
 * the header's links, the identity readouts, and the views themselves — and
 * nothing that is sent to the car is.
 *
 * ## The panes are overlaid, not swapped
 *
 * All five panes and all five visualizations occupy one grid cell each
 * (`[grid-area:1/1]`) and the inactive ones are `invisible` rather than
 * unmounted. Three things follow, and they are the reason:
 *
 *   - Each pane keeps its own scroller, so its scroll position is its own.
 *     Sharing one scroller meant leaving a fault list halfway down and arriving
 *     mid-page in ADAPTATION.
 *   - A search box, a facet and a checkbox survive a tab change. They used to be
 *     thrown away on the way out and rebuilt empty on the way back.
 *   - `visibility: hidden` takes an element out of the tab order, so a hidden
 *     pane's buttons cannot be reached by keyboard. `opacity-0` would not.
 *
 * What follows in the other direction is that a hidden pane must not WORK. It
 * still re-renders whenever the shell does — including twice a second while a
 * log is running — so:
 *
 *   - the views take the DATA they render rather than the whole link object,
 *     which is what makes them `memo`-able at all (the link is a fresh object
 *     every render, so a view handed it can never skip);
 *   - DIAGNOSIS, ADAPTATION and SERVICE are `memo`ed, which covers the three
 *     long lists. DATALOG is the view that is up during the run this protects,
 *     and ACTUATOR takes the arming map, which changes when it should;
 *   - the datalog trace is told whether it is being looked at — its tab, and
 *     below 900 its pane — so it does not recompute 240 points to draw an
 *     `invisible` polyline.
 *
 * The rate this protects could not be measured through the in-app browser: a
 * hidden pane has its timers throttled, which slows the poll loop far more than
 * any rendering does. It is a structural guard, not a measured one, and it is
 * written down here so the next person knows which.
 */
export default function Home() {
    const { lang, t } = useLang();
    const [tab, setTab] = useState<Tab>('diagnosis');
    // MANUAL or PROBE (lib/tabs `Mode`): which of the two sets of tabs the bar shows. Switched from
    // HUB's corner at any time; the tab each mode was last on is where it opens again.
    const [mode, setMode] = useState<Mode>('manual');
    const lastTab = useRef<Record<Mode, Tab>>({ ...MODE_HOME });
    // A sentence the screen owes the owner for a press that did nothing (PROBE locked, NEXT refused),
    // shown in the notice line until the next tab or mode change.
    const [screenNotice, setScreenNotice] = useState<string | null>(null);
    const [ecuId, setEcuId] = useState('mss54');

    // Which window shares the screen with HUB below 900; the footer switches it. MAIN first: it is
    // the tab's own rows, and HUB beside it already holds the next step. Not reset when the tab
    // changes — both windows belong to the tab, so the one chosen shows the new tab too.
    const [pane, setPane] = useState<NarrowPane>('list');
    // SESSION SYNC (views/sessions/SyncPanel), opened from MEMORY's SYNC and the menu sheet's.
    const [syncOpen, setSyncOpen] = useState(false);
    const wide = useWideLayout();
    // Where the picture is on screen: always from 900; below it, while VISU is up.
    const pictureUp = wide || pane === 'visu';
    // 「詳細」: a press whose answer is drawn in MULTI turns the narrow cell over to VISU (canvas N1;
    // components/shell/ShowDetail). From 900 MULTI is already beside the list.
    const showDetail = useCallback(() => {
        if (!wide) setPane('visu');
    }, [wide]);

    // What this build may show. Production renders the five instrument tabs and nothing that
    // stores or sends; the preview adds MEMORY (lib/features.ts, and its pinned test).
    const previewSurfaces = usePreviewSurfaces();
    const tabs = useMemo(() => enabledTabs(previewSurfaces), [previewSurfaces]);
    // The bar shows the mode's tabs only; a production build has the one mode and its five tabs.
    const modeTabs = useMemo(() => new Set([...tabs].filter((id) => TAB_MODE[id] === mode)), [tabs, mode]);
    const sessionsEnabled = featureEnabled('sessionSync', previewSurfaces);
    const probeEnabled = featureEnabled('probe', previewSurfaces);

    // Before the link, because it IS the link's failure handler: each failure is kept for SAVE and
    // sent as an error record. In production it keeps and sends nothing.
    const failures = useFailureNotes(sessionsEnabled, ecuId);

    const [ecuIndex, setEcuIndex] = useState<EcuIndex | null>(null);
    const [telegrams, setTelegrams] = useState<TelegramTable | null>(null);
    // Which module `telegrams` was loaded for (null for a module with no table is a load too): the rows wait
    // for it, its jobs agreed a slice at a time, rather than read the last module's table or none.
    const [telegramsOf, setTelegramsOf] = useState<string | null>(null);
    // The same table before its jobs are agreed, for what asks for one job or two (a procedure's START and
    // STOP, each agreed when asked for). The procedure dialog waited for all of SMG II's jobs: started by
    // voice right after the switch, it sat on its first step while the assistant had said "started".
    const [firstTelegrams, setFirstTelegrams] = useState<{ of: string; table: TelegramTable | null } | null>(null);

    // What the link may send to the module in session, from that module's own telegram table. The
    // table must be THIS module's: the state still holds the previous module's until the new one
    // loads, and DSC_E46 and ASCMK20 share 0x56, so the address alone would not catch it.
    const target = useMemo(() => {
        const address = ecuIndex?.modules.find((m) => m.id === ecuId)?.address ?? (ecuId === 'mss54' ? 0x12 : null);
        if (address === null) return noProtocol(ecuId, 0x12);
        return moduleProtocol(ecuId, address, telegrams?.module === ecuId ? telegrams : null);
    }, [ecuIndex, ecuId, telegrams]);
    // The verified ledger, for this page's life. Reads that answer on a car measured stationary are
    // recorded into it as facts (`observed-parked`); nothing here promotes a read further — clearing
    // one for a moving car is the owner's press in SESSION SYNC (`onGrantMovingOk`). Not persisted yet:
    // the production build stores nothing on the device, and the ACW build's copy goes with SYNC.
    const [observed, setObserved] = useState<Ledger>(EMPTY_LEDGER);
    const onObserved = useCallback(
        (o: ParkedObservation) =>
            setObserved((l) =>
                recordParkedObservation(l, `${o.moduleId}:${o.jobId}`, {
                    telegram: o.telegram,
                    response: o.response,
                    at: o.at,
                    ecuIdent: o.ecuIdent,
                }),
            ),
        [],
    );
    // A job that drives something, run in PRACTICE through the real send path: kept in the ledger as
    // practice (the rule itself is the build's since 2026-11-26: src/lib/practiceEveryItem.test.ts).
    // And every run on the car, either way, into the ledger (policy: record runs).
    const onPracticed = useCallback(
        (p: { moduleId: string; jobId: string; at: string }) => setObserved((l) => recordPracticeRun(l, `${p.moduleId}:${p.jobId}`, p.at)),
        [],
    );
    const onActuated = useCallback(
        (r: { moduleId: string; jobId: string; telegram: string; response: string | null; outcome: 'ok' | 'rejected' | 'failed'; at: string; ecuIdent?: string }) =>
            setObserved((l) => recordVehicleRun(l, `${r.moduleId}:${r.jobId}`, { at: r.at, telegram: r.telegram, response: r.response, outcome: r.outcome, ecuIdent: r.ecuIdent })),
        [],
    );
    // Another E46's DME whose own speed job has been seen above 0 on a car (D3, owner 2026-11-26): its 0
    // then means stationary. Kept on this device by the DME's module id (a fact about that DME's job,
    // not about one car), so a short drive with the cable in opens it once.
    const [speedSeen, setSpeedSeen] = useState<ReadonlySet<string>>(() => new Set(readSpeedSourcesSeen()));
    const speedSourceSeen = useCallback((dme: string) => speedSeen.has(dme), [speedSeen]);
    const onSpeedSourceSeen = useCallback((s: { moduleId: string }) => setSpeedSeen((all) => {
        if (all.has(s.moduleId)) return all;
        const next = new Set(all).add(s.moduleId);
        writeSpeedSourcesSeen([...next]);
        return next;
    }), []);
    // The owner's press in SESSION SYNC → WHILE MOVING, after the confirmation. grantMovingOk refuses
    // anything without enough stationary answers, so a stale screen cannot clear more than it showed.
    const onGrantMovingOk = useCallback(
        (id: string) => setObserved((l) => grantMovingOk(l, id, { who: 'owner', at: new Date().toISOString() }).ledger),
        [],
    );
    // Every read sent to the car, either way, is a read record in the ACW build (lib/sync/readRecords).
    const link = useDs2Link({ onFailure: failures.onFailure, target, onObserved, onRead: sessionsEnabled ? recordRead : undefined, onPracticed, onActuated, speedSourceSeen, onSpeedSourceSeen });

    // The kill list: fetched when the page opens and every ten minutes, from this origin. It can
    // only withdraw, never grant (lib/ledger), and a failed fetch leaves the last list standing.
    const [killList, setKillList] = useState<KillList | null>(null);
    useEffect(() => {
        let alive = true;
        const pull = () => void fetchKillList('./kill-list.json').then((k) => alive && k && setKillList(k));
        pull();
        const id = setInterval(pull, 10 * 60_000);
        return () => {
            alive = false;
            clearInterval(id);
        };
    }, []);
    const ledger: Ledger = useMemo(() => (killList ? applyKillList(observed, killList) : observed), [observed, killList]);
    // MEMORY's ledger line (canvas M8): the reads cleared for a moving car.
    const movingOkCount = useMemo(() => movingOkChoices(ledger).cleared.length, [ledger]);
    // PROBE: the plan of an investigation the owner handed over, run on this link (ACW only).
    const probe = useProbe({ enabled: probeEnabled, link, index: ecuIndex, ledger });
    // A delegated investigation kept level with the owner's account, both ways (lib/sync/investigations).
    const syncInvestigations = useInvestigationSync({ enabled: sessionsEnabled, onPulled: probe.refresh, lastRun: probe.lastRun });
    // CO-WORK written before the page heard the server's time carries the head unit's 2007: put right
    // once it is heard, so a mandate given then stands (engine notebook/clock, #15).
    const refreshProbe = useRef(probe.refresh);
    useEffect(() => {
        refreshProbe.current = probe.refresh;
    });
    useEffect(() => watchNotebookClock(() => void refreshProbe.current()), []);
    // PROBE's sessions and boards (STARTUP, PROBE). What the screen writes — NEXT — goes through the
    // same store and rules as the assistant's entries, and to the account the same way.
    const writeEntries = useCallback(
        async (es: NotebookEntry[]) => {
            await addEntries(es);
            await probe.refresh();
            void syncInvestigations();
        },
        [probe, syncInvestigations],
    );
    const probeSessions = useProbeSessions({ enabled: probeEnabled, write: writeEntries });

    const [loaded, setLoaded] = useState<{ id: string; catalog: EcuProfile } | null>(null);
    const [catalogError, setCatalogError] = useState<string | null>(null);
    const tablesLocked = useSyncExternalStore(tablesLockedStore.subscribe, tablesLockedStore.snapshot, tablesLockedStore.serverSnapshot);
    const catalog = loaded?.id === ecuId ? loaded.catalog : null;
    /**
     * Every job tab's rows, built once (lib/rows): the tabs draw them and the assistant's status reads
     * the same object, under the same filter (PR 4: 「画面と status を同じ rowsOf() から組む」).
     */
    const [rowFilter, setRowFilter] = useState('');
    const [workflows, setWorkflows] = useState<Smg2Workflows | null>(null);
    // A job that takes values, split into the items a person runs (design v20, M7: 「油圧ポンプを入れる」).
    const actuatorItems = useActuatorItems(catalog && catalog.id === ecuId ? catalog : null, telegrams, workflows);
    const moduleRows = useMemo(
        () =>
            catalog && catalog.id === ecuId && telegramsOf === ecuId
                ? rowsOf({ profile: catalog, telegrams, ledger, motion: link.motion, mode: link.mode, items: actuatorItems })
                : null,
        [catalog, ecuId, telegrams, telegramsOf, ledger, link.motion, link.mode, actuatorItems],
    );
    // What each row last read, by job: its first value, or how many bytes came back (no hex on the row).
    const [rowValues, setRowValues] = useState<ReadonlyMap<string, RowValue>>(new Map());
    const [rowValuesAt, setRowValuesAt] = useState(0);
    const [rowResults, setRowResults] = useState<ReadonlyMap<string, RowResult>>(new Map());
    const lastRunNow = link.lastRun;
    if (lastRunNow && lastRunNow.at !== rowValuesAt) {
        setRowValuesAt(lastRunNow.at);
        const v = lastRunNow.decoded?.values?.[0];
        const text = lastRunNow.error
            ? '—'
            : v
              ? `${v.value}${v.unit ? `\u00a0${v.unit}` : ''}${(lastRunNow.decoded?.values.length ?? 0) > 1 ? ` +${(lastRunNow.decoded?.values.length ?? 1) - 1}` : ''}`
              : `${lastRunNow.payloadLength} B`;
        setRowValues((m) => new Map(m).set(lastRunNow.jobId, { text, at: lastRunNow.at }));
        // Every value it read, for MULTI (canvas J1: the four wheels; canvas G: the steering angle's offset).
        if (!lastRunNow.error && lastRunNow.decoded?.values?.length)
            setRowResults((m) => new Map(m).set(lastRunNow.jobId, { values: lastRunNow.decoded!.values, at: lastRunNow.at, moving: link.motion === 'moving' }));
    }
    // The module's group in the index: part of how the owner's decision judges a job (policy.ts).
    const moduleGroup = useMemo(() => ecuIndex?.modules.find((m) => m.id === ecuId)?.group, [ecuIndex, ecuId]);
    // SMG II's procedures ask the same gate, with the ledger and the car as they stand.
    const procedureGate = useMemo(() => ({ ledger, motion: link.motion }), [ledger, link.motion]);

    // Datalog state lives here so the right column can visualise a run while
    // the datalog tab is not the one on the left.
    // It reads other modules' values too (smg2:JOB:RESULT), through the gate, with the ledger as it stands.
    const datalog = useDatalog(link, { ledger, index: ecuIndex });

    // SAVE, SYNC and the account's copies. Reads the session the link and the datalog hold; asks
    // the network for nothing until the MEMORY tab is open, and never in production.
    // MEMORY's journal: every MANUAL read as it happens, cut into episodes SAVE keeps afterwards
    // (lib/journal). Quiet while PROBE runs: an investigation keeps its own record.
    const journal = useJournal({ enabled: sessionsEnabled, paused: probe.progress !== null, link, ecuId, datalog, failures: failures.notes });
    const sessions = useSessions({
        enabled: sessionsEnabled,
        active: tab === 'memory',
        link,
        ecuId,
        datalog,
        failures,
        journal,
    });

    // Which outputs are energised. Held here, not in the ACTUATOR view, because
    // the release has to survive that view unmounting — a tab change must not be
    // the thing that forgets a solenoid is on.
    const arming = useActuatorArming({ send: link.runRead, identityNow: link.identityNow, stopAgain: link.stopAgain, lastGasp: link.lastGasp });
    const armingRef = useRef(arming);
    useEffect(() => {
        armingRef.current = arming;
    });

    // Something on at the module in session is watched over the line: a module without a keep-alive of
    // its own is beaten with its IDENT while it is, so a pulled cable is noticed (IJ04).
    // A stop there that nobody answered is watched on too: the line's return is what sends it again, and a
    // line nobody asks is never heard to be lost or back (S47).
    const setWatch = link.setWatch;
    const watched = arming.anyArmed || (arming.last !== null && !arming.last.confirmed && arming.last.entry.moduleId === ecuId);
    useEffect(() => setWatch(watched), [setWatch, watched]);

    // ADAPTATION, SERVICE and ACTUATOR send only on a standing car: while one is open the DME's speed is
    // read every few seconds on a quiet line, so the HUB says the car moves before anything is pressed.
    const setWatchMotion = link.setWatchMotion;
    const watchMotion = link.state === 'connected' && (tab === 'adaptation' || tab === 'service' || tab === 'actuator');
    useEffect(() => {
        setWatchMotion(watchMotion);
        return () => setWatchMotion(false);
    }, [setWatchMotion, watchMotion]);

    // The page going away (a reload, the key off, a closed tab) writes the stop of whatever is on to the
    // wire first and leaves word of it for the page that opens next (IJ13). In the capture phase, so it
    // runs before anything else that listens for the page going.
    useEffect(() => {
        const onHide = () => armingRef.current.leave();
        window.addEventListener('pagehide', onHide, { capture: true });
        return () => window.removeEventListener('pagehide', onHide, { capture: true });
    }, []);
    // What the page before this one left on when it went (read once, after hydration).
    const [leftRunning, setLeftRunning] = useState<LeftRunning[]>([]);
    useEffect(() => {
        const left = takeLeftRunning();
        // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from the device after hydration
        if (left.length) setLeftRunning(left);
    }, []);

    // The line came back after it was lost: what is on is stopped first, and every stop that went
    // unanswered while it was gone is sent again (IJ04). Said on the notice line.
    // Only the module answering again is that: DISCONNECT ends the lost session too, and nothing can be sent then.
    const lineReturns = link.lineReturns;
    const returnsSeen = useRef(lineReturns);
    useEffect(() => {
        if (lineReturns === returnsSeen.current) return;
        returnsSeen.current = lineReturns;
        void (async () => {
            await armingRef.current.stopAll('lineBack');
            await armingRef.current.resendUnconfirmed();
        })();
    }, [lineReturns]);
    // The link opened again (the cable put back, then CONNECT): a stop nobody answered goes once more, to the
    // same module only (owner, 2026-12-29).
    const linkOpen = link.state === 'connected' || link.state === 'busy';
    useEffect(() => {
        if (linkOpen) void armingRef.current.resendAfterConnect();
    }, [linkOpen]);

    // The last thing said about what was driven: a stop, a time-out, a switch, the line back. It stays in
    // the reserved notice line until the next start (U4: 「止まった」 is left behind).
    const [stopNotice, setStopNotice] = useState<Stopped[] | null>(null);
    const lastStop = arming.last;
    const [shownStop, setShownStop] = useState<Stopped | null>(null);
    // A job sent once (not left on) is said the same way: what went, and that it was answered (MM02 F25).
    const [sentOnce, setSentOnce] = useState<{ moduleId: string; jobId: string; args: readonly string[] | null } | null>(null);
    const noteSentOnce = useCallback((moduleId: string, jobId: string, args: readonly string[] | null) => {
        setStopNotice(null);
        setSentOnce({ moduleId, jobId, args });
    }, []);
    if (lastStop !== shownStop) {
        setShownStop(lastStop);
        if (lastStop) {
            setStopNotice([lastStop]);
            setSentOnce(null);
        }
    }
    if (arming.anyArmed && (stopNotice || sentOnce)) {
        setStopNotice(null);
        setSentOnce(null);
    }

    /**
     * Make leaving deliberate while a write is in flight OR an output is on.
     *
     * The second half is the one that matters here. A write is seconds; an armed
     * actuator can sit energised indefinitely, and a Ctrl+R would take away the
     * only page able to send its stop. `useUnloadGuard`'s own header explains why
     * this is a nudge and not a lock, and what covers the rest.
     */
    useUnloadGuard(link.state === 'busy' || arming.anyArmed, 30 * 60_000);

    /**
     * Every exit from "we can send" releases what is engaged, and AWAITS it.
     *
     * Not an effect cleanup: a cleanup cannot await, so React would take the
     * promise, drop it, and by the time it wanted the link the link would be
     * closed — leaving the output on with nothing able to reach the ECU. So the
     * release is spelled out at each door.
     */
    const stopAll = arming.stopAll;
    const releaseThen = useCallback(
        async (then: () => void | Promise<void>, how: 'switch' | 'stop' = 'switch'): Promise<Stopped[]> => {
            const stopped = await stopAll(how);
            await then();
            return stopped;
        },
        [stopAll],
    );

    // <html lang> is DERIVED from the resolved language, here, and nowhere else.
    // The attribute layout.tsx renders is a prerender placeholder: this is a
    // static export, so every visitor is served the same `lang="ja"` regardless
    // of who they are. lib/i18n resolves the real language from the browser at
    // module import, which fixes the COPY but not the attribute — that kept lying
    // to screen readers and to browser translation while the only other write
    // was inside the ja|en switch, which has since gone (tsunagi-m-ux §13).
    // It runs in an effect rather than at import time so it lands after
    // hydration and cannot be mistaken for a mismatch on the <html> element
    // React itself rendered.
    useEffect(() => {
        document.documentElement.lang = lang;
    }, [lang]);

    useEffect(() => {
        loadEcuIndex().then(setEcuIndex).catch((e: Error) => setCatalogError(e.message));
    }, []);

    useEffect(() => {
        let cancelled = false;
        loadEcuCatalog(ecuId)
            .then((c) => {
                if (cancelled) return;
                setLoaded({ id: ecuId, catalog: c });
                // Clear it. Without this a single transient failure — a file
                // being rewritten under a dev server, a dropped request —
                // latched the notice line for the rest of the session, so the
                // one place a REAL error would appear was already occupied by a
                // stale one that had since fixed itself.
                setCatalogError(null);
            })
            .catch((e: Error) => {
                if (!cancelled) setCatalogError(e.message);
            });
        return () => {
            cancelled = true;
        };
    }, [ecuId]);

    // The job views' selection, and the two side tables that describe it. Both
    // load lazily and BOTH may legitimately be absent: only SMG II has guided
    // procedures, and DSC has no unambiguous telegram for any of its 48 jobs.
    // A missing table degrades the panel to "not established", never breaks it.
    // Keyed by module rather than cleared from an effect: switching modules must
    // drop the selection, and deriving that is both simpler and impossible to
    // get out of sync with a cascading render.
    const [clearOpen, setClearOpen] = useState(false);
    const [selection, setSelection] = useState<{ ecuId: string; job: CatalogJob } | null>(null);
    // A SERVICE job that drives something waits for this confirmation (the owner's rule, 2026-11-15).
    const [serviceGate, setServiceGate] = useState<{ job: CatalogJob; verdict: Extract<RunVerdict, { allowed: true }>; argValues?: Record<string, string> } | null>(null);
    const selectedJob = selection?.ecuId === ecuId ? selection.job : null;
    const selectJob = useCallback((job: CatalogJob) => setSelection({ ecuId, job }), [ecuId]);

    // The three doors out of "this ECU, right now". Each one releases first.
    const disconnect = useCallback(() => void releaseThen(link.disconnect, 'stop'), [releaseThen, link.disconnect]);
    const changeEcu = useCallback((id: string) => void releaseThen(() => setEcuId(id)), [releaseThen]);
    const changeTab = useCallback(
        (next: Tab) => {
            const go = () => {
                // A tab of the other mode switches the mode with it (the assistant's monitoring_display).
                lastTab.current[TAB_MODE[next]] = next;
                setMode(TAB_MODE[next]);
                setTab(next);
                setScreenNotice(null);
            };
            // ACTUATOR is where what is on is shown and stopped: going there keeps it on. Any other tab
            // stops it first, and says so (IJ05).
            if (next === 'actuator') return go();
            void releaseThen(go);
        },
        [releaseThen],
    );

    /**
     * DIAGNOSIS's ALL MODULES choice (below); the module switch clears it, so the screen shows the module.
     * The app opens on it (operator, 2026-11-13: the default is ALL MODULES, not MSS54); the link still
     * opens for `ecuId`, which the scan reaches every address through.
     */
    const [allModules, setAllModules] = useState(true);

    /**
     * The assistant's module switch (operator, 2026-11-01: "in AI mode the AI switches modules too").
     *
     * The link opens for one module — its address is latched at CONNECT — so a switch under an open
     * link is the screen's own three steps: DISCONNECT, the new module, CONNECT again through the
     * same door (the cable already allowed on this device, or PRACTICE). Never while a read, a
     * recording or a PROBE run is going. Null when done; otherwise why not.
     */
    const switchModule = useCallback(
        async (id: string): Promise<{ reason: string | null; stopped: Stopped[] }> => {
            const no = (reason: string) => ({ reason, stopped: [] as Stopped[] });
            const entry = ecuIndex?.modules.find((m) => m.id === id);
            if (!entry) return no(`There is no module ${id}. monitoring_catalog and monitoring_scan name them.`);
            // A module the car's IDENT ruled out at its address is not put on the screen (SC10 F01).
            const known = identifiedAt(entry.address, link.fitment, link.scan);
            if (known && known.moduleId !== id) return no(variantRefusal({ state: 'ruledOut', address: entry.address, hex: `0x${entry.address.toString(16).toUpperCase().padStart(2, '0')}`, other: known.moduleId ? (moduleName(ecuIndex, known.moduleId) ?? known.moduleId) : (known.sgbd ?? '?') }, entry.name_en || id)!);
            // The screen shows the module, not the last scan's list (operator, 2026-11-13: after a scan
            // the switch said smg2 and the screen stayed on ALL MODULES).
            if (id === ecuId) {
                setAllModules(false);
                return { reason: null, stopped: [] };
            }
            if (link.state === 'busy' || link.state === 'connecting') return no('A read is in flight. Ask again in a moment.');
            if (link.state === 'logging') return no('A recording or a PROBE run is going. Stop it first (read back, then monitoring_stop_log).');
            const was = link.state === 'connected' ? link.mode : null;
            const next = moduleProtocol(id, entry.address, await loadTelegrams(id));
            // What is on is stopped before the switch, and said (IJ05).
            const stopped = await releaseThen(async () => {
                if (was) await link.disconnect();
                setAllModules(false);
                setEcuId(id);
            });
            if (!was) return { reason: null, stopped };
            if (was === 'practice') {
                await link.connect('practice', false, next);
                return { reason: null, stopped };
            }
            return { reason: await link.reconnectPermitted(next), stopped };
        },
        [ecuIndex, ecuId, link, releaseThen],
    );

    /**
     * ALL MODULES — DIAGNOSIS's first choice on the module select (operator, 2026-11-01). READ then
     * reads every module's fault memory, one address at a time (lib/probe/scan); the link stays
     * open for the module it was opened for, because the scan reaches every address on the one
     * K-line. The other tabs need one module, so they keep showing it.
     */
    const scopeAll = allModules && tab === 'diagnosis';
    // The fault whose six questions MULTI shows (views/shared/FaultDetail; canvas M2, M3, N1). A new read, another
    // module or another tab puts MULTI back to what it shows with none chosen.
    const [faultPick, setFaultPick] = useState<{ f: FaultShown; on: readonly unknown[] } | null>(null);
    const faultOn = [ecuId, scopeAll, tab, link.faults, link.rawFaults, link.scan];
    const faultShown = faultPick && faultPick.on.every((x, i) => x === faultOn[i]) ? faultPick.f : null;
    // The header names the module the link is on, the part before its parenthesis (design v20: no IDENT bytes).
    const headerModule = useMemo(() => (moduleName(ecuIndex, ecuId) ?? ecuId).split(' (')[0], [ecuIndex, ecuId]);
    const faultDetail = useMemo(
        () => ({ shown: faultShown, show: (f: FaultShown) => setFaultPick({ f, on: [ecuId, scopeAll, tab, link.faults, link.rawFaults, link.scan] }) }),
        [faultShown, ecuId, scopeAll, tab, link.faults, link.rawFaults, link.scan],
    );
    const [scanOpen, setScanOpen] = useState<string | null>(null);
    const ledgerRef = useRef(ledger);
    useEffect(() => {
        ledgerRef.current = ledger;
    }, [ledger]);
    const startScan = useCallback(async (): Promise<{ addresses: number } | string> => {
        if (link.state !== 'connected') return `The link is ${link.state}; a scan starts from connected and idle.`;
        if (!ecuIndex) return 'The module index has not loaded yet.';
        const targets = await loadScanTargets(ecuIndex);
        setAllModules(true);
        setScanOpen(null);
        void link.scanAll(targets, () => ledgerRef.current);
        return { addresses: targets.length };
    }, [ecuIndex, link]);
    // The text of the one module the scan decodes, whichever module the link is for.
    const [mss54Catalog, setMss54Catalog] = useState<EcuProfile | null>(null);
    useEffect(() => {
        if (scopeAll && !mss54Catalog) void loadEcuCatalog('mss54').then(setMss54Catalog).catch(() => {});
    }, [scopeAll, mss54Catalog]);
    const chooseModule = useCallback(
        (id: string) => {
            if (id === ALL_MODULES) return setAllModules(true);
            setAllModules(false);
            if (id !== ecuId) changeEcu(id);
        },
        [ecuId, changeEcu],
    );
    // OPEN under the scan: the chosen row's module on the screen. A shared address has more than one
    // SGBD and is chosen on the select instead.
    const scanOpenModule = scopeAll && scanOpen ? (link.scan?.results.find((x) => x.address === scanOpen)?.modules ?? []) : [];
    const openScanned = useCallback(
        (id: string) => {
            setAllModules(false);
            if (id === ecuId) return;
            if (link.state === 'connected') void switchModule(id);
            else changeEcu(id);
        },
        [ecuId, link.state, switchModule, changeEcu],
    );

    /**
     * RELOAD — the header's last link from 900 up, the M menu's strip below it.
     *
     * The app needs its own: pull-to-refresh is off (globals.css), and installed it has no browser
     * chrome, so without this a phone had no way to reload at all (tsunagi-m-mobile §2). It reloads
     * into the newest build the worker has fetched, not the one cached (hooks/useAppUpdate).
     *
     * A fourth door out of "this ECU, right now", so it releases first, like the other three. And
     * it asks first exactly when a reload loses something — a link, or a read or a run that is not
     * kept anywhere (in the ACW build, not saved) — and not otherwise (tsunagi-m-chrome §1). A
     * write still in flight meets useUnloadGuard's own prompt as well, which is the point of it.
     */
    const reloading = useUpdateRunning();
    // What a reload would cut right now, for an update that has waited since it was asked for.
    const inUseRef = useRef<'no' | 'linked' | 'recording'>('no');
    useEffect(() => {
        inUseRef.current = link.state === 'logging' || probe.progress !== null ? 'recording' : link.state === 'disconnected' ? 'no' : 'linked';
    });
    const reload = useCallback(() => {
        if (reloading) return;
        // With the journal, what was read is already on the device as it happened (lib/sync/journalStore)
        // and MEMORY shows it again after the reload: only an open link is lost then.
        // A recording or a PROBE run is not cut by an update (SC11 step 4): said in the app, not in a
        // browser dialog a head unit draws badly, and nothing else happens until it is stopped.
        if (link.state === 'logging' || probe.progress !== null) {
            setScreenNotice(t.reload_stopRecordingFirst);
            return;
        }
        const loses = link.state !== 'disconnected' || (!sessionsEnabled && (link.faults !== null || datalog.samples.length > 0));
        if (loses && !window.confirm(t.reload_confirm)) return;
        // The new build opens on the tab this one was on (SC11: DATALOG, not DIAGNOSIS).
        rememberTab(tab);
        // The download can take minutes, and the link may be opened meanwhile (by voice): then the press no
        // longer covers what the reload would cut. A link that was open at the press was agreed to above.
        const linked = link.state !== 'disconnected';
        const mayReload = () => inUseRef.current === 'no' || (linked && inUseRef.current === 'linked');
        void releaseThen(() => reloadForUpdate({ mayReload }));
    }, [reloading, link.state, probe.progress, link.faults, datalog.samples.length, sessionsEnabled, t, releaseThen, tab]);

    // Back on the tab the page was on before an update reloaded it (once, on the first load after it).
    useEffect(() => {
        const back = takeRememberedTab();
        if (back) changeTab(back);
    }, [changeTab]);

    // The M menu (components/MobileMenu.tsx), below 900 only. `menuDrag` is where the press that
    // opened it landed, while it is still down: the sheet reads it to carry that press on into a
    // pick, and clears it itself, since the scrim covers the button before its pointerup can.
    const [menuOpen, setMenuOpen] = useState(false);
    const [menuDrag, setMenuDrag] = useState<{ x: number; y: number } | null>(null);
    const clearMenuDrag = useCallback(() => setMenuDrag(null), []);
    const install = useInstallPrompt();
    const tabLabels = useTabLabels();

    const [jobText, setJobText] = useState<JobTextTable | null>(null);
    const [hydraulics, setHydraulics] = useState<DscHydraulics | null>(null);

    useEffect(() => {
        // Every job agreed ahead, a slice at a time (SMG II's took the head unit silent for more than 20 s
        // when its rows agreed them all at once, 2026-12-17).
        let live = true;
        void loadTelegrams(ecuId).then(async (table) => {
            if (!live) return;
            setFirstTelegrams({ of: ecuId, table });
            const t = await loadAgreedTelegrams(ecuId);
            if (!live) return;
            setTelegrams(t);
            setTelegramsOf(ecuId);
        });
        void loadJobText(ecuId).then(setJobText);
        void loadDscHydraulics(ecuId).then(setHydraulics);
        return () => {
            live = false;
        };
    }, [ecuId]);

    useEffect(() => {
        void loadSmg2Workflows().then(setWorkflows);
    }, []);

    // PRACTICE is a MODE the hub then connects in, not a second connect button.
    // As a button beside CONNECT it was a fork with no stated default; as a
    // checkbox the hub reads CONNECT either way and the box says which link you
    // will get — which is also why it is disabled once a session is open.
    const [practiceArmed, setPracticeArmed] = useState(false);
    // PRACTICE's simulated engine (lib/practiceCar): jobs whose SGBD asks for the engine stopped are practised with it off.
    const [practiceEngineOn, setPracticeEngineOn] = useState(true);
    const practiceEngine = useMemo(
        () => ({
            running: practiceEngineOn,
            onChange: (v: boolean) => {
                practiceCar.engineRunning = v;
                setPracticeEngineOn(v);
            },
        }),
        [practiceEngineOn],
    );
    const [faultOpen, setFaultOpen] = useState(false);
    const [creditsOpen, setCreditsOpen] = useState(false);

    // The SMG II guided procedure. It is a DIALOG rather than a send, because
    // the ECU's own comments describe a sequence — stop before start, a status
    // read by re-asking, up to sixteen minutes with the clutch energised — and
    // the hub cannot express any of that. `lib/procedureRun` holds the protocol.
    const [wizardOpen, setWizardOpen] = useState(false);
    // The assistant started the procedure on the owner's spoken OK (monitoring_procedure): the dialog
    // takes the word as the ticks and runs it, through the same gate as its START.
    const [wizardAssistant, setWizardAssistant] = useState<{ ownerSaid: string; gear?: number } | null>(null);
    const startProcedure = useCallback(
        (job: CatalogJob, ownerSaid: string, gear?: number) => {
            selectJob(job);
            changeTab('service');
            setWizardAssistant({ ownerSaid, gear });
            setWizardOpen(true);
        },
        [selectJob, changeTab],
    );
    const procedure = selectedJob ? procedureForJob(selectedJob, workflows) : null;
    // How the last procedure ended, for the assistant (monitoring_status `lastProcedure`, IJ F10, SC08 F08).
    const [lastProcedure, setLastProcedure] = useState<ProcedureEnd | null>(null);

    // The one-time acknowledgement, read from storage as an external store so
    // the prerender is dialog-free and nothing flashes at a reader who agreed
    // months ago. `lib/disclaimer` explains why it is not a state-plus-effect.
    const agreed = useSyncExternalStore(
        disclaimerStore.subscribe,
        disclaimerStore.snapshot,
        disclaimerStore.serverSnapshot,
    );
    // The preview's notice of what it sends rides in the same dialog, and holds it up on its own
    // key (lib/previewNotice). Only in the build that carries app-variant=preview, which is the
    // build that sends: `next dev` shows MEMORY but sends nothing, so it has nothing to disclose
    // and its dialog is production's.
    const preview = useBuildVariant() === 'preview';
    // ACW takes a newer build by itself, once nothing would be lost by the reload (lib/adoptBuild):
    // the build downloaded, the link down for a minute and nothing unsaved. Production makes no request of its own, so
    // it never learns a build waits; there RELOAD is pressed, as before.
    //
    // Not while the sign-in has lapsed (lib/signInLapse). Nothing new can arrive then, so nothing
    // says one waits — not the facade to the assistant, and not this swap, which would race the trip
    // through the gate below for the same idle minute. The check after that trip finds the build again.
    const signIn = useSignIn();
    const updateWaiting = useAppUpdate(undefined, preview) && !signInLapsed(signIn);
    useEffect(() => {
        // Not held by an episode not kept: the journal wrote it as it happened, and MEMORY still has it
        // after the reload. Held, the head unit sat on an old build for days (owner, 2026-11-13).
        if (!preview || !updateWaiting || link.state !== 'disconnected' || (!sessionsEnabled && sessions.unsaved) || reloading) return;
        const since = Date.now();
        let idle = true;
        let t: ReturnType<typeof setTimeout>;
        const look = () => {
            const go = shouldAdoptBuild({ waiting: true, linkState: 'disconnected', disconnectedSince: since, now: Date.now(), unsaved: false, updating: false });
            // Not downloaded yet: nothing is reloaded, and the idle page looks again.
            void (go ? adoptDownloaded(() => idle) : Promise.resolve(false)).then((gone) => {
                if (!gone && idle) t = setTimeout(look, ADOPT_RETRY_MS);
            });
        };
        t = setTimeout(look, ADOPT_AFTER_DISCONNECTED_MS);
        return () => {
            idle = false;
            clearTimeout(t);
        };
    }, [preview, updateWaiting, link.state, sessionsEnabled, sessions.unsaved, reloading]);

    // The sign-in lapsed: ACW goes through the gate again by itself when that costs nothing — the
    // idle minute the swap above waits for, a network, a clock the server agrees with, and no trip
    // from this tab in the last ten minutes (lib/signInLapse `lapseAction`). Otherwise the header
    // says so, with SIGN IN AGAIN while that can be pressed: no link and a network, as on MEMORY,
    // asking first when something unsaved would go with the page.
    const online = useOnline();
    const { reauth, unsaved } = sessions;
    useEffect(() => {
        if (!preview || signIn !== 'lapsed' || link.state !== 'disconnected') return;
        const since = Date.now();
        const t = setTimeout(() => {
            const now = Date.now();
            const act = lapseAction({ signIn, linkState: link.state, disconnectedSince: since, now, unsaved, updating: reloading, online, guardOpen: repassAllowed(now) });
            if (act === 'repass' && markRepass(now)) reauth();
        }, REPASS_AFTER_DISCONNECTED_MS);
        return () => clearTimeout(t);
    }, [preview, signIn, link.state, unsaved, reloading, online, reauth]);
    const [reauthOpen, setReauthOpen] = useState(false);
    const startReauth = useCallback(() => (unsaved ? setReauthOpen(true) : reauth()), [unsaved, reauth]);
    const canReauth = preview && signIn === 'lapsed' && link.state === 'disconnected' && online;

    const noticeAcknowledged = useSyncExternalStore(
        previewNoticeStore.subscribe,
        previewNoticeStore.snapshot,
        previewNoticeStore.serverSnapshot,
    );
    const firstRun = firstRunDialogUp({ agreed, preview, noticeAcknowledged });

    // The ACW build is open to everyone (operator, 2026-12-02): who is signed in is the gate's answer,
    // asked once here when the notice is acknowledged (lib/sync/ownerApi `sendGate`, which publishes it
    // to lib/signInState), and again before every send and on each update check of a device that has
    // been signed in. Nothing is sent before the notice. The tables' loader asks the same question
    // once on its own, before it reads the first table (lib/ecuDataAccess), so a visitor's page asks
    // for no table it would be refused.
    useEffect(() => {
        if (preview && noticeAcknowledged) void sendGate();
    }, [preview, noticeAcknowledged]);

    // ASSISTANT: the owner's assistant reaching this tab through TSUNAGI///Matrix (ACW only, off
    // until switched on on this device). The facade is what the tools may reach — the screen's own
    // controls, never a run.
    const buildId = useBuildId();
    // The group rules (which addresses the IDENT decides), and the owner's answers for the others.
    const [variantRules, setVariantRules] = useState<VariantRules | null>(null);
    useEffect(() => {
        void loadVariantRules().then(setVariantRules);
    }, []);
    const [variantChoices, setVariantChoices] = useState<VariantChoices>({});
    useEffect(() => {
        // eslint-disable-next-line react-hooks/set-state-in-effect -- read once from the device after hydration
        setVariantChoices(readChoices(typeof localStorage === 'undefined' ? null : localStorage));
    }, []);
    const car = carKey(link.scan?.vin?.vinShort ?? null);
    const variantOf = useCallback(
        (id: string) => {
            const entry = ecuIndex?.modules.find((m) => m.id === id);
            if (!entry) return { state: 'ok' as const };
            const candidates = (ecuIndex?.modules ?? []).filter((m) => m.address === entry.address).map((m) => ({ id: m.id, name: m.name_en || m.name || m.id, nameJa: m.name || m.name_en || m.id }));
            return variantState({
                moduleId: id,
                address: entry.address,
                candidates,
                hasRule: !!variantRules && !!ruleFor(variantRules, entry.address),
                identified: identifiedAt(entry.address, link.fitment, link.scan),
                chosen: choiceFor(variantChoices, car, entry.address),
                silent: silentAt(entry.address, link.scan),
                nameOf: (m) => moduleName(ecuIndex, m) ?? m,
            });
        },
        [ecuIndex, variantRules, link.fitment, link.scan, variantChoices, car],
    );
    const confirmVariant = useCallback(
        (address: number, moduleId: string) => {
            setVariantChoices((all) => {
                const next = withChoice(all, car, address, moduleId);
                try {
                    localStorage.setItem(VARIANT_CHOICE_KEY, JSON.stringify(next));
                } catch {
                    /* kept for this page only */
                }
                return next;
            });
        },
        [car],
    );
    // A set the assistant chose, put on its ACTUATOR row.
    const [actuatorPick, setActuatorPick] = useState<{ moduleId: string; jobId: string; args: readonly string[] | null; at: number } | null>(null);
    const pickSet = useCallback((moduleId: string, jobId: string, args: readonly string[] | null) => setActuatorPick({ moduleId, jobId, args, at: Date.now() }), []);
    const variantUnconfirmed = useCallback(
        (id: string) => variantRefusal(variantOf(id), moduleName(ecuIndex, id) ?? id),
        [variantOf, ecuIndex],
    );
    // The owner's words, recorded by the assistant where the screen's choice goes (monitoring_variant, D2).
    const recordVariant = useCallback(
        (id: string): { ok: true; address: number } | { ok: false; reason: string } => {
            const entry = ecuIndex?.modules.find((m) => m.id === id);
            if (!entry) return { ok: false, reason: `${id} is not a module of this app.` };
            const v = variantOf(id);
            if (v.state === 'ruledOut' && !v.absent) return { ok: false, reason: variantRefusal(v, moduleName(ecuIndex, id) ?? id)! };
            if (v.state === 'ok' && choiceFor(variantChoices, car, entry.address) !== id) {
                return { ok: false, reason: `Which module answers at 0x${entry.address.toString(16).toUpperCase().padStart(2, '0')} is not the owner's to say: its IDENT decides, or no other module of this app shares it.` };
            }
            confirmVariant(entry.address, id);
            return { ok: true, address: entry.address };
        },
        [ecuIndex, variantOf, variantChoices, car, confirmVariant],
    );
    const variantLine = (v: Exclude<VariantState, { state: 'ok' }>) =>
        v.state === 'ruledOut' ? (v.absent ? t.variant_absent(v.hex) : t.variant_ruledOut(v.hex, v.other)) : t.variant_ask(v.hex, decidedByYear(v.candidates));

    // Modules the car's IDENT (or the owner) ruled out at their address: not offered on the select (SC10 F01).
    const ruledOutModules = useMemo(
        () => new Set((ecuIndex?.modules ?? []).filter((m) => m.id !== ecuId && variantOf(m.id).state === 'ruledOut').map((m) => m.id)),
        [ecuIndex, ecuId, variantOf],
    );

    // 落ちた記録 (lib/crashRecord): footprints while this page lives, and the pages before it that died
    // without closing, found once as it opens. ACW only, like the failure notes: production keeps nothing.
    const crash = useCrashRecord(sessionsEnabled, {
        screen: tab,
        module: ecuId,
        practice: link.mode === 'practice',
        build: buildId,
        linkState: link.state,
        scanning: link.scanProgress !== null,
        probing: probe.progress !== null,
        procedure: wizardOpen && selectedJob ? selectedJob.id : null,
        armedJob: [...arming.armed.values()][0]?.jobId ?? null,
    });
    const facade = useMonitoringFacade({ link, ecuId, ecuIndex, catalog, target, ledger, datalog, sessions, probe, probeSessions, mode, tab, changeTab, showPane: setPane, selectJob, arming, startProcedure, workflows, switchModule, startScan, updateWaiting, allModules: scopeAll, syncInvestigations, defaultDevice: t.assistant_defaultDevice, noteSentOnce, pickSet, variantUnconfirmed, recordVariant, leftRunning, lastProcedure, crashes: crash.summary, windowUp: wide ? 'both' : pane, jobRows: { all: moduleRows, filter: rowFilter, setFilter: setRowFilter, lang: lang === 'en' ? 'en' : 'ja' } });
    // The end-to-end scenarios' door to the same tools (lib/e2e): a test build only.
    useE2EDoor(facade);
    // The assistant reaches this tab only for a signed-in owner (lib/signInState `bridgeMayAsk`): an ACW
    // visitor's tab asks for no ticket. `needs` says which is missing, for the words on screen.
    const bridgeNeeds = !preview ? null : !noticeAcknowledged ? 'notice' : bridgeMayAsk(signIn, signedInBefore()) ? null : 'signIn';
    const assistant = useAssistantBridge({
        allowed: preview && bridgeNeeds === null,
        needs: bridgeNeeds,
        facade,
        hello: { build: buildId || null, variant: preview ? 'preview' : null },
        defaultDevice: t.assistant_defaultDevice,
        carLinked: link.state !== 'disconnected' && link.state !== 'connecting',
    });

    /**
     * MODE, pressed in HUB's corner. PROBE is the assistant's mode: from the screen it is chosen with
     * AI on, and otherwise the notice line says so. Each mode opens on the tab it was last on.
     */
    const switchMode = useCallback(
        (next: Mode) => {
            if (next === mode) return;
            if (next === 'probe' && !assistant.on) {
                setScreenNotice(t.mode_probeLocked);
                return;
            }
            changeTab(lastTab.current[next]);
        },
        [mode, assistant.on, t, changeTab],
    );

    // One verdict, computed once, used by the hub AND by the panel. They used to
    // reason about runnability separately, which is how a control that says it
    // can fire ends up beside a panel that says it cannot.
    const runVerdict: RunVerdict | null =
        tab === 'service' && selectedJob
            ? link.mode === 'practice'
                ? mayActuate(selectedJob, bestTelegram(telegrams, selectedJob.id), ledger, { moduleId: ecuId, mode: 'practice', motion: link.motion, group: moduleGroup })
                : mayRun(selectedJob, bestTelegram(telegrams, selectedJob.id), ledger, { moduleId: ecuId, motion: link.motion, group: moduleGroup })
            : null;


    // Two pure deciders, wired to this app's glyphs and strings in one hook —
    // `lib/hub` for the link's tiers, `lib/viewHub` for the view's.
    const armedNow = useNow(arming.anyArmed ? 500 : null);
    const armedLine = (() => {
        const e = [...arming.armed.values()][0];
        if (!e) return null;
        const p = partName(e.moduleId ?? ecuId, catalog?.jobs.find((j) => j.id === e.jobId) ?? { id: e.jobId }, e.args, workflows);
        const left = e.timeoutS ? Math.min(e.timeoutS, Math.max(0, Math.ceil((e.at + e.timeoutS * 1000 - armedNow) / 1000))) : null;
        return t.actuator_hubLine(lang === 'en' ? p.en : p.ja, left);
    })();
    // ACTUATOR's row chosen in its list: the ring's RUN presses it (canvas M7). The panel says whether one
    // that may go now is chosen, and puts its press in the ref.
    // The >_ log says each module by its short name (lib/logWords; canvas N4).
    const logName = useCallback(
        (id: string) => {
            const m = ecuIndex?.modules.find((x) => x.id === id);
            return m ? (lang === 'ja' ? m.name || m.name_en : m.name_en || m.name).split(/\s*[（(]/)[0] : null;
        },
        [ecuIndex, lang],
    );
    // MEMORY's crash record opened on MULTI (canvas N5).
    const [crashShown, setCrashShown] = useState<CrashRecord | null>(null);
    const actuatorRunRef = useRef<(() => void) | null>(null);
    const [actuatorAvailable, setActuatorAvailable] = useState(false);
    const actuatorHub = useMemo(
        () => ({ setRun: (press: (() => void) | null) => { actuatorRunRef.current = press; }, onAvailable: setActuatorAvailable }),
        [],
    );
    const { hub, notice } = useHub({
        tab,
        link,
        datalog,
        practiceArmed,
        ecuId,
        target,
        selectedJob,
        runVerdict,
        catalogError,
        tablesLocked,
        openProcedure: procedure ? () => setWizardOpen(true) : undefined,
        confirmRun: () => {
            // Which module answers at this address is the IDENT's, or the owner's to say on ACTUATOR, first.
            const v = variantOf(ecuId);
            if (v.state !== 'ok') return setScreenNotice(variantLine(v));
            if (selectedJob && runVerdict?.allowed) setServiceGate({ job: selectedJob, verdict: runVerdict });
        },
        probe: probe.progress ? { progress: probe.progress, stop: probe.stop, moduleName: (id) => moduleName(ecuIndex, id) ?? id } : undefined,
        scan: scopeAll ? { run: () => void startScan(), progress: link.scanProgress } : undefined,
        // ACTUATOR with a part on: the ring is its STOP; what and how long are the notice line's (onLine).
        // While a part is on, the ring is its STOP and the line under it says which part and the seconds left (design N2).
        memory: tab === 'memory' && sessionsEnabled ? { save: sessions.content && sessions.busy === null ? () => void sessions.save() : null } : undefined,
        rowRun:
            (tab === 'adaptation' || tab === 'datalog') && selectedJob && !hasDecoder(ecuId)
                ? (() => {
                      const r = moduleRows?.rows.find((x) => x.job === selectedJob.id && x.tab === tab);
                      return r && (r.when === 'moving' || r.when === 'parked') && link.state === 'connected' ? () => runRow(r.job) : null;
                  })()
                : null,
        actuator: tab === 'actuator' ? { on: arming.anyArmed, stop: () => void stopAll('stop'), line: armedLine ?? undefined, run: actuatorAvailable ? () => actuatorRunRef.current?.() : null } : undefined,
        probeRun:
            tab === 'probe' && probeSessions.current
                ? { runnable: probeSessions.runnable, run: () => void probe.start(probeSessions.current ?? undefined) }
                : undefined,
    });
    // The notice line, one sentence, in this order: what the screen owes for a press; the line lost; the
    // car refusing at the wire (measured: km/h, volts — IJ02, IJ03); what is on and its seconds left;
    // what was just stopped and how; what a page before this one left on; then the hub's own.
    const ticking = useNow(arming.anyArmed ? 500 : null);
    const partJa = (moduleId: string | undefined, jobId: string, args?: readonly string[]) =>
        partName(moduleId ?? ecuId, catalog?.jobs.find((j) => j.id === jobId) ?? { id: jobId }, args, workflows)[lang === 'en' ? 'en' : 'ja'];
    const onLine = (() => {
        const on = [...arming.armed.values()][0];
        if (!on) return null;
        const left = on.timeoutS ? Math.min(on.timeoutS, Math.max(0, Math.ceil((on.at + on.timeoutS * 1000 - ticking) / 1000))) : null;
        return t.actuation_running(partJa(on.moduleId, on.jobId, on.args), left);
    })();
    const stopLine = stopNotice?.length
        ? (() => {
              const s = stopNotice[0];
              return stopSentence(s, partJa(s.entry.moduleId, s.entry.jobId, s.entry.args), t);
          })()
        : null;
    // A stop nobody answered is not news of something done.
    const stopTone = stopNotice?.[0] && !stopNotice[0].confirmed ? ('warn' as const) : ('info' as const);
    const sentLine = sentOnce ? t.actuation_sentOnce(partJa(sentOnce.moduleId, sentOnce.jobId, sentOnce.args ?? undefined)) : null;
    // A page before this one died without closing: said once, until the owner moves to another tab or connects.
    const [crashSeenOn, setCrashSeenOn] = useState<Tab | null>(null);
    if (crash.notice) {
        if (crashSeenOn === null) setCrashSeenOn(tab);
        else if (crashSeenOn !== tab || link.state === 'connected') {
            crash.dismiss();
            setCrashSeenOn(null);
        }
    }
    const crashLine = crash.notice ? (({ when, doing }) => t.crash_notice(when, doing))(crashText(crash.notice, t)) : null;
    const crashPinned = crash.found.length ? (({ when, what }) => t.crash_logLine(when, what))(crashText(crash.found[crash.found.length - 1], t)) : null;
    const crashReopened = crash.found.length ? t.crash_reopened(crashText(crash.found[crash.found.length - 1], t).when) : null;
    const leftLine = leftRunning.length ? t.actuation_leftRunning(partJa(leftRunning[0].moduleId ?? undefined, leftRunning[0].jobId, leftRunning[0].args ?? undefined), leftRunning[0].ecuTimeoutS ?? null) : null;
    // A tab of jobs that wait for the car to stop, while the DME says it moves: the ring waits, and says why (canvas N2).
    const kmh = link.vehicleState?.speedKmh ?? null;
    const movingLine = link.state === 'connected' && link.motion === 'moving' && (tab === 'adaptation' || tab === 'service' || tab === 'actuator') ? t.hub_moving(kmh) : null;
    const shownNotice = screenNotice
        ? { text: screenNotice, tone: 'warn' as const }
        : link.reconnecting
          ? { text: t.link_reconnecting, tone: 'info' as const }
        : link.lineLost
          ? { text: t.link_lost, tone: 'error' as const }
          : link.notSent
            ? { text: notSentLine(link.notSent, t), tone: 'error' as const }
            : onLine
              ? { text: onLine, tone: 'info' as const }
              // On ACTUATOR a stop just made outranks the car moving: what the press did is said first (U4, IJ12).
              : tab === 'actuator' && stopLine
                ? { text: stopLine, tone: stopTone }
              : movingLine
                ? { text: movingLine, tone: 'info' as const }
              : stopLine
                ? { text: stopLine, tone: stopTone }
                : sentLine
                  ? { text: sentLine, tone: 'info' as const }
                : leftLine
                  ? { text: leftLine, tone: 'warn' as const }
                  : crashLine
                    ? { text: crashLine, tone: 'warn' as const }
                    // MEMORY's SAVE and SYNC say how they went here, the line a press's outcome is kept in (canvas M8; tsunagi-m-ux §17).
                    : tab === 'memory' && sessions.notice
                      ? { text: sessions.notice.text, tone: sessions.notice.tone === 'ok' ? ('info' as const) : sessions.notice.tone }
                    : notice;

    // The open CO-WORK record's plan, shown beside a recording on DATALOG (its captures watched there too).
    const { entries: probeEntries, current: probeCurrent } = probeSessions;
    const datalogPlan = useMemo(() => {
        if (!probeCurrent) return null;
        const plan = currentPlan(probeEntries.filter((e) => e.sessionId === probeCurrent)).plan;
        return plan ? { at: plan.at, steps: plan.body.steps } : null;
    }, [probeEntries, probeCurrent]);

    /**
     * A row's press, on any job tab (components/JobRows): the same gate the row's word came from
     * (lib/rows `verdictFor`), asked again now. A read goes at once; anything that does something waits
     * for the confirmation with its read-back (GateDialog), as SERVICE's RUN did. A row whose values
     * were chosen on it goes with the frame its own code and EdiabasLib build alike for that set.
     */
    const runRow = (jobId: string, choice?: AgreedChoice) => {
        const job = catalog?.jobs.find((j) => j.id === jobId);
        if (!job || !catalog) return;
        selectJob(job);
        const place = placeOf(ecuId, job, { group: catalog.group, telegram: bestTelegram(telegrams, job.id) });
        if (place.tab === null) return;
        const ctx = { telegrams, ledger, motion: link.motion, mode: link.mode, moduleId: ecuId, group: catalog.group };
        const v: RunVerdict = choice
            ? place.tab === 'actuator' || link.mode === 'practice'
                ? mayActuate(job, telegramOfAgreed(choice.start), ledger, { moduleId: ecuId, mode: link.mode, motion: link.motion, group: catalog.group, args: choice.start.args, agreed: choice.start })
                : mayRun(job, telegramOfAgreed(choice.start), ledger, { moduleId: ecuId, motion: link.motion, group: catalog.group, args: choice.start.args, agreed: choice.start })
            : verdictFor(place.tab, job, ctx);
        if (!v.allowed) return setScreenNotice(t.runBlock[v.reason]);
        if (v.actuation) {
            // Which module answers at this address is the IDENT's, or the owner's to say, first.
            const variant = variantOf(ecuId);
            if (variant.state !== 'ok') return setScreenNotice(variantLine(variant));
            return setServiceGate({ job, verdict: v, argValues: choice?.values });
        }
        void link.runRead(job.id, v.telegram.hex, v.requires, undefined, readFramesOf(v));
    };
    const shownRows = (tab: Tab) => (isJobTab(tab) ? rowsOn(moduleRows, tab, rowFilter) : []);
    const rowTotals = useMemo(() => tabCounts(moduleRows), [moduleRows]);
    const rowProps = (rowTab: 'diagnosis' | 'datalog' | 'adaptation' | 'service' | 'actuator') =>
        catalog
            ? {
                  profile: catalog,
                  rows: shownRows(rowTab),
                  total: rowTotals[rowTab].total,
                  filter: rowFilter,
                  values: rowValues,
                  selectedId: selectedJob?.id ?? null,
                  onSelect: (id: string) => {
                      const job = catalog.jobs.find((j) => j.id === id);
                      if (!job) return;
                      selectJob(job);
                      // SERVICE draws the chosen job in MULTI (its frame, its verdict, its steps).
                      if (rowTab === 'service') showDetail();
                  },
                  onRun: runRow,
                  busy: link.state !== 'connected',
                  refusedNow: link.notSent?.what ?? null,
              }
            : null;

    const panes: Record<Tab, React.ReactNode> = {
        diagnosis: scopeAll ? (
            <ScanList
                run={link.scan}
                progress={link.scanProgress}
                index={ecuIndex}
                mss54={mss54Catalog}
                selected={scanOpen}
                onSelect={setScanOpen}
                idleHint={link.state === 'disconnected' ? t.start_hint : undefined}
                ownerChose={(address) => choiceFor(variantChoices, car, address)}
                linkModule={ecuId}
            />
        ) : (
            <DiagnosisView faults={link.faults} rawFaults={link.rawFaults} catalog={catalog} jobRows={rowProps('diagnosis')} />
        ),
        datalog: <DatalogView datalog={datalog} plan={datalogPlan} mss54={hasDecoder(ecuId)} jobRows={rowProps('datalog')} active={tab === 'datalog'} />,
        adaptation: (
            <AdaptationView
                blocks={link.adaptations}
                native={{ scope: String((link.scanLive && link.scan?.startedAt) || 'unscanned'), ready: link.state === 'connected' && !!link.scan && link.scanLive,
                    read: id => catalog ? link.readFittedJob(ecuId, catalog.address, id, () => ledger) : Promise.resolve(null) }}
                catalog={catalog}
                ecuId={ecuId}
                jobRows={rowProps('adaptation')}
                active={tab === 'adaptation'}
            />
        ),
        service: catalog ? (
            <ServiceView
                profile={catalog}
                ecuId={ecuId}
                workflows={workflows}
                hydraulics={hydraulics}
                selectedId={selectedJob?.id ?? null}
                onSelect={(job) => {
                    selectJob(job);
                    showDetail();
                    // A procedure chosen shows its conditions with what the DME says now (canvas M6): read them.
                    if (procedureForJob(job, workflows) && link.state === 'connected') void link.readRunConditions();
                }}
                jobRows={rowProps('service')}
                car={{ motion: link.motion, vehicle: link.vehicleState }}
                procedureGate={(program) => {
                    const start = catalog.jobs.find((j) => j.id === 'TESTPRG_STARTEN');
                    if (!start) return 'run_block_noTelegram';
                    const v = mayRunProcedure(ecuId, start, program, ledger, link.motion);
                    return v.allowed ? null : v.reason;
                }}
                onToActuator={() => changeTab('actuator')}
            />
        ) : (
            <AwaitingCatalog />
        ),
        actuator: catalog ? (
            <ActuatorView
                profile={catalog}
                telegrams={telegrams}
                ledger={ledger}
                motion={link.motion}
                jobText={jobText}
                mode={link.mode}
                arming={arming}
                parts={partTable(ecuId, workflows)}
                pick={actuatorPick}
                variant={variantOf(ecuId)}
                onConfirmVariant={confirmVariant}
                onSentOnce={noteSentOnce}
                onRun={link.runRead}
                unanswered={link.lastRunUnanswered}
                rows={shownRows('actuator')}
                items={actuatorItems}
                rowsTotal={rowTotals.actuator.total}
                filter={rowFilter}
                hub={actuatorHub}
                selectedJobId={selectedJob?.id ?? null}
            />
        ) : (
            <AwaitingCatalog />
        ),
        // Rendered only where the registry opens it: a production build never mounts it, so it
        // never opens the device store or asks the network for anything.
        memory: sessionsEnabled ? <SessionsView sessions={sessions} catalog={catalog} ecuId={ecuId} onOpenSync={() => setSyncOpen(true)} crashes={crash.records} onOpenCrash={(r) => { setCrashShown(r); showDetail(); }} assistantOn={preview ? assistant.on : undefined} movingOk={movingOkCount} /> : null,
        // PROBE's two, ACW only like the rest of PROBE.
        startup: probeEnabled ? <StartupView s={probeSessions} /> : null,
        probe: probeEnabled ? (
            <BoardView
                s={probeSessions}
                data={{
                    ecuId,
                    moduleName: (id) => moduleName(ecuIndex, id) ?? id,
                    faults: link.faults,
                    rawFaults: link.rawFaults,
                    catalog,
                    scan: link.scan,
                    progress: probe.progress,
                    live: probe.live(),
                }}
            />
        ) : null,
    };

    // The row MULTI speaks of on a tab of rows: the one chosen there, or its first (canvas J1, G).
    const rowTab = (on: 'datalog' | 'adaptation') => {
        const rows = moduleRows ? rowsOn(moduleRows, on, '') : [];
        // ADAPTATION's first is the first adjustment, not a reset (the tab chooses it so, canvas G).
        return rows.find((r) => r.job === selectedJob?.id)?.job ?? rows.find((r) => !r.reset)?.job ?? null;
    };
    const rowName = (job: string | null) => {
        const r = job ? moduleRows?.rows.find((x) => x.job === job) : undefined;
        return r ? (lang === 'en' ? r.name.en : r.name.ja) : t.tab_datalog;
    };
    const rowResult = (job: string | null) => (job ? (rowResults.get(job) ?? null) : null);
    const resultName = (job: string | null, result: string) => {
        const i = job ? datalog.moduleInfo(`${ecuId}:${job}:${result}`) : null;
        return i ? (lang === 'en' ? i.name : i.ja) : null;
    };
    const measuredNow = selectedJob ? (MEASURED[ecuId]?.[selectedJob.id] ?? null) : null;
    const recordJob = (() => {
        const job = rowTab('datalog');
        const ch = job ? jobChannels(datalog, ecuId, job) : [];
        return ch.length ? ch : null;
    })();
    const vizzes: Record<Tab, React.ReactNode> = {
        diagnosis: scopeAll ? (
            <ScanViz run={link.scan} progress={link.scanProgress} index={ecuIndex} onSelect={setScanOpen} ownerChose={(address) => choiceFor(variantChoices, car, address)} />
        ) : (
            <DiagnosisViz faults={link.faults} rawFaults={link.rawFaults} ident={link.ident} catalog={catalog} />
        ),
        // Another module than the DME, not recording: what the chosen 「値を見る」 row last read (canvas J1).
        datalog:
            !hasDecoder(ecuId) && !datalog.running && datalog.samples.length === 0 ? (
                <ReadValuesViz title={rowName(rowTab('datalog'))} result={rowResult(rowTab('datalog'))} nameOf={(r) => resultName(rowTab('datalog'), r)} />
            ) : (
                <DatalogViz datalog={datalog} active={tab === 'datalog' && pictureUp} />
            ),
        // Without learnt values: what the chosen adjustment sets, as the module's own read says it (canvas G),
        // or what the chosen row last read.
        adaptation: hasDecoder(ecuId) ? (
            <AdaptationViz blocks={link.adaptations} />
        ) : measuredNow ? (
            <MeasuredViz
                part={lang === 'ja' ? measuredNow.part.ja : measuredNow.part.en}
                job={measuredNow.job}
                value={rowResults.get(measuredNow.job)?.values.find((v) => v.name === measuredNow.result) ?? null}
                at={rowResults.get(measuredNow.job)?.at ?? null}
            />
        ) : (
            <ReadValuesViz title={rowName(rowTab('adaptation'))} result={rowResult(rowTab('adaptation'))} nameOf={(r) => resultName(rowTab('adaptation'), r)} />
        ),
        service: (
            <ServiceViz
                lastRun={link.lastRun}
                catalog={catalog}
                selectedJob={selectedJob}
                telegrams={telegrams}
                jobText={jobText}
                workflows={workflows}
                runVerdict={runVerdict}
                car={{ motion: link.motion, vehicle: link.vehicleState }}
            />
        ),
        // ACTUATOR's rows carry their own controls, their own gate verdict and
        // their own refusal text, so the right column has no per-row question
        // left to answer. It answers the only one remaining: what IS this
        // module. Same component SERVICE falls back to, because it is the same
        // question and the numbers are about the module, not the tab.
        actuator: <ActuatorViz profile={catalog} arming={arming} workflows={workflows} lastRun={link.lastRun} />,
        // A fault chosen in a saved session's list: its six questions, as on DIAGNOSIS (canvas M3).
        memory: sessionsEnabled ? faultShown ? <FaultDetailPanel shown={faultShown} /> : crashShown ? <CrashDetail record={crashShown} /> : <SessionsViz count={sessions.local?.length ?? 0} account={accountSessions(sessions)?.total ?? null} /> : null,
        startup: probeEnabled ? <StartupViz s={probeSessions} /> : null,
        probe: probeEnabled ? <BoardViz s={probeSessions} live={probe.live()} /> : null,
    };

    // An ACW visitor: the tables every tab but MEMORY stands on are for a signed-in owner (lib/ecuDataAccess).
    // Each of those panes says so once, with the way to sign in while no link is open to be cut by it,
    // instead of AWAITING CATALOG… that would never end.
    const signInFromPane = link.state === 'disconnected' && online ? () => location.assign(reauthHref()) : null;
    const shownPanes: Record<Tab, React.ReactNode> = tablesLocked
        ? (Object.fromEntries(
              (Object.keys(panes) as Tab[]).map((k) => [
                  k,
                  k === 'memory' || panes[k] === null ? panes[k] : (
                      <div className="py-2">
                          <AcwSignIn line={t.tables_why} onSignIn={signInFromPane} moromi={false} />
                      </div>
                  ),
              ]),
          ) as Record<Tab, React.ReactNode>)
        : panes;

    return (
        <ShowDetailProvider value={showDetail}>
        <FaultDetailProvider value={faultDetail}>
        <div className="flex h-dvh flex-col overflow-hidden bg-slate-950">
            <AppHeader
                module={headerModule}
                state={link.state}
                mode={link.mode}
                hasError={!!link.error}
                onCredits={() => setCreditsOpen(true)}
                onReload={reload}
                reloading={reloading}
                updateWaiting={updateWaiting}
                assistant={sessionsEnabled ? assistant : null}
                signIn={preview ? signIn : 'ok'}
                onReauth={canReauth ? startReauth : null}
            />

            {/* Below 900 a grid: MAIN and MULTI share one cell, HUB has the other (NARROW_GRID —
                beside it on its side, below it standing). From 900 the columns are flex siblings,
                as they always were. The columns are minmax(0,…): an implicit `auto` track would be
                sized by the widest thing in either window. */}
            <main className={`grid min-h-0 flex-1 overflow-hidden ${NARROW_GRID} min-[900px]:flex min-[900px]:flex-row`}>
                {/* Both columns carry a faint fill. Left at /40, right at /20 over
                    the true-black base: without them the split is a single
                    #0A0A0D hairline on #000000, which measures as a rule and
                    reads as nothing — the whole app looks like one flat void with
                    text floating in it. The surfaces are what make the regions
                    legible now that they are no longer outlined. */}
                {/* No z-index on this column. `relative` plus a numeric z makes
                    it a stacking context, which re-bases the tab bar and the log
                    popover INSIDE it — so the popover's z-40 dismiss backdrop
                    could not cover the right column (z-20) and clicking the hub
                    to dismiss the log fired the hub instead, dropping the link. */}
                <section
                    id="narrow-list"
                    className={`relative flex min-h-0 flex-col border-slate-900 bg-slate-950/40 [grid-area:1/1] min-[900px]:h-full min-[900px]:w-[61.8%] min-[900px]:border-r min-[900px]:[grid-area:auto] ${pane === 'list' ? '' : NARROW_HIDDEN}`}
                >
                    <TabBar tab={tab} enabled={modeTabs} onChange={changeTab} />
                    {/* The filter at MAIN's head, for every job tab and the assistant's too (PR 4). Its row
                        is kept on MANUAL's other tab, unseen, so the tabs below never move (予約スロット). */}
                    {mode === 'manual' && (
                        <div className={isJobTab(tab) ? '' : 'invisible'} aria-hidden={!isJobTab(tab)}>
                            <RowFilter value={rowFilter} onChange={setRowFilter} />
                        </div>
                    )}
                    <Overlaid active={tab} panes={shownPanes} kind="pane" />
                </section>

                {/* The right column from 900: MULTI over HUB. Below 900 it is
                    not a box (`contents`): MULTI joins MAIN's cell and HUB
                    takes its own, so the grid on <main> places both.

                    It SCROLLS rather than clips. Below its bar it holds two
                    floors, the picture's 140 and the panel's 220, and a short
                    wide window has less than that: at 1024x400 the column is
                    352px and its content 404, and `overflow-hidden` took the
                    difference off the bottom without a word — the sub-action
                    row with it, out of reach of wheel and finger. Where the
                    floors fit, the declared split fills the column exactly and
                    nothing scrolls. (Below 900 HUB fits in its own cell; the
                    footer's note has the numbers.)

                    The blur is the wide layout's only. Below 900 nothing sits
                    behind these windows but black, which is where a
                    backdrop-filter costs the most and shows the least
                    (tsunagi-m-mobile §16.5). */}
                <aside className="relative z-20 flex min-h-0 flex-col overflow-y-auto overflow-x-hidden bg-slate-900/20 min-[900px]:w-[38.2%] min-[900px]:flex-none min-[900px]:backdrop-blur-sm max-[900px]:contents">
                    {/* Wide only. It lines up with the tab bar across the split, and below 900
                        there is no split to line up across — the footer already names the window. */}
                    {/* The right column's bar holds the >_ log, ">_ AI" (canvas v20: every board draws it here). Each
                        window below names itself on its own first line, with MULTI at its right (MultiTitle). */}
                    <div className={`${BAR} max-[900px]:hidden`}>
                        <LogPopover pinned={crashPinned} pinnedAfter={crashReopened} log={link.log} onExport={() => exportCommsLog(link.log)} nameOf={logName} />
                    </div>

                    {/* The φ split, on the vertical axis too.
                        ────────────────────────────────────────────────────────
                        This used to be "picture takes the slack, controls take
                        their natural height", which made the ratio a side effect
                        of how tall the control content happened to be: 66.9 /
                        33.1 measured at 1280x800, against the reference tool's
                        62.1 / 37.9. The system's proportion rule is φ and
                        layout-and-structure.md says it holds on BOTH axes — the
                        reference measures 1.6178 against φ's 1.6180 — so the
                        split is declared here rather than emerging from content.

                        The wrapper exists because the percentages have to resolve
                        against the space BELOW the 44px bar, not against the
                        whole column. `min-h-fit` on the controls is the floor:
                        the panel's height is constant by construction (every slot
                        in it is reserved), so on a viewport too short for 38.2%
                        to hold it, it stops shrinking rather than scrolling the
                        hub off the bottom. */}
                    <div className="flex min-h-0 flex-1 flex-col max-[900px]:contents">
                        {/* MULTI. Below 900 it overlays MAIN in the cell beside HUB, with MAIN's
                            fill, so the two read as one window the footer turns over. */}
                        <div
                            id="narrow-visu"
                            className={`relative min-h-[140px] flex-1 overflow-hidden bg-gradient-to-b from-slate-900/10 to-transparent p-4 max-[900px]:min-h-0 max-[900px]:bg-slate-950/40 max-[900px]:[grid-area:1/1] ${pane === 'visu' ? '' : NARROW_HIDDEN}`}
                        >
                            <Overlaid active={tab} panes={vizzes} kind="viz" />
                        </div>

                        {/* HUB. Below 900 it is always up: its natural height under MAIN
                            standing, the cell's whole height beside it on its side, the slack
                            going to the hub's band. */}
                        <ControlPanel
                            className={NARROW_HUB}
                            module={
                                <ModuleRow
                                    index={ecuIndex}
                                    ecuId={ecuId}
                                    connected={link.state !== 'disconnected'}
                                    mode={link.mode}
                                    state={link.state}
                                    practiceArmed={practiceArmed}
                                    onPractice={setPracticeArmed}
                                    practiceEngine={practiceEngine}
                                    onDisconnect={disconnect}
                                    onChangeEcu={chooseModule}
                                    allowAll={tab === 'diagnosis'}
                                    all={allModules}
                                    hidden={ruledOutModules}
                                />
                            }
                            notice={shownNotice}
                            hub={hub}
                            corner={probeEnabled ? <ModeCorner mode={mode} onChange={switchMode} probeLocked={!assistant.on} /> : undefined}
                        >
                            {/* The two failure kinds need OPPOSITE advice, so only
                                one of these can ever appear: retry is the one
                                action that cannot help an electrical fault, and the
                                checklist is noise for a desync. */}
                            {link.errorKind === 'electrical' ? (
                                <TextButton onClick={() => setFaultOpen(true)} tone="destructive" Icon={AlertTriangle}>
                                    {t.details}
                                </TextButton>
                            ) : (
                                link.error && (
                                    <TextButton onClick={link.clearError} tone="primary" Icon={RotateCcw}>
                                        {t.retry}
                                    </TextButton>
                                )
                            )}
                            {scanOpenModule.length === 1 && link.state !== 'busy' && (
                                <TextButton onClick={() => openScanned(scanOpenModule[0])} Icon={ArrowRight}>
                                    {t.open_module}
                                </TextButton>
                            )}
                            {/* DISCONNECT was here. It is now on the MODULE row —
                                see the note in Chrome.tsx. */}
                            {/* MEMORY: SYNC under the ring's SAVE (canvas M8); it opens SESSION SYNC. */}
                            {tab === 'memory' && sessionsEnabled && sessions.syncLook && (
                                // The word is SYNC (canvas M8); how the copies stand is said at the head of 「この接続」.
                                <TextButton onClick={() => setSyncOpen(true)} title={sessions.syncLook.title}>
                                    {t.sync}
                                </TextButton>
                            )}
                            {tab === 'datalog' && datalog.samples.length > 0 && (
                                <TextButton onClick={datalog.exportCsv} Icon={Download}>
                                    {t.exportCsv}
                                </TextButton>
                            )}
                            {/* Another module's 「値を見る」: the chosen row into the recording, or out (canvas J1: 「記録に入れる」). */}
                            {tab === 'datalog' && !hasDecoder(ecuId) && !datalog.running && recordJob && (
                                <TextButton onClick={() => setJobRecorded(datalog, recordJob, !jobRecorded(datalog, recordJob))} data-record-in="">
                                    {jobRecorded(datalog, recordJob) ? t.datalog_recordOut : t.datalog_recordIn}
                                </TextButton>
                            )}
                            {/* PROBE's board: STOP under the ring (canvas P2); it ends a run of the plan. */}
                            {tab === 'probe' && probeEnabled && (
                                <TextButton tone="neutral" onClick={() => probe.stop()} disabled={!probe.progress}>
                                    {t.op_stop}
                                </TextButton>
                            )}
                            {/* Without learnt values the tab is its adjustments: STOP under RUN (canvas G). */}
                            {tab === 'adaptation' && !hasDecoder(ecuId) && (
                                <TextButton tone="neutral" onClick={() => void stopAll('stop')}>
                                    {t.op_stop}
                                </TextButton>
                            )}
                            {/* PROBE is started by a person, before driving, and only
                                when the record holds a plan that may run. It is
                                stopped from the hub, like a recording. */}
                            {mode === 'manual' && probe.available && link.state === 'connected' && (
                                <TextButton onClick={() => void probe.start()} Icon={Radar} title={t.probe_title}>
                                    {t.probe}
                                </TextButton>
                            )}
                            {/* STARTUP's two (TUNER's NEW SESSION; NEXT carries the session on). NEXT
                                is drawn disabled before it can go, and says why when pressed. */}
                            {tab === 'startup' && (
                                <>
                                    <TextButton onClick={() => probeSessions.newSession()} Icon={Plus} title={t.startup_new_title}>
                                        {t.new_session}
                                    </TextButton>
                                    <TextButton
                                        onClick={() =>
                                            probeSessions.nextBlocked
                                                ? setScreenNotice(t.next_why[probeSessions.nextBlocked])
                                                : void probeSessions.next().then((why) => why && setScreenNotice(t.next_why[why]))
                                        }
                                        tone={probeSessions.nextBlocked ? 'neutral' : 'primary'}
                                        Icon={SkipForward}
                                        title={probeSessions.nextBlocked ? t.next_why[probeSessions.nextBlocked] : t.startup_next_title}
                                    >
                                        {t.next_session}
                                    </TextButton>
                                </>
                            )}
                            {/* READ ADAPTATIONS was here. It is the ADAPTATION
                                tab's hub now — a tab's whole purpose does not
                                belong in the row under the primary control. */}
                            {/* The one mutating command this app sends, and the
                                only sub-action that opens a confirmation. It is
                                offered only once faults have actually been read, so
                                the evidence it destroys has at least been on screen
                                once. */}
                            {/* Not while the car is measured moving (F10): drawn, not pressable, with the word
                                that says why. The press measures the speed again anyway (session preflight). */}
                            {tab === 'diagnosis' && link.state === 'connected' && (link.faults !== null || link.rawFaults !== null) && (
                                <>
                                    <TextButton
                                        onClick={() => setClearOpen(true)}
                                        tone="danger"
                                        Icon={AlertTriangle}
                                        disabled={link.motion === 'moving'}
                                        title={link.motion === 'moving' ? t.clearFaults_moving : undefined}
                                    >
                                        {t.clearFaults}
                                    </TextButton>
                                    {link.motion === 'moving' && <span className={`${LABEL} text-amber-400`}>{t.runBlockShort.run_block_moving}</span>}
                                </>
                            )}
                            {/* A held or paired job needs a STOP that is NOT the
                                hub: the hub is what started it, and re-deriving one
                                control into "now it stops" is how an operator ends
                                up pressing start twice. `latching` gets none — it
                                has no release job, and a disabled STOP would imply
                                one exists. */}
                            {/* ACTUATOR: STOP ALL, where it always is, pressable while anything is on (design v20, M7:
                                the place is kept whether or not anything is). */}
                            {tab === 'actuator' && (
                                <TextButton
                                    tone="destructive"
                                    Icon={Square}
                                    disabled={!arming.anyArmed}
                                    title={arming.anyArmed ? undefined : t.stop_nothingOn}
                                    onClick={() => void stopAll('stop')}
                                >
                                    {t.stop_all}
                                </TextButton>
                            )}
                            {tab === 'service' && selectedJob && hasStopControl(operationFor(selectedJob)) && (
                                <TextButton
                                    tone="destructive"
                                    Icon={Square}
                                    disabled={!arming.anyArmed}
                                    title={arming.anyArmed ? undefined : t.stop_nothingOn}
                                    onClick={() => void stopAll('stop')}
                                >
                                    {/* STOP for a procedure too (canvas M6); its dialog keeps its ABORT. */}
                                    {t.op_stop}
                                </TextButton>
                            )}
                        </ControlPanel>
                    </div>
                </aside>
            </main>

            {/* The footer, below 900 (tsunagi-m-mobile §3, §4, §7, §8): the window switch on
                the left, the M button at the centre, the triggers of this app's panels on the
                right. The family's form, copied from TUNER rather than re-derived
                (tsunagi-m-mobile references/mobile-chrome.md §2, §3).
                ────────────────────────────────────────────────────────
                HUB is not in it: below 900 HUB is always up, so the next step — CONNECT, READ,
                OPEN — is never a tap away from the rows it acts on. The switch turns over the
                window beside it, MAIN or MULTI, labelled LIST and VISU. The tab bar is not drawn below 900 (the views are
                the M menu's), so that window has its cell's whole height:

                  683x400  400 − 48 − 53 = 299   MAIN|MULTI 422 × 299   HUB 261 × 299
                  851x393  393 − 48 − 53 = 292   MAIN|MULTI 526 × 292   HUB 325 × 292
                  360x800  800 − 48 − 53 = 699   MAIN|MULTI 360 × 432   HUB 360 × 267

                52px and a rule on top; no blur, because nothing sits behind this row
                (tsunagi-m-mobile §16.5). */}
            <DiagnosticFooter pane={pane} setPane={setPane} listId="narrow-list" visuId="narrow-visu"
                menuOpen={menuOpen} openMenu={from => { setMenuOpen(true); setMenuDrag(from); }}
                log={link.log} pinned={crashPinned} pinnedAfter={crashReopened} onExport={() => exportCommsLog(link.log)} nameOf={logName} />

            {menuOpen && (
                <MobileMenu
                    onClose={() => setMenuOpen(false)}
                    dragFrom={menuDrag}
                    onDragEnd={clearMenuDrag}
                    tabs={TAB_ORDER.filter((id) => modeTabs.has(id)).map((id) => ({
                        id,
                        label: tabLabels[id],
                        enabled: true,
                    }))}
                    activeTab={tab}
                    // Only the tab: MAIN and MULTI both belong to it, so whichever is up shows the
                    // new one, and HUB is up regardless (tsunagi-m-mobile §3's second trap does not
                    // arise when no window is left showing another tab).
                    onSelectTab={changeTab}
                    module={moduleName(ecuIndex, ecuId)}
                    ident={link.ident}
                    mode={link.mode}
                    state={link.state}
                    faults={link.faults === null ? null : link.faults.length}
                    samples={datalog.samples.length}
                    privacyUrl={preview ? PRIVACY_PREVIEW[lang] : null}
                    onOpenCredits={() => {
                        setCreditsOpen(true);
                        setMenuOpen(false);
                    }}
                    onReload={reload}
                    reloading={reloading}
                    installState={install.state}
                    onInstall={() => void install.promptInstall()}
                    save={sessionsEnabled ? sessions.saveLook : null}
                    // SYNC opens SESSION SYNC here too, where the send is the first control (TUNER's
                    // menu cell), so it is never greyed out the way the send itself can be.
                    sync={sessionsEnabled && sessions.syncLook ? { ...sessions.syncLook, disabled: false } : null}
                    sessionsBusy={sessions.busy !== null}
                    onSave={() => void sessions.save()}
                    onSync={() => {
                        setSyncOpen(true);
                        setMenuOpen(false);
                    }}
                />
            )}

            {syncOpen && sessionsEnabled && (
                <SyncPanel
                    sessions={sessions}
                    assistant={assistant}
                    ledger={ledger}
                    motion={link.motion}
                    catalog={catalog}
                    ecuId={ecuId}
                    onGrantMovingOk={onGrantMovingOk}
                    onClose={() => setSyncOpen(false)}
                />
            )}

            {firstRun && <DisclaimerDialog preview={preview} onAgree={(dontShowAgain) => agreeToFirstRun(preview, dontShowAgain)} />}

            {wizardOpen && procedure && catalog && workflows && (
                <WizardDialog
                    procedure={procedure}
                    workflows={workflows}
                    jobs={jobIndex(catalog)}
                    telegrams={firstTelegrams?.of === ecuId ? firstTelegrams.table : null}
                    mode={link.mode}
                    gate={procedureGate}
                    send={link.runRead}
                    assistant={wizardAssistant ?? undefined}
                    why={() => ({ error: link.lastError(), notSent: link.lastNotSent() })}
                    onEnded={(o) =>
                        setLastProcedure({
                            program: procedure.testprg,
                            name: procedure.name.en,
                            nameJa: procedure.name.ja,
                            ended: o.ended,
                            reason: procedureReason(o.ended, o.error, o.refusedStatus, o.stopAnswered),
                            at: new Date().toISOString(),
                        })
                    }
                    onClose={() => {
                        setWizardOpen(false);
                        setWizardAssistant(null);
                    }}
                />
            )}

            {serviceGate && catalog && (
                <GateDialog
                    job={serviceGate.job}
                    sgbd={catalog.sgbd}
                    address={catalog.address}
                    mode={link.mode}
                    verdict={serviceGate.verdict}
                    phase="pulse"
                    argValues={serviceGate.argValues ?? {}}
                    caution={cautionFor(jobText, serviceGate.job.id, lang) ?? undefined}
                    onRun={() => {
                        const g = serviceGate;
                        setServiceGate(null);
                        void link.runRead(g.job.id, g.verdict.telegram.hex, g.verdict.requires, permitFor(g.verdict, ecuId, g.job.id, Date.now()) ?? undefined, readFramesOf(g.verdict));
                    }}
                    onCancel={() => setServiceGate(null)}
                />
            )}

            {creditsOpen && <CreditsDialog onClose={() => setCreditsOpen(false)} />}

            {faultOpen && <ElectricalFaultDialog message={link.error ?? ''} onClose={() => setFaultOpen(false)} />}

            {clearOpen && (
                <ConfirmDialog
                    title={t.clearFaults_title}
                    consequence={t.clearFaults_named(
                        moduleName(ecuIndex, ecuId) ?? ecuId.toUpperCase(),
                        link.vehicleState?.speedKmh ?? null,
                    )}
                    confirmLabel={t.clearFaults_confirm}
                    onCancel={() => setClearOpen(false)}
                    onConfirm={() => {
                        setClearOpen(false);
                        // The clear, then the fault memory read again, and both into the ledger as
                        // evidence (lib/ledger `recordClear`; operator, 2026-11-09).
                        const before = link.faults?.length ?? null;
                        void (async () => {
                            const cleared = await link.clearFaults();
                            if (!cleared) return;
                            const again = await link.readFaults();
                            // The ledger is about the car: PRACTICE's clear is not evidence of anything.
                            if (link.mode !== 'vehicle') return;
                            const after = again && target.decoder === 'mss54' ? again.length : null;
                            setObserved((l) =>
                                recordClear(l, `${cleared.moduleId}:FS_LOESCHEN`, {
                                    telegram: cleared.telegram,
                                    response: cleared.response,
                                    at: new Date().toISOString(),
                                    before,
                                    after,
                                    reRead: again !== null,
                                    ecuIdent: cleared.ecuIdent,
                                }),
                            );
                        })();
                    }}
                />
            )}

            {/* The header's SIGN IN AGAIN, with something unsaved: MEMORY's own words for what the
                page load takes with it. Checked again on the press, since a link could have been
                opened by voice while the dialog stood. */}
            {reauthOpen && (
                <ConfirmDialog
                    title={t.reauth_title}
                    consequence={t.reauth_consequence}
                    confirmLabel={t.reauth_confirm}
                    onCancel={() => setReauthOpen(false)}
                    onConfirm={() => {
                        setReauthOpen(false);
                        if (link.state === 'disconnected') reauth();
                    }}
                />
            )}
        </div>
        </FaultDetailProvider>
        </ShowDetailProvider>
    );
}

/**
 * A pane with no catalogue to show.
 *
 * The module's tables load per module and can be slow or absent; SERVICE and
 * ACTUATOR are lists OF that catalogue, so they say what they are waiting for
 * rather than rendering an empty list that reads as "this module has no jobs".
 */
function AwaitingCatalog() {
    const { t } = useLang();
    return <p className="py-2 font-mono text-xs uppercase text-slate-600">{t.awaiting_catalog}</p>;
}

/** The module's name as the module selector shows it, or null until the index has loaded. */
function moduleName(index: EcuIndex | null, id: string): string | null {
    const entry = index?.modules.find((m) => m.id === id);
    return entry ? entry.name_en || entry.name : null;
}
