import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Ds2Error, Ds2Link, buildDs2Frame, isDs2Error, parseDs2Frame, toHex, type Ds2ByteTransport } from '@tsunagi/ds2-core';
import { BARE_MARKER, OrderedLink, type Marker } from './orderedLink.ts';

/**
 * SIMULATED: a K-line and a DME on a clock that does not wait. The byte time is 9600 8E1's and the
 * thinking time is the median measured on the car; how a DME treats a request that comes while it is busy
 * is not known, so both ways are tried: answered in order, and not heard.
 */
const BYTE_MS = 11 / 9.6;
const THINKING_MS = 53;
const DME = 0x12;
const LENGTHS: Record<number, number> = { 3: 90, 19: 60 };

class Line implements Ds2ByteTransport {
    buffer: number[] = [];
    readonly sent: { at: number; hex: string }[] = [];
    private heard = 0;
    private busy = false;
    private waiting: Uint8Array[] = [];
    private readonly inOrder: boolean;
    /** Added to the thinking time of the n-th request heard; Infinity: never answered. */
    private readonly lateMs: (n: number) => number;
    constructor(inOrder: boolean, lateMs: (n: number) => number) {
        this.inOrder = inOrder;
        this.lateMs = lateMs;
    }
    async open() {}
    async close() {}
    async write(frame: Uint8Array) {
        const f = frame.slice();
        this.sent.push({ at: Date.now(), hex: toHex(f) });
        const ms = f.length * BYTE_MS;
        setTimeout(() => {
            this.buffer.push(...f);
            if (!this.busy) this.work(f);
            else if (this.inOrder) this.waiting.push(f);
        }, ms);
    }
    private work(f: Uint8Array) {
        const late = this.lateMs(this.heard++);
        if (late === Infinity) return;
        this.busy = true;
        const answer = buildDs2Frame(f[0], 0xa0, answerTo(f));
        setTimeout(() => {
            this.buffer.push(...answer);
            this.busy = false;
            const next = this.waiting.shift();
            if (next) this.work(next);
        }, THINKING_MS + late + answer.length * BYTE_MS);
    }
    async readExact(count: number, timeoutMs: number) {
        const end = Date.now() + timeoutMs;
        while (this.buffer.length < count) {
            if (Date.now() >= end) throw new Ds2Error('READ_TIMEOUT', 'no answer', { kind: 'timeout' });
            await new Promise((r) => setTimeout(r, 1));
        }
        return Uint8Array.from(this.buffer.splice(0, count));
    }
    purge() {
        this.buffer = [];
    }
    bufferedLength() {
        return this.buffer.length;
    }
    hasReadError() {
        return false;
    }
    peekReadError() {
        return null;
    }
    async recoverRead() {}
}

/** Every answer says what it answers, so a wrong one is seen. */
function answerTo(f: Uint8Array): Uint8Array {
    const { controlOrStatus: control, payload } = parseDs2Frame(f);
    if (control === 0x00) return Uint8Array.from({ length: 40 }, (_, i) => 0x30 + (i % 10));
    const length = control === 0x0b ? LENGTHS[payload[0]] : control === 0x06 ? payload[payload.length - 1] : 0;
    const seed = payload.reduce((x, b) => (x * 31 + b) & 0xffff, 7);
    return Uint8Array.from({ length }, (_, i) => (seed + i * 7) & 0xff);
}

const block = (i: number) => ({ control: 0x0b, payload: Uint8Array.of(i % 2 ? 19 : 3) });
const ram = (i: number) => ({ control: 0x06, payload: Uint8Array.of(1, 0, 0x20, i * 2, 2) });
const identAnswer = toHex(buildDs2Frame(DME, 0xa0, answerTo(buildDs2Frame(DME, 0x00, new Uint8Array(0)))));
const ident: Marker = {
    kind: 'ident',
    control: 0x00,
    payload: new Uint8Array(0),
    answers: (f) => toHex(Uint8Array.from([f.address, f.length, f.controlOrStatus, ...f.payload, f.checksum])) === identAnswer,
};
const ordered = (line: Line, markers: Marker[] = [BARE_MARKER, ident]) => new OrderedLink(line, { address: DME }, () => markers);

beforeEach(() => void vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => void vi.useRealTimers());
async function finish<T>(work: Promise<T>): Promise<T> {
    let done = false;
    const settled = work.finally(() => (done = true));
    settled.catch(() => {});
    while (!done) await vi.advanceTimersByTimeAsync(20);
    return settled;
}

/** Reads thirty times, one answer late, and counts the values that are another request's. */
async function wrongReads(link: Ds2Link, read: (i: number) => { control: number; payload: Uint8Array }): Promise<number> {
    let wrong = 0;
    for (let i = 0; i < 30; i++) {
        const { control, payload } = read(i);
        const want = answerTo(buildDs2Frame(DME, control, payload));
        try {
            const got = (await link.exchangeWithRetry(control, payload, { attempts: 2 })).payload;
            if (toHex(got) !== toHex(want)) wrong++;
        } catch {
            /* a read that failed says so */
        }
    }
    return wrong;
}

describe.each([['answers in order', true], ['does not hear a request while busy', false]])('a DME that %s', (_, inOrder) => {
    it.each([['live blocks', block], ['RAM', ram]])('never gives a late answer to the next request: %s', async (_name, read) => {
        let today = 0;
        for (let late = 250; late <= 8000; late += 250) {
            const at = (n: number) => (n === 5 ? late : 0);
            today += await finish(wrongReads(new Ds2Link(new Line(inOrder, at), { address: DME }), read));
            expect(await finish(wrongReads(ordered(new Line(inOrder, at)), read)), `${late} ms late`).toBe(0);
        }
        // The same line does it to the link without the marker, so the test can fail.
        expect(today).toBeGreaterThan(0);
    });

    it('does not take a late acknowledgement for the answer to the next command', async () => {
        const line = new Line(inOrder, (n) => (n === 0 ? 2500 : 0));
        const link = ordered(line);
        await finish(link.exchangeWithRetry(0x0c, Uint8Array.of(1), { attempts: 1 }).catch(() => null));
        await finish(link.exchangeWithRetry(0x0c, Uint8Array.of(2), { attempts: 1 }));
        // Another empty answer proves nothing here, so the module's identity is the marker.
        const markers = line.sent.slice(1, -1).map((x) => x.hex);
        expect(markers.length).toBeGreaterThan(0);
        expect(new Set(markers)).toEqual(new Set([toHex(buildDs2Frame(DME, 0x00, new Uint8Array(0)))]));
    });
});

describe('the marker', () => {
    it('is not sent when every answer comes: the frames and their times are those of Ds2Link', async () => {
        const run = async (make: (line: Line) => Ds2Link) => {
            vi.setSystemTime(1_000_000);
            const line = new Line(true, () => 0);
            const link = make(line);
            await finish(wrongReads(link, block));
            await finish(wrongReads(link, ram));
            await finish(link.to(DME).exchange(0x9e));
            return line.sent;
        };
        expect(await run(ordered)).toEqual(await run((line) => new Ds2Link(line, { address: DME })));
    });

    it('is not needed for an address that has none, which is asked again as before', async () => {
        const line = new Line(true, (n) => (n === 0 ? Infinity : 0));
        await finish(ordered(line, []).exchangeWithRetry(0x0b, Uint8Array.of(3)));
        expect(line.sent.map((x) => x.hex)).toEqual(['12 05 0b 03 1f', '12 05 0b 03 1f']);
    });

    it('is not used where the send guard keeps it back', async () => {
        const line = new Line(true, (n) => (n === 0 ? Infinity : 0));
        const link = ordered(line, [BARE_MARKER]);
        link.setSendGuard((f) => (f[2] === 0x9e ? 'not this' : null));
        await finish(link.exchangeWithRetry(0x0b, Uint8Array.of(3)));
        expect(line.sent.map((x) => x.hex)).toEqual(['12 05 0b 03 1f', '12 05 0b 03 1f']);
    });

    it('does not lock out a module whose answer to it is not the one known', async () => {
        const line = new Line(true, (n) => (n === 0 ? Infinity : 0));
        const link = ordered(line, [{ ...ident, answers: () => false }]);
        const f = await finish(link.exchangeWithRetry(0x0b, Uint8Array.of(3), { attempts: 2 }));
        expect(f.payload).toHaveLength(90);
    });
});

describe('a stop', () => {
    const STOP = Uint8Array.of(0);
    const stopHex = toHex(buildDs2Frame(DME, 0x0d, STOP));

    it('goes at once although an answer is owed, and counts only the answer behind the marker', async () => {
        const line = new Line(true, (n) => (n === 0 ? 2300 : 0));
        const link = ordered(line);
        await finish(link.exchangeWithRetry(0x0c, Uint8Array.of(1), { attempts: 1 }).catch(() => null));
        const pressed = Date.now();
        await finish(link.first(() => link.exchangeWithRetry(0x0d, STOP, { urgent: true })));
        const after = line.sent.filter((x) => x.at >= pressed);
        expect(after[0]).toEqual({ at: pressed, hex: stopHex });
        expect(after.at(-1)?.hex).toBe(stopHex);
        expect(after.length).toBeGreaterThan(2);
    });

    it('does not wait for a marker being waited for', async () => {
        const line = new Line(true, (n) => (n < 3 ? Infinity : 0));
        const link = ordered(line);
        const read = link.exchangeWithRetry(0x0b, Uint8Array.of(3), { attempts: 3 }).catch((x: unknown) => x);
        // The first try has failed, and the marker has gone out and is not answered.
        await vi.advanceTimersByTimeAsync(2600);
        expect(line.sent).toHaveLength(2);
        const pressed = Date.now();
        const stopping = link.first(async () => {
            while (link.isBusy) await new Promise((r) => setTimeout(r, 20));
            return link.exchangeWithRetry(0x0d, STOP, { urgent: true });
        });
        await finish(stopping);
        const e = await finish(read);
        expect(isDs2Error(e) && e.code).toBe('GATE_HELD');
        const stop = line.sent.find((x) => x.hex === stopHex)!;
        expect(stop.at - pressed).toBeLessThanOrEqual(40);
    });
});
