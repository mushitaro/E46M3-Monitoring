/**
 * Which results carry the vehicle identification number (VIN), so that their values never leave the
 * tab: not to the assistant, the ledger, CO-WORK, the `>_` log or a report (the house rule: the VIN
 * never reaches the AI; the screen shows only its last seven characters, clusterVin.ts).
 *
 * A result is a VIN when its own SGBD names it so: `FG_NR`, `FGNR`, `FGSTNR`, `FAHRGESTELL_NR`, `VIN`,
 * `VIN_WERT` and the same inside a longer name (`STAT_FG_NR`, `ID_FG_NR_KURZ`). The name is the SGBD's,
 * so this is a reading of the job and not a guess at the bytes.
 */
export const VIN_RESULT = /(^|_)(FG_?NR|FGNR|FGSTNR|FAHRGESTELL_?NR|VIN)(_|$)|VIN_WERT/i;

/** Whether a result (by its SGBD name) carries the VIN. */
export function isVinResult(name: string): boolean {
    return VIN_RESULT.test(name);
}
