/**
 * A fault (engine `FaultEntry`) in the reader's words, for the screen and for the assistant alike (要望 #14,
 * PR 5): the six questions — what, present now or stored, when, under what conditions, how many times,
 * and what its SGBD marks it with (the warning lamp, sporadic). There is no severity (operator, D5): the
 * SGBDs hold none and the app makes none.
 *
 * Names come from the module's own catalogue through the engine; a name the catalogue has no translation
 * for is the SGBD's German, said to be untranslated (`translated: false`), never a guess. The SGBD's own
 * name stays beside every name (`sgbd`), so a wrong translation can be checked against what the module said.
 */
import { humanName, type FaultCondition, type FaultEntry, type FaultName, type HumanName } from '@tsunagi/monitoring-engine';
import { displayUnit } from './faultText';
import { isUnnamedLocation, kindsJa } from './faultKinds';

type Lang = 'ja' | 'en';

/** A catalogue name in the reader's language, or the SGBD's German where none was written. */
export function nameIn(name: FaultName | null, sgbd: string | null, lang: Lang): { text: HumanName; translated: boolean } | null {
    const own = name ? (lang === 'ja' ? name.ja : name.en) : null;
    if (own) return { text: humanName(own), translated: true };
    const de = name?.de ?? sgbd;
    return de && !isUnnamedLocation(de) ? { text: humanName(de), translated: false } : null;
}

/** The fault's own name: what the screen puts in the row's name slot. Null: its SGBD names nothing here. */
export const faultTitle = (e: FaultEntry, lang: Lang) => nameIn(e.name, e.sgbdText, lang);

/** A condition's name. */
export const conditionTitle = (c: FaultCondition, lang: Lang) => nameIn(c.name, c.sgbd, lang);

/** A value as a person reads it: thousands grouped, the unit as a person writes it. */
export function valueText(c: Pick<FaultCondition, 'value' | 'unit'>): { value: string; unit: string | undefined } {
    const v = typeof c.value === 'number' ? c.value.toLocaleString('en-US', { maximumFractionDigits: 3 }) : String(c.value);
    return { value: v, unit: displayUnit(c.unit) };
}

/** The records of conditions an entry holds, in order: the odometer reading and the rest of each. */
export function recordsOf(e: FaultEntry): Array<{ set: number; when: FaultCondition | null; conditions: FaultCondition[] }> {
    const sets = [...new Set([...e.when, ...e.conditions].map((c) => c.set))].sort((a, b) => a - b);
    return sets.map((set) => ({ set, when: e.when.find((c) => c.set === set) ?? null, conditions: e.conditions.filter((c) => c.set === set) }));
}

/** Whether every record after the first holds the same as the first (said once, the rest folded). */
export function recordsAlike(records: ReturnType<typeof recordsOf>): boolean {
    const key = (r: (typeof records)[number]) => JSON.stringify([r.when?.value, r.conditions.map((c) => [c.number, c.sgbd, c.value])]);
    return records.length > 1 && records.every((r) => key(r) === key(records[0]));
}

const STATE_JA = { true: '今出ている', false: '記録のみ（今は出ていない）', null: 'SGBD は言っていない' } as const;
const STATE_EN = { true: 'present now', false: 'stored, not present now', null: 'its SGBD does not say' } as const;

/**
 * A fault as the assistant reads it: the same six answers the screen shows, in English and the screen's
 * Japanese, each condition with the SGBD's own name beside it (`sgbd`) and no result names of the
 * SGBD's (`F_UW…`) where a person's words go. The bytes are not here: they stay in the read's `raw`.
 */
export function describeFault(e: FaultEntry) {
    const ja = faultTitle(e, 'ja');
    const en = faultTitle(e, 'en');
    const cond = (c: FaultCondition) => {
        const n = conditionTitle(c, 'en');
        const j = conditionTitle(c, 'ja');
        return {
            record: c.set,
            name: n?.text ?? null,
            nameJa: j?.translated ? j.text : null,
            value: c.value,
            unit: displayUnit(c.unit) ?? null,
            sgbd: c.sgbd,
        };
    };
    const key = String(e.present) as 'true' | 'false' | 'null';
    return {
        code: e.codeText,
        location: e.code,
        // What: the SGBD's own (German) text, and its name from the module's own table in Japanese and English.
        text: e.sgbdText && !isUnnamedLocation(e.sgbdText) ? e.sgbdText : (e.name?.de ?? null),
        textJa: ja?.translated ? ja.text : !ja ? 'この場所の名前は SGBD に無い' : null,
        textEn: en?.translated ? en.text : null,
        ...(!ja && !en ? { unnamed: 'Its SGBD has no name for this location.' } : {}),
        // Present now or stored only, as its SGBD says (null: it does not say).
        present: e.present,
        state: STATE_EN[key],
        stateJa: STATE_JA[key],
        // When: the odometer reading each record of conditions was stored at.
        when: e.when.map((c) => ({ record: c.set, value: c.value, unit: displayUnit(c.unit) ?? null, sgbd: c.sgbd })),
        // Under what conditions, record by record.
        conditions: e.conditions.map(cond),
        // How many times (null: the read gives no count).
        count: e.count,
        // What its SGBD marks it with. No severity: the SGBDs hold none (D5).
        sporadic: e.sporadic,
        lamp: e.lamp,
        kinds: e.kinds,
        kindsJa: kindsJa(e.kinds),
        via: e.via,
        ...(e.unverified ? { unverified: true } : {}),
    };
}
