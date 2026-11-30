/**
 * A job that takes values, split into the items a person runs (design v20, canvas M7 and N2; owner's OK
 * 2026-11-29): SMG II's STEUERN_STELLGLIED is not one row with a list of 「HYDROPUMPE · AKTIV · 0」, it is
 * 「油圧ポンプを入れる」「油圧ポンプを切る」「クラッチの電磁弁を位置で動かす」… — one row each, each with its own
 * RUN, the gate's word for it and the frame agreed for it.
 *
 * An item is a part (the job's first value) and what is done to it (the second): switched on, switched
 * off, moved by a position or driven by a current. Its sets of values are the agreed ones only
 * (lib/agreedChoices: the app's SGBD code and EdiabasLib build the same frame, and a start's stop is
 * agreed too); sets that build the same frame are one, so an item whose last value changes nothing has no
 * value to choose, and one whose value matters (a position) is chosen on the row. 「切る」 sends the stop of
 * 「入れる」 for the same part, once: the frame the stop of a running part would send.
 *
 * The rows the design draws first are `FEATURED`; the module's other items are folded under them
 * (「ほか」), and a filter that finds one opens the fold.
 *
 * Names: the part as the module's own data names it (smg2-workflows `actuators`, lib/partName), with
 * 「電磁弁 X」 said as 「Xの電磁弁」 so it reads as a sentence, and the verb of the mode. The item's words are
 * drafts (訳案) until the owner settles them on the names page (J4).
 *
 * Pure, so vitest (node) holds it.
 */
import type { CatalogJob } from '@tsunagi/monitoring-engine';
import type { AgreedChoice } from './agreedChoices';

/** The parts a module's own data names, by the value that selects them (lib/partName `partTable`). */
export type PartTable = ReadonlyMap<string, { ja: string; en: string }>;

export interface ActuatorItem {
    /** `HYDROPUMPE/AKTIV`: the part and what is done to it. */
    key: string;
    part: string;
    mode: string;
    name: { ja: string; en: string };
    /** Its agreed sets, one per distinct frame: one where no value is left to choose. */
    choices: AgreedChoice[];
    /** `start` leaves the part on until its stop (armed); `pulse` sends once (「切る」). */
    phase: 'start' | 'pulse';
    /** Drawn first; the rest are folded under 「ほか」. */
    featured: boolean;
}

/** What is done to the part, by the job's second value, in the order an item list reads. */
const MODES: ReadonlyArray<{ mode: string; ja: string; en: (p: string) => string }> = [
    { mode: 'AKTIV', ja: 'を入れる', en: (p) => `Switch on the ${p}` },
    { mode: 'INAKTIV', ja: 'を切る', en: (p) => `Switch off the ${p}` },
    { mode: 'POSITIONSVORGABE', ja: 'を位置で動かす', en: (p) => `Move the ${p} to a position` },
    { mode: 'STROMVORGABE', ja: 'を電流で動かす', en: (p) => `Drive the ${p} by current` },
];

/** The jobs that split into items, and the items the design draws first (canvas M7), by module and job. */
const FEATURED: Readonly<Record<string, readonly string[]>> = {
    'smg2:STEUERN_STELLGLIED': ['HYDROPUMPE/AKTIV', 'HYDROPUMPE/INAKTIV', 'MAGNETVENTIL_KUPPLUNG/POSITIONSVORGABE', 'SHIFTLOCK/AKTIV'],
};

/** The jobs drawn by themselves after a module's folded items (canvas M7: the SMG II's TESTPRG_STOP). */
const TAIL: Readonly<Record<string, readonly string[]>> = {
    smg2: ['TESTPRG_STOP'],
};

export const tailOf = (moduleId: string): readonly string[] => TAIL[moduleId] ?? [];

/** 「電磁弁 クラッチ」 → 「クラッチの電磁弁」: the part said so that a verb can follow it. */
export function partWords(ja: string): string {
    const m = /^電磁弁 (.+)$/.exec(ja);
    return m ? `${m[1]}の電磁弁` : ja;
}

const sameFrame = (a: AgreedChoice, b: AgreedChoice) => a.start.hex === b.start.hex;

/**
 * The items of a job, or null where it does not split (its values are not a part and a mode): such a job
 * keeps its one row and its list of sets.
 */
export function itemsOf(moduleId: string, job: Pick<CatalogJob, 'id' | 'args'>, choices: readonly AgreedChoice[], parts: PartTable): ActuatorItem[] | null {
    // Only the jobs the design splits (canvas M7): another module's values are not known to be a part and a mode.
    if (!(`${moduleId}:${job.id}` in FEATURED) || job.args.length < 2 || choices.length === 0) return null;
    if (!choices.every((c) => c.start.args.length >= 2 && MODES.some((m) => m.mode === c.start.args[1]))) return null;
    const featured = new Set(FEATURED[`${moduleId}:${job.id}`] ?? []);
    const byKey = new Map<string, AgreedChoice[]>();
    const add = (key: string, c: AgreedChoice) => {
        const list = byKey.get(key) ?? [];
        if (!list.some((x) => sameFrame(x, c))) list.push(c);
        byKey.set(key, list);
    };
    for (const c of choices) {
        const [part, mode] = c.start.args;
        add(`${part}/${mode}`, c);
        // 「切る」: the stop of 「入れる」, sent once. Only where the stop is the same job's own frame.
        if (mode === 'AKTIV' && c.stop && c.stop.jobId === job.id && c.stop.args[1] === 'INAKTIV') {
            const names = job.args.map((a) => a.name);
            add(`${part}/INAKTIV`, { start: c.stop, label: c.stop.args.join(' · '), values: Object.fromEntries(names.map((n, i) => [n, c.stop!.args[i]])) });
        }
    }
    const partOrder = [...new Set(choices.map((c) => c.start.args[0]))];
    const items: ActuatorItem[] = [];
    for (const part of partOrder) {
        const named = parts.get(part);
        const ja = named ? partWords(named.ja) : part;
        const en = named ? named.en : part;
        for (const m of MODES) {
            const key = `${part}/${m.mode}`;
            const list = byKey.get(key);
            if (!list) continue;
            items.push({
                key,
                part,
                mode: m.mode,
                name: { ja: `${ja}${m.ja}`, en: m.en(en) },
                choices: list,
                phase: m.mode === 'INAKTIV' ? 'pulse' : list[0].stop ? 'start' : 'pulse',
                featured: featured.has(key),
            });
        }
    }
    // Featured first, in the design's order; the rest in the module's order.
    const order = [...featured];
    return [...items.filter((i) => i.featured).sort((a, b) => order.indexOf(a.key) - order.indexOf(b.key)), ...items.filter((i) => !i.featured)];
}

/** The value a set of an item is chosen by: the values after the part and the mode. */
export const valueOf = (c: AgreedChoice) => c.start.args.slice(2).join(' · ');
