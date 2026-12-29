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

/**
 * The last seven characters of a VIN, all the screen shows of it (clusterVin.ts). EWS3's C_FG_LESEN
 * gives the 17 characters and BMW's check character after them, which is not part of the VIN.
 */
export function vinLastSeven(value: string): string {
    const c = value.replace(/[^0-9A-Za-z]/g, '');
    return c.length > 7 ? c.slice(0, 17).slice(-7) : c;
}

/** Whether a job of a catalogue returns the VIN, by its SGBD's result names. */
export function jobReturnsVin(job: { results?: readonly { name: string }[] | null }): boolean {
    return (job.results ?? []).some((r) => isVinResult(r.name));
}

/**
 * A read's answer with the VIN taken out, as everything outside the screen gets it (運営者の計画
 * 2026-11-29、VIN): a VIN value becomes its last seven characters, byte results that carry it are
 * dropped, and the raw answer is not kept. Values that are not the VIN stay as read.
 */
export function withoutVin<T extends { response: string; decoded?: { values: { name: string; value: number | string; unit: string | null }[]; rawValues?: { name: string; hex: string }[] } | null }>(r: T): T {
    const decoded = r.decoded
        ? {
              ...r.decoded,
              values: r.decoded.values.map((v) => (isVinResult(v.name) ? { ...v, value: vinLastSeven(String(v.value)) } : v)),
              ...(r.decoded.rawValues ? { rawValues: r.decoded.rawValues.filter((v) => !isVinResult(v.name)) } : {}),
          }
        : r.decoded;
    return { ...r, response: '', decoded };
}
