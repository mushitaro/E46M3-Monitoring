/**
 * A DS2 telegram as the engine passes it around: what `ds2-next` puts on the wire and takes off it, in the
 * shape the session, PROBE and the SGBD jobs read.
 */
import { DS2_MAX_FRAME_LENGTH, DS2_MIN_FRAME_LENGTH, Ds2Error, Ds2Status, type Ds2Frame } from '@tsunagi/ds2-core';
import { ds2Framing } from './ds2-next/index.ts';

export function buildDs2Frame(address: number, control: number, payload: Uint8Array = new Uint8Array(0)): Uint8Array {
    const length = DS2_MIN_FRAME_LENGTH + payload.length;
    if (length > DS2_MAX_FRAME_LENGTH) {
        throw new Ds2Error('FRAME_TOO_LONG', `DS2 frame too long: ${length} bytes`, { detail: { length, max: DS2_MAX_FRAME_LENGTH } });
    }
    return ds2Framing.encode(address, bodyOf(control, payload));
}

/** What a telegram carries: the control byte (in an answer, the status) and what follows it. */
export const bodyOf = (control: number, payload: Uint8Array): Uint8Array => Uint8Array.from([control, ...payload]);

export function frameFrom(address: number, body: Uint8Array): Ds2Frame {
    const bytes = ds2Framing.encode(address, body);
    return { address, length: bytes.length, controlOrStatus: body[0], payload: body.slice(1), checksum: bytes[bytes.length - 1] };
}

export const frameToBytes = (frame: Ds2Frame): Uint8Array => ds2Framing.encode(frame.address, bodyOf(frame.controlOrStatus, frame.payload));

export const isPositiveResponse = (frame: Ds2Frame): boolean => frame.controlOrStatus === Ds2Status.ACKNOWLEDGE;
