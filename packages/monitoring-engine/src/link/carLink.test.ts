import { afterEach, describe, expect, it } from 'vitest';
import { Ds2Error, simulatedPort, toHex, type ExchangeBehavior, type SimulatedEcuOptions } from '@tsunagi/ds2-core';
import { kwpFrameOf, xorOf } from '../kwpOnDs2.ts';
import { serialTransport, type CableTransport } from './cable.ts';
import { CarLink, fastFraming, type CarLinkOptions } from './carLink.ts';

/**
 * The real cable and the real link on a simulated wire. The simulated module is ds2-core's, which was
 * written apart from ds2-next: what one builds, the other has to accept.
 */
const opened: CableTransport[] = [];
afterEach(async () => {
    for (const t of opened.splice(0)) await t.close().catch(() => {});
});

const caught = async (work: Promise<unknown>): Promise<Ds2Error> => {
    const e = await work.then(() => null, (error: unknown) => error);
    expect(e).toBeInstanceOf(Ds2Error);
    return e as Ds2Error;
};

async function open(module: Partial<SimulatedEcuOptions>, options: CarLinkOptions = {}) {
    const { port, requestPort } = simulatedPort({ address: 0x12, ...module });
    const transport = serialTransport(requestPort);
    opened.push(transport);
    const link = new CarLink(transport, { practice: true, waitMs: 60, ...options });
    await link.connect();
    return { link, port, dme: link.to(0x12) };
}
const script = (...s: ExchangeBehavior[]) => ({ script: s });

/** A wire that answers as told, whatever the bytes. */
async function openWire(answer: (sent: Uint8Array) => Uint8Array[], options: CarLinkOptions = {}) {
    const sent: string[] = [];
    let rx!: ReadableStreamDefaultController<Uint8Array>;
    const port = {
        readable: null as ReadableStream<Uint8Array> | null,
        writable: null as WritableStream<Uint8Array> | null,
        async open() {
            port.readable = new ReadableStream({ start: (c) => void (rx = c) });
            port.writable = new WritableStream({
                write(chunk) {
                    sent.push(toHex(chunk));
                    for (const out of answer(chunk)) rx.enqueue(out.slice());
                },
            });
        },
        async close() {},
        async setSignals() {},
    };
    const transport = serialTransport(async () => port as never);
    opened.push(transport);
    const link = new CarLink(transport, { practice: true, waitMs: 60, ...options });
    await link.connect();
    return { link, sent };
}

describe('a DS2 exchange', () => {
    it('brings back the frame that came, byte for byte', async () => {
        const { dme, port } = await open({ respond: () => ({ payload: Uint8Array.of(1, 2, 3) }) });
        const frame = await dme.exchange(0x0b, Uint8Array.of(0x13));
        expect(toHex(port.trace[0].bytes)).toBe('12 05 0b 13 0f');
        expect(frame).toEqual({ address: 0x12, length: 7, controlOrStatus: 0xa0, payload: Uint8Array.of(1, 2, 3), checksum: xorOf([0x12, 7, 0xa0, 1, 2, 3]) });
    });

    it('takes a refusal and "busy" as answers, and asks once', async () => {
        const { dme, port, link } = await open(script({ kind: 'respond', status: 0xb0 }, { kind: 'busy', times: 1 }));
        const refused = await dme.exchangeWithRetry(0x0b, Uint8Array.of(5));
        expect(refused.controlOrStatus).toBe(0xb0);
        expect(() => link.assertPositive(refused, 'Block 5')).toThrow(/rejected by the ECU: .*\(status 0xb0\)/);
        expect((await dme.exchangeWithRetry(0x0b, Uint8Array.of(5))).controlOrStatus).toBe(0xa1);
        expect(port.trace).toHaveLength(2);
    });

    it('asks again when the answer is missing, as often as it was told', async () => {
        const { dme, port } = await open(script({ kind: 'silent' }, { kind: 'silent' }));
        expect((await dme.exchangeWithRetry(0x00)).controlOrStatus).toBe(0xa0);
        expect(port.trace).toHaveLength(3);
        const gone = await open(script(...Array<ExchangeBehavior>(9).fill({ kind: 'silent' })));
        expect(await caught(gone.dme.exchangeWithRetry(0x00, undefined, { attempts: 2 }))).toMatchObject({ code: 'READ_TIMEOUT', kind: 'timeout' });
        expect(gone.port.trace).toHaveLength(2);
        await caught(gone.dme.exchange(0x00));
        expect(gone.port.trace).toHaveLength(3);
    });

    it('says what was wrong with the line', async () => {
        const dead = await open(script({ kind: 'dead' }));
        expect(await caught(dead.dme.exchange(0x00))).toMatchObject({ code: 'READ_TIMEOUT', detail: { expected: 4, received: 0 } });
        const low = await open(script({ kind: 'corruptEcho', mask: 0x0f }));
        expect(await caught(low.dme.exchange(0x0b, Uint8Array.of(0xff)))).toMatchObject({ code: 'ECHO_MISMATCH', kind: 'electrical' });
        const stale = await open(script({ kind: 'staleResponse' }));
        expect(await caught(stale.dme.exchange(0x0b, Uint8Array.of(0x13)))).toMatchObject({ code: 'ECHO_MISMATCH', kind: 'desync' });
        const answers = (bytes: number[]) => openWire((sent) => [sent, Uint8Array.from(bytes)]).then(({ link }) => caught(link.to(0x12).exchange(0x00)));
        expect(await answers([0x32, 0x04, 0xa0, 0x96])).toMatchObject({ code: 'ADDRESS_MISMATCH', kind: 'desync' });
        expect(await answers([0x12, 0x02])).toMatchObject({ code: 'FRAME_LENGTH_INVALID', kind: 'desync' });
        expect(await answers([0x12, 0x04, 0xa0, 0x00])).toMatchObject({ code: 'CHECKSUM_MISMATCH', kind: 'protocol' });
        expect(await answers([0x12, 0x09, 0xa0])).toMatchObject({ code: 'READ_TIMEOUT', detail: { expected: 9, received: 3 } });
    });

    it('does not take memory of another size than was asked for', async () => {
        const { link } = await open({ respond: () => ({ payload: new Uint8Array(4) }) }, { moduleAt: () => 'mss54' });
        const read = (count: number) => link.to(0x12).exchange(0x06, Uint8Array.of(4, 0xff, 0xd1, 0xa2, count));
        expect((await read(4)).payload).toHaveLength(4);
        expect(await caught(read(2))).toMatchObject({ kind: 'desync' });
    });

    it('refuses a telegram that is too long before anything is sent', async () => {
        const { dme, port } = await open({});
        expect(await caught(dme.exchange(0x07, new Uint8Array(252)))).toMatchObject({ code: 'FRAME_TOO_LONG' });
        expect(port.trace).toHaveLength(0);
    });
});

describe('the gate and the guard', () => {
    it('tells a second operation that the line is taken, and frees it after a failure', async () => {
        const { dme, link } = await open(script({ kind: 'silent' }));
        const first = caught(dme.exchange(0x00));
        expect(link.isBusy).toBe(true);
        expect(await caught(dme.exchange(0x00))).toMatchObject({ code: 'GATE_HELD' });
        expect(await link.keepAlive(0x12)).toBe(false);
        await first;
        expect(link.isBusy).toBe(false);
        expect(await link.keepAlive(0x12)).toBe(true);
    });

    it('sends nothing the guard refuses, and asks it before every repeat', async () => {
        const { dme, link, port } = await open(script({ kind: 'silent' }));
        const seen: string[] = [];
        link.setSendGuard((frame) => (seen.push(toHex(frame)), port.trace.length === 0 ? null : 'not this module'));
        const refused = await caught(dme.exchangeWithRetry(0x00));
        expect(refused).toMatchObject({ code: 'NOT_SENT', kind: 'refused', detail: { frame: '12 04 00 16', reason: 'not this module' } });
        expect(refused.message).toBe('Not sent (12 04 00 16): not this module');
        expect(new Set(seen)).toEqual(new Set(['12 04 00 16']));
        expect(port.trace).toHaveLength(1);
    });

    it('says so when the cable is closed', async () => {
        const { dme, link } = await open({});
        await link.disconnect();
        expect(await caught(dme.exchangeWithRetry(0x00))).toMatchObject({ code: 'PORT_NOT_OPEN' });
    });
});

describe('KWP2000 on the DS2 line', () => {
    const FAULTS = kwpFrameOf('b8 29 f1 04 18 02 ff ff 7e', 'test')!;
    const kwp = (...data: number[]) => {
        const head = [0xb8, 0xf1, 0x29, data.length, ...data];
        return Uint8Array.from([...head, xorOf(head)]);
    };
    const ask = async (...answers: Uint8Array[]) => {
        const { link, sent } = await openWire((s) => [s, ...answers]);
        return { sent, answer: link.withGate((line) => line.kwp(FAULTS, 60)) };
    };

    it('sends the frame of the table and brings back the whole answer', async () => {
        const { sent, answer } = await ask(kwp(0x58, 1, 0x5d, 0xe4, 0x24));
        expect(toHex((await answer).data)).toBe('58 01 5d e4 24');
        expect((await answer).bytes).toEqual(kwp(0x58, 1, 0x5d, 0xe4, 0x24));
        expect(sent).toEqual([FAULTS.hex]);
    });

    it('keeps the bytes of a refusal, tells an answer of something else, and asks a silent module once', async () => {
        expect(await caught((await ask(kwp(0x7f, 0x18, 0x11))).answer)).toMatchObject({ code: 'NEGATIVE_RESPONSE', detail: { service: 0x18, code: 0x11 } });
        const other = await caught((await ask(Uint8Array.of(0x12, 0x05, 0x00, 0x00, 0x17))).answer);
        expect(other).toMatchObject({ code: 'ADDRESS_MISMATCH' });
        expect(other.message).toMatch(/DSC MK60: 12/);
        const silent = await ask();
        expect(await caught(silent.answer)).toMatchObject({ code: 'READ_TIMEOUT' });
        expect(silent.sent).toHaveLength(1);
    });

    it('carries BMW-FAST to the practice car and to no other', async () => {
        const body = Uint8Array.of(0x62, 0x10, 0x01, 0x20);
        const reply = Uint8Array.from([0x84, 0xf1, 0x12, ...body, (0x84 + 0xf1 + 0x12 + 0x62 + 0x10 + 0x01 + 0x20) & 0xff]);
        const { link, sent } = await openWire((s) => [s, reply]);
        expect(await link.withGate((line) => line.fast(0x12, Uint8Array.of(0x22, 0x10, 0x01), 60))).toEqual(body);
        expect(sent).toEqual([toHex(fastFraming.encode(0x12, Uint8Array.of(0x22, 0x10, 0x01)))]);
        const car = await openWire((s) => [s, reply], { practice: false });
        await expect(car.link.withGate((line) => line.fast(0x12, Uint8Array.of(0x22), 60))).rejects.toThrow(/practice car only/);
        expect(car.sent).toEqual([]);
    });
});
