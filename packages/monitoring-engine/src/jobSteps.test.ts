import { describe, expect, it } from 'vitest';
import { jobSteps } from './otherAddress.ts';

describe('jobSteps', () => {
    it("says the DSC's steering zeroing as its own SGBD sends it (canvas G)", () => {
        // job-frames.oracle.json, dsc_mk60:LENKWINKEL_DSC_ABGLEICHEN
        const steps = jobSteps('dsc_mk60', ['b8 29 f1 02 1a 80 f8', '57 04 00 53', '57 04 05 56', 'b8 29 f1 02 10 87 f5', 'b8 29 f1 03 31 21 00 73']);
        expect(steps.map((s) => [s.kind, s.address, s.other?.address ?? null])).toEqual([
            ['ident', 0xb8, null],
            ['ident', 0x57, 0x57],
            ['clear', 0x57, 0x57],
            ['session', 0xb8, null],
            ['routine', 0xb8, null],
        ]);
    });
});
