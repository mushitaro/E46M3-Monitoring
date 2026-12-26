import { describe, expect, it } from 'vitest';
import { DRAW_EVERY_MS, DRAW_LATE_MS, drawHow } from './drawPace';

describe('drawHow', () => {
    it('hands over the first samples, then one lot every half second, in slices', () => {
        expect(drawHow(10, { handedAt: -Infinity, drawn: true })).toBe('slices');
        expect(drawHow(DRAW_EVERY_MS - 1, { handedAt: 0, drawn: true })).toBe('wait');
        expect(drawHow(DRAW_EVERY_MS, { handedAt: 0, drawn: true })).toBe('slices');
    });

    it('leaves samples still being drawn alone, and draws them at once when late', () => {
        expect(drawHow(DRAW_EVERY_MS, { handedAt: 0, drawn: false })).toBe('wait');
        expect(drawHow(DRAW_LATE_MS - 1, { handedAt: 0, drawn: false })).toBe('wait');
        expect(drawHow(DRAW_LATE_MS, { handedAt: 0, drawn: false })).toBe('at-once');
    });
});
