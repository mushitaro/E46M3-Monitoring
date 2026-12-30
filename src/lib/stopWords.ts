import type { Stopped } from './arming';
import type { Catalog } from './i18n/catalog';

/**
 * How a stop is said. One rule, for the notice line and for ACTUATOR's last line: "stopped" only when the
 * module answered the stop, however it came to be sent. With no OK the part may still be on, so the
 * sentence says that it is not known, and what ends it: the ECU's own time-out where its SGBD states one,
 * else nothing the app can promise.
 */
type StopWords = Pick<
    Catalog,
    'actuation_stopped' | 'actuation_timedOut' | 'actuation_switched' | 'actuation_lineBack' | 'actuation_unconfirmed' | 'actuator_how' | 'actuator_howUnconfirmed'
>;

export function stopSentence(s: Stopped, part: string, t: StopWords): string {
    if (!s.confirmed) return t.actuation_unconfirmed(part, s.entry.ecuTimeoutS ?? null);
    if (s.how === 'timeout') return t.actuation_timedOut(part, s.entry.timeoutS ?? 10);
    if (s.how === 'switch') return t.actuation_switched(part);
    if (s.how === 'lineBack') return t.actuation_lineBack(part);
    return t.actuation_stopped(part);
}

export const stopHowWord = (s: Stopped, t: StopWords): string => (s.confirmed ? t.actuator_how[s.how] : t.actuator_howUnconfirmed);
