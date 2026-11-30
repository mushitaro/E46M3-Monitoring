import { describe, expect, it } from 'vitest';
import type { AgreedFrame } from '@tsunagi/monitoring-engine';
import type { AgreedChoice } from './agreedChoices';
import { itemsOf, partWords, valueOf } from './actuatorItems';

const frame = (args: string[], hex: string): AgreedFrame => ({ moduleId: 'smg2', jobId: 'STEUERN_STELLGLIED', args, hex, basis: 'exact' }) as unknown as AgreedFrame;
const choice = (args: string[], hex: string, stop?: AgreedFrame): AgreedChoice => ({ start: frame(args, hex), stop, label: args.join(' · '), values: {} });
const job = { id: 'STEUERN_STELLGLIED', args: [{ name: 'STELLGL' }, { name: 'STEUERART1' }, { name: 'WERT' }] } as never;
const parts = new Map([
    ['HYDROPUMPE', { ja: '油圧ポンプ', en: 'hydraulic pump' }],
    ['MAGNETVENTIL_KUPPLUNG', { ja: '電磁弁 クラッチ', en: 'clutch valve' }],
    ['SHIFTLOCK', { ja: 'シフトロック', en: 'shift lock' }],
]);

describe('actuator items (design v20, M7)', () => {
    const off = (p: string) => frame([p, 'INAKTIV', '0'], `${p}-off`);
    const choices = [
        choice(['HYDROPUMPE', 'AKTIV', '0'], 'pump-on', off('HYDROPUMPE')),
        choice(['HYDROPUMPE', 'AKTIV', '1'], 'pump-on', off('HYDROPUMPE')),
        choice(['MAGNETVENTIL_KUPPLUNG', 'POSITIONSVORGABE', '0'], 'kv-0', off('MAGNETVENTIL_KUPPLUNG')),
        choice(['MAGNETVENTIL_KUPPLUNG', 'POSITIONSVORGABE', '100'], 'kv-100', off('MAGNETVENTIL_KUPPLUNG')),
        choice(['MAGNETVENTIL_KUPPLUNG', 'POSITIONSVORGABE', '256'], 'kv-0', off('MAGNETVENTIL_KUPPLUNG')),
        choice(['SHIFTLOCK', 'AKTIV', '0'], 'sl-on', off('SHIFTLOCK')),
        choice(['STOERANZEIGE', 'AKTIV', '0'], 'lamp-on', off('STOERANZEIGE')),
    ];
    const items = itemsOf('smg2', job, choices, parts)!;

    it('splits the job into a part and what is done to it, named in words, featured first', () => {
        expect(items.slice(0, 4).map((i) => i.name.ja)).toEqual(['油圧ポンプを入れる', '油圧ポンプを切る', 'クラッチの電磁弁を位置で動かす', 'シフトロックを入れる']);
        expect(items.slice(0, 4).every((i) => i.featured)).toBe(true);
        expect(items.filter((i) => !i.featured).map((i) => i.key)).toEqual(['SHIFTLOCK/INAKTIV', 'STOERANZEIGE/AKTIV', 'STOERANZEIGE/INAKTIV']);
    });

    it('offers a value only where it changes the frame; 切る sends the stop of 入れる once', () => {
        const on = items.find((i) => i.key === 'HYDROPUMPE/AKTIV')!;
        expect(on.choices).toHaveLength(1);
        expect(on.phase).toBe('start');
        const pos = items.find((i) => i.key === 'MAGNETVENTIL_KUPPLUNG/POSITIONSVORGABE')!;
        expect(pos.choices.map(valueOf)).toEqual(['0', '100']);
        const cut = items.find((i) => i.key === 'HYDROPUMPE/INAKTIV')!;
        expect(cut.phase).toBe('pulse');
        expect(cut.choices[0].start.hex).toBe('HYDROPUMPE-off');
        expect(cut.choices[0].stop).toBeUndefined();
    });

    it('leaves a job whose values are not a part and a mode as one row', () => {
        expect(itemsOf('smg2', job, [choice(['X', 'Y', '0'], 'x')], parts)).toBeNull();
        expect(itemsOf('smg2', { id: 'A', args: [{ name: 'X' }] } as never, choices, parts)).toBeNull();
    });

    it('says a valve as 「Xの電磁弁」', () => {
        expect(partWords('電磁弁 R（後退）')).toBe('R（後退）の電磁弁');
        expect(partWords('油圧ポンプ')).toBe('油圧ポンプ');
    });
});
