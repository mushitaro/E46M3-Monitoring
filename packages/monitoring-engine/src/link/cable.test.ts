import { afterEach, describe, expect, it, vi } from 'vitest';
import type { CablePort } from '../mate/index.ts';
import { CableTransport, createDs2Transport, detectTransportKind, serialTransport, type CableEnv } from './cable.ts';

const env = (over: Partial<CableEnv> = {}): CableEnv => ({ search: '', android: false, webSerial: true, webUsb: true, ...over });

afterEach(() => vi.unstubAllGlobals());

describe('which way to the car', () => {
    it('is Web Serial on a computer, and WebUSB on Android although Web Serial is there too', () => {
        expect(detectTransportKind(env())).toBe('web-serial');
        expect(detectTransportKind(env({ android: true }))).toBe('web-usb-ftdi');
        expect(detectTransportKind(env({ android: true, webUsb: false }))).toBe('none');
    });

    it('can be pinned in the address, and never falls back to the other one', () => {
        expect(detectTransportKind(env({ search: '?transport=webusb' }))).toBe('web-usb-ftdi');
        expect(detectTransportKind(env({ search: '?transport=webserial', android: true }))).toBe('web-serial');
        expect(detectTransportKind(env({ search: '?transport=webusb', webUsb: false }))).toBe('none');
    });

    it('is not decided while the page is prerendered', () => {
        expect(detectTransportKind(null)).toBe('none');
        expect(() => createDs2Transport(null)).toThrowError(expect.objectContaining({ code: 'PORT_UNSUPPORTED' }));
    });
});

describe('what a failure says', () => {
    it('counts what had arrived when the line went quiet', async () => {
        const port = quietPort([0x12, 0x05]);
        const transport = serialTransport(async () => port as never);
        await transport.open();
        await expect(transport.readExact(4, 20)).rejects.toMatchObject({
            code: 'READ_TIMEOUT',
            kind: 'timeout',
            detail: { expected: 4, received: 2, timeoutMs: 20 },
        });
        await transport.close();
        await expect(transport.write(Uint8Array.of(1))).rejects.toMatchObject({ code: 'PORT_NOT_OPEN' });
    });

    it('leaves a closed port chooser as it is, so that it reads as a cancel', async () => {
        const dismissed = Object.assign(new Error('No port selected by the user.'), { name: 'NotFoundError' });
        await expect(serialTransport(() => Promise.reject(dismissed)).open()).rejects.toBe(dismissed);
    });
});

describe('the latency of a recording', () => {
    it('is short for the run and the chip’s own after it', async () => {
        const setLatency = vi.fn(async () => {});
        const transport = new CableTransport({ setLatency } as Partial<CablePort> as CablePort);
        await transport.setLatency('log');
        await transport.setLatency('idle');
        expect(setLatency.mock.calls).toEqual([[4], [16]]);
    });

    it('never ends a run: not when the chip refuses, nor where there is no such setting', async () => {
        const refusing = new CableTransport({ setLatency: async () => { throw new Error('stall'); } } as Partial<CablePort> as CablePort);
        await expect(refusing.setLatency('log')).resolves.toBeUndefined();
        await expect(new CableTransport({} as CablePort).setLatency('log')).resolves.toBeUndefined();
    });
});

/** A serial port that delivers these bytes once and then nothing. */
function quietPort(bytes: number[]) {
    return {
        readable: new ReadableStream<Uint8Array>({ start: (c) => c.enqueue(Uint8Array.from(bytes)) }),
        writable: new WritableStream<Uint8Array>(),
        open: async () => {},
        close: async () => {},
    };
}
