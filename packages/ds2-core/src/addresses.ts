/**
 * DS2 slave addresses for the E46 M3 modules this project speaks to.
 *
 * The tuner hardcoded 0x12 throughout because it only ever talks to the DME.
 * Everything else in this package takes the address as a parameter — an address
 * baked into a "pure" helper is exactly the coupling that stops the same codec
 * serving three modules.
 */
export const Ds2Address = {
    /** MSS54 / MSS54HP engine DME */
    DME: 0x12,
    /** SMG II gearbox */
    SMG: 0x32,
    /**
     * DSC. Early cars answer here as ASCMK20, late ones as DSC_E46 — one
     * address, two SGBDs, never both fitted (`docs/FITMENT.md`).
     *
     * NOT MK60. `DSC_MK60.prg` is a different ECU on a different protocol:
     * its IDENT is KWP2000 to 0xB8, so a DS2 tool cannot reach it at all.
     */
    DSC: 0x56,
} as const;

export type Ds2AddressValue = (typeof Ds2Address)[keyof typeof Ds2Address];
