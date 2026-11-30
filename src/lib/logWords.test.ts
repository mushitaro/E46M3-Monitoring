import { describe, expect, it } from 'vitest';
import { logWords } from './logWords';
import type { LogLine } from './logView';

const names: Record<string, string> = { smg2: 'SMG II', mss54: 'MSS54' };
const nameOf = (id: string) => names[id] ?? null;
const line = (kind: LogLine['kind'], text: string): LogLine => ({ t: 0, kind, text }) as LogLine;

// The >_ log's words (canvas N4): the module's name, what was done, in Japanese.
describe('the >_ log in the reader’s words', () => {
    it('says a tool call as 「を呼んだ（モジュール）」', () => {
        expect(logWords([line('ai', 'monitoring_faults (smg2)')], 'ja', nameOf)).toEqual(['monitoring_faults を呼んだ（SMG II）']);
    });

    it('says a send and its answer with the module the link opened', () => {
        const out = logWords(
            [
                line('info', 'PRACTICE mode — no vehicle attached. Values are synthetic. Module smg2 at 0x32.'),
                line('tx', 'FS_LESEN ‹4 バイト› (FS_LESEN (SGBD telegram))'),
                line('rx', '‹42 バイト›'),
                line('rx', "FS_LESEN (smg2's own job): answered, 2 entries"),
            ],
            'ja',
            nameOf,
        );
        expect(out).toEqual([
            '練習：車はつながっていない。値は模擬。SMG II（0x32）',
            'SMG II · 故障を読む（FS_LESEN） ‹4 バイト›',
            'SMG II · 42 バイト',
            'SMG II · 故障 2 件を解読（FS_LESEN）',
        ]);
    });

    it('leaves a line of another shape as the link wrote it, and English as written', () => {
        expect(logWords([line('warn', 'Speed preflight (DME block 19)')], 'ja', nameOf)).toEqual(['Speed preflight (DME block 19)']);
        expect(logWords([line('ai', 'monitoring_faults (smg2)')], 'en', nameOf)).toEqual(['monitoring_faults (smg2)']);
    });
});
