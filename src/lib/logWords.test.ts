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

    it('says an actuation, the address asked first and the measures before it (SC06)', () => {
        const out = logWords(
            [
                line('info', 'PRACTICE mode — no vehicle attached. Values are synthetic. Module smg2 at 0x32.'),
                line('tx', 'IDENT ‹4 バイト› (which module is at 0x12, chosen by D_0012)'),
                line('rx', '0x12 is MSS54DS0 → mss54'),
                line('tx', 'Speed preflight (DME block 19)'),
                line('rx', 'speed 0 km/h, CAN 0 km/h → parked'),
                line('tx', 'Battery and engine preflight (DME block 3)'),
                line('rx', 'battery 13.8 V, engine 835 rpm'),
                line('tx', 'STEUERN_STELLGLIED(HYDROPUMPE): ‹7 バイト›'),
                line('rx', '0 bytes'),
            ],
            'ja',
            nameOf,
        );
        expect(out.slice(1)).toEqual([
            '0x12 の名乗りを読む ‹4 バイト›',
            '0x12 は MSS54DS0（MSS54）',
            '車速を測る（DME）',
            '車速 0 km/h · 停車',
            '電圧とエンジンを測る（DME）',
            '電圧 13.8 V · エンジン 835 rpm',
            'SMG II · STEUERN_STELLGLIED（HYDROPUMPE） ‹7 バイト›',
            'SMG II · 0 バイト',
        ]);
    });

    it('leaves a line of another shape as the link wrote it, and English as written', () => {
        expect(logWords([line('warn', 'Telegram table reloaded')], 'ja', nameOf)).toEqual(['Telegram table reloaded']);
        expect(logWords([line('ai', 'monitoring_faults (smg2)')], 'en', nameOf)).toEqual(['monitoring_faults (smg2)']);
    });
});
