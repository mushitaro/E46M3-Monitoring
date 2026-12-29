/**
 * The shape in which the app's screens and records hold the MSS54's faults.
 *
 * What is asked, and how an answer is read, is not here: that is `ds2-next`, through
 * `packages/monitoring-engine/src/mss54Faults.ts`.
 */

/** Bytes of one entry in the DME's answer. */
export const ERROR_MEMORY_RECORD_LENGTH = 22;

export type ErrorMemorySource = 'errorMemory' | 'shadow';

export interface EnvironmentSet {
    condition1: number;
    condition2: number;
    condition3: number;
    condition4: number;
    counter: number;
}

export interface ErrorMemoryEntry {
    source: ErrorMemorySource;
    /** 1-based position in the ECU's memory, continued across batched reads. */
    number: number;
    errorCode: number;
    errorType: number;
    /** Shadow memory only. */
    currentErrorType: number | null;
    /** Shadow memory only. */
    currentFilter: number | null;
    frequencyCounter: number;
    logisticsCounter: number;
    /** Three freeze frames, oldest to newest as the ECU stores them. */
    environmentSets: EnvironmentSet[];
}

export interface ErrorMemoryQuickTest {
    source: ErrorMemorySource;
    status: number;
    /** Two 16-bit counters whose exact meaning is unconfirmed — reported verbatim. */
    counterA: number;
    counterB: number;
}

export function formatErrorCode(code: number): string {
    return `0x${code.toString(16).toUpperCase().padStart(2, '0')}`;
}
