/**
 * What Mate's link has to be told about DS2: where a message begins and ends, and what an answer means
 * for the request that waits.
 *
 * How a telegram is built and checked is the ported part (`@tsunagi/ds2-core`, `ported/ds2-tool`). It is
 * called from here and handed to Mate as a `Framing`; Mate holds none of it.
 *
 * A body, in Mate's words, is the control byte (or the status) and the data behind it.
 */
import { DS2_MIN_FRAME_LENGTH, Ds2Control, Ds2Status, buildDs2Frame, parseDs2Frame, type Ds2Frame } from '@tsunagi/ds2-core';
import type { Framing, Judgement } from '../mate/index.ts';

export const bodyOf = (control: number, payload: Uint8Array): Uint8Array => Uint8Array.of(control, ...payload);

/** The frame a body came in. */
export const frameOf = (address: number, body: Uint8Array): Ds2Frame => parseDs2Frame(buildDs2Frame(address, body[0], body.subarray(1)));

export const ds2Framing: Framing = {
    encode: (address, body) => buildDs2Frame(address, body[0], body.subarray(1)),
    examine(bytes, from) {
        if (bytes.length < 2) return { kind: 'more', total: 2 };
        // The address first: out of step, a wrong length would swallow the next answer or cost a whole wait.
        if (from !== undefined && bytes[0] !== from) return { kind: 'broken', reason: 'it names another address' };
        const total = bytes[1];
        if (total < DS2_MIN_FRAME_LENGTH) return { kind: 'broken', reason: `its length byte is ${total}` };
        if (bytes.length < total) return { kind: 'more', total };
        try {
            const frame = parseDs2Frame(bytes.slice(0, total));
            return { kind: 'frame', total, frame: { address: frame.address, body: bodyOf(frame.controlOrStatus, frame.payload) } };
        } catch (e) {
            return { kind: 'broken', reason: (e as Error).message };
        }
    },
};

/** Requests whose answer always carries data, so an empty acknowledgement is never theirs. */
const ANSWERED_WITH_DATA: ReadonlySet<number> = new Set([Ds2Control.IDENT, Ds2Control.READ_ERROR_MEMORY, Ds2Control.READ_MEMORY, Ds2Control.READ_IO_STATUS]);

/**
 * A frame the app sends anyway and whose answer cannot be mistaken. It goes in front of a request while an
 * answer to an earlier one may still come (Mate's `Peer.marker`).
 */
export interface Marker {
    /** `bare`: its answer is an acknowledgement with no data. `ident`: the module's known identity. */
    readonly kind: 'bare' | 'ident';
    readonly body: Uint8Array;
}

/** The heartbeat (0x9E). */
export const BARE_MARKER: Marker = { kind: 'bare', body: Uint8Array.of(Ds2Control.KEEP_ALIVE) };
/** The common IDENT, for a module whose answer to it is known. */
export const IDENT_MARKER: Marker = { kind: 'ident', body: Uint8Array.of(Ds2Control.IDENT) };

/** Whether the answer to `body` could look like this marker's. */
const alike = (marker: Marker, body: Uint8Array): boolean =>
    marker.kind === 'ident' ? body[0] === Ds2Control.IDENT : !ANSWERED_WITH_DATA.has(body[0]);

/**
 * The marker to put behind `open` and in front of `next`, or null when each could be mistaken for the
 * answer to something open. One that also differs from the answer to `next` is taken first.
 */
export function markerBetween(markers: readonly Marker[], open: readonly Uint8Array[], next: Uint8Array): Marker | null {
    const clean = markers.filter((m) => !open.some((body) => alike(m, body)));
    return clean.find((m) => !alike(m, next)) ?? clean.find((m) => m.body[0] !== next[0]) ?? null;
}

/**
 * What an answer means. A DS2 answer names its module and nothing else, so `others` decides how strict
 * this is: with no other request open, whatever the module says is its answer, as it always was.
 */
export function judgeDs2(request: Uint8Array, reply: Uint8Array, others: boolean, identity: string | null): Judgement {
    if (reply[0] !== Ds2Status.ACKNOWLEDGE) return 'declined';
    if (!others) return 'answer';
    const data = reply.length > 1;
    if (request[0] === Ds2Control.KEEP_ALIVE) return data ? 'unrelated' : 'answer';
    if (identity !== null) {
        const isIdentity = hex(reply) === identity;
        if (request[0] === Ds2Control.IDENT) return isIdentity ? 'answer' : 'unrelated';
        // The marker's answer must not close the read it was sent behind.
        if (isIdentity) return 'unrelated';
    }
    return ANSWERED_WITH_DATA.has(request[0]) && !data ? 'unrelated' : 'answer';
}

export const hex = (bytes: Uint8Array): string => Array.from(bytes, (b) => b.toString(16).padStart(2, '0')).join(' ');
