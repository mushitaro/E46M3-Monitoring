/**
 * Where a PROBE run's time went, measured as it runs and kept on the run (`ProbeRun.timing`): the car's
 * line, what the app computes from the answers, and the page itself. Without it a slow run could only be
 * told from the spacing of its samples (2026-12-30: 2.8 s a sample on the owner's drive, and nothing in
 * the record said which part of it).
 *
 * Times and counts only: no value the car gave, no frame.
 */
import type { LineTally } from '../link/orderedLink.ts';

export interface TimeSpread {
    n: number;
    medianMs: number;
    maxMs: number;
    /** The run second the longest one ended at. */
    maxAt: number;
    totalMs: number;
}

export interface RunTiming {
    /** One sample to the next, start to start. */
    cycle: TimeSpread | null;
    /**
     * What the cycles were made of. `<module> <job>`: a request to its answer, retries included.
     * `decode`: the answers computed into values. `page`: from handing the page back to getting it again.
     */
    parts: Record<string, TimeSpread>;
    /** Beyond the exchanges themselves: the rest between two modules, and requests nobody heard. */
    line: LineTally | null;
}

/** Durations kept per part, for the median: the newest ones of a long run. */
const KEEP = 600;

const round = (v: number) => Math.round(v * 10) / 10;

class Spread {
    private readonly kept: number[] = [];
    private n = 0;
    private total = 0;
    private max = 0;
    private maxAt = 0;

    add(ms: number, at: number): void {
        this.kept[this.n % KEEP] = ms;
        this.n++;
        this.total += ms;
        if (ms > this.max) [this.max, this.maxAt] = [ms, at];
    }

    read(): TimeSpread {
        const sorted = [...this.kept].sort((a, b) => a - b);
        return { n: this.n, medianMs: round(sorted[Math.floor(sorted.length / 2)] ?? 0), maxMs: round(this.max), maxAt: round(this.maxAt), totalMs: Math.round(this.total) };
    }
}

export class RunClock {
    private readonly parts = new Map<string, Spread>();
    private readonly cycles = new Spread();
    private readonly began: number;
    private readonly line: () => LineTally | null;
    private readonly now: () => number;
    private lastCycle: number | null = null;

    /** `now`: a clock in ms that never jumps. */
    constructor(line: () => LineTally | null, now: () => number = () => performance.now()) {
        this.line = line;
        this.now = now;
        this.began = now();
    }

    private at(): number {
        return (this.now() - this.began) / 1000;
    }

    add(part: string, ms: number): void {
        let s = this.parts.get(part);
        if (!s) this.parts.set(part, (s = new Spread()));
        s.add(ms, this.at());
    }

    /** Runs `fn`, and counts its time whichever way it ends. */
    async time<T>(part: string, fn: () => Promise<T>): Promise<T> {
        const from = this.now();
        try {
            return await fn();
        } finally {
            this.add(part, this.now() - from);
        }
    }

    timeSync<T>(part: string, fn: () => T): T {
        const from = this.now();
        try {
            return fn();
        } finally {
            this.add(part, this.now() - from);
        }
    }

    /** A sample was kept. */
    sampled(): void {
        const now = this.now();
        if (this.lastCycle !== null) this.cycles.add(now - this.lastCycle, this.at());
        this.lastCycle = now;
    }

    read(): RunTiming {
        const cycle = this.cycles.read();
        return { cycle: cycle.n ? cycle : null, parts: Object.fromEntries([...this.parts].map(([k, s]) => [k, s.read()])), line: this.line() };
    }
}
