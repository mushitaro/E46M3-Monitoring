import { describe, expect, it } from 'vitest';
import { label, nameStatus } from './ecuCatalog.ts';

describe('a name and where it came from (J4)', () => {
    it('calls an item with no name by its SGBD name, never by nothing', () => {
        expect(label({ id: 'FASTA_EINSPURMODELL', ja: '', en: '' }, 'ja')).toBe('FASTA_EINSPURMODELL');
        expect(label({ name: 'STAT_ADAPT_X', ja: '', en: '' }, 'en')).toBe('STAT_ADAPT_X');
        expect(label({ id: 'X', ja: '等価二輪モデルの学習値', en: 'Single-track model adaptation values' }, 'en')).toBe('Single-track model adaptation values');
    });

    it('reads a catalogue made before J4 as the dictionary’s, never as confirmed', () => {
        expect(nameStatus({})).toBe('machine');
        expect(nameStatus({ names: { status: 'draft', from: ['name'], at: '2026-11-29' } })).toBe('draft');
        expect(nameStatus({ names: { status: 'none' } })).toBe('none');
    });
});
