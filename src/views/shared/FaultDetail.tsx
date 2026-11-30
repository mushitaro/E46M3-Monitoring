'use client';

import { createContext, useContext } from 'react';
import type { FaultEntry } from '@tsunagi/monitoring-engine';

/**
 * Which fault's six questions MULTI shows (canvas M2, M3, N1; owner's design v20, 2026-11-29).
 *
 * The list is one line a fault: its code, its name, present or stored, how many times, what its SGBD marks
 * it with, and 「詳細」. The six questions are not opened under the row any more: they are MULTI's, beside
 * the list from 900 up, and in its place below 900 (the shell's `useShowDetail` turns the cell over to VISU).
 * DIAGNOSIS of one module, ALL MODULES opened under an address and a saved session on MEMORY all draw their
 * faults with `FaultEntries`, and each row hands the shell the fault it is through this one call, so the
 * detail reads the same whichever list it was chosen from.
 *
 * Outside the shell (a test, a host that lays the windows out itself) nothing is chosen and a press does
 * nothing.
 */
export interface FaultShown {
    entry: FaultEntry;
    /** Which list the fault was chosen from (the scan row's address), so two modules' same code stay apart. */
    where: string;
    /** The read's frames as sent and the bytes that came back: folded under the six questions. */
    bytes?: ReadonlyArray<{ request: string; response: string | null; source?: string }>;
    /** Said under the six questions: the reading is not yet confirmed on a car. */
    unverified?: string;
    /** The module's name, for the detail's source chip (canvas M3: 「出所 SMG II の FS_LESEN」). */
    module?: string;
}

export interface FaultDetailState {
    shown: FaultShown | null;
    show: (f: FaultShown) => void;
}

const FaultDetailContext = createContext<FaultDetailState>({ shown: null, show: () => {} });

export const FaultDetailProvider = FaultDetailContext.Provider;

export function useFaultDetail(): FaultDetailState {
    return useContext(FaultDetailContext);
}

/** Whether a row is the fault MULTI shows. */
export const isShown = (shown: FaultShown | null, where: string, e: FaultEntry) =>
    !!shown && shown.where === where && shown.entry.codeText === e.codeText && shown.entry.via === e.via;
