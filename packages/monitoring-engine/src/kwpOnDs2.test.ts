import { describe, expect, it } from 'vitest';
import { toHex } from '@tsunagi/ds2-core';
import { kwpFrameOf, kwpRequest, parseDtcsByStatus, xorOf } from './kwpOnDs2.ts';
import { moduleProtocol } from './moduleProtocol.ts';
import { practiceKwpAnswer } from './practiceEcu.ts';
import { practiceCar, resetPracticeCar } from './practiceCar.ts';
import type { TelegramTable } from './telegrams.ts';

/**
 * DSC MK60's frames (lib/kwpOnDs2). The bytes on the wire are pinned to the SGBD's own execution
 * trace (E46M3-Monitoring-data, sgbd-dumps/DSC_MK60.telegrams.json, 2026-11-10).
 */

const IDENT = 'b8 29 f1 02 1a 80 f8';
const FS_LESEN = 'b8 29 f1 04 18 02 ff ff 7e';

describe('the frames', () => {
    it('are the SGBD trace’s bytes, checksum included', () => {
        expect(toHex(kwpRequest(0x29, Uint8Array.from([0x1a, 0x80])))).toBe(IDENT.replace(/ /g, ' '));
        expect(toHex(kwpRequest(0x29, Uint8Array.from([0x18, 0x02, 0xff, 0xff])))).toBe(FS_LESEN);
        expect(xorOf([0xb8, 0x29, 0xf1, 0x01, 0x3e])).toBe(0x5f);
    });

    it('are taken from a table only when shape, length and checksum all hold', () => {
        expect(kwpFrameOf(FS_LESEN, 's')).toMatchObject({ target: 0x29, hex: FS_LESEN });
        expect(kwpFrameOf('b8 29 f1 04 18 02 ff ff 7f', 's')).toBeNull(); // checksum
        expect(kwpFrameOf('b8 29 f1 05 18 02 ff ff 7e', 's')).toBeNull(); // length
        expect(kwpFrameOf('56 04 00 52', 's')).toBeNull(); // DS2
    });

    it('give a KWP module its identity and fault read and no DS2 frame at all', () => {
        const table: TelegramTable = {
            module: 'dsc_mk60',
            sgbd: 'DSC_MK60.prg',
            address: 0xb8,
            framing: 'kwp-ds2',
            jobs: {
                IDENT: [{ hex: IDENT, cmd: 0x1a, cmdName: '', occurrences: 1, confidence: 'single' }],
                FS_LESEN: [{ hex: FS_LESEN, cmd: 0x18, cmdName: '', occurrences: 1, confidence: 'single' }],
            },
        };
        const p = moduleProtocol('dsc_mk60', 0xb8, table);
        expect(p.kwp?.ident?.hex).toBe(IDENT);
        expect(p.kwp?.faults.map((f) => f.hex)).toEqual([FS_LESEN]);
        expect([p.ident, p.clear, p.keepAlive, p.endSession, p.faults.length]).toEqual([null, null, null, null, 0]);
        // A DS2 table never grows a KWP branch.
        expect(moduleProtocol('dsc_e46', 0x56, null).kwp).toBeNull();
    });
});

describe('a fault answer', () => {
    it('does not read a $58 answer of the wrong length as codes', () => {
        expect(parseDtcsByStatus(Uint8Array.from([0x58, 0x02, 0x5d, 0xe4, 0x24]))).toBeNull();
        expect(parseDtcsByStatus(Uint8Array.from([0x58, 0x00]))).toEqual([]);
    });
});

describe('PRACTICE’s MK60', () => {
    it('answers its own frames and leaves every DS2 frame to the bus', () => {
        resetPracticeCar();
        const req = (hex: string) => Uint8Array.from(hex.split(' ').map((b) => parseInt(b, 16)));
        const a = practiceKwpAnswer(req(FS_LESEN))!;
        expect(a.map(toHex)).toEqual([FS_LESEN, toHex(Uint8Array.from([0xb8, 0xf1, 0x29, 5, 0x58, 1, 0x5d, 0x90, 0x24, xorOf([0xb8, 0xf1, 0x29, 5, 0x58, 1, 0x5d, 0x90, 0x24])]))]);
        expect(practiceKwpAnswer(req('56 04 00 52'))).toBeNull();
        practiceCar.lineDown = true;
        expect(practiceKwpAnswer(req(FS_LESEN))).toEqual([]);
        resetPracticeCar();
    });
});
