/**
 * Values the instrument cluster's answer carries that its SGBD names no result for: the oil bytes of the
 * DME's CAN message 0x545, which the cluster shows the oil level and its lamp from.
 *
 * ## Where the bytes are
 *
 * KOMBI46R reads its received CAN messages with `80 09 06 0a <slot> 00 00 00`. Slot 3 is 0x545: run by
 * their own code (sgbd/vm), STATUS_CAN_EINSPRITZMENGE_LESEN takes the injected quantity from bytes 1-2 of
 * the answer, and STATUS_CAN_SIGNALE_LESEN the check-engine, cruise and EML lamps from bits 1, 3 and 4 of
 * byte 0 and the overheat lamp from bit 3 of byte 3 — the places those signals have in 0x545. Nothing
 * else is sent for these: they are read from the answer to STATUS_CAN_EINSPRITZMENGE_LESEN.
 *
 * KOMBI46 (not R) asks for two bytes at an address of its own, so its answer does not hold them.
 *
 * ## What is inferred
 *
 * That bytes 3, 4 and 6 are the oil's comes from community notes on 0x545, not from an SGBD, and no car
 * has confirmed it. The oil level's scale is not known: the raw byte is given, without a unit. The oil
 * temperature is offered because it checks the rest: it must follow the DME's own `3:toel`.
 */
import type { ReadValue } from './results.ts';

export interface CanValue {
    result: string;
    byte: number;
    /** One bit of the byte, as 0 or 1; absent, the whole byte. */
    bit?: number;
    add?: number;
    unit: string | null;
    ja: string;
    en: string;
}

const CLUSTER_545: readonly CanValue[] = [
    { result: 'CAN545_OIL_LEVEL_RAW', byte: 6, unit: null, ja: 'オイル量の表示値（CAN 0x545 のバイト 6、生の値、推定）', en: 'Oil level sent for display (CAN 0x545 byte 6, raw, inferred)' },
    { result: 'CAN545_OIL_LEVEL_LAMP', byte: 3, bit: 1, unit: null, ja: 'オイル量の警告灯の指示（CAN 0x545、1 で点灯、推定）', en: 'Oil level lamp request (CAN 0x545, 1 = on, inferred)' },
    { result: 'CAN545_OIL_TEMPERATURE', byte: 4, add: -48, unit: '°C', ja: '油温（CAN 0x545、DME の油温との照合用、推定）', en: 'Oil temperature (CAN 0x545, to check against the DME’s own, inferred)' },
];

/** The values read here from one job's answer, beside the job's own. */
export function canValuesOf(module: string, job: string): readonly CanValue[] {
    return module === 'kombi46r' && job === 'STATUS_CAN_EINSPRITZMENGE_LESEN' ? CLUSTER_545 : [];
}

/** Those values from a positive answer's payload; one whose byte the answer does not hold is left out. */
export function readCanValues(module: string, job: string, status: number, payload: Uint8Array): ReadValue[] {
    if (status !== 0xa0) return [];
    return canValuesOf(module, job).flatMap((v) => {
        if (v.byte >= payload.length) return [];
        const raw = payload[v.byte];
        return [{ name: v.result, value: v.bit === undefined ? raw + (v.add ?? 0) : (raw >> v.bit) & 1, unit: v.unit }];
    });
}
