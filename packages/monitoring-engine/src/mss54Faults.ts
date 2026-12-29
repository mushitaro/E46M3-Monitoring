/**
 * The MSS54's fault memory, read by `ds2-next` and handed on in the shape the screens and the records have.
 *
 * It says first how many faults it holds, and then gives them as many to an answer as fit, so it is asked on
 * until all have come.
 */
import { Ds2Error, Ds2Status, type Ds2Frame } from '@tsunagi/ds2-core';
import type { EnvironmentSet, ErrorMemoryEntry, ErrorMemoryQuickTest } from '@tsunagi/ds2-mss54';
import { mss54 } from './ds2-next/index.ts';
import { bodyOf } from './ds2Frame.ts';
import type { Talk } from './mate/index.ts';

const ENTRY_BYTES = 22;

export interface Mss54FaultRead {
    quickTest: ErrorMemoryQuickTest;
    entries: ErrorMemoryEntry[];
}

export async function readMss54Faults(talk: Talk): Promise<Mss54FaultRead> {
    let status = 0;
    const memory = await mss54.faults({
        read: async (body, options) => {
            const answer = await talk.read(body, options);
            if (body[1] === 0) status = answer[1] ?? 0;
            return answer;
        },
    });
    const tenths = (hours: number | null) => Math.round((hours ?? 0) * 10);
    return {
        quickTest: { source: 'errorMemory', status, counterA: tenths(memory.hoursBefore), counterB: tenths(memory.hoursNow) },
        entries: memory.entries.map(({ bytes }, i) => entryOf(bytes, i + 1)),
    };
}

/** The entries of one answer that is already here (the scan and PROBE keep the frames themselves). */
export async function mss54FaultsIn(frame: Ds2Frame): Promise<ErrorMemoryEntry[]> {
    const { payload } = frame;
    // A count and one zero byte is how it says that nothing is stored.
    if (payload.length === 2 && payload[1] === 0) return [];
    // A short answer with a good check byte must not pass for a shorter list: that looks like a sound car.
    if (payload.length === 0 || (payload.length - 1) % ENTRY_BYTES !== 0) {
        throw new Ds2Error('PAYLOAD_TOO_SHORT', `Invalid fault answer of ${payload.length} bytes; entries have ${ENTRY_BYTES}`, {
            detail: { length: payload.length, recordLength: ENTRY_BYTES },
        });
    }
    const count = (payload.length - 1) / ENTRY_BYTES;
    const answers = [Uint8Array.of(Ds2Status.ACKNOWLEDGE, count), bodyOf(frame.controlOrStatus, payload)];
    return (await readMss54Faults({ read: async (body) => answers[body[1]] })).entries;
}

function entryOf(bytes: Uint8Array, number: number): ErrorMemoryEntry {
    const set = (at: number): EnvironmentSet => ({
        condition1: bytes[at],
        condition2: bytes[at + 1],
        condition3: bytes[at + 2],
        condition4: bytes[at + 3],
        counter: bytes[at + 4] * 256 + bytes[at + 5],
    });
    return {
        source: 'errorMemory',
        number,
        errorCode: bytes[0],
        errorType: bytes[1],
        currentErrorType: null,
        currentFilter: null,
        frequencyCounter: bytes[2],
        logisticsCounter: bytes[3],
        environmentSets: [set(4), set(10), set(16)],
    };
}
