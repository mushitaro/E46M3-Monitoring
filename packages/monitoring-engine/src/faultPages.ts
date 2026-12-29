/**
 * The MSS54's fault memory is read in pages. The answer to `04 00` says how many faults there are; `04 n`
 * answers with the entries from number n on, as many as one answer holds: 11. Its table carries `04 00` and
 * `04 01` only, because its own job works the later numbers out from the count. This does the same, and
 * `faultPages.test.ts` runs that job beside it. The later pages have not been read on a car yet.
 */
import type { Ds2Frame } from '@tsunagi/ds2-core';
import { ERROR_MEMORY_ENTRIES, ERROR_MEMORY_RECORD_LENGTH, parseErrorMemoryEntries, type ErrorMemoryEntry } from '@tsunagi/ds2-mss54';
import type { ProtocolFrame } from './moduleProtocol.ts';

type Asked = Pick<ProtocolFrame, 'payload'>;

const entriesIn = (frame: Ds2Frame) => Math.floor((frame.payload.length - 1) / ERROR_MEMORY_RECORD_LENGTH);
const pagesOf = (asked: readonly Asked[], answers: readonly Ds2Frame[]) => answers.filter((_, i) => asked[i].payload[0] !== 0);

/** What to ask next, once every frame in `asked` has been answered. Null: every fault counted has come, or no more do. */
export function nextFaultPage(address: number, asked: readonly Asked[], answers: readonly Ds2Frame[]): ProtocolFrame | null {
    const counted = answers[asked.findIndex((f) => f.payload[0] === 0)]?.payload[0] ?? 0;
    const pages = pagesOf(asked, answers).map(entriesIn);
    const have = pages.reduce((sum, n) => sum + n, 0);
    // A page without an entry: the module gives no more, whatever it counted.
    if (have >= counted || pages.at(-1) === 0) return null;
    const { control } = ERROR_MEMORY_ENTRIES;
    const frame = [address, 5, control, have + 1];
    const bytes = [...frame, frame.reduce((x, b) => x ^ b, 0)];
    return {
        hex: bytes.map((b) => b.toString(16).padStart(2, '0')).join(' '),
        control,
        payload: Uint8Array.of(have + 1),
        source: 'FS_LESEN, the next page',
    };
}

/** The entries of every page, numbered through. Null where no page was asked for or answered. */
export function entriesOfPages(asked: readonly Asked[], answers: readonly Ds2Frame[]): ErrorMemoryEntry[] | null {
    const pages = pagesOf(asked, answers);
    if (pages.length === 0) return null;
    const entries: ErrorMemoryEntry[] = [];
    for (const page of pages) entries.push(...parseErrorMemoryEntries(page, 'errorMemory', entries.length + 1));
    return entries;
}
