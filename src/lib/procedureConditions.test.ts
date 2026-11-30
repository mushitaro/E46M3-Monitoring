import { describe, expect, it } from 'vitest';
import { conditionsOf, currentStep, stepsOf, workVerb } from './procedureConditions';

const bite = {
    engine: 'run',
    needsPrepare: false,
    cat: 'clutch',
    name: { ja: 'クラッチ食いつき点の学習', en: 'Clutch bite point' },
    durMax: '10 sek',
    prereq: [{ ja: 'エンジン始動・ニュートラル・IG ON', en: 'Engine running, neutral, ignition on' }],
};
const bleed = { ...bite, engine: 'off', needsPrepare: true, cat: 'bleed', name: { ja: 'クラッチ／油圧系のエア抜き', en: 'Bleed' }, durMax: '2 min' };
const state = (speedKmh: number | null, voltageV: number | null, rpm: number | null) => ({ speedKmh, speedCanKmh: null, voltageV, rpm, at: 0 });

describe('procedureConditions (canvas M6)', () => {
    it('says the engine is what is left when the car stands, the battery is fine and the engine is stopped', () => {
        const c = conditionsOf(bite, { motion: 'parked', vehicle: state(0, 12.6, 0) });
        expect(c.list.map((x) => [x.key, x.state])).toEqual([
            ['stationary', 'met'],
            ['voltage', 'met'],
            ['engine', 'unmet'],
            ['neutral', 'shown'],
        ]);
        expect(c.next).toBe('engineOn');
        const steps = stepsOf(bite);
        expect(steps.map((s) => s.key)).toEqual(['measure', 'engine', 'work', 'read']);
        expect(currentStep(steps, c.list)).toBe(1);
    });

    it('waits for a measurement, and never takes a missing one as met', () => {
        const c = conditionsOf(bite, { motion: 'unknown', vehicle: null });
        expect(c.list.slice(0, 3).every((x) => x.state === 'unmeasured')).toBe(true);
        expect(c.next).toBe('measure');
        expect(currentStep(stepsOf(bite), c.list)).toBe(0);
    });

    it('puts stopping first, then the battery', () => {
        expect(conditionsOf(bite, { motion: 'moving', vehicle: state(30, 11, 900) }).next).toBe('stop');
        expect(conditionsOf(bite, { motion: 'parked', vehicle: state(0, 11.4, 900) }).next).toBe('charge');
        expect(conditionsOf(bleed, { motion: 'parked', vehicle: state(0, 12.4, 850) }).next).toBe('engineOff');
    });

    it('is ready when everything measured is met, and the next step is the stop the SGBD asks for first', () => {
        const c = conditionsOf(bleed, { motion: 'parked', vehicle: state(0, 12.4, 0) });
        expect(c.next).toBe('start');
        const steps = stepsOf(bleed);
        expect(steps.map((s) => s.key)).toEqual(['measure', 'prepare', 'work', 'read']);
        expect(currentStep(steps, c.list)).toBe(1);
    });

    it('names the main step by what the module does', () => {
        expect(workVerb(bite)).toBe('learn');
        expect(workVerb(bleed)).toBe('bleed');
        expect(workVerb({ cat: 'clutch', name: { ja: 'アキュムレータ予圧の測定', en: '' } })).toBe('measure');
        expect(workVerb({ cat: 'total', name: { ja: '変速機の完全適応', en: '' } })).toBe('adapt');
    });
});
