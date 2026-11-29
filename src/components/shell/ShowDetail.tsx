'use client';

import { createContext, useContext } from 'react';

/**
 * 「詳細」— a press whose answer is drawn in MULTI (canvas N1, audit M6).
 *
 * From 900 up MULTI is beside the list, so the detail is already in view. Below 900 (the head unit's
 * 683×400) MAIN and MULTI take turns in one cell, and a press that put its detail in MULTI left the
 * list up: the detail was drawn where nobody could see it. So the shell hands every view one call,
 * and a press that opens a detail calls it after choosing what to show: below 900 it turns the cell
 * over to VISU, and the footer's VISU lights. The way back is the footer's LIST, the one way back;
 * the list keeps its scroll and its chosen row, because the window under it was never unmounted
 * (components/shell/Overlaid).
 *
 * A view outside the shell (a test, a host that lays the windows out itself) gets the default, which
 * does nothing.
 */
const ShowDetailContext = createContext<() => void>(() => {});

export const ShowDetailProvider = ShowDetailContext.Provider;

export function useShowDetail(): () => void {
    return useContext(ShowDetailContext);
}
