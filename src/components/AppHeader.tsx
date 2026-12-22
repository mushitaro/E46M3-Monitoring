'use client';

import { CalendarClock, Github, LogIn, Medal, RefreshCw, Shield, Wifi, type LucideIcon } from 'lucide-react';
import { LABEL, Pill, TextButton, WORDMARK } from './ui';
import { AiSwitch } from './AiSwitch';
import type { AssistantBridge } from '@/hooks/useAssistantBridge';
import { MMark } from './MMark';
import { StatusLed } from './StatusLed';
import { VERSION_LABEL } from '@/lib/version';
import { useBuildLabel, useBuildVariant } from '@/lib/build-variant';
import { useLang } from '@/lib/i18n';
import { PRIVACY_PREVIEW, REPOSITORY } from '@/lib/links';
import { settingsDoorUrl, useSettingsDoor } from '@/lib/launcherDoors';
import { signInLapsed, type SignIn } from '@/lib/signInState';
import type { LinkState, LinkMode } from '@/hooks/useDs2Link';

/**
 * The app header: 48px, glass, and its bottom rule is the ///M tricolor stripe
 * rather than a slate hairline.
 *
 * The stripe is absolutely positioned INSIDE the 48px, replacing border-b. Put
 * below it instead, it pushes every pane down 2px and the golden-ratio split is
 * then measured on a shorter box. Hard colour stops, because a blended gradient
 * turns the three into mud at 2px tall. The middle stop is #9B84E8, not the
 * logo navy — at 1.33:1 on black that reads as a gap between the blue and the
 * red.
 *
 * Composition follows the recipe exactly:
 *
 *   [ status-dot · TITLE /// ROLE · build-badge · AI · version | identity-readouts ] ⟷ [ icons ]
 *
 * The build badge says which build this URL serves — ACW on the owner build,
 * nothing at all on production — and only says it: a tinted span, never a
 * control (tsunagi-m-chrome §2). Its word is `app-label`, not the variant, so
 * what the build is called can change without moving a feature gate. Right of
 * it, on a build with an assistant, is AI — the assistant's one switch, in the
 * same place in every M tool (AiSwitch, tsunagi-m-chrome §2, 2026-10-28).
 *
 * The status dot belongs HERE, not in a pane. It is the app's single statement
 * of what the machine is doing, and it has to be in the one place that is on
 * screen in every view — I had it inside the right column's bar, which is
 * exactly the sort of thing you stop looking at.
 *
 * ## Below 900px
 *
 * The header had no phone layout, and on one it drew itself on top of itself:
 * the links do not shrink, so at 360x780 they were painted across the wordmark
 * and the badge — elementFromPoint at ACW returned CREDITS and JA, 0 of 7
 * points on the badge itself, and still 0 of 7 at 412px. The content box is
 * 312px there, and the row wanted 605 with IDENT and LEN already squeezed to
 * nothing.
 *
 * So below the breakpoint the row keeps what says which tool and which build
 * this is, and what cannot live anywhere else:
 *
 *   - the wordmark drops to 11px (WORDMARK in ui.tsx): 143.5px wide, not 189.9;
 *   - the module readout steps aside (the module select under the hub says it). The
 *     header names the module and nothing else about it (design v20, 2026-11-29:
 *     「ヘッダは IDENT の16進をやめ、モジュール名だけ」); the identity's bytes are in
 *     the record, and its parts are MULTI's on ALL MODULES;
 *   - the icons step aside too, into the M menu's strip — PRIVACY | GITHUB |
 *     CREDITS | RELOAD in this order, the family's (tsunagi-m-chrome §1). The
 *     credits are what the licence of the work under this app asks to stay
 *     reachable, and the sheet is where they are below 900. Every one of them is
 *     still here from 900 up (tsunagi-m-mobile §8, the mirror).
 *
 * TUNER keeps one exception, RELOAD drawn on a phone while a newer build waits.
 * There is none here, because nothing here knows a newer build waits: the poll
 * that would (hooks/useAppUpdate) is a request of the app's own, and production
 * promises it makes none (THIRD-PARTY-NOTICES.md §1). RELOAD here reloads into
 * whatever the worker has already fetched, which is the browser's own reload
 * with the waiting worker let in.
 *
 * The ACW build draws one thing at every width instead, in that corner: the
 * notice that its sign-in has lapsed (SignInNotice, below).
 *
 * There is no language switch, at any width. The language is the browser's
 * (lib/i18n, tsunagi-m-ux §13); the ja | en pair that stood at the end of this
 * row was 59px a phone did not have, spent on overriding an answer the browser
 * already gives.
 */
export function AppHeader({
    module,
    state,
    mode,
    hasError,
    onCredits,
    onReload,
    reloading,
    updateWaiting = false,
    assistant = null,
    signIn = 'ok',
    onReauth = null,
}: {
    /** The module the link is on, by its name (design v20: the identity's bytes are not the header's). */
    module: string | null;
    state: LinkState;
    mode: LinkMode;
    hasError: boolean;
    /** Opens the credits. The shell owns the dialog; the header owns the door. */
    onCredits: () => void;
    /** Reloads into the newest build. The shell confirms first when something would be lost. */
    onReload: () => void;
    reloading: boolean;
    /** A newer build is downloaded and waiting (ACW). UPDATE is drawn at every width while it is. */
    updateWaiting?: boolean;
    /** The assistant bridge, on a build that has one; the badge is its switch. */
    assistant?: AssistantBridge | null;
    /** The sign-in, as the update check last heard it. Never anything but 'ok' in production. */
    signIn?: SignIn;
    /** SIGN IN AGAIN, while it can be pressed; null while it cannot. The shell confirms first when
     *  something unsaved would be lost. */
    onReauth?: (() => void) | null;
}) {
    const { lang, t } = useLang();
    // The preview sends what production never does, so it links to where that is written down —
    // in the reader's language. Production has nothing to disclose here and draws nothing.
    const preview = useBuildVariant() === 'preview';
    const buildLabel = useBuildLabel();
    const doors = useSettingsDoor();

    return (
        <header className="relative z-10 flex h-[48px] shrink-0 items-center bg-slate-950/80 px-6 backdrop-blur-md">
            <div
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 bottom-0 h-0.5"
                style={{
                    background:
                        'linear-gradient(to right, #0A9BDB 0 33.333%, #9B84E8 33.333% 66.667%, #F11A22 66.667% 100%)',
                }}
            />

            <div className="flex min-w-0 flex-1 items-center gap-2 min-[900px]:gap-3">
                <StatusLed state={state} mode={mode} hasError={hasError} showLabel={false} />

                {/* WORDMARK, not LABEL. This shipped at 10px — the app's own
                    name set at tab-label size, while the reference app's header
                    reads at 14px. Measured side by side at the same viewport:
                    10px/1px tracking here against 14px/1.4px there.
                    Under ~400px the row runs out even at 11px, and something has
                    to give. The badge cannot — it is the build's identity — and a
                    covered name is worse than a shortened one. */}
                {/* What gives way is the front, never the role (2026-12-16, the family's one answer — TUNER
                    and BOOT the same): `/// MONITORING` is `shrink-0` and E46M3 truncates first. It used to
                    be the role that went — "E46M3 /// M…" at 390 connected in PRACTICE, the one word that
                    says which tool has the cable. The role at 11px wants ~100px; 390 gave the whole name 91
                    and 360 gave it 61 (measured), so the badges stack below 900 (next) and the row's gaps
                    are 8 there. */}
                <h1 className={`flex min-w-0 items-baseline whitespace-nowrap ${WORDMARK} text-slate-200`}>
                    <span className="min-w-0 truncate">E46M3</span>
                    <span className="shrink-0">
                        <MMark className="mx-1.5" />
                        {t.appRole}
                    </span>
                </h1>

                {/* ACW over PRACTICE below 900, as BOOT's header carries them on a phone: side by side the
                    two took 122px of a 342px row, and the role above had no room left (360: 61px). One
                    column is the wider of the two, 70px. A row again from 900. */}
                <div className="flex shrink-0 flex-col items-start gap-0.5 min-[900px]:flex-row min-[900px]:items-center min-[900px]:gap-3">
                    {/* The build's name. Where there is an assistant the same word is its switch (AiSwitch). */}
                    {buildLabel && (assistant ? <AiSwitch assistant={assistant} label={buildLabel} /> : <Pill tone="caution">{buildLabel}</Pill>)}
                    {/* PRACTICE in words, at every width, while the practice car is what is connected (SC01
                        step 2): the dot's hue alone says it only to someone who knows the hue. Never a
                        shade of "connected" (StatusLed). */}
                    {mode === 'practice' && state !== 'disconnected' && (
                        <Pill tone="secondary" title={t.mode_practice}>
                            {t.practice}
                        </Pill>
                    )}
                </div>

                {/* As TUNER writes and places it (owner, 2026-11-29): at every width, `ml-auto` below 900px so
                    it sits in the corner rather than after the badges, and standing down there for UPDATE,
                    which takes the same corner — one thing at a time. The desk shows both. */}
                <span
                    className={`ml-auto shrink-0 whitespace-nowrap font-mono text-[10px] text-slate-500 min-[900px]:ml-0 ${
                        updateWaiting ? 'hidden min-[900px]:inline' : ''
                    }`}
                >
                    {VERSION_LABEL}
                </span>

                {/* Identity readouts, fenced off with a rule. Mono, because this
                    is data read off a machine — the split from the sans chrome is
                    a core identity cue, not a font preference. Desk only: the
                    rule and its margins alone are 65px of a phone's 312. */}
                <div className="ml-8 hidden min-w-0 flex-1 items-center gap-4 overflow-hidden whitespace-nowrap border-l border-slate-800 pl-8 font-mono text-[10px] text-slate-500 min-[900px]:flex">
                    <span className="truncate text-slate-300" data-header-module>{module ?? '—'}</span>
                </div>
            </div>

            {signInLapsed(signIn) && <SignInNotice signIn={signIn} onReauth={onReauth} />}

            {/* A newer build waits: UPDATE at every width (owner, 2026-11-13: the head unit, 683px, never
                showed RELOAD, and stayed on an old build). The build is also taken by itself once the
                link has been down a minute. */}
            {updateWaiting && (
                <TextButton onClick={reloading ? undefined : onReload} Icon={RefreshCw} tone="primary" className="-my-3 ml-4 shrink-0 py-3">
                    {reloading ? t.reload_running : t.update_now}
                </TextButton>
            )}

            {/* The family's group, as TUNER draws it (tsunagi-m-chrome §1): icons
                only, 20px, 16px apart, neutral slate, the destination in `title`.
                It was four words here — PRIVACY CREDITS RELOAD — beside a tool
                whose identical row is four glyphs; one family, one row.
                PRIVACY first, GITHUB, the medal (CREDITS) in the middle, RELOAD
                last and hard against the corner because it is the one that drops
                the link. Credits are always reachable: the licence of the work
                this app rests on asks that attribution stay intact, and a PWA user
                never opens the README. No GUIDE — this app has no destination for
                one, and the family keeps no empty slot. */}
            {/* The head unit's Wi-Fi and clock (owner, 2026-11-09), at every width — the head unit
                is 683px, below the family's group — and only when the launcher that opened this
                page can open them (lib/launcherDoors). Wi-Fi for the tether, the clock because a
                head unit that woke in 2006 cannot sign in (lib/signInLapse). */}
            {doors && (
                <div className="ml-auto flex items-center gap-4 pl-4 min-[900px]:mr-4">
                    <HeaderIcon Icon={Wifi} title={t.door_wifi} href={settingsDoorUrl('wifi')} external />
                    <HeaderIcon Icon={CalendarClock} title={t.door_datetime} href={settingsDoorUrl('datetime')} external />
                </div>
            )}
            <div className={`${doors ? '' : 'ml-auto'} hidden items-center gap-4 min-[900px]:flex`}>
                {preview && <HeaderIcon Icon={Shield} title={t.privacy} href={PRIVACY_PREVIEW[lang]} />}
                <HeaderIcon Icon={Github} title={t.github} href={REPOSITORY} />
                <HeaderIcon Icon={Medal} title={t.credits_open} onClick={onCredits} />
                <HeaderIcon
                    Icon={RefreshCw}
                    title={reloading ? t.reload_running : t.reload_title}
                    onClick={reloading ? undefined : onReload}
                    running={reloading}
                />
            </div>
        </header>
    );
}

/**
 * The sign-in has lapsed (lib/signInLapse). ACW only: production never asks, so never hears.
 *
 * At every width, unlike the icons beside it. The service worker hides the gate's sign-in page, so
 * this is the one place the owner learns that no new build can arrive; a menu nobody opens is where
 * the old silence was (tsunagi-m-chrome §1, the waiting update TUNER draws on a phone). Quiet: a
 * tint, no motion. It says a state, and the app usually mends it by itself a minute after the link
 * goes down.
 *
 * The sentence from 600px up (the head unit is 683) and the action at every width: below 600 a phone
 * has the wordmark, the badge and AI to keep, and the action's own words carry the notice. SIGN IN
 * AGAIN only while it costs nothing but a page load, no link and a network, as on MEMORY. While it
 * cannot be pressed SIGNED OUT stands in the same cell, so the sentence does not move when the link
 * comes and goes. With the clock out there is nothing to press: the next check finds the clock right
 * and decides again.
 */
function SignInNotice({ signIn, onReauth }: { signIn: 'lapsed' | 'clock'; onReauth: (() => void) | null }) {
    const { t } = useLang();
    const clock = signIn === 'clock';
    const signedOut = `${LABEL} text-amber-400 min-[600px]:hidden`;

    return (
        <div
            role="status"
            title={clock ? t.signIn_clock_title : t.signIn_lapsed_title}
            className="ml-4 flex shrink-0 items-center gap-3 min-[900px]:mr-6"
        >
            <span className="hidden max-w-[16rem] truncate text-[11px] text-amber-400 min-[600px]:block">
                {clock ? t.signIn_clock : t.signIn_lapsed}
            </span>
            {clock ? (
                <span className={signedOut}>{t.sync_signedOut}</span>
            ) : (
                <span className="grid items-center justify-items-end">
                    {/* `-my-3 py-3`, as HeaderIcon's: a finger on the head unit gets the row's
                        height to aim at, and the row still lays out at the label's. */}
                    <TextButton
                        onClick={onReauth ?? undefined}
                        Icon={LogIn}
                        className={`-my-3 py-3 [grid-area:1/1] ${onReauth ? '' : 'invisible'}`}
                    >
                        {t.reauth}
                    </TextButton>
                    <span className={`[grid-area:1/1] ${signedOut} ${onReauth ? 'invisible' : ''}`}>{t.sync_signedOut}</span>
                </span>
            )}
        </div>
    );
}

/**
 * One of the header's group — from 900px up, the only width it is drawn at.
 * Below it the same destinations are the M menu's strip, in the same order
 * (tsunagi-m-chrome §1).
 *
 * `running` is RELOAD's while it fetches the newest build: the glyph turns blue
 * and spins in its own place, since that can take seconds and a press with no
 * sign of life reads as a missed one. `py-3 -my-3`: the head unit is a
 * touchscreen and these draw 20px tall, so the hit box grows by padding the
 * margin cancels — the row still lays out at 20 and nothing moves.
 */
function HeaderIcon({
    Icon,
    title,
    href,
    onClick,
    running = false,
    external = false,
}: {
    Icon: LucideIcon;
    title: string;
    href?: string;
    onClick?: () => void;
    running?: boolean;
    /** An `intent:` link another app answers: in this tab, which Chrome hands over and never leaves. */
    external?: boolean;
}) {
    const className = `-my-3 py-3 transition-colors ${running ? 'cursor-default text-blue-400' : 'text-slate-500 hover:text-slate-300'}`;
    const glyph = <Icon aria-hidden="true" className={`size-5 ${running ? 'animate-spin' : ''}`} />;

    // `_blank` is not decoration: a same-tab navigation would drop the cable
    // link and whatever has not been saved (lib/links).
    return href ? (
        <a href={href} target={external ? undefined : '_blank'} rel="noopener noreferrer" title={title} aria-label={title} className={className}>
            {glyph}
        </a>
    ) : (
        <button type="button" onClick={onClick} title={title} aria-label={title} className={className}>
            {glyph}
        </button>
    );
}
