import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { buildDs2Frame, minPayloadLength } from '@tsunagi/ds2-core';
import { blockBySelection } from '@tsunagi/ds2-mss54';
import { jobIndex, type EcuIndex, type EcuProfile } from '../ecuCatalog.ts';
import { EMPTY_LEDGER } from '../ledger.ts';
import { CarLink, REST_MS } from '../link/carLink.ts';
import { BARE_MARKER } from '../link/ds2Peer.ts';
import { CableError, type CablePort } from '../mate/index.ts';
import { moduleProtocol } from '../moduleProtocol.ts';
import type { SgbdResultsTable } from '../sgbd/results.ts';
import { bestTelegram } from '../telegrams.ts';
import { HAVE_SHIPPED_DATA, readShipped, readShippedTable } from '../testing/shipped.ts';
import { loadProbeModules } from './modules.ts';
import type { ProbeStep } from './plan.ts';
import { runProbe, type ProbeDeps, type ProbeModule, type ProbeRun } from './executor.ts';

/**
 * SIMULATED: the pace of a PROBE run on two modules, on a clock that does not wait. The line is the
 * owner's drives' (2026-11-28 to 12-30): 9600 8E1, the thinking times measured there, and what those
 * records show of a module — a request that comes straight behind another module's answer is not heard,
 * one behind its own is. How long the quiet has to be was not measured: `quietMs` tries several.
 */
const BYTE_MS = 11 / 9.6;
const DME = 0x12;
const SMG = 0x32;
const THINKING: Record<number, number> = { [DME]: 53, [SMG]: 85 };
/** What a head unit spends on SMG II's answer (its values, the screen) before the next request: why the DME, asked next, was always heard. */
const AFTER_SMG_MS = 100;

class TwoModules implements CablePort {
    readonly kind = 'test';
    readonly keepsLineOnBaudChange = true;
    readonly fault = null;
    buffer: number[] = [];
    readonly sent: number[] = [];
    unheard = 0;
    private spoke = 0;
    private quietFrom = -Infinity;
    constructor(private readonly quietMs: number, /** The page is busy this long before it takes the bytes of the n-th read. */ private readonly busy: (n: number) => number) {}
    async connect() {}
    async disconnect() {}
    async resume() {}
    async changeBaudRate() {}
    observe() {}
    async send(f: Uint8Array) {
        const heard = this.spoke === 0 || this.spoke === f[0] || Date.now() - this.quietFrom >= this.quietMs;
        this.sent.push(f[0]);
        const ms = f.length * BYTE_MS;
        this.quietFrom = Date.now() + ms;
        setTimeout(() => {
            this.buffer.push(...f);
            if (!heard) {
                this.unheard++;
                return;
            }
            const answer = buildDs2Frame(f[0], 0xa0, answerTo(f));
            setTimeout(() => {
                this.buffer.push(...answer);
                this.spoke = f[0];
                this.quietFrom = Date.now();
            }, THINKING[f[0]] + answer.length * BYTE_MS);
        }, ms);
    }
    private reads = 0;
    async take(count: number, timeoutMs: number) {
        const end = Date.now() + timeoutMs;
        while (this.buffer.length < count) {
            if (Date.now() >= end) throw new CableError('timeout', 'no answer');
            await new Promise((r) => setTimeout(r, 1));
        }
        const out = Uint8Array.from(this.buffer.splice(0, count));
        const busy = this.buffer.length || out.length === 3 ? 0 : this.sent[this.sent.length - 1] === SMG ? AFTER_SMG_MS : this.busy(this.reads++);
        if (busy) await new Promise((r) => setTimeout(r, busy));
        return out;
    }
    discard() {
        this.buffer = [];
    }
    get queued() {
        return this.buffer.length;
    }
}

const speedBlock = blockBySelection(19)!;
function answerTo(f: Uint8Array): Uint8Array {
    if (f[2] === 0x9e) return new Uint8Array(0);
    if (f[0] === DME) return new Uint8Array(Math.max(minPayloadLength(speedBlock.fields), speedBlock.expectedLength));
    return Uint8Array.from({ length: 94 }, (_, i) => (i === 0 ? 0x0b : i === 1 ? 0xb8 : 0));
}

/** SMG II as shipped; `asked` takes the jobs whose frame was looked for. */
function smg2(asked: string[] = []): ProbeModule {
    const table = readShippedTable('smg2');
    const jobs = jobIndex(readShipped<EcuProfile>('smg2.jobs.json'));
    return {
        protocol: moduleProtocol('smg2', SMG, table),
        job: (id) => {
            const job = jobs.get(id);
            return job ? { job, get telegram() { asked.push(id); return bestTelegram(table, id); } } : null;
        },
        results: readShipped<SgbdResultsTable>('smg2.results.json'),
    };
}

const RPM = 'smg2:STATUS_IO_LESEN:STAT_MOTORDREHZAHL_WERT';

/** A run of `seconds` on that line, `also` read beside SMG II's values. */
async function drive(line: TwoModules, seconds: number, also: string[] = [], asked: string[] = [], before: ProbeStep[] = []): Promise<ProbeRun> {
    const link = new CarLink(line, { markers: () => [BARE_MARKER] });
    await link.connect();
    const smg = smg2(asked);
    const deps: ProbeDeps = {
        link,
        lineTally: () => link.tally(),
        module: (id) => (id === 'smg2' ? smg : id === 'mss54' ? { protocol: moduleProtocol('mss54', DME, null), job: () => null } : null),
        ledger: () => EMPTY_LEDGER,
        now: () => Date.now(),
        pause: () => new Promise((r) => setTimeout(r, 0)),
        stopped: () => false,
        maxSeconds: seconds,
    };
    let done = false;
    const work = runProbe({ id: 'pace', v: 1, steps: [...before, { n: before.length + 1, do: 'SMG II', kind: 'sample', channels: [RPM, ...also] }] }, deps).finally(() => (done = true));
    while (!done) await vi.advanceTimersByTimeAsync(50);
    return work;
}

const hz = (run: ProbeRun) => run.samples.length / ((run.endedAt - run.startedAt) / 1000);
const gaps = (run: ProbeRun) => run.samples.slice(1).map((s, i) => s.t - run.samples[i].t);

beforeEach(() => void vi.useFakeTimers({ now: 1_000_000 }));
afterEach(() => void vi.useRealTimers());

describe.skipIf(!HAVE_SHIPPED_DATA)('the pace of a run that reads another module than the DME', () => {
    it('hears every request, whatever the page does in between: no sample waits a timeout', async () => {
        for (const busy of [() => 0, (n: number) => (n % 3 ? 0 : 60)]) {
            const line = new TwoModules(REST_MS - 10, busy);
            const run = await drive(line, 60, ['19:v']);
            expect(line.unheard).toBe(0);
            expect(Math.max(...gaps(run))).toBeLessThan(0.8);
            expect(hz(run)).toBeGreaterThan(1.6);
        }
    });

    it('reads the speed only when it is due, so SMG II alone goes at its own round trip', async () => {
        const line = new TwoModules(REST_MS - 10, () => 0);
        const run = await drive(line, 60);
        expect(line.sent.filter((a) => a === DME).length).toBeLessThan(35);
        expect(hz(run)).toBeGreaterThan(2.5);
        expect(run.samples.every((s) => s.values[RPM] === 3000)).toBe(true);
    });

    it('a module that needs a longer quiet costs a few samples, not every one', async () => {
        for (const quiet of [80, 150]) {
            const line = new TwoModules(quiet, () => 0);
            const run = await drive(line, 60, ['19:v']);
            expect(line.unheard).toBeLessThanOrEqual(4);
            expect(gaps(run).filter((g) => g > 1).length).toBeLessThanOrEqual(4);
            expect(hz(run)).toBeGreaterThan(1);
        }
    });

    /**
     * SMG II's FS_LESEN frame takes four million steps of its code to find (sgbd/agreedFrame), about a
     * minute on a head unit. The fault read does not use it (sgbd/faultRead), and 0.10.7 to 0.10.15 looked
     * for it all the same, to ask whether the job returns the VIN: every such run stood still for it.
     */
    it('reads SMG II’s faults without looking for the frame of its FS_LESEN', async () => {
        const asked: string[] = [];
        const run = await drive(new TwoModules(REST_MS - 10, () => 0), 20, [], asked, [{ n: 1, do: 'faults', kind: 'faults', module: 'smg2', when: 'any' }]);
        expect(run.exchanges.some((x) => x.what === 'FS_LESEN')).toBe(true);
        expect(asked).toContain('STATUS_IO_LESEN');
        expect(asked).not.toContain('FS_LESEN');
    });

    it('says where the time went', async () => {
        const line = new TwoModules(80, () => 0);
        const { timing } = await drive(line, 30, ['19:v']);
        expect(Object.keys(timing!.parts).sort()).toEqual(['decode', 'mss54 LIVE_19', 'page', 'smg2 STATUS_IO_LESEN']);
        expect(timing!.cycle!.n).toBeGreaterThan(30);
        expect(timing!.parts['smg2 STATUS_IO_LESEN'].medianMs).toBeGreaterThan(200);
        expect(timing!.line!.rests).toBeGreaterThan(30);
        expect(Object.values(timing!.line!.unheard).reduce((a, b) => a + b, 0)).toBe(line.unheard);
        expect(timing!.line!.grown).toEqual({ [SMG]: 100 });
    });
});

describe.skipIf(!HAVE_SHIPPED_DATA)('the modules a run loads', () => {
    it('hand a job over without finding its frame first', async () => {
        vi.useRealTimers();
        vi.stubGlobal('fetch', async (url: string) => new Response(JSON.stringify(readShipped(url.split('/').pop()!.split('?')[0]))));
        try {
            const index = { modules: [{ id: 'smg2', address: SMG }] } as unknown as EcuIndex;
            const smg = (await loadProbeModules([{ n: 1, do: 'faults', kind: 'faults', module: 'smg2', when: 'any' }], index)).get('smg2')!;
            const from = performance.now();
            expect(smg.job('FS_LESEN')!.job.id).toBe('FS_LESEN');
            // Finding it takes seconds on a desk.
            expect(performance.now() - from).toBeLessThan(50);
            expect(smg.job('STATUS_IO_LESEN')!.telegram).not.toBeNull();
        } finally {
            vi.unstubAllGlobals();
        }
    });
});
