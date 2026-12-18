'use client';

import { MonitoringTabBar } from '@tsunagi/monitoring-ui';
import { LABEL, TextButton } from '../ui';
import { ALL_MODULES, type EcuIndex, type LinkMode, type LinkState } from '@tsunagi/monitoring-engine';
import { useLang, type Lang } from '../../lib/i18n';
import { TAB_ORDER, type Tab } from '../../lib/tabs';

/**
 * The furniture around the views: the bars, the tab strip, the module row.
 *
 * It is here rather than in the shell file because none of it is a decision —
 * the shell's job is which pane is up and what the hub is, and 300 lines of
 * chrome around that made both hard to find. Nothing in this file holds state.
 */

/**
 * The bar recipe, once. Both columns open with one, at the same height, so
 * their bottom rules form a single line across the split.
 */
export const BAR =
    'flex h-[44px] flex-none items-center border-b border-slate-900 bg-slate-900/50 px-4 backdrop-blur-sm';

/**
 * Each tab's word, once — for the tab bar and for the M menu's VIEW band, so the
 * two layouts cannot come to call a view by two names.
 */
export function useTabLabels(): Record<Tab, string> {
    const { t } = useLang();
    return {
        diagnosis: t.tab_diagnosis,
        datalog: t.tab_datalog,
        adaptation: t.tab_adaptation,
        service: t.tab_service,
        actuator: t.tab_actuator,
        memory: t.tab_memory,
        startup: t.tab_startup,
        probe: t.tab_probe,
    };
}

/**
 * The tabs.
 *
 * The order comes from `lib/tabs`, not from JSX, so the bar and the pane map
 * cannot disagree about which tabs exist. The labels are looked up per tab
 * rather than listed beside them for the same reason.
 *
 * From 900px up only. Below it the views are the M menu's VIEW band, as in
 * TUNER, whose tab row is wide-only too: a second row of the same doors at the
 * top of LIST would be two ways to one job in one layout (tsunagi-m-ux §11),
 * and LIST gets the 44px back. The comms log that sits at this bar's right goes
 * to the footer's right-hand slot (LogPopover's `openUp`).
 */
export function TabBar(props: Omit<Parameters<typeof MonitoringTabBar>[0], 'labels'>) {
    return <MonitoringTabBar {...props} labels={useTabLabels()} />;
}

/**
 * The status row: what is being addressed on the left — the label and, beside
 * it, the module it names — and the mode or the link's controls at the right
 * end (operator, 2026-10-28: the select belongs to MODULE, PRACTICE to the
 * edge). Centring a lone chip left the panel with no anchor and no label.
 *
 * DISCONNECT lives HERE, not in the sub-action row, because this is the row that
 * states what you are talking to. It ends the session the row is describing,
 * which is a different kind of act from the row below — those act on the current
 * run and on the workspace.
 *
 * It also takes the slot PRACTICE vacates. The mode cannot change under an open
 * link, so the checkbox has nothing left to say; leaving it there disabled spent
 * the only free space in a 32px row on a dead control.
 *
 * ## What gives when the row is short
 *
 * The row stays one 32px line. Every slot in the control panel is reserved, and a
 * row that wrapped on connect would move the hub under the thumb that had just
 * pressed it. So when the width runs out, things yield sideways, in this order:
 *
 *   1. the word MODULE. Below 1280px the glyph says it, and the word stays in the
 *      accessibility tree. 1280 and not 900, because the row lives in the right
 *      column: 489px wide at 1280 but 344 at 900, less than a 360 phone gives
 *      it. At 1280 the word, the connected readout, DISCONNECT and the default
 *      module's whole name fit on one line; at 1024 the name kept 74 of the
 *      167px it needs;
 *   2. the chip's text, which truncates inside its own box (EcuSelect). It is the
 *      one thing here whose length is open-ended — 51 names, and the widest makes
 *      the select 297px — so it is the one that takes up a short row;
 *   3. nothing else. PRACTICE, the mode and phase, and DISCONNECT are always
 *      whole: the mode is the one mark that tells a practice run from a car
 *      (tsunagi-m-ux §16).
 *
 * Below 900 on its side — the head unit, a phone held landscape — HUB stands
 * beside MAIN at φ, 261px wide at 683x400, and the one line would leave the chip
 * 9px. There the row is two lines in every state: the module on the first, the
 * mode and DISCONNECT (or PRACTICE) at the right end of the second. Still one
 * reserved height, only a taller one; the query is page.tsx's NARROW_GRID.
 *
 * Held upright too, from 2026-12-16: a phone's HUB is the screen's width, and one
 * line connected in PRACTICE left the chip 87px at 390 and 57 at 360 — "ALL
 * MODUL…", when the name is what the chip is for. So the two lines hold below 900
 * in both orientations; HUB is 32px taller on a phone, and MAIN gives it.
 *
 * Before this, nothing yielded. The chip was pushed out past the column's edge
 * and clipped there: at 360x800 it ran to x=413, the row overflowed by 73px
 * disconnected and by 222 connected, and the control panel scrolled 53px
 * sideways. Connected, even 1440 lost the chip's last 12px.
 */
export function ModuleRow({
    index,
    ecuId,
    connected,
    mode,
    state,
    practiceArmed,
    practiceLocked = false,
    readoutLanguage = 'en',
    onPractice,
    onDisconnect,
    onChangeEcu,
    allowAll = false,
    all = false,
    practiceEngine,
    hidden,
}: {
    index: EcuIndex | null;
    ecuId: string;
    connected: boolean;
    mode: LinkMode;
    state: LinkState;
    practiceArmed: boolean;
    /** The host can fix the connection mode when only a practice car is available. */
    practiceLocked?: boolean;
    /** ACW uses its English instrument chrome. An embedding shop can choose Japanese readouts. */
    readoutLanguage?: Lang;
    onPractice: (v: boolean) => void;
    onDisconnect: () => void;
    onChangeEcu: (id: string) => void;
    /** DIAGNOSIS offers ALL MODULES (`ALL_MODULES`) above the modules; the other tabs need one. */
    allowAll?: boolean;
    /** ALL MODULES is chosen. Shown only where it is offered. */
    all?: boolean;
    /** PRACTICE's simulated engine, running or stopped: what a job asking for the engine off or on is practised against. */
    practiceEngine?: { running: boolean; onChange: (v: boolean) => void };
    /** Modules this car ruled out at their address (its IDENT, or the owner): not offered. */
    hidden?: ReadonlySet<string>;
}) {
    const { t } = useLang();
    // Two lines when the row is short: below 900px, and wherever its own column is under 26rem (connected, the row needs about 410px) — at 900 the hub
    // is 344px, and connected, ENGINE, the link readout and DISCONNECT left the chip 25px: 「AL…」 (round 2,
    // 2026-12-18). The height does not follow the state: a column is narrow or not, connected or not.
    return (
        <div className="@container">
        <div className="flex h-[32px] items-center gap-3 px-2 [@media(max-width:899px)]:h-16 [@media(max-width:899px)]:flex-wrap [@media(max-width:899px)]:gap-y-0 @max-[26rem]:h-16 @max-[26rem]:flex-wrap @max-[26rem]:gap-y-0">
            <div className="flex min-w-0 items-center gap-3 [@media(max-width:899px)]:h-8 [@media(max-width:899px)]:basis-full @max-[26rem]:h-8 @max-[26rem]:basis-full">
                {/* MODULE, the word only (canvas v20). Where the row is short it yields and stays for a reader. */}
                <span className={`shrink-0 ${LABEL} text-slate-500`}>
                    <span className="sr-only min-[1280px]:not-sr-only">{t.module}</span>
                </span>
                <EcuSelect index={index} value={all && allowAll ? ALL_MODULES : ecuId} module={ecuId} connected={connected} allowAll={allowAll} onChange={onChangeEcu} hidden={hidden} language={readoutLanguage} />
            </div>
            <div className="ml-auto flex shrink-0 items-center gap-3 [@media(max-width:899px)]:h-8 @max-[26rem]:h-8">
                {!connected ? (
                    <PracticeToggle checked={practiceArmed} disabled={practiceLocked} onChange={onPractice} />
                ) : (
                    <>
                        {mode === 'practice' && practiceEngine && (
                            <label className={`flex shrink-0 cursor-pointer items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider ${practiceEngine.running ? 'text-indigo-400' : 'text-slate-500'}`} title={t.practice_engine_title}>
                                <input type="checkbox" checked={practiceEngine.running} onChange={(e) => practiceEngine.onChange(e.target.checked)} className="size-3 accent-indigo-500" />
                                {t.practice_engine}
                            </label>
                        )}
                        <LinkReadout mode={mode} state={state} language={readoutLanguage} />
                        <TextButton onClick={onDisconnect} tone="danger">
                            {t.disconnect}
                        </TextButton>
                    </>
                )}
            </div>
        </div>
        </div>
    );
}

/**
 * Every phase the connected readout can print: all of LinkState except the one
 * this row never shows. A Record, so a new phase is a type error here, not a
 * readout one word too narrow.
 */
const LIVE_PHASES: Record<Exclude<LinkState, 'disconnected'>, string> = {
    connecting: '接続中',
    connected: '接続済み',
    busy: '処理中',
    logging: '記録中',
};
const LINK_MODES: Record<LinkMode, string> = { vehicle: '実車', practice: '練習' };

/**
 * Mode over phase, as wide as the longest phase, whichever phase it shows.
 *
 * Stacked, because side by side "PRACTICE · CONNECTING" is 137px, and with
 * DISCONNECT next to it a 360 phone's chip had room for its arrow and none of
 * its name. Two 12px lines fit inside the 32px row.
 *
 * Every phase is laid out in one grid cell and all but the current one are
 * invisible, as in Overlaid. Where the row is short the chip takes whatever is
 * left, so a readout that followed its word would slide DISCONNECT sideways
 * every time a read started or ended.
 */
function LinkReadout({ mode, state, language }: { mode: LinkMode; state: LinkState; language: Lang }) {
    return (
        <span className="grid shrink-0 font-mono text-[10px] uppercase leading-3 tracking-wider text-slate-600">
            <span>{language === 'ja' ? LINK_MODES[mode] : mode}</span>
            <span className="grid">
                {(Object.keys(LIVE_PHASES) as (keyof typeof LIVE_PHASES)[]).map((phase) => (
                    <span key={phase} className={`[grid-area:1/1] ${phase === state ? '' : 'invisible'}`}>
                        {language === 'ja' ? LIVE_PHASES[phase] : phase}
                    </span>
                ))}
            </span>
        </span>
    );
}

/**
 * PRACTICE as a checkbox, not a second connect button.
 *
 * It is a MODE — which link the one CONNECT verb will open — and a button beside
 * CONNECT made it a fork with no stated default, so the app had two primary
 * actions and told you nothing about which one you were about to take. As a
 * checkbox the hub reads CONNECT either way and the box states which link you
 * get. It is a checkbox rather than a switch on purpose: a switch is for a mode
 * that changes what the app DOES to the car, and this changes whether there is a
 * car at all.
 *
 * Disabled once a session is open, because the session already IS one or the
 * other and a control that cannot take effect must not read as available.
 */
function PracticeToggle({
    checked,
    disabled,
    onChange,
}: {
    checked: boolean;
    disabled: boolean;
    onChange: (v: boolean) => void;
}) {
    const { t } = useLang();
    return (
        <label
            className={`flex shrink-0 items-center gap-1.5 font-mono text-[10px] uppercase tracking-wider ${
                disabled ? 'cursor-not-allowed opacity-40' : 'cursor-pointer'
            } ${checked && !disabled ? 'text-indigo-400' : 'text-slate-500'}`}
            title={t.mode_practice}
        >
            <input
                type="checkbox"
                checked={checked}
                disabled={disabled}
                onChange={(e) => onChange(e.target.checked)}
                className="size-3 accent-indigo-500"
            />
            {t.practice}
        </label>
    );
}

/**
 * The module selector.
 *
 * Grouped, because a flat list of 51 is a list nobody reads to the end of. The group labels
 * and the fitment hints come out of the index itself rather than a table here: two modules can
 * share a DS2 address and differ only in which cars have them — 0x56 is ASCMK20 on an early
 * car and DSC_E46 on a later one, never both — so the hint is the only thing separating two
 * otherwise identical-looking rows, and a second copy of it here would be the copy that goes
 * stale.
 */
function EcuSelect({
    index,
    value,
    module,
    connected,
    allowAll,
    onChange,
    hidden,
    language,
}: {
    language: Lang;
    hidden?: ReadonlySet<string>;
    index: EcuIndex | null;
    /** What the select shows: a module id, or ALL_MODULES. */
    value: string;
    /** The module the link is for, whatever the select shows. */
    module: string;
    connected: boolean;
    allowAll: boolean;
    onChange: (id: string) => void;
}) {
    // The fitment hint is on the rows that NEED it — the ones sharing a DS2 address with
    // another module, where the name alone cannot tell them apart. Everywhere else it is
    // noise, and noise that costs: a native select shows the selected option in the closed
    // chip, and "MSS54 (S54 / E46 M3 Engine) — standard" overflowed max-w-52 by a measured
    // 1px, so the one module a user opens on was the one with a clipped label.
    const sharesAddress = new Set(
        (index?.modules ?? [])
            .map((e) => e.address)
            .filter((a, _i, all) => all.filter((b) => b === a).length > 1),
    );

    // No label inside the chip: the status row it sits in already says MODULE,
    // and printing it twice on one 32px line is the sort of thing that makes a
    // panel look unread.
    //
    // The standalone instrument uses English names; the store uses the same
    // supplied index in Japanese, preserving module identities and addresses.
    //
    // `min-w-0` on the chip and the select, and `truncate`: this is what yields
    // when the row is short (ModuleRow). A select is as wide as its WIDEST
    // option, not the one it shows, so without them the chip held out for its
    // full 224px and was clipped at the column's edge instead. Now it shrinks and
    // the name ends in an ellipsis inside the chip.
    const { t } = useLang();
    return (
        // The closed chip says the chosen module's name, without the fitment hint the open list needs to tell two
        // modules at one address apart (canvas v20: 「SMG II (E46 M3) ▾」). The select lies over it, unseen.
        <div className="relative flex min-w-0 items-center rounded bg-slate-800 px-2 py-0.5">
            <span aria-hidden="true" className="pointer-events-none min-w-0 max-w-52 truncate text-[10px] font-bold text-blue-400">
                {/* Before a link, all modules is 「—」: nothing is listed yet (canvas N6). */}
                {!connected && value === ALL_MODULES ? '—' : chosenName(index, value, t.module_all, language)} ▾
            </span>
            <select
                aria-label={t.module}
                value={value}
                // Connected, the select still moves between ALL MODULES and the module the link was
                // opened for — the scan reaches every address on the one link — and nowhere else:
                // the DS2 address is per module, so another module under an open link would
                // silently retarget it.
                disabled={!index || index.modules.length === 0 || (connected && !allowAll)}
                onChange={(e) => onChange(e.target.value)}
                className="absolute inset-0 w-full cursor-pointer opacity-0 disabled:cursor-not-allowed"
            >
                {allowAll && (
                    <option value={ALL_MODULES} className="bg-slate-900 text-slate-300">
                        {t.module_all}
                    </option>
                )}
                {(index?.groups ?? []).map((g) => {
                    const rows = (index?.modules ?? []).filter((e) => e.group === g.key && !hidden?.has(e.id));
                    if (rows.length === 0) return null;
                    return (
                        <optgroup key={g.key} label={g[language]} className="bg-slate-900">
                            {rows.map((e) => (
                                <option key={e.id} value={e.id} disabled={connected && e.id !== module} className="bg-slate-900 text-slate-300">
                                    {language === 'ja' ? e.name || e.name_en : e.name_en || e.name}
                                    {sharesAddress.has(e.address) && index?.fit[e.fit]
                                        ? ` — ${index.fit[e.fit][language]}` : ''}
                                </option>
                            ))}
                        </optgroup>
                    );
                })}
            </select>
        </div>
    );
}

/** The name the closed module chip shows: the module's, in the language of the list, or ALL MODULES. */
function chosenName(index: EcuIndex | null, value: string, all: string, language: Lang): string {
    if (value === ALL_MODULES) return all;
    const e = index?.modules.find((x) => x.id === value);
    if (!e) return value || '—';
    const name = language === 'ja' ? e.name || e.name_en : e.name_en || e.name;
    // The closed chip says the car the module is for, not what it is (canvas S8: 「SMG II (E46 M3)」,
    // 「MSS54 (S54 / E46 M3)」): the word after 「M3」 in the parentheses is the open list's.
    return name.replace(/(\bM3)\s+[^()（）]+([)）])$/, '$1$2');
}
