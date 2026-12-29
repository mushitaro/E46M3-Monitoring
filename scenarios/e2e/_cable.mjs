/**
 * A cable for the browser: Web Serial or WebUSB in front of the practice car, so a scenario presses CONNECT
 * without PRACTICE and goes the way it goes on a car — the browser's chooser, Mate's own cable class, the link,
 * the screen — and back. Nothing of the app is replaced; only what the browser and the USB chip would be.
 *
 * The chip (FTDI FT232R) is written here from its data sheet's behaviour, not from Mate's code: two status bytes
 * on every 64-byte packet, an answer held for up to the latency timer, and bytes that are garbage unless the page
 * set 9600 baud, 8 data bits, even parity, 1 stop bit. No real cable has been measured with it.
 *
 * `window.__cable` (in the page): `asked` how often the chooser opened, `line` the settings the page made,
 * `pull()` and `plugIn()`. `chip`, set before CONNECT: the FTDI family over WebUSB (6 = FT232R).
 */
function install(kind) {
    const GRANTED = 'e2e.cable.granted';
    const gone = () => new DOMException('The device has been lost.', 'NetworkError');
    const cable = { kind, asked: 0, opened: 0, line: null, present: true };
    window.__cable = cable;

    /** The practice car's end: opened once per connection, bytes in and out. */
    const car = async (hear) => {
        const port = await window.__monitoringE2E.car.port();
        await port.open({ baudRate: 9600, dataBits: 8, parity: 'even', stopBits: 1 });
        const reader = port.readable.getReader();
        const writer = port.writable.getWriter();
        void (async () => {
            for (;;) {
                const { value, done } = await reader.read();
                if (done) return;
                hear(value);
            }
        })();
        return { say: (bytes) => writer.write(bytes), close: () => port.close().catch(() => {}) };
    };
    const right = (l) => l && l.baudRate === 9600 && l.dataBits === 8 && l.parity === 'even' && l.stopBits === 1;

    if (kind === 'web-serial') {
        let controller = null;
        let end = null;
        const port = {
            readable: null,
            writable: null,
            getInfo: () => ({ usbVendorId: 0x0403, usbProductId: 0x6001 }),
            async open(options) {
                if (!cable.present) throw new DOMException('Failed to open serial port.', 'NetworkError');
                if (port.readable) throw new DOMException('The port is already open.', 'InvalidStateError');
                cable.opened++;
                cable.line = { stopBits: 1, dataBits: 8, parity: 'none', ...options };
                port.readable = new ReadableStream({ start: (c) => void (controller = c) });
                end = await car((bytes) => controller?.enqueue(right(cable.line) ? bytes : bytes.map((b) => b ^ 0x80)));
                port.writable = new WritableStream({
                    write: async (bytes) => {
                        if (!cable.present) throw gone();
                        await end.say(Uint8Array.from(bytes));
                    },
                });
            },
            async close() {
                if (port.readable?.locked || port.writable?.locked) throw new TypeError('Cannot close a locked port.');
                port.readable = port.writable = controller = null;
                await end?.close();
            },
            async setSignals(signals) {
                cable.signals = { ...cable.signals, ...signals };
            },
        };
        cable.pull = () => {
            cable.present = false;
            controller?.error(gone());
            controller = null;
            port.readable = null;
        };
        cable.plugIn = () => void (cable.present = true);
        const serial = {
            getPorts: async () => (localStorage.getItem(GRANTED) && cable.present ? [port] : []),
            requestPort: async () => {
                cable.asked++;
                if (!cable.present) throw new DOMException('No port selected by the user.', 'NotFoundError');
                localStorage.setItem(GRANTED, '1');
                return port;
            },
            addEventListener() {},
            removeEventListener() {},
        };
        Object.defineProperty(navigator, 'serial', { configurable: true, value: serial });
        return;
    }

    // WebUSB, an FT232R.
    const listeners = new Set();
    const PACKET = 64;
    let device = null;
    const chip = () => {
        let queue = [];
        let latency = 16;
        let end = null;
        const set = { baudRate: 0, dataBits: 0, parity: 'none', stopBits: 1 };
        const d = {
            vendorId: 0x0403,
            productId: 0x6001,
            deviceVersionMajor: cable.chip ?? 6,
            deviceVersionMinor: 0,
            opened: false,
            configuration: null,
            async open() {
                if (!cable.present) throw gone();
                d.opened = true;
                cable.opened++;
                end = await car((bytes) => queue.push(...(right(set) ? bytes : bytes.map((b) => b ^ 0x80))));
            },
            async close() {
                d.opened = false;
                queue = [];
                await end?.close();
            },
            async selectConfiguration() {
                d.configuration = {
                    interfaces: [{ interfaceNumber: 0, alternate: { endpoints: [
                        { endpointNumber: 1, direction: 'in', type: 'bulk', packetSize: PACKET },
                        { endpointNumber: 2, direction: 'out', type: 'bulk', packetSize: PACKET },
                    ] } }],
                };
            },
            async claimInterface() {},
            async releaseInterface() {},
            async clearHalt() {},
            async controlTransferOut({ request, value }) {
                if (!cable.present) throw gone();
                if (request === 0) queue = [];
                // 3 MHz over the divisor; the top two bits of the value are its eighths (01: a half).
                if (request === 3) set.baudRate = Math.round(3_000_000 / ((value & 0x3fff) + [0, 0.5, 0.25, 0.125][value >> 14])/ 10) * 10;
                if (request === 4) Object.assign(set, { dataBits: value & 0xff, parity: ['none', 'odd', 'even'][(value >> 8) & 7], stopBits: (value >> 11) & 3 ? 2 : 1 });
                if (request === 9) latency = cable.latency = value;
                cable.line = { ...set };
                return { status: 'ok', bytesWritten: 0 };
            },
            async transferOut(_endpoint, data) {
                if (!cable.present) throw gone();
                const bytes = data instanceof ArrayBuffer ? new Uint8Array(data.slice(0)) : Uint8Array.from(new Uint8Array(data.buffer, data.byteOffset, data.byteLength));
                await end.say(bytes);
                return { status: 'ok', bytesWritten: bytes.length };
            },
            async transferIn(_endpoint, length) {
                for (const until = performance.now() + latency; performance.now() < until && queue.length < PACKET - 2; ) {
                    if (!cable.present) throw gone();
                    await new Promise((r) => setTimeout(r, 1));
                }
                if (!cable.present) throw gone();
                const out = [];
                do {
                    out.push(0x01, 0x60, ...queue.splice(0, PACKET - 2));
                } while (queue.length > 0 && out.length % PACKET === 0 && out.length < length);
                return { status: 'ok', data: new DataView(Uint8Array.from(out).buffer) };
            },
        };
        return d;
    };
    cable.pull = () => {
        cable.present = false;
        const left = device;
        device = null;
        for (const f of listeners) f({ device: left });
    };
    cable.plugIn = () => void (cable.present = true);
    const plugged = () => (cable.present ? (device ??= chip()) : null);
    const usb = {
        getDevices: async () => (localStorage.getItem(GRANTED) && plugged() ? [device] : []),
        requestDevice: async () => {
            cable.asked++;
            if (!plugged()) throw new DOMException('No device selected.', 'NotFoundError');
            localStorage.setItem(GRANTED, '1');
            return device;
        },
        addEventListener: (type, f) => void (type === 'disconnect' && listeners.add(f)),
        removeEventListener: (type, f) => void listeners.delete(f),
    };
    Object.defineProperty(navigator, 'usb', { configurable: true, value: usb });
}

/** Android Chrome, by its own words: the app then goes over WebUSB, as it does on a phone and the head unit. */
export const ANDROID = 'Mozilla/5.0 (Linux; Android 10; K) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Mobile Safari/537.36';

/** Puts the cable in and opens the page again with it (the browser's own objects exist before the page). */
export const cableIn = (kind) => ({
    check: {
        desc: `ケーブルを挿す（${kind === 'web-serial' ? 'パソコンの Web Serial' : 'Android の WebUSB'}。車の側は模擬の車）`,
        run: async (page) => {
            await page.addInitScript(install, kind);
            await page.reload();
            await page.waitForFunction(() => !!window.__monitoringE2E && !!window.__cable, null, { timeout: 15000 });
            await page.waitForTimeout(800);
            return true;
        },
    },
});

export const cableNow = (page) => page.evaluate(() => ({ ...window.__cable }));

/** Waits until `look` returns true; else what it last returned. */
export const until = async (page, look, limitMs = 8000) => {
    let last;
    for (const t0 = Date.now(); Date.now() - t0 < limitMs; ) {
        last = await look();
        if (last === true) return true;
        await page.waitForTimeout(250);
    }
    return last;
};

/** A tab by a press: on the bar where there is one, else in the M menu, as on the head unit. */
export const goTab = (name) => ({
    check: {
        desc: `タブ ${name} を押す`,
        run: async (page) => {
            const bar = page.locator(`[role=tab]:visible:has-text("${name}")`).first();
            if (await bar.count()) await bar.click({ timeout: 5000 });
            else {
                await page.getByRole('button', { name: /menu|メニュー/i }).first().dispatchEvent('pointerdown');
                await page.waitForTimeout(500);
                await page.getByText(name, { exact: true }).locator('visible=true').last().click({ timeout: 5000 });
            }
            await page.waitForTimeout(1200);
            return true;
        },
    },
});
