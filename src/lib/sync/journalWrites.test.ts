import { describe, expect, it } from 'vitest';
import { journalWrites } from './journalWrites';

describe('whether the journal is on the device', () => {
    it('is, with nothing to write', async () => {
        await expect(journalWrites().written()).resolves.toBe(true);
    });

    it('waits for a write on its way', async () => {
        const w = journalWrites();
        let commit: (seq: number) => void = () => {};
        w.track(new Promise((r) => (commit = r)));
        const asked = w.written();
        commit(7);
        await expect(asked).resolves.toBe(true);
    });

    it('is not, once a write failed, whatever was written after it', async () => {
        const w = journalWrites();
        w.track(Promise.resolve(null));
        w.track(Promise.resolve(8));
        await expect(w.written()).resolves.toBe(false);
        const thrown = journalWrites();
        thrown.track(Promise.reject(new Error('no storage')));
        await expect(thrown.written()).resolves.toBe(false);
    });

    it('is not, while a write hangs', async () => {
        const w = journalWrites();
        w.track(new Promise(() => {}));
        await expect(w.written(5)).resolves.toBe(false);
    });
});
