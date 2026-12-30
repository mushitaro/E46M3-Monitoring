import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { Ds2Error, Ds2Link, buildDs2Frame, isDs2Error, parseDs2Frame, toHex, type Ds2ByteTransport } from '@tsunagi/ds2-core';
import { CableError, type CablePort } from '../mate/index.ts';
import { CarLink, PROMPT, REST_MS, type CarTarget } from './carLink.ts';
import { BARE_MARKER, IDENT_MARKER, type Marker } from './ds2Peer.ts';

/**
 * SIMULATED: a K-line and a DME on a clock that does not wait. The byte time is 9600 8E1's and the
 * thinking time is the median measured on the car; how a DME treats a request that comes while it is busy
 * is not known, so both ways are tried: answered in order, and not heard.
 */
const BYTE_MS = 11 / 9.6;
const THINKING_MS = 53;
const DME = 0x12;
const LENGTHS: Record<number, number> = { 3: 90, 19: 60 };

/** One line, with the face `Ds2Link` talks to and the one Mate talks to. */
class Line implements Ds2ByteTransport, CablePort {
    readonly kind = 'test';
    readonly keepsLineOnBaudChange = true;
    readonly fault = null;
    buffer: number[] = [];
    readonly sent: { at: number; hex: string }[] = [];
    /** Until then nothing reaches the app, its own bytes included; the module hears and answers. */
    stillUntil = 0;
    private held: number[] = [];
    readonly answered: { at: number; hex: string; askedAt: number }[] = [];
    private arrive(bytes: Uint8Array) {
        if (Date.now() >= this.stillUntil) return void this.buffer.push(...bytes);
        if (this.held.length === 0) setTimeout(() => this.buffer.push(...this.held.splice(0)), this.stillUntil - Date.now());
        this.held.push(...bytes);
    }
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
    async connect() {}
    async disconnect() {}
    async resume() {}
    async changeBaudRate() {}
    observe() {}
    send(frame: Uint8Array) {
        return this.write(frame);
    }
    private ended = false;
    endWait() {
        this.ended = true;
    }
    async take(count: number, timeoutMs: number) {
        this.ended = false;
        try {
            return await this.readExact(count, timeoutMs);
        } catch {
            throw new CableError('timeout', `Timed out waiting for ${count} byte(s) (received ${this.buffer.length})`);
        }
    }
    discard() {
        const dropped = Uint8Array.from(this.buffer);
        this.buffer = [];
        return dropped;
    }
    get queued() {
        return this.buffer.length;
    }
    async write(frame: Uint8Array) {
        const f = frame.slice();
        this.sent.push({ at: Date.now(), hex: toHex(f) });
        const ms = f.length * BYTE_MS;
        setTimeout(() => {
            this.arrive(f);
            if (!this.busy) this.work(f);
            else if (this.inOrder) this.waiting.push(f);
        }, ms);
    }
    private work(f: Uint8Array) {
        const late = this.lateMs(this.heard++);
        if (late === Infinity) return;
        this.busy = true;
        const askedAt = Date.now();
        const answer = buildDs2Frame(f[0], 0xa0, answerTo(f));
        setTimeout(() => {
            this.arrive(answer);
            this.answered.push({ at: Date.now(), hex: toHex(f), askedAt });
            this.busy = false;
            const next = this.waiting.shift();
            if (next) this.work(next);
        }, THINKING_MS + late + answer.length * BYTE_MS);
    }
    async readExact(count: number, timeoutMs: number) {
        const end = Date.now() + timeoutMs;
        while (this.buffer.length < count) {
            if (Date.now() >= end || this.ended) throw new Ds2Error('READ_TIMEOUT', 'no answer', { kind: 'timeout' });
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
const IDENTITY = Uint8Array.of(0xa0, ...answerTo(buildDs2Frame(DME, 0x00, new Uint8Array(0))));
async function carLink(line: Line, markers: Marker[] = [BARE_MARKER, IDENT_MARKER], identity = IDENTITY): Promise<Link> {
    const link = new CarLink(line, { markers: () => markers, identity: () => identity });
    await link.connect();
    return Object.assign(link, asked(link.to(DME)));
}
const ds2Link = async (line: Line): Promise<Asked> => new Ds2Link(line, { address: DME }).to(DME);

/** What both links have. */
type Asked = Pick<CarTarget, 'exchange' | 'exchangeWithRetry'>;
type Link = CarLink & Asked;
const asked = ({ exchange, exchangeWithRetry }: CarTarget): Asked => ({ exchange, exchangeWithRetry });

/** Hours of counted time in one test: 3 s on a desk, and over the usual 5 s on a slow CI machine. */
vi.setConfig({ testTimeout: 30_000 });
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
async function wrongReads(made: Promise<Asked>, read: (i: number) => { control: number; payload: Uint8Array }): Promise<number> {
    const link = await made;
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
            today += await finish(wrongReads(ds2Link(new Line(inOrder, at)), read));
            expect(await finish(wrongReads(carLink(new Line(inOrder, at)), read)), `${late} ms late`).toBe(0);
        }
        // The same line does it to the link without the marker, so the test can fail.
        expect(today).toBeGreaterThan(0);
    });

    it('does not take a late acknowledgement for the answer to the next command', async () => {
        const line = new Line(inOrder, (n) => (n === 0 ? 2500 : 0));
        const link = await carLink(line);
        await finish(link.exchangeWithRetry(0x0c, Uint8Array.of(1), { attempts: 1 }).catch(() => null));
        await finish(link.exchangeWithRetry(0x0c, Uint8Array.of(2), { attempts: 1 }));
        // Another empty answer proves nothing here, so the module's identity is the marker.
        // The identity is asked for first; it did not hear that, so the line's quiet decides.
        expect(line.sent[1].hex).toBe(toHex(buildDs2Frame(DME, 0x00, new Uint8Array(0))));
        expect(line.sent.filter((x) => x.hex === toHex(buildDs2Frame(DME, 0x0c, Uint8Array.of(2))))).toHaveLength(1);
    });
});

describe('the marker', () => {
    it('is not sent when every answer comes: the frames and their times are those of Ds2Link', async () => {
        const run = async (make: (line: Line) => Promise<Asked>) => {
            vi.setSystemTime(1_000_000);
            const line = new Line(true, () => 0);
            const link = await make(line);
            await finish(wrongReads(Promise.resolve(link), block));
            await finish(wrongReads(Promise.resolve(link), ram));
            await finish(link.exchange(0x9e));
            return line.sent;
        };
        expect(await run(carLink)).toEqual(await run(ds2Link));
    });

    it('is not needed for an address that has none, which is asked again as before', async () => {
        const line = new Line(true, (n) => (n === 0 ? Infinity : 0));
        await finish((await carLink(line, [])).exchangeWithRetry(0x0b, Uint8Array.of(3)));
        expect(line.sent.map((x) => x.hex)).toEqual(['12 05 0b 03 1f', '12 05 0b 03 1f']);
    });

    it('is not used where the send guard keeps it back', async () => {
        const line = new Line(true, (n) => (n === 0 ? Infinity : 0));
        const link = await carLink(line, [BARE_MARKER]);
        link.setSendGuard((f) => (f[2] === 0x9e ? 'not this' : null));
        await finish(link.exchangeWithRetry(0x0b, Uint8Array.of(3)));
        expect(line.sent.map((x) => x.hex)).toEqual(['12 05 0b 03 1f', '12 05 0b 03 1f']);
    });

    it('does not lock out a module whose answer to it is not the one known', async () => {
        const line = new Line(true, (n) => (n === 0 ? Infinity : 0));
        const link = await carLink(line, [IDENT_MARKER], Uint8Array.of(0xa0, 1));
        const f = await finish(link.exchangeWithRetry(0x0b, Uint8Array.of(3), { attempts: 2 }));
        expect(f.payload).toHaveLength(90);
    });
});

describe('a stop', () => {
    const STOP = Uint8Array.of(0);
    const stopHex = toHex(buildDs2Frame(DME, 0x0d, STOP));

    it('goes at once although an answer is owed, and counts only the answer behind the marker', async () => {
        const line = new Line(true, (n) => (n === 0 ? 2300 : 0));
        const link = await carLink(line);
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
        const link = await carLink(line);
        await finish(link.exchangeWithRetry(0x0b, Uint8Array.of(3), { attempts: 1 }).catch(() => {}));
        const read = link.exchangeWithRetry(0x0b, Uint8Array.of(19), { attempts: 3 }).catch((x: unknown) => x);
        // One read has failed, and the marker before the next has gone out and is not answered.
        await vi.advanceTimersByTimeAsync(300);
        expect(line.sent).toHaveLength(2);
        const pressed = Date.now();
        await finish(link.first(() => link.exchangeWithRetry(0x0d, STOP, { urgent: true })));
        const e = await finish(read);
        expect(isDs2Error(e) && e.code).toBe('GATE_HELD');
        const stop = line.sent.find((x) => x.hex === stopHex)!;
        expect(stop.at - pressed).toBeLessThanOrEqual(40);
    });

    it('is certain of the answer after neither the stop nor the marker behind it was answered', async () => {
        const line = new Line(true, (n) => (n > 0 && n < 4 ? Infinity : 0));
        const link = await carLink(line);
        await finish(link.exchangeWithRetry(0x0b, Uint8Array.of(3)));
        await finish(link.exchangeWithRetry(0x0b, Uint8Array.of(3), { attempts: 1 }).catch(() => {}));
        const f = await finish(link.first(() => link.exchangeWithRetry(0x0d, STOP, { urgent: true })));
        expect(f.controlOrStatus).toBe(0xa0);
        expect(line.sent[2].hex).toBe(stopHex);
    });
});

/** A computer or a cable that stands still for seconds: the module hears and answers, and the app gets all of it later, at once. */
describe('a line that stands still', () => {
    const START = Uint8Array.of(5, 1);
    const startHex = toHex(buildDs2Frame(DME, 0x0c, START));
    const STOP = Uint8Array.of(0);
    const stopHex = toHex(buildDs2Frame(DME, 0x0d, STOP));
    const still = async (ms: number) => {
        const line = new Line(true, () => 0);
        const link = await carLink(line);
        line.stillUntil = Date.now() + ms;
        return { line, link, stop: () => link.first(() => link.exchangeWithRetry(0x0d, STOP, { urgent: true })) };
    };

    it('is not given a command that would be said to have failed', async () => {
        for (const first of ['read', 'stop'] as const) {
            const { line, link, stop } = await still(60_000);
            await finish((first === 'read' ? link.exchangeWithRetry(0x0b, Uint8Array.of(3), { attempts: 1 }) : stop()).catch(() => null));
            const e = await finish(link.exchangeWithRetry(0x0c, START, { attempts: 1, drives: true }).catch((x: unknown) => x));
            expect(isDs2Error(e) && e.code, first).toBe('READ_TIMEOUT');
            expect(line.sent.map((x) => x.hex), first).not.toContain(startHex);
        }
    });

    it('is not given one that is asked again either, a start with its stop in hand or a fault clear', async () => {
        for (const first of ['read', 'stop'] as const) {
            const { line, link, stop } = await still(60_000);
            await finish((first === 'read' ? link.exchangeWithRetry(0x0b, Uint8Array.of(3), { attempts: 1 }) : stop()).catch(() => null));
            await finish(link.exchangeWithRetry(0x0c, START, { acts: true }).catch(() => null));
            expect(line.sent.map((x) => x.hex), first).not.toContain(startHex);
        }
    });

    it('takes the command again once the module is heard', async () => {
        const { line, link } = await still(2500);
        await finish(link.exchangeWithRetry(0x0b, Uint8Array.of(3), { attempts: 1 }).catch(() => null));
        await vi.advanceTimersByTimeAsync(1000);
        await finish(link.exchangeWithRetry(0x0c, START, { attempts: 1, drives: true }));
        expect(line.sent.filter((x) => x.hex === startHex)).toHaveLength(1);
    });

    it('does not call a command failed that went out behind a late sign of life', async () => {
        // The sign's answer comes at the end of its wait; the command has a whole wait of its own behind it.
        for (let late = 1700; late <= 1950; late += 5) {
            const line = new Line(true, (n) => (n === 1 ? late : 0));
            const link = await carLink(line);
            line.stillUntil = Date.now() + 2500;
            await finish(link.exchangeWithRetry(0x0b, Uint8Array.of(3), { attempts: 1 }).catch(() => null));
            await vi.advanceTimersByTimeAsync(1000);
            const got = await finish(link.exchangeWithRetry(0x0c, START, { attempts: 1, drives: true }).catch(() => null));
            if (!got) expect(line.sent.map((x) => x.hex), `${late} ms`).not.toContain(startHex);
        }
    });

    it('never has a stop confirmed by an answer from before it', async () => {
        for (const first of ['read', 'stop'] as const) {
            for (let ms = 1950; ms <= 2450; ms += 5) {
                const { line, link, stop } = await still(ms);
                await finish((first === 'read' ? link.exchangeWithRetry(0x0b, Uint8Array.of(3)) : stop()).catch(() => null));
                const pressed = Date.now();
                const got = await finish(stop().catch(() => null));
                const own = line.answered.some((a) => a.hex === stopHex && a.askedAt >= pressed && a.at <= Date.now());
                if (got) expect(own && got.payload.length === 0, `${first}, ${ms} ms`).toBe(true);
            }
        }
    });
});

describe('a start whose stop is in hand', () => {
    const START = Uint8Array.of(5, 1);
    const startHex = toHex(buildDs2Frame(DME, 0x0c, START));
    const stopHex = toHex(buildDs2Frame(DME, 0x0d, Uint8Array.of(0)));

    it('is asked again by itself when one answer is lost', async () => {
        const line = new Line(true, (n) => (n === 0 ? Infinity : 0));
        const link = await carLink(line);
        expect((await finish(link.exchangeWithRetry(0x0c, START, { acts: true }))).controlOrStatus).toBe(0xa0);
        expect(line.sent.map((x) => x.hex)).toEqual([startHex, startHex]);
    });

    it('never goes out again behind its stop', async () => {
        for (let press = 100; press <= 7000; press += 100) {
            const line = new Line(true, () => Infinity);
            const link = await carLink(line);
            const start = link.exchangeWithRetry(0x0c, START, { acts: true }).catch(() => null);
            await vi.advanceTimersByTimeAsync(press);
            await finish(link.first(() => link.exchangeWithRetry(0x0d, Uint8Array.of(0), { urgent: true })).catch(() => null));
            await finish(start);
            await vi.advanceTimersByTimeAsync(5000);
            const sent = line.sent.map((x) => x.hex);
            expect(sent, `${press} ms`).toContain(stopHex);
            expect(sent.slice(sent.indexOf(stopHex)), `${press} ms`).not.toContain(startHex);
        }
    });
});

/** A line whose modules do not hear a request sooner than `quietMs` behind an answer, but for the DME and SMG II behind their own. */
class SharedLine extends Line {
    private readonly quietMs: number;
    constructor(quietMs: number) {
        super(true, () => 0);
        this.quietMs = quietMs;
    }
    override async write(frame: Uint8Array) {
        const before = this.answered.at(-1);
        const heard = !before || (PROMPT.has(frame[0]) && Number.parseInt(before.hex.slice(0, 2), 16) === frame[0]) || Date.now() - before.at >= this.quietMs;
        if (heard) return super.write(frame);
        this.sent.push({ at: Date.now(), hex: toHex(frame) });
        setTimeout(() => this.buffer.push(...frame), frame.length * BYTE_MS);
    }
    /** From the last answer before each request to that request. */
    gapBefore(n: number) {
        return this.sent[n].at - this.answered.filter((a) => a.at <= this.sent[n].at).at(-1)!.at;
    }
}

describe('the rest behind an answer', () => {
    const SMG = 0x32;
    const open = async (quietMs: number) => {
        const line = new SharedLine(quietMs);
        const link = new CarLink(line, { markers: () => [BARE_MARKER] });
        await link.connect();
        return { line, link, dme: link.to(DME), smg: link.to(SMG) };
    };

    it('a request to another module waits until the line has been quiet, one to the DME or SMG II behind its own answer goes at once', async () => {
        const { line, link, dme, smg } = await open(REST_MS - 10);
        await finish((async () => {
            await dme.exchangeWithRetry(0x0b, Uint8Array.of(3));
            await dme.exchangeWithRetry(0x0b, Uint8Array.of(3));
            await smg.exchangeWithRetry(0x0b, Uint8Array.of(19));
            await smg.exchangeWithRetry(0x0b, Uint8Array.of(19));
            await new Promise((r) => setTimeout(r, 200));
            await dme.exchangeWithRetry(0x0b, Uint8Array.of(3));
        })());
        expect(line.sent).toHaveLength(5);
        expect(line.gapBefore(1)).toBeLessThan(5);
        expect(line.gapBefore(2)).toBeGreaterThanOrEqual(REST_MS - 1);
        expect(line.gapBefore(2)).toBeLessThan(REST_MS + 5);
        expect(line.gapBefore(3)).toBeLessThan(5);
        // The app's own time was rest enough.
        expect(line.gapBefore(4)).toBeLessThan(206);
        expect(link.tally()).toMatchObject({ rests: 1, unheard: {}, grown: {} });
    });

    it('a stop pressed while another module is answering is heard at its first send', async () => {
        for (const press of [5, 60, 120]) {
            const { line, link, dme, smg } = await open(REST_MS - 10);
            const reading = dme.exchangeWithRetry(0x0b, Uint8Array.of(3)).catch(() => null);
            await vi.advanceTimersByTimeAsync(press);
            await finish(link.first(() => smg.exchangeWithRetry(0x0d, Uint8Array.of(0), { urgent: true })));
            await finish(reading);
            expect(line.sent.filter((s) => s.hex.startsWith('32'))).toHaveLength(1);
        }
    });

    it('a stop to the module that spoke last does not wait', async () => {
        const { line, link, smg } = await open(REST_MS - 10);
        await finish(smg.exchangeWithRetry(0x0b, Uint8Array.of(19)));
        const at = Date.now();
        await finish(link.first(() => smg.exchangeWithRetry(0x0d, Uint8Array.of(0), { urgent: true })));
        expect(line.sent[1].at - at).toBeLessThan(5);
    });

    it('any other module is given it behind its own answer too, and hears every request, a stop among them', async () => {
        for (const address of [0x80, 0x00, 0xa4, 0x57]) {
            const { line, link } = await open(REST_MS - 10);
            const other = link.to(address);
            for (let i = 0; i < 3; i++) await finish(other.exchangeWithRetry(0x0b, Uint8Array.of(3), { attempts: 1 }));
            await finish(link.first(() => other.exchangeWithRetry(0x0d, Uint8Array.of(0), { urgent: true })));
            expect(line.sent, `0x${address.toString(16)}`).toHaveLength(4);
            for (const n of [1, 2, 3]) {
                expect(line.gapBefore(n)).toBeGreaterThanOrEqual(REST_MS - 1);
                expect(line.gapBefore(n)).toBeLessThan(REST_MS + 5);
            }
            expect(link.tally()).toMatchObject({ unheard: {}, grown: {} });
        }
    });

    it('a module that needs a longer quiet behind its own answer gets it', async () => {
        const { link } = await open(90);
        for (let i = 0; i < 4; i++) await finish(link.to(0x80).exchangeWithRetry(0x0b, Uint8Array.of(3)));
        expect(link.tally()).toMatchObject({ unheard: { 0x80: 1 }, grown: { 0x80: 100 } });
    });

    it('an address that needs a longer quiet gets it, up to the longest', async () => {
        const { link, dme, smg } = await open(150);
        for (let i = 0; i < 8; i++) {
            await finish(dme.exchangeWithRetry(0x0b, Uint8Array.of(3)));
            await finish(smg.exchangeWithRetry(0x0b, Uint8Array.of(19)));
        }
        const { unheard, grown } = link.tally();
        expect(grown[SMG]).toBe(200);
        expect(unheard[SMG]).toBe(2);
    });
});
