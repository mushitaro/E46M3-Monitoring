/**
 * The boards' order of a tab's rows, where a board draws one (canvas v20): the rows named here first, in
 * this order, and the rest as they come. The tab and MULTI (which speaks of the tab's first row when none
 * is chosen) use the same order.
 *
 * - ADAPTATION of the DSC MK60 (canvas G): the steering-angle zeroing first, the adjustment that also
 *   goes to another module.
 * - DATALOG of the DSC MK60 (canvas J1): the wheel speeds, the sensors, their zero points, the switches,
 *   the steering's limits, the flat-tyre warning, then the CAN messages.
 */
import type { JobRow } from './rows';

const FIRST: Readonly<Record<string, Readonly<Record<string, readonly string[]>>>> = {
    adaptation: { dsc_mk60: ['LENKWINKEL_DSC_ABGLEICHEN'] },
    datalog: {
        dsc_mk60: [
            'STATUS_RADGESCHWINDIGKEIT',
            'STATUS_SENSOREN',
            'STATUS_SENSOREN_OFFSET',
            'STATUS_SCHALTER',
            'STATUS_LWS_LI_RE_MAX',
            'STATUS_LESEN_RPA',
            'STATUS_CAN_LWS_1_LESEN',
            'STATUS_CAN_DME_1_LESEN',
        ],
    },
};

export function inBoardOrder<R extends Pick<JobRow, 'job'>>(tab: string, moduleId: string, rows: readonly R[]): R[] {
    const first = FIRST[tab]?.[moduleId] ?? [];
    const rank = (job: string) => {
        const i = first.indexOf(job);
        return i < 0 ? first.length : i;
    };
    return rows
        .map((r, i) => ({ r, i }))
        .sort((a, b) => rank(a.r.job) - rank(b.r.job) || a.i - b.i)
        .map((x) => x.r);
}

/** How many rows a board shows before the rest fold under 「… ほか n（…）」 (canvas J1: 8). */
export const SHOWN_ROWS: Readonly<Record<string, number>> = { datalog: 8 };
