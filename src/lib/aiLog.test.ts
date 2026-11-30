import { beforeEach, describe, expect, it } from 'vitest';
import { aiLines, loggedHandlers, noteAiLine, resetAiLog } from './aiLog';

describe('the assistant’s lines in >_ (canvas N4)', () => {
    beforeEach(() => resetAiLog());

    it('leaves one line per call: the tool, what it named, and a refusal’s stop and sentence — never the answer', async () => {
        type Handler = (args: Record<string, unknown>) => Promise<unknown>;
        const h = loggedHandlers<Record<'monitoring_faults' | 'monitoring_actuate' | 'monitoring_module', Handler>>({
            monitoring_faults: async () => ({ faults: [{ code: '0xB2', vin: 'WBS0000000000000' }] }),
            monitoring_actuate: async () => ({ started: false, reason: 'The car is moving.', stop: 'S1' }),
            monitoring_module: async () => {
                throw new Error('There is no module xyz.');
            },
        });
        await h.monitoring_faults({ module: 'smg2' });
        await h.monitoring_actuate({ module: 'dsc_mk60', job: 'RPA_RESET', confirmed: true });
        await expect(h.monitoring_module({ module: 'xyz' })).rejects.toThrow('There is no module xyz.');
        const text = aiLines().map((l) => l.text);
        expect(text).toEqual([
            'monitoring_faults (smg2)',
            'monitoring_actuate (dsc_mk60, RPA_RESET) — not started [S1]: The car is moving.',
            // The gate's refusal also stands on a line of its own, by its stop (canvas N4: 「断り S1 …」).
            'S1 The car is moving. · not sent',
            'monitoring_module (xyz) — refused: There is no module xyz.',
        ]);
        expect(text.join('\n')).not.toContain('WBS');
        expect(aiLines().map((l) => l.kind)).toEqual(['ai', 'ai', 'refused', 'ai']);
    });

    it('counts the same call again straight after, rather than writing it twice', () => {
        noteAiLine('monitoring_status');
        noteAiLine('monitoring_status');
        noteAiLine('monitoring_status');
        noteAiLine('monitoring_faults');
        noteAiLine('monitoring_status');
        expect(aiLines().map((l) => l.text)).toEqual(['monitoring_status ×3', 'monitoring_faults', 'monitoring_status']);
    });

    it('keeps no argument that is not a short name', async () => {
        const h = loggedHandlers<Record<'monitoring_note', (args: Record<string, unknown>) => Promise<unknown>>>({ monitoring_note: async () => ({ ok: true }) });
        await h.monitoring_note({ text: 'the owner said something long and personal', module: 'a b c' });
        expect(aiLines()[0].text).toBe('monitoring_note');
    });
});
