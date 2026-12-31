'use client';

import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from 'react';
import type { ErrorMemoryEntry } from '@tsunagi/ds2-mss54';
import type { LinkFailure, LinkMode, LinkState } from '@/hooks/useDs2Link';
import { useOnline } from '@/hooks/useOnline';
import { useLang } from '@/lib/i18n';
import { previewNoticeStore } from '@/lib/previewNotice';
import {
    canSync,
    deleteCloudSession,
    deleteDiagnostic,
    fetchCloudSession,
    listCloudSessions,
    listDiagnostics,
    sendSession,
    type CloudDiagnosticRow,
    type CloudSessionRow,
} from '@/lib/sync/cloud';
import { flushErrorRecords, reportFailure, waitingErrorRecords } from '@/lib/sync/errorRecords';
import { flushReadRecords } from '@/lib/sync/readRecords';
import { gateStatus, reauthHref, type GateState } from '@/lib/sync/owner-sync';
import { signedInBefore } from '@/lib/sync/ownerApi';
import { heardGate } from '@/lib/signInState';
import {
    excerpt,
    hasContent,
    needsSync,
    sessionLabel,
    type FailureNote,
    type SavedSession,
} from '@tsunagi/monitoring-engine';
import { deleteLocal, listLocal, putLocal } from '@/lib/sync/sessionStore';
import { describeSave, describeSync, savePhase, syncPhase, toSend } from '@/lib/sync/status';
import type { Datalog } from '@/views/datalog/useDatalog';
import { toSession, type Episode } from '@tsunagi/monitoring-engine';
import type { Journal } from './useJournal';
import { appNow } from '@tsunagi/monitoring-engine';

/**
 * The failures of this page's session: kept for SAVE, and each one sent as an error record the
 * moment it happens.
 *
 * Separate from `useSessions` because it has to exist BEFORE the link does — it is the link's
 * `onFailure` — while everything else here reads the link. `enabled` is the registry's answer for
 * `sessionSync`: in production nothing is kept and nothing is sent, and `reportFailure` checks the
 * build and the notice again on its own, so the dev server keeps notes but sends nothing, and the
 * preview sends nothing before its notice is acknowledged.
 */
export function useFailureNotes(enabled: boolean, ecuId: string) {
    const [notes, setNotes] = useState<FailureNote[]>([]);
    const ecuRef = useRef(ecuId);
    useEffect(() => {
        ecuRef.current = ecuId;
    }, [ecuId]);

    const onFailure = useCallback(
        (f: LinkFailure) => {
            if (!enabled) return;
            const lines = excerpt(f.log);
            // Bounded: a cable that fails every exchange for an hour must not grow a session past
            // what SYNC can send. The error records carry every one of them anyway.
            setNotes((prev) =>
                [...prev, { at: appNow(), job: f.job, error: f.error, errorKind: f.errorKind, excerpt: lines }].slice(-50),
            );
            reportFailure({
                ecu: ecuRef.current,
                job: f.job,
                error: f.error,
                errorKind: f.errorKind,
                transport: f.transport,
                mock: f.mode === 'practice',
                ident: f.ident,
                excerpt: lines,
            });
        },
        [enabled],
    );

    const clear = useCallback(() => setNotes([]), []);
    return { notes, onFailure, clear };
}

export type FailureNotes = ReturnType<typeof useFailureNotes>;

/** What the last action said. One line, in the pane's reserved notice slot. */
export interface SessionsNotice {
    text: string;
    tone: 'info' | 'ok' | 'warn' | 'error';
}

/**
 * MEMORY and SESSION SYNC — the device's saved sessions, SYNC, and the account's copies.
 *
 * Lives in the shell, like the datalog, because what it saves is the shell's: the link's read, the
 * recording, the failures. The tab only draws it.
 *
 * ## One session per connection
 *
 * A session starts unsaved. The first SAVE gives it an id, and every later SAVE replaces that same
 * record — so saving twice is not two sessions, and SYNC sends it again because it changed. The
 * next successful CONNECT after a save starts a new one. A connection that was never saved does
 * not start a new one: its failures stay in the session rather than vanishing because the cable
 * was replugged.
 *
 * ## What reaches the network
 *
 * Nothing unless `canSync()` — the preview build, once the owner has acknowledged the notice of
 * what it sends (lib/previewNotice.ts). The dev server shows the tab and keeps sessions on the
 * device, and says it has nowhere to send them. The account calls run only when the tab is open or
 * an action needs them; a hidden tab polls nothing.
 */
export function useSessions(input: {
    enabled: boolean;
    active: boolean;
    link: {
        state: LinkState;
        mode: LinkMode;
        ident: { hex: string; length: number } | null;
        faults: ErrorMemoryEntry[] | null;
    };
    ecuId: string;
    datalog: Pick<Datalog, 'capture' | 'samples'>;
    failures: FailureNotes;
    /** MEMORY's journal (useJournal): SAVE keeps the episode in progress, or one from the list. */
    journal: Journal;
}) {
    const { t } = useLang();
    const { enabled, active, link, ecuId, datalog, failures, journal } = input;
    // `canSync()` reads the acknowledgement when it is asked; the store is what re-renders this with
    // the new answer the moment AGREE is pressed.
    const noticeAcknowledged = useSyncExternalStore(
        previewNoticeStore.subscribe,
        previewNoticeStore.snapshot,
        previewNoticeStore.serverSnapshot,
    );
    const cloudEnabled = enabled && noticeAcknowledged && canSync();
    const online = useOnline();

    const [local, setLocal] = useState<SavedSession[] | null>(null);
    const [cloud, setCloud] = useState<CloudSessionRow[] | null>(null);
    const [diagnostics, setDiagnostics] = useState<CloudDiagnosticRow[] | null>(null);
    const [waiting, setWaiting] = useState(0);
    const [gate, setGate] = useState<{ state: GateState; label: string | null } | null>(null);
    const [busy, setBusy] = useState<string | null>(null);
    const [notice, setNotice] = useState<SessionsNotice | null>(null);
    // A send asked for with no network (IJ18): kept, and made once by itself when the network is back.
    const [sendWhenOnline, setSendWhenOnline] = useState(false);
    // The saved session MEMORY shows open: the screen's VIEW, or the assistant's monitoring_session open.
    const [viewing, setViewing] = useState<string | null>(null);

    // The session this connection is saved as, once it has been.
    const [current, setCurrent] = useState<{ id: string; createdAt: number; label: string } | null>(null);
    const [savedKey, setSavedKey] = useState<string | null>(null);

    // What is on screen, as one comparable value: whether it differs from what was last saved is
    // "unsaved work", which is what the re-sign-in confirmation protects.
    const contentKey = useMemo(
        () =>
            [
                link.ident?.hex ?? '-',
                link.faults === null ? '-' : link.faults.map((f) => f.errorCode).join(','),
                datalog.samples.length,
                failures.notes.length,
            ].join('|'),
        [link.ident, link.faults, datalog.samples.length, failures.notes.length],
    );
    const content = hasContent({
        ident: link.ident,
        faults: link.faults,
        samples: datalog.samples.length,
        failures: failures.notes.length,
    });
    // With the journal, "unsaved" is the episode in progress not kept yet, or grown since it was.
    // What SAVE keeps: the episode in progress, or else the newest one not kept — "save what I just
    // did" after the cable is already out. Named apart: a `.current` read inside a callback reads to
    // the compiler as a ref's.
    const episodeNow = journal.current ?? journal.unkept[0] ?? null;
    const keptNow = episodeNow ? journal.keptAs(episodeNow) : null;
    const unsaved = episodeNow
        ? enabled && (keptNow === null || episodeNow.end > keptNow.at)
        : enabled && content && contentKey !== savedKey;

    /**
     * Whether leaving this page would lose something. Not the same as `unsaved`: an episode not kept is
     * already on the device and MEMORY shows it afterwards, so only one the device could not write, or
     * work the journal does not hold, goes with the page.
     */
    const journaled = episodeNow !== null;
    const { written } = journal;
    const lostOnLeaving = useCallback(async () => unsaved && !(journaled && (await written())), [unsaved, journaled, written]);

    // A new connection after a saved one starts a new session.
    const clearFailures = failures.clear;
    const prevState = useRef(link.state);
    useEffect(() => {
        const was = prevState.current;
        prevState.current = link.state;
        if (was === 'connecting' && link.state === 'connected' && current !== null) {
            setCurrent(null);
            setSavedKey(null);
            clearFailures();
        }
    }, [link.state, current, clearFailures]);

    // Reads first, state after: each refresh resolves to a snapshot and one callback applies it,
    // so nothing sets state while an effect is still running.
    const refreshLocal = useCallback(
        () => (enabled ? listLocal().catch(() => [] as SavedSession[]).then(setLocal) : Promise.resolve()),
        [enabled],
    );

    const applyCloud = useCallback(
        (snap: Awaited<ReturnType<typeof readCloud>>) => {
            setGate(snap.gate);
            setWaiting(snap.waiting);
            if (snap.sessions) setCloud(snap.sessions);
            if (snap.diagnostics) setDiagnostics(snap.diagnostics);
        },
        [],
    );
    const refreshCloud = useCallback(
        () => (cloudEnabled ? readCloud().then(applyCloud) : Promise.resolve()),
        [cloudEnabled, applyCloud],
    );

    // Opened, or back online while open. Nothing is fetched for a tab nobody is looking at.
    useEffect(() => {
        if (!active) return;
        void refreshLocal();
        void refreshCloud();
    }, [active, online, refreshLocal, refreshCloud]);

    /** The session as it stands, written to this device. Returns it, or null if nothing was written. */
    /** An episode written to this device as a saved session, and marked kept in the journal. */
    const keepEpisode = useCallback(
        async (ep: Episode): Promise<SavedSession | null> => {
            const was = journal.keptAs(ep);
            const existing = was ? (local ?? []).find((s) => s.id === was.id) : undefined;
            const session = toSession(
                ep,
                { id: was?.id ?? crypto.randomUUID(), createdAt: existing?.createdAt, syncedAt: existing?.syncedAt ?? null },
                appNow(),
                ecuId,
                document.querySelector('meta[name="build-id"]')?.getAttribute('content') ?? null,
            );
            try {
                await putLocal(session);
            } catch {
                setNotice({ text: t.sessions_saveFailed, tone: 'error' });
                return null;
            }
            await journal.markKept(ep, session.id);
            return session;
        },
        [journal, local, ecuId, t],
    );

    const saveNow = useCallback(async (): Promise<SavedSession | null> => {
        if (episodeNow) return keepEpisode(episodeNow);
        const now = appNow();
        const head = current ?? { id: crypto.randomUUID(), createdAt: now, label: sessionLabel(now, ecuId, link.mode === 'practice') };
        const existing = (local ?? []).find((s) => s.id === head.id);
        const session: SavedSession = {
            v: 1,
            id: head.id,
            label: head.label,
            createdAt: head.createdAt,
            updatedAt: now,
            syncedAt: existing?.syncedAt ?? null,
            appBuild: document.querySelector('meta[name="build-id"]')?.getAttribute('content') ?? null,
            ecu: ecuId,
            mock: link.mode === 'practice',
            ident: link.ident,
            faults: link.faults,
            datalog: datalog.capture(),
            failures: failures.notes,
        };
        try {
            await putLocal(session);
        } catch {
            setNotice({ text: t.sessions_saveFailed, tone: 'error' });
            return null;
        }
        setCurrent(head);
        setSavedKey(contentKey);
        return session;
    }, [episodeNow, keepEpisode, current, ecuId, link.mode, link.ident, link.faults, local, datalog, failures.notes, contentKey, t]);

    /** SAVE on an episode from the list: kept whole, as it was recorded. */
    const keep = useCallback(
        async (start: number) => {
            const ep = journal.episodes.find((e) => e.start === start);
            if (!ep) return;
            setBusy(`keep:${start}`);
            const s = await keepEpisode(ep);
            if (s) setNotice({ text: t.sessions_saved, tone: 'ok' });
            await refreshLocal();
            setBusy(null);
        },
        [journal.episodes, keepEpisode, refreshLocal, t],
    );

    const save = useCallback(async () => {
        setBusy('save');
        const s = await saveNow();
        if (s) setNotice({ text: t.sessions_saved, tone: 'ok' });
        await refreshLocal();
        setBusy(null);
    }, [saveNow, refreshLocal, t]);

    /**
     * SAVE, then send every session on this device that the account does not have yet. One
     * action — the two halves of the same flow, never a second button somewhere else.
     *
     * Says how it went, to the screen (the notice line) and to its caller (the assistant's
     * monitoring_sync_upload), in the same terms: what went, and when something did not, why (SC05).
     */
    const sync = useCallback(async (): Promise<SyncOutcome> => {
        if (!cloudEnabled) return { sent: 0, stopped: 'noSync', status: null, tooLarge: [] };
        // No network: nothing can go now. Said, and kept: it goes once by itself when the network is back.
        if (!online) {
            setSendWhenOnline(true);
            setNotice({ text: t.sessions_sendWhenOnline, tone: 'info' });
            return { sent: 0, stopped: 'offline', status: null, tooLarge: [] };
        }
        setSendWhenOnline(false);
        setBusy('sync');
        const tooLarge: string[] = [];
        try {
            if (unsaved && !(await saveNow())) return { sent: 0, stopped: 'notSaved', status: null, tooLarge };
            const pending = (await listLocal()).filter(needsSync);
            if (pending.length === 0) {
                setNotice({ text: t.sessions_nothingToSend, tone: 'info' });
                return { sent: 0, stopped: null, status: null, tooLarge };
            }
            let sent = 0;
            for (const s of pending) {
                const r = await sendSession(s);
                if (r.ok) {
                    await putLocal({ ...s, syncedAt: s.updatedAt });
                    sent++;
                    continue;
                }
                if (r.tooLarge) {
                    // This one cannot go, ever, as it is. Say which, and let the rest go.
                    setNotice({ text: t.sessions_tooLarge(s.label), tone: 'warn' });
                    tooLarge.push(s.label);
                    continue;
                }
                const stopped = sendStoppedBy(r);
                setNotice({ text: stopped === 'expired' ? t.sessions_sendExpired : t.sessions_sendFailedAt(r.status), tone: 'error' });
                if (r.expired) setGate({ state: 'expired', label: gate?.label ?? null });
                return { sent, stopped, status: r.status, tooLarge };
            }
            if (sent > 0) {
                setNotice((n) => (n?.tone === 'warn' ? n : { text: t.sessions_sent(sent), tone: 'ok' }));
                await flushErrorRecords();
                await flushReadRecords();
            }
            return { sent, stopped: null, status: null, tooLarge };
        } finally {
            await refreshLocal();
            await refreshCloud();
            setBusy(null);
        }
    }, [cloudEnabled, online, unsaved, saveNow, refreshLocal, refreshCloud, gate, t]);

    // The network is back and a send was asked for while it was away: it goes now, once.
    useEffect(() => {
        if (!online || !sendWhenOnline) return;
        void Promise.resolve().then(sync);
    }, [online, sendWhenOnline, sync]);

    /**
     * An account copy back onto this device. It does not overwrite a device copy that has changes
     * the account has not seen — that would be SYNC running backwards and losing work.
     */
    const restore = useCallback(
        async (id: string) => {
            setBusy(`restore:${id}`);
            try {
                const { session, result } = await fetchCloudSession(id);
                if (!session) {
                    setNotice({ text: result.expired ? t.sessions_sendExpired : t.sessions_restoreFailed, tone: 'error' });
                    return;
                }
                const mine = (local ?? []).find((s) => s.id === id);
                if (mine && needsSync(mine) && mine.updatedAt > session.updatedAt) {
                    setNotice({ text: t.sessions_restoreNewer, tone: 'warn' });
                    return;
                }
                await putLocal({ ...session, syncedAt: session.updatedAt });
                setNotice({ text: t.sessions_restored, tone: 'ok' });
            } catch {
                setNotice({ text: t.sessions_saveFailed, tone: 'error' });
            } finally {
                await refreshLocal();
                setBusy(null);
            }
        },
        [local, refreshLocal, t],
    );

    const removeLocal = useCallback(
        async (id: string) => {
            setBusy(`local:${id}`);
            try {
                await deleteLocal(id);
                if (current?.id === id) {
                    setCurrent(null);
                    setSavedKey(null);
                }
            } finally {
                await refreshLocal();
                setBusy(null);
            }
        },
        [current, refreshLocal],
    );

    const removeCloud = useCallback(
        async (id: string) => {
            setBusy(`cloud:${id}`);
            const r = await deleteCloudSession(id);
            if (!r.ok) setNotice({ text: r.expired ? t.sessions_sendExpired : t.sessions_sendFailed, tone: 'error' });
            await refreshCloud();
            setBusy(null);
        },
        [refreshCloud, t],
    );

    const removeDiagnostic = useCallback(
        async (id: string) => {
            setBusy(`diag:${id}`);
            const r = await deleteDiagnostic(id);
            if (!r.ok) setNotice({ text: r.expired ? t.sessions_sendExpired : t.sessions_sendFailed, tone: 'error' });
            await refreshCloud();
            setBusy(null);
        },
        [refreshCloud, t],
    );

    /**
     * "Sign in again": the same-tab trip through the gate and m3 and back. Offered by the header,
     * the one door (AppHeader `SignInNotice`), and taken by the shell by itself (lib/signInLapse) —
     * both only while no link is open, so no cable, run or armed output can be cut by it.
     */
    const reauth = useCallback(() => location.assign(reauthHref()), []);

    // What SAVE and SYNC say, for both places they are drawn (lib/sync/status). SYNC has no look on
    // a build with nowhere to send: no cell and no button, rather than one that can only fail.
    const pending = (local ?? []).filter(needsSync).length;
    const counts = { busy, content, unsaved, pending };
    const saveLook = describeSave(savePhase(counts), t);
    const syncLook = cloudEnabled
        ? describeSync(syncPhase({ ...counts, online, gate: gate?.state ?? null, signedInBefore: signedInBefore() }), toSend(counts), t)
        : null;

    return {
        enabled,
        cloudEnabled,
        local,
        cloud,
        diagnostics,
        waiting,
        gate,
        busy,
        notice,
        content,
        unsaved,
        lostOnLeaving,
        /** What SAVE would write now, counted the way the lists count a saved one. */
        current: {
            faults: link.faults === null ? null : link.faults.length,
            samples: datalog.samples.length,
            failures: failures.notes.length,
        },
        pending,
        /** Whether the device has a network route now (navigator.onLine: false is reliable). */
        online,
        /** A send was asked for with no network, and goes by itself once it is back. */
        sendWhenOnline,
        /** The episode SAVE would keep now (the one in progress, else the newest not kept). */
        episodeNow,
        /** The saved session MEMORY shows open, and opening one (null: the list). */
        viewing,
        view: setViewing,
        saveLook,
        syncLook,
        save,
        keep,
        /** Joins an episode from the list to the one before it. */
        join: journal.join,
        /** Episodes recorded but not kept, newest first; each goes seven days after it ended. */
        unkept: journal.unkept,
        now: journal.now,
        undatedExpiry: journal.undatedExpiry,
        sync,
        restore,
        removeLocal,
        removeCloud,
        removeDiagnostic,
        reauth,
    };
}

export type Sessions = ReturnType<typeof useSessions>;

/**
 * How a SYNC went: how many sessions went, and, when it stopped before all had, why — in terms both
 * the notice line and the assistant's answer say.
 *
 *   - `noSync`: this build sends nothing (not the ACW build, or its notice not confirmed).
 *   - `offline`: no network; kept, and sent by itself once the network is back.
 *   - `notSaved`: what is on the screen could not be saved first.
 *   - `unreachable`: no answer from the server (status 0: the request did not complete).
 *   - `expired`: the sign-in has expired (401).
 *   - `noDestination`: there is nothing at the address to send to on this build (404).
 *   - `refused`: the server answered and did not take it (any other status), with the status.
 */
export interface SyncOutcome {
    sent: number;
    stopped: null | 'noSync' | 'offline' | 'notSaved' | 'unreachable' | 'expired' | 'noDestination' | 'refused';
    /** The HTTP status the server answered with, where it answered one. */
    status: number | null;
    /** Sessions too large ever to go as they are. */
    tooLarge: string[];
}

/** Why a send that did not go stopped, from the request's own answer. */
export function sendStoppedBy(r: { status: number; expired: boolean }): NonNullable<SyncOutcome['stopped']> {
    if (r.expired) return 'expired';
    if (r.status === 0) return 'unreachable';
    if (r.status === 404) return 'noDestination';
    return 'refused';
}

/**
 * The account's side, read in one go: the gate's state, then the lists and the outbox. When the gate
 * says the owner is signed in and records are waiting, they are sent here — an owner who signed in
 * again has just made the thing they were waiting for possible.
 *
 * Nothing at all before the notice is acknowledged — `gateStatus()` is a request too. And the gate
 * first, the lists only after it says `active`: the ACW build is open to everyone (operator,
 * 2026-12-02), and for someone not signed in the lists are not asked for (each asks the gate again
 * itself, lib/sync/ownerApi).
 */
async function readCloud() {
    if (!canSync()) return { gate: null, waiting: 0, sessions: null, diagnostics: null };
    const gate = await gateStatus();
    heardGate(gate.state, signedInBefore());
    if (gate.state !== 'active') return { gate, waiting: await waitingErrorRecords(), sessions: null, diagnostics: null };
    const [s, d, n] = await Promise.all([listCloudSessions(), listDiagnostics(), waitingErrorRecords()]);
    let waiting = n;
    if (gate.state === 'active' && n > 0) {
        await flushErrorRecords();
        waiting = await waitingErrorRecords();
    }
    if (gate.state === 'active') await flushReadRecords();
    return {
        gate,
        waiting,
        sessions: s.ok && s.data ? s.data.sessions : null,
        diagnostics: d.ok && d.data ? d.data.diagnostics : null,
    };
}
