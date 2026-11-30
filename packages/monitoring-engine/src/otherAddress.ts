/**
 * Jobs whose own SGBD sends frames to another module's address (運営者の決定 D1, 2026-11-29).
 *
 * A module is sent what its own SGBD sends, and a few of its jobs send to another address: the DSC's
 * steering-angle zeroing asks the steering angle sensor (0x57) who it is and resets it; the DME's
 * ECU_CONFIG asks the gearbox (0x32) its IDENT. Such a frame goes only to the address listed here, and
 * only when that address's IDENT says it is one of the modules listed (the link's `clearFor`, the same
 * check as any module's frames). The read-back says what reaches the other module, from the frames.
 *
 * The navigation computer's own SGBD sends some jobs to 0x3B, its display unit, which no IDENT rule names
 * (no group file, and no SGBD of 0x3B is carried). On an M3 an address no rule tells apart is the M3's
 * equipment, as everywhere: the frames go when 0x3B answers its common IDENT on this connection, and on
 * another car not at all (運営者 2026-11-29, the card on the navigation's 0x3B).
 *
 * Not listed, so never sent: the immobiliser sync (EWS3_SYNC, WECHSELCODE_SYNC_DME → 0x44, six jobs),
 * which pairs the DME with the EWS and is a write to both (`OTHER_ADDRESS_WITHHELD`). A new group in the
 * data fails `otherAddress.test.ts` until it is decided.
 */

export interface OtherAddress {
    address: number;
    /** The modules whose IDENT at `address` lets the frames go. */
    expect: readonly string[];
    /** What the other module is, for the read-back. */
    part: { ja: string; en: string };
    /**
     * No module's own frames name the address, so nothing else asks it who it is: the link sends it the
     * common IDENT itself and sends the frames only if it answers.
     */
    askIdent?: true;
}

const STEERING_ANGLE: OtherAddress = { address: 0x57, expect: ['lws5'], part: { ja: '舵角センサ', en: 'steering angle sensor' } };
const NAV_DISPLAY = (moduleId: string): OtherAddress => ({ address: 0x3b, expect: [moduleId], part: { ja: 'ナビの表示部', en: 'navigation display unit' }, askIdent: true });
const GEARBOX: OtherAddress = { address: 0x32, expect: ['smg2', 'gs20', 'gs30'], part: { ja: '変速機', en: 'gearbox' } };

export const OTHER_ADDRESS: Readonly<Record<string, readonly OtherAddress[]>> = {
    dsc_e46: [STEERING_ANGLE],
    dsc_mk60: [STEERING_ANGLE],
    mss54: [GEARBOX],
    bms43ds0: [GEARBOX],
    dde30ds0: [GEARBOX],
    dde40kw0: [GEARBOX],
    navmk3: [NAV_DISPLAY('navmk3')],
    navmk4: [NAV_DISPLAY('navmk4')],
    navmk4_2: [NAV_DISPLAY('navmk4_2')],
};

/** Decided not to send, with why (D1). The jobs stay off every tab (lib/surface). */
export const OTHER_ADDRESS_WITHHELD: ReadonlyArray<{ modules: readonly string[]; address: number; why: string }> = [
    { modules: ['mss54', 'dde40kw0', 'me9k42', 'me9n45', 'mev9n46', 'mev9n46l'], address: 0x44, why: 'the immobiliser sync writes the DME and the EWS together' },
];

/** The other addresses this module's own jobs may send to. */
export const otherAddressesOf = (moduleId: string): ReadonlySet<number> => new Set((OTHER_ADDRESS[moduleId] ?? []).map((o) => o.address));

/** The entry for frames from `moduleId` to `address`, or null. */
export const otherAddressFor = (moduleId: string, address: number): OtherAddress | null => (OTHER_ADDRESS[moduleId] ?? []).find((o) => o.address === address) ?? null;

/** One frame of a job, said by what it asks: who, and which question (canvas G: 「1 DSC の識別 › 2 舵角センサ（0x57）の識別 › …」). */
export interface JobStep {
    kind: 'ident' | 'clear' | 'session' | 'routine' | 'other';
    /** The address the frame goes to on the line. */
    address: number;
    /** The other module it reaches (OTHER_ADDRESS), or null for the module itself. */
    other: OtherAddress | null;
}

/**
 * A job's frames in the order its own SGBD sends them (job-frames.oracle.json, as EdiabasLib built them),
 * each said by what it asks. A DS2 frame is `ADDR LEN CMD …`; a KWP frame over the DS2 line is
 * `ADDR TARGET F1 LEN SID …` (kwpOnDs2). Nothing here sends: it reads the frames to say them.
 */
export function jobSteps(moduleId: string, sends: readonly string[]): JobStep[] {
    return sends.map((hex) => {
        const b = hex.trim().split(/\s+/).map((x) => parseInt(x, 16));
        const address = b[0];
        const kwp = b.length > 4 && b[2] === 0xf1;
        const op = kwp ? b[4] : b[2];
        const kind: JobStep['kind'] = kwp
            ? op === 0x1a ? 'ident' : op === 0x14 ? 'clear' : op === 0x10 ? 'session' : op === 0x31 ? 'routine' : 'other'
            : op === 0x00 ? 'ident' : op === 0x05 ? 'clear' : 'other';
        return { kind, address, other: otherAddressFor(moduleId, address) };
    });
}
