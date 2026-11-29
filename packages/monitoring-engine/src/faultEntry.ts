/**
 * One fault, in one shape, whichever way it was read (要望 #14, 「故障表示の作り直し」, PR 5).
 *
 * A fault memory reaches the app four ways: the MSS54's own decoder (`@tsunagi/ds2-mss54`), the module's
 * own FS_LESEN run in the app (./sgbd/faultRead, ./sgbd/results `SgbdFault`), the place its SGBD reads
 * the records from (./faultLayouts, not yet confirmed on a car), and the DSC MK60's `$58` read as ISO
 * 14230 lays it out (./kwpOnDs2, an estimate). Each used to come out in its own form, and the second
 * came out as the SGBD's result list: `F_UW1_TEXT`, `F_UW1_WERT`, `F_HFK`… in a row, so SMG II's 0xB2
 * on the morning of 2026-11-28 read as German names and numbers, and the conditions it was stored
 * under never reached the screen at all.
 *
 * Here every reading becomes the same answer to the same questions — what, present now or stored
 * only, when (the odometer reading it was stored at), under what conditions, how many times — and the
 * screen (one part, on ScanView, DiagnosisView and SessionsView), the assistant's answer and GREN BLUE
 * SUITE all read that one shape. What the module's own SGBD does not say is left empty (null, `[]`),
 * never filled in: there is no "severity" here (operator, D5, 2026-11-29: the SGBDs hold none, so the
 * app makes none; the warning lamp, present-or-stored and the count are what they say, and are shown).
 *
 * Names come from the module's own catalogue (`<id>.jobs.json`: the fault text table FORTTEXTE, the
 * condition table FUMWELTTEXTE as `envFields`, each with its German and the generated ja/en), passed in
 * by the caller; without it the SGBD's own German is all there is. Nothing here is a word of the
 * engine's for a person: the provenance is a key the screens put in their own language.
 *
 * The bytes stay the answer. An entry sits beside the raw read (the exchanges a caller keeps); it never
 * replaces it, and the screens fold the bytes under the entry rather than drop them (audit K4).
 */
import type { ErrorMemoryEntry } from '@tsunagi/ds2-mss54';
import type { EcuProfile, EnvField, LocalisedText } from './ecuCatalog.ts';
import type { DecodedFault } from './faultLayouts.ts';
import { hexCode, mss54Present, mss54Sporadic, presentFromKinds } from './faultState.ts';
import type { KwpDtc } from './kwpOnDs2.ts';
import type { ReadValue, SgbdFault } from './sgbd/results.ts';

/** How a fault was read, which is also how far it can be trusted. */
export type FaultVia =
    /** The MSS54's own decoder (ported from its SGBD, checked against recordings). */
    | 'mss54-decoder'
    /** The module's own FS_LESEN, run in the app on the module's answer. */
    | 'sgbd-job'
    /** Where its SGBD's FS_LESEN reads the records (fault-layouts.json): checked in simulation, not on a car. */
    | 'fault-layout'
    /** A KWP2000 `$58` answer read as ISO 14230 lays it out: an estimate. */
    | 'kwp-iso14230';

/** Where "present now" was read from. */
export type PresentFrom =
    /** The SGBD's own kind text (`F_ARTn_TEXT`, `F_VORHANDEN_TEXT`) said it. */
    | 'sgbd-kind-text'
    /** The MSS54 type byte's bit 6, as its SGBD's FARTMATRIX names it (faultState `MSS54_PRESENT_SOURCE`). */
    | 'mss54-type-bit'
    /** The bit its SGBD's FS_LESEN reads as present (fault-layouts.json). */
    | 'layout-bit';

/** A name from the module's own catalogue: its SGBD's German, and the generated Japanese and English (null where none was written). */
export interface FaultName {
    de: string;
    ja: string | null;
    en: string | null;
}

/** One condition the module recorded with the fault (an environment value, `F_UWn_*`, a freeze-frame field). */
export interface FaultCondition {
    /** Which record of conditions it is in, from 1 (`F_UW_SATZ`, the MSS54's freeze frame). */
    set: number;
    /** Its number in the module's own condition table (`F_UWn_NR`, FORTTEXTE `UW_n`), or null where none was given. */
    number: number | null;
    value: number | string;
    /** As the SGBD writes it (`Grad C`, `km`, `V`); null where it gives none. */
    unit: string | null;
    /** The SGBD's own name for it (`F_UWn_TEXT`, or the catalogue's German for the number). Kept for provenance. */
    sgbd: string | null;
    /** Its name in the module's catalogue (`envFields`), when the catalogue holds the number. */
    name: FaultName | null;
    /** The odometer reading (unit `km`, or the SGBD calls it `Kilometerstand`): the fault's "when". */
    odometer: boolean;
}

export interface FaultEntry {
    /** The location number in the module's own fault table (`F_ORT_NR`, the MSS54's code); null where the read gave none. */
    code: number | null;
    /** The code as the module's catalogue spells it (`0xB2`, `0x5D8C`), or plain hex; `?` where there is none. */
    codeText: string;
    /** The SGBD's own (German) text for the location, as its job reported it; null where it gave none. */
    sgbdText: string | null;
    /** The location's name in the module's catalogue (FORTTEXTE), when it holds the code. */
    name: FaultName | null;
    /** Present now (true), stored only (false), or not said (null). */
    present: boolean | null;
    presentFrom: PresentFrom | null;
    /** Sporadic (true), static (false), or not said (null) — the SGBD's own kind text or the MSS54's bit 7. */
    sporadic: boolean | null;
    /** Whether the SGBD says it lights a warning lamp (`F_WARNUNG_TEXT`, DSC MK60), or null where it does not say. */
    lamp: boolean | null;
    /** How many times it was counted (`F_HFK`, the MSS54's frequency counter); null where the read gives none. */
    count: number | null;
    /** The odometer readings it was stored at, one per record of conditions that holds one. */
    when: FaultCondition[];
    /** The other conditions recorded with it, record by record. */
    conditions: FaultCondition[];
    /** The SGBD's own words for what kind of fault (`F_ARTn_TEXT` and the like), as it wrote them. */
    kinds: string[];
    via: FaultVia;
    /** The reading is not yet confirmed on a car (the layout and the `$58` estimate). Said wherever it is shown. */
    unverified: boolean;
    /**
     * What the read reported that none of the questions takes (the job's bookkeeping, a logistics counter,
     * a `$58` status byte), by the SGBD's names. Kept, folded under the entry with the bytes; never dropped.
     */
    other: ReadValue[];
}

/** A fault read as it was kept: whichever reading reached it, before names are put on it. */
export type FaultSource =
    | { via: 'mss54-decoder'; entries: ErrorMemoryEntry[] }
    | { via: 'sgbd-job'; faults: SgbdFault[] }
    | { via: 'fault-layout'; faults: DecodedFault[] }
    | { via: 'kwp-iso14230'; dtcs: KwpDtc[] };

const numberOf = (code: string | number | null | undefined): number | null => {
    if (code === null || code === undefined) return null;
    const n = typeof code === 'number' ? code : parseInt(code, 16);
    return Number.isFinite(n) ? n : null;
};

/** A catalogue text as a name; null where it holds nothing. A translation that is only the German again is no translation. */
function nameOf(profile: EcuProfile | null, ref: number | undefined): FaultName | null {
    if (!profile || ref === undefined) return null;
    const t: LocalisedText | undefined = profile.texts[ref];
    if (!t || !(t.de || t.ja || t.en)) return null;
    const own = (s: string | undefined) => (s && s.trim() && s.trim() !== t.de.trim() ? s : null);
    return { de: t.de, ja: own(t.ja), en: own(t.en) };
}

function catalogFault(profile: EcuProfile | null, code: number | null) {
    if (!profile || code === null) return undefined;
    return profile.faultText.find((f) => numberOf(f.code) === code);
}

function envField(profile: EcuProfile | null, n: number | null): EnvField | undefined {
    if (!profile || n === null) return undefined;
    return profile.envFields.find((e) => numberOf(e.code) === n);
}

const KM = /^km$/i;
const ODOMETER_TEXT = /kilometerstand|km-stand|odometer/i;
const isOdometer = (unit: string | null, sgbd: string | null) => (!!unit && KM.test(unit.trim())) || (!!sgbd && ODOMETER_TEXT.test(sgbd));

/** The code and both names of a location. */
function located(profile: EcuProfile | null, code: number | null): Pick<FaultEntry, 'code' | 'codeText' | 'name'> {
    const known = catalogFault(profile, code);
    return {
        code,
        codeText: code === null ? '?' : (known?.code ?? hexCode(code)),
        name: known ? nameOf(profile, known.text) : null,
    };
}

const SPORADIC = /sporadisch(er)?\s+fehler|fehler\s+(ist\s+)?sporadisch/i;
const STATIC = /statischer\s+fehler|nicht\s+sporadisch/i;
const LAMP_ON = /das\s+aufleuchten\s+einer\s+warnlampe/i;
const LAMP_OFF = /kein\s+aufleuchten\s+einer\s+warnlampe/i;

function sporadicFromKinds(kinds: readonly string[]): boolean | null {
    if (kinds.some((k) => STATIC.test(k))) return false;
    if (kinds.some((k) => SPORADIC.test(k))) return true;
    return null;
}

function lampFromKinds(kinds: readonly string[]): boolean | null {
    if (kinds.some((k) => LAMP_OFF.test(k))) return false;
    if (kinds.some((k) => LAMP_ON.test(k))) return true;
    return null;
}

/**
 * The results a module's own FS_LESEN reported for one entry, as the questions take them. The conditions
 * are the `F_UWn_*` groups — `NR` its number in the module's condition table, `TEXT` the SGBD's name,
 * `WERT` with its `EINH` the value — in the record `F_UW_SATZ` last named; `F_HFK` is the count. The rest
 * stays as the job named it.
 */
function ofSgbd(f: SgbdFault, profile: EcuProfile | null): FaultEntry {
    const conditions = new Map<string, FaultCondition>();
    const other: ReadValue[] = [];
    let set = 1;
    let count: number | null = null;
    for (const v of f.values) {
        if (v.name === 'F_UW_SATZ' && typeof v.value === 'number') {
            set = v.value;
            continue;
        }
        if (v.name === 'F_HFK' && typeof v.value === 'number') {
            count = v.value;
            continue;
        }
        const m = /^F_UW(\d+)_(NR|TEXT|WERT)$/.exec(v.name);
        if (!m) {
            other.push(v);
            continue;
        }
        const key = m[1];
        const c = conditions.get(key) ?? { set, number: null, value: '', unit: null, sgbd: null, name: null, odometer: false };
        if (m[2] === 'NR') c.number = typeof v.value === 'number' ? v.value : numberOf(String(v.value));
        else if (m[2] === 'TEXT') c.sgbd = typeof v.value === 'string' && v.value.trim() && !/^-+$/.test(v.value.trim()) ? v.value : null;
        else {
            c.value = v.value;
            c.unit = v.unit && v.unit.trim() && v.unit.trim() !== '-' ? v.unit : null;
        }
        conditions.set(key, c);
    }
    const all = [...conditions.values()]
        // A slot the job names but the module left empty (no number, no name) is no condition.
        .filter((c) => c.number !== null || c.sgbd !== null)
        .map((c) => {
            const field = envField(profile, c.number);
            const name = field ? nameOf(profile, field.text) : null;
            const sgbd = c.sgbd ?? name?.de ?? null;
            return { ...c, sgbd, name, odometer: isOdometer(c.unit, sgbd) };
        });
    const present = presentFromKinds(f.kinds);
    return {
        ...located(profile, f.code),
        sgbdText: f.text,
        present,
        presentFrom: present === null ? null : 'sgbd-kind-text',
        sporadic: sporadicFromKinds(f.kinds),
        lamp: lampFromKinds(f.kinds),
        count,
        when: all.filter((c) => c.odometer),
        conditions: all.filter((c) => !c.odometer),
        kinds: f.kinds,
        via: 'sgbd-job',
        unverified: false,
        other,
    };
}

/**
 * The MSS54's freeze frames, field by field: which four fields this fault stores (FORTTEXTE `UW_1..UW_4`,
 * the catalogue's `env`), each byte scaled as FUMWELTTEXTE says. Without the catalogue the bytes cannot
 * be named, and no condition is made of them (the caller keeps the bytes).
 */
function ofMss54(e: ErrorMemoryEntry, profile: EcuProfile | null): FaultEntry {
    const loc = located(profile, e.errorCode);
    const known = catalogFault(profile, e.errorCode);
    const all: FaultCondition[] = [];
    e.environmentSets.forEach((s, i) => {
        const bytes = [s.condition1, s.condition2, s.condition3, s.condition4];
        bytes.forEach((b, k) => {
            const n = numberOf(known?.env?.[k]);
            const field = envField(profile, n);
            if (!field) return;
            const raw = b * (field.scale ?? 1) + (field.add ?? 0);
            const value = Number.isInteger(raw) ? raw : Number(raw.toFixed(1));
            const name = nameOf(profile, field.text);
            const unit = field.unit ?? null;
            all.push({ set: i + 1, number: n, value, unit, sgbd: name?.de ?? null, name, odometer: isOdometer(unit, name?.de ?? null) });
        });
    });
    return {
        ...loc,
        sgbdText: loc.name?.de ?? null,
        present: mss54Present(e.errorType),
        presentFrom: 'mss54-type-bit',
        sporadic: mss54Sporadic(e.errorType),
        lamp: null,
        count: e.frequencyCounter,
        when: all.filter((c) => c.odometer),
        conditions: all.filter((c) => !c.odometer),
        kinds: [],
        via: 'mss54-decoder',
        unverified: false,
        other: [
            { name: 'logisticsCounter', value: e.logisticsCounter, unit: null },
            ...e.environmentSets.map((s, i) => ({ name: `environmentSet${i + 1}.counter`, value: s.counter, unit: null })),
        ],
    };
}

function ofLayout(f: DecodedFault, profile: EcuProfile | null): FaultEntry {
    const loc = located(profile, numberOf(f.code));
    return {
        ...loc,
        codeText: loc.code === null ? f.code : loc.codeText,
        sgbdText: loc.name?.de ?? null,
        present: f.present,
        presentFrom: f.present === null ? null : 'layout-bit',
        sporadic: null,
        lamp: null,
        count: f.count,
        when: [],
        conditions: [],
        kinds: [],
        via: 'fault-layout',
        unverified: true,
        other: [],
    };
}

function ofKwp(d: KwpDtc, profile: EcuProfile | null): FaultEntry {
    const loc = located(profile, numberOf(d.code));
    return {
        ...loc,
        sgbdText: loc.name?.de ?? null,
        present: null,
        presentFrom: null,
        sporadic: null,
        lamp: null,
        count: null,
        when: [],
        conditions: [],
        kinds: [],
        via: 'kwp-iso14230',
        unverified: true,
        other: [{ name: 'status', value: `0x${d.status.toString(16).padStart(2, '0')}`, unit: null }],
    };
}

/** A fault read as entries, named from the module's own catalogue where the caller has it. */
export function faultEntries(source: FaultSource, profile: EcuProfile | null): FaultEntry[] {
    switch (source.via) {
        case 'mss54-decoder':
            return source.entries.map((e) => ofMss54(e, profile));
        case 'sgbd-job':
            return source.faults.map((f) => ofSgbd(f, profile));
        case 'fault-layout':
            return source.faults.map((f) => ofLayout(f, profile));
        case 'kwp-iso14230':
            return source.dtcs.map((d) => ofKwp(d, profile));
    }
}

/** How many entries a source holds. */
export const faultSourceSize = (s: FaultSource): number =>
    s.via === 'mss54-decoder' ? s.entries.length : s.via === 'kwp-iso14230' ? s.dtcs.length : s.faults.length;

/**
 * The reading a scan result's faults came by, in the order the screens have always preferred: the
 * MSS54's decoder, the module's own FS_LESEN (when it ran to its end and said OKAY, or stopped part of
 * the way — the list may be short then, `readCutShort`), its layout, the `$58` estimate. Null where
 * nothing read the answer: its bytes are all there is.
 */
export function faultSourceOfScan(r: {
    decoded?: unknown;
    sgbdFaults?: { faults: SgbdFault[]; status: string | null; stopped: unknown };
    faults?: DecodedFault[];
    kwpDtcs?: KwpDtc[];
}): FaultSource | null {
    if (Array.isArray(r.decoded)) return { via: 'mss54-decoder', entries: r.decoded as ErrorMemoryEntry[] };
    const s = r.sgbdFaults;
    if (s && (s.stopped !== null || s.status === 'OKAY')) return { via: 'sgbd-job', faults: s.faults };
    if (r.faults) return { via: 'fault-layout', faults: r.faults };
    if (r.kwpDtcs) return { via: 'kwp-iso14230', dtcs: r.kwpDtcs };
    return null;
}

/**
 * The reading one module's fault read came by on the module's own screen (DIAGNOSIS): the rows of a
 * read the app has no decoder for (link `RawFaultRead`), each carrying what read it.
 */
export function faultSourceOfRaw(
    rows: ReadonlyArray<{ jobFaults?: { faults: SgbdFault[]; status: string | null; stopped: unknown }; decoded?: DecodedFault[]; kwpDtcs?: KwpDtc[] }>,
): FaultSource | null {
    const job = rows.find((r) => r.jobFaults)?.jobFaults;
    if (job && (job.stopped !== null || job.status === 'OKAY')) return { via: 'sgbd-job', faults: job.faults };
    if (rows.some((r) => r.decoded)) return { via: 'fault-layout', faults: rows.flatMap((r) => r.decoded ?? []) };
    if (rows.some((r) => r.kwpDtcs)) return { via: 'kwp-iso14230', dtcs: rows.flatMap((r) => r.kwpDtcs ?? []) };
    return null;
}
