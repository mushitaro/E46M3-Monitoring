/** The screen is handed the recording's samples this often. */
export const DRAW_EVERY_MS = 500;
/** Samples the page has put off drawing for this long are drawn without waiting for its other work. */
export const DRAW_LATE_MS = 1000;

/**
 * How to hand the screen the samples so far: in slices between the page's other work, at once, or not yet.
 *
 * The slices start over whenever something else on the page changes, and handing over newer samples starts
 * them over too. While a recording runs both happen all the time, so on a slow machine the slices never
 * finished until React gave up waiting, five seconds on: the graph, the current values and the plan's
 * 「取った」 stood still that long. So samples still being drawn are left alone, and drawn at once when late.
 */
export function drawHow(now: number, last: { handedAt: number; drawn: boolean }): 'wait' | 'slices' | 'at-once' {
    const since = now - last.handedAt;
    if (last.drawn) return since < DRAW_EVERY_MS ? 'wait' : 'slices';
    return since < DRAW_LATE_MS ? 'wait' : 'at-once';
}
