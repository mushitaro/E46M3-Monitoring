/**
 * Which tab each job of a module is a row on — the one assignment the screen, the assistant's status and
 * the tests all read (PR 4 of the plan to run every job, 2026-11-29; canvas V2 and the fixed table v3).
 *
 * A job's place follows from what it does to the car, which the engine already says (`natureOf`: from
 * its SGBD's name and class, a write always a write), and only where that leaves a choice from its name
 * and its results:
 *
 *   DIAGNOSIS   who the module is and what its fault memory holds: identity, coding and fault reads,
 *               the fault clear.
 *   DATALOG     values: every other read (one value, or one chosen by its values).
 *   ADAPTATION  what the module has learnt: reads whose results are learnt values, the adjustments and
 *               zero points, the clears of learnt values.
 *   SERVICE     what goes in steps: the checks, the test programs, the modes and setups, a reset of
 *               the module, and the reads of its memory (RAM, EEPROM, flash).
 *   ACTUATOR    what moves something: every part that is switched on and off, the simulations.
 *
 * Only four kinds are never a row (運営者の表 and D1): writes (codes, flashes, the module's own data),
 * the safety devices, the traffic the app sends itself (its IDENT session, logins, keeping the line
 * up), and the immobiliser's sync with the DME (0x44). Everything else has a row on one tab, and the
 * test says so for every job of every module (`surface.test.ts`). Whether a row may go now is not
 * decided here: that is the gate's (runGate), on the row.
 *
 * This is the screen's word for a job, so it lives in src/ and not in the engine (boundary.test.ts:
 * the engine has natures and operations, not tabs). GREN BLUE SUITE puts the same jobs on its own
 * screens from the same natures.
 */
import { decisionFor, OTHER_ADDRESS_WITHHELD, sendsEwsInit, telegramBytes, type CatalogJob, type Nature, type Telegram } from '@tsunagi/monitoring-engine';

/** The MANUAL tabs that hold job rows (memory holds the records, not jobs). */
export type JobTab = 'diagnosis' | 'datalog' | 'adaptation' | 'service' | 'actuator';
export const JOB_TABS: readonly JobTab[] = ['diagnosis', 'datalog', 'adaptation', 'service', 'actuator'];

/** Why a job has no row. Closed: anything else is shown. */
export type Hidden = 'write' | 'safety' | 'protocol' | 'withheld';
export const HIDDEN: readonly Hidden[] = ['write', 'safety', 'protocol', 'withheld'];

/**
 * The four row parts (ui.tsx), by what a person does with the row:
 *   value   — reads, nothing to choose (値を見る)
 *   pick    — reads one of its values, chosen on the row (値を選んで読む)
 *   output  — switches a part on and off, stopping by itself (入れる・切る)
 *   step    — runs once, or in steps (手順の段)
 */
export type RowPart = 'value' | 'pick' | 'output' | 'step';

export type Placement = { tab: JobTab; hidden: null; part: RowPart } | { tab: null; hidden: Hidden; part: null };

/** The app's own traffic (moduleProtocol and the link send these themselves). */
const APP_PROTOCOL =
    /^(INFO|INITIALISIERUNG|DIAGNOSE_ENDE|DIAGNOSE_AUFRECHT|DIAGNOSE_MODE|ENDE|SEED_KEY|AUTHENTISIERUNG|LOGIN.*|.*SEED.*|DIAGNOSEPROTOKOLL.*|INTERFACETYPE|TEL_ROH|UPROG_AUS)$/;
/** Protocol-class jobs that keep a diagnostic session going or open one: also the app's. */
const SESSION = /^DIAGNOSE_(ERHALTEN|WEITER|TESTBIT|STOP|FORTSETZEN|START)$|LOGIN|^MCS_AKTIVIEREN$/;
/** The immobiliser's pairing, by name, where no frame says it (D1: never sent from here). */
const IMMOBILISER_SYNC = /EWS3_INITIALISIERUNG|EWS3_SYNC|WECHSELCODE_SYNC/;

/** Reads of the module's memory: SERVICE (運営者の計画 2026-11-29: 「メモリを読むジョブは SERVICE」). */
const MEMORY_READ = /SPEICHER_LESEN|RAM_LESEN|EEPROM_LESEN|ROM_LESEN|FLASH_LESEN|SPEICHER_AUSLESEN|LESEN_SPEICHER|(^|_)MEMORY(_|$)/;
/** Who the module is: identity, coding, test stamps, variants, chassis number. */
const IDENTITY_READ =
    /IDENT|^FS_|^IS_|^HS_|AIF|HERSTELL|SERIENNUMMER|PRUEFSTEMPEL|(^|_)ZIF|^ID_|VARIANTE|CODIER|^COD_|^C_|FGNR|FG_LESEN|FAHRGESTELL|^SW_|^HW_|SOFTWARE|HARDWARE/;
/** What the module has learnt, in a read's name or results. */
const LEARNT = /ADAPT|(^|_)LERN|GELERNT|EINSPURMODELL/;
/** A clear of the fault memory: DIAGNOSIS beside the faults it clears. */
const FAULT_CLEAR = /^(FS|IS|HS)_|FEHLER/;
/** A reset of the module itself: SERVICE. */
const MODULE_RESET = /SG_RESET|SOFTWARE_RESET|STEUERGERAETE_RESET|EDIC_RESET/;

const READS: ReadonlySet<Nature> = new Set(['r_ident', 'r_status', 'r_misc']);

/** Most of a read's values are learnt ones (DSC's FASTA_EINSPURMODELL), not one among many (a lock flag). */
function mostlyLearnt(results: readonly { name: string; role?: string }[]): boolean {
    const values = results.filter((r) => r.role === 'value');
    return values.length > 0 && values.filter((r) => LEARNT.test(r.name)).length * 2 > values.length;
}

function framesOf(telegram: Telegram | null | undefined): Uint8Array[] {
    if (!telegram || telegram.local) return [];
    return (telegram.sequence && telegram.sequence.length > 1 ? telegram.sequence : [telegram.hex]).map(telegramBytes).filter((b): b is Uint8Array => !!b);
}

/** The frames go to an address the owner withheld for this module (D1: the immobiliser sync at 0x44). */
function withheld(moduleId: string, job: Pick<CatalogJob, 'id'>, telegram: Telegram | null | undefined): boolean {
    // The DME's half of the immobiliser sync, its EWS initialisation (runGate.sendsEwsInit), on any DME.
    if (sendsEwsInit(telegram)) return true;
    const w = OTHER_ADDRESS_WITHHELD.filter((x) => x.modules.includes(moduleId));
    if (!w.length) return false;
    if (IMMOBILISER_SYNC.test(job.id)) return true;
    return framesOf(telegram).some((b) => w.some((x) => b[0] === x.address));
}

/** A test program's own stop (SMG II's TESTPRG_STOP). */
const TEST_PROGRAM_STOP = /^TESTPRG_STOP$/;

export function placeOf(
    moduleId: string,
    job: Pick<CatalogJob, 'id' | 'class' | 'args' | 'results' | 'catalogOnly'>,
    ctx: { group?: string; telegram?: Telegram | null } = {},
): Placement {
    const id = job.id;
    const nature = decisionFor(moduleId, job, ctx.group).nature;
    const hide = (hidden: Hidden): Placement => ({ tab: null, hidden, part: null });
    if (nature === 'w') return hide('write');
    if (nature === 'a_safety') return hide('safety');
    if (APP_PROTOCOL.test(id) || (job.class === 'protocol' && SESSION.test(id))) return hide('protocol');
    if (withheld(moduleId, job, ctx.telegram)) return hide('withheld');

    const at = (tab: JobTab, part: RowPart): Placement => ({ tab, hidden: null, part });
    if (READS.has(nature)) {
        const part: RowPart = job.args.length > 0 ? 'pick' : 'value';
        if (MEMORY_READ.test(id)) return at('service', part);
        if (nature === 'r_ident' || IDENTITY_READ.test(id)) return at('diagnosis', part);
        if (LEARNT.test(id) || mostlyLearnt(job.results ?? [])) return at('adaptation', part);
        return at('datalog', part);
    }
    if (MODULE_RESET.test(id)) return at('service', 'step');
    // The stop of a running test program sits with the parts it stops (canvas M7: 「実行中のテストプログラムを終える
    // · TESTPRG_STOP · RUN」, after the items). SERVICE's procedures send it themselves.
    if (TEST_PROGRAM_STOP.test(id)) return at('actuator', 'output');
    if (nature.startsWith('a_') || nature === 'c_sim') return at('actuator', 'output');
    if (nature === 'c_clear') return at(FAULT_CLEAR.test(id) ? 'diagnosis' : 'adaptation', 'step');
    if (nature === 'c_adapt') return at('adaptation', 'step');
    // The checks, the test programs, the modes and setups, and anything else that runs: in steps.
    return at('service', 'step');
}
