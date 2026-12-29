/**
 * packages/ds2-core against the same package at another commit: same bytes, same times, same results.
 *
 *     node scripts/compare-ds2-core.mjs [commit] [sessions]        default: origin/main, 2000
 *
 * For a change that must not change behaviour. Both versions run the real WebSerialTransport and Ds2Link
 * on one simulated cable and module, with a virtual clock and the same random numbers. The module answers,
 * answers late, falls silent, refuses, is busy, damages a byte, cuts an answer short, or breaks the line.
 * Every byte written, the moment it went, and what every call gave back (or threw) must be equal, and so
 * must the pure functions on random input. It says nothing about a real car.
 */
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';

const commit = process.argv[2] ?? 'origin/main';
const sessions = Number(process.argv[3] ?? 2000);
const dir = mkdtempSync(join(tmpdir(), 'ds2-core-'));
const tar = execFileSync('git', ['archive', commit, 'packages/ds2-core'], { maxBuffer: 1 << 28 });
execFileSync('tar', ['-x', '-C', dir], { input: tar });
const load = (root) => import(pathToFileURL(join(root, 'packages/ds2-core/src/index.ts')).href);
const before = await load(dir), after = await load(process.cwd());

// ---- a clock that moves only when nothing is left to do --------------------
const real = { setTimeout, clearTimeout, setImmediate, performanceNow: performance.now.bind(performance), dateNow: Date.now };
let clock = 0, timers = [], ids = 0;
const settle = () => new Promise((done) => real.setImmediate(done));
function virtual() {
    clock = 0; timers = [];
    globalThis.setTimeout = (fn, ms = 0) => { timers.push({ id: ++ids, at: clock + Math.max(0, ms), fn }); return ids; };
    globalThis.clearTimeout = (id) => { timers = timers.filter((t) => t.id !== id); };
    performance.now = () => clock;
    Date.now = () => clock;
}
function restore() {
    Object.assign(globalThis, { setTimeout: real.setTimeout, clearTimeout: real.clearTimeout });
    performance.now = real.performanceNow; Date.now = real.dateNow;
}
async function finish(promise) {
    let over = false;
    promise.finally(() => { over = true; });
    for (;;) {
        await settle();
        if (over) return;
        if (!timers.length) throw new Error('nothing left to wait for');
        timers.sort((a, b) => a.at - b.at || a.id - b.id);
        const next = timers.shift();
        clock = next.at;
        next.fn();
    }
}

const random = (seed) => () => {
    seed = (seed + 0x6d2b79f5) | 0;
    let t = Math.imul(seed ^ (seed >>> 15), 1 | seed);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
};
const sum = (bytes) => bytes.reduce((a, b) => a ^ b, 0);
const hex = (bytes) => Buffer.from(bytes).toString('hex');

/** A cable with one module at its end. It builds its frames itself, so neither version checks its own. */
function cable(rnd, sent, fates) {
    let feed = null, broken = 0;
    const emit = (bytes, ms) => setTimeout(() => feed?.push(Uint8Array.from(bytes)), ms);
    const answer = (address, status, length) => {
        const f = [address, length + 4, status, ...Array.from({ length }, () => Math.floor(rnd() * 256))];
        return [...f, sum(f)];
    };
    const device = (request) => {
        sent.push(`${clock}:${hex(request)}`);
        const echoMs = request.length, address = request[0];
        const login = request[2] === 0x90;
        const size = login ? [1, 42, 42, 42, 0, 7][Math.floor(rnd() * 6)] : Math.floor(rnd() * 60);
        const reply = answer(address, 0xa0, size);
        const fate = rnd();
        const did = (name) => { fates[name] = (fates[name] ?? 0) + 1; };
        if (fate < 0.6) { did('answered'); emit(request, echoMs); emit(reply, echoMs + 15 + rnd() * 80); }
        else if (fate < 0.66) { did('late'); emit(request, echoMs); emit(reply, 1500 + rnd() * 4000); }
        else if (fate < 0.71) { did('silent'); emit(request, echoMs); }
        else if (fate < 0.74) did('dead');
        else if (fate < 0.80) { did('refused'); emit(request, echoMs); emit(answer(address, [0xa2, 0xb0, 0xb1, 0xff][Math.floor(rnd() * 4)], 0), echoMs + 20); }
        else if (fate < 0.85) { did('busy'); emit(request, echoMs); emit(answer(address, 0xa1, 0), echoMs + 20); }
        else if (fate < 0.89) { did('echo damaged'); emit(request.map((b) => b & 0x7e), echoMs); emit(reply, echoMs + 30); }
        else if (fate < 0.93) { did('answer damaged'); const i = Math.floor(rnd() * reply.length); reply[i] ^= 0x10; emit(request, echoMs); emit(reply, echoMs + 30); }
        else if (fate < 0.96) { did('cut short'); emit(request, echoMs); emit(reply.slice(0, Math.ceil(reply.length / 2)), echoMs + 30); }
        else { did('line break'); emit(request, echoMs); broken = 1 + Math.floor(rnd() * 3); setTimeout(() => feed?.fail(), echoMs + 10); }
    };
    const reader = () => {
        const queue = []; let wait = null;
        const give = () => { if (wait && queue.length) { const w = wait; wait = null; const q = queue.shift(); if (q instanceof Error) w.reject(q); else w.resolve(q); } };
        const breakError = () => Object.assign(new Error('Break received'), { name: 'BreakError' });
        feed = {
            push: (value) => { queue.push({ value, done: false }); give(); },
            fail: () => { queue.push(breakError()); give(); },
        };
        if (broken > 0 && --broken > 0) feed.fail();
        return {
            read: () => new Promise((resolve, reject) => { wait = { resolve, reject }; give(); }),
            cancel: async () => { queue.push({ value: undefined, done: true }); give(); },
            releaseLock: () => {},
        };
    };
    return {
        readable: { getReader: reader },
        writable: { getWriter: () => ({ write: async (bytes) => device([...bytes]), releaseLock: () => {} }) },
        open: async (o) => { sent.push(`open ${JSON.stringify(o)}`); },
        close: async () => { sent.push(`${clock}:close`); },
        setSignals: async (s) => { sent.push(`signals ${JSON.stringify(s)}`); },
    };
}

const plain = (v) => JSON.stringify(v, (_, x) => (x instanceof Uint8Array ? hex(x) : x instanceof Error ? `${x.name}: ${x.message}` : x));

async function session(core, seed, fates) {
    const rnd = random(seed), wire = random(seed ^ 0x5bd1e995), log = [];
    virtual();
    try {
        const transport = new core.WebSerialTransport({ requestPort: async () => cable(wire, log, fates) });
        const link = new core.Ds2Link(transport, { address: 0x12 });
        if (rnd() < 0.1) link.setSendGuard((frame) => (frame[2] === 0x06 ? 'held back' : null));
        const call = async (name, fn) => {
            const p = fn().then((v) => `${name} -> ${plain(v)}`, (e) => `${name} !! ${e.code} ${e.kind} ${e.message} ${plain(e.detail)}`);
            await finish(p);
            log.push(`${clock}:${await p}`);
        };
        await call('connect', () => link.connect());
        for (let i = 0; i < 8; i++) {
            const address = rnd() < 0.7 ? 0x12 : 0x32, to = link.to(address), pick = rnd();
            const block = new Uint8Array([Math.floor(rnd() * 32)]);
            const memory = core.buildReadMemoryPayload(0, Math.floor(rnd() * 65536), 1 + Math.floor(rnd() * 122));
            if (pick < 0.2) await call('exchange', () => to.exchange(0x0b, block));
            else if (pick < 0.4) await call('retry', () => to.exchangeWithRetry(0x0b, block));
            else if (pick < 0.5) await call('memory', () => to.exchangeWithRetry(0x06, memory, { attempts: 2, timeoutMs: 700 }));
            else if (pick < 0.6) await call('busy', () => link.exchangeWithRetry(0x05, undefined, { tolerateBusy: true }));
            else if (pick < 0.65) await call('positive', async () => link.assertPositive(await link.exchange(0x04), 'Fault read'));
            else if (pick < 0.85) await call('login', () => link.login(rnd() < 0.5 ? undefined : 3));
            else if (pick < 0.9) await call('keepAlive', () => to.keepAlive());
            else if (pick < 0.95) await call('resync', () => link.resync());
            else await call('end', () => to.endDiagnosticSession());
        }
        await call('disconnect', () => link.disconnect());
    } finally {
        restore();
    }
    return log;
}

const problems = [];
const names = (core) => Object.keys(core).sort().join(' ');
if (names(before) !== names(after)) problems.push('the exported names differ');

// ---- the pure functions, on random input ----------------------------------
const outcome = (fn) => { try { return plain(fn()); } catch (e) { return `!! ${e.code} ${e.message} ${plain(e.detail)}`; } };
const PURE = 20000;
for (let i = 0; i < PURE; i++) {
    const results = [before, after].map((core) => {
        const rnd = random(i), byte = () => Math.floor(rnd() * 256);
        const bytes = Uint8Array.from({ length: [0, 1, 3, 4, 5, 6, 12, 46, 123, 124, 251, 252][Math.floor(rnd() * 12)] }, byte);
        const whole = Uint8Array.from(bytes); if (whole.length) whole[whole.length - 1] = sum([...whole.slice(0, -1)]);
        const format = ['int7', 'uint8', 'uint10', 'int15', 'uint16', 'int31', 'uint32'][Math.floor(rnd() * 7)];
        const field = { symbol: 'x', offset: Math.floor(rnd() * 14) - 1, format, scale: rnd() * 4, add: rnd() * 9 - 4 };
        const a = byte(), n = Math.floor(rnd() * 2 ** 32);
        const frame = { address: a, length: bytes.length + 4, controlOrStatus: rnd() < 0.5 ? 0xa0 : byte(), payload: bytes, checksum: 0 };
        return [
            () => core.buildDs2Frame(a, byte(), bytes), () => core.parseDs2Frame(bytes), () => core.parseDs2Frame(whole),
            () => core.ds2Checksum(bytes), () => core.frameToBytes(frame), () => core.toHex(bytes), () => core.describeStatus(a),
            () => core.isPositiveResponse(frame), () => core.isSeedResponse(frame), () => core.isAlreadyUnlockedResponse(frame),
            () => core.calculateLoginKey(a, bytes), () => core.buildKeyPayload(n), () => core.buildSeedRequestPayload(a),
            () => core.buildReadMemoryPayload(a, n & 0xffffff, byte()), () => core.buildWriteMemoryPayload(a, n & 0xffffff, bytes),
            () => core.parseWriteResult(frame), () => core.describeVerifyByte(a % 20), () => core.isVerifyByteOk(a % 3),
            () => core.decodeField(bytes, field), () => core.minPayloadLength([field]), () => core.byteLength(format),
            () => core.classifyEchoMismatch(whole, bytes, a),
        ].map(outcome);
    });
    const at = results[0].findIndex((r, k) => r !== results[1][k]);
    if (at >= 0) { problems.push(`pure function ${at}, input ${i}:\n    ${results[0][at]}\n    ${results[1][at]}`); break; }
}
const constants = (core) => plain(Object.entries(core).filter(([, v]) => typeof v !== 'function').sort());
if (constants(before) !== constants(after)) problems.push('a constant differs');

// ---- whole sessions --------------------------------------------------------
const fates = {}, count = { frames: 0, calls: 0, failed: 0 };
for (let seed = 1; seed <= sessions; seed++) {
    const a = await session(before, seed, fates), b = await session(after, seed, {});
    count.frames += a.filter((l) => /^[\d.]+:[0-9a-f]+$/.test(l)).length;
    count.calls += a.filter((l) => / (->|!!) /.test(l)).length;
    count.failed += a.filter((l) => / !! /.test(l)).length;
    const at = a.findIndex((line, k) => line !== b[k]);
    if (at >= 0 || a.length !== b.length) {
        problems.push(`session ${seed}, line ${at}:\n    ${a[at]}\n    ${b[at]}`);
        break;
    }
}
rmSync(dir, { recursive: true, force: true });

for (const p of problems) console.log(`  FAIL ${p}`);
console.log(`compare-ds2-core: against ${commit}, ${sessions} sessions, ${count.calls} calls (${count.failed} failed as scripted), ` +
    `${count.frames} frames sent, ${PURE} rounds of the pure functions: ${problems.length ? 'DIFFERENT' : 'the same bytes, times and results'}`);
console.log(`  the module: ${Object.entries(fates).map(([k, v]) => `${k} ${v}`).join(', ')}`);
process.exit(problems.length ? 1 : 0);
