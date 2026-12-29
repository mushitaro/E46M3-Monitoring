import { describe, expect, it } from 'vitest';
import type { StopHow, Stopped } from './arming';
import { en } from './i18n/en';
import { ja } from './i18n/ja';
import { stopHowWord, stopSentence } from './stopWords';

const HOWS: StopHow[] = ['stop', 'timeout', 'switch', 'lineBack', 'leave'];
const stopped = (how: StopHow, confirmed: boolean, ecuTimeoutS?: number): Stopped => ({
    entry: { jobId: 'J', stopJobId: 'J', stopHex: '32 05 00 37', at: 0, timeoutS: 10, ...(ecuTimeoutS ? { ecuTimeoutS } : {}) },
    how,
    at: 5000,
    confirmed,
});
const JA_CLAIM = /止めてから|止めました|止まりました|止めた|止まった(?!か)|接続が戻りました/;

describe('a stop nobody answered is never said as a stop', () => {
    it.each(HOWS)('%s: with no answer both lines say it is not known, in both languages', (how) => {
        for (const s of [stopped(how, false), stopped(how, false, 10)]) {
            expect(stopSentence(s, '油圧ポンプ', ja)).toMatch(/確かめられていません/);
            expect(stopSentence(s, '油圧ポンプ', ja)).not.toMatch(JA_CLAIM);
            expect(stopHowWord(s, ja)).not.toMatch(JA_CLAIM);
            expect(stopSentence(s, 'Pump', en)).toMatch(/not confirmed stopped/);
            expect(stopHowWord(s, en)).toBe('not confirmed stopped');
        }
    });
    it.each(HOWS)('%s: answered, both lines say it stopped', (how) => {
        expect(stopSentence(stopped(how, true), '油圧ポンプ', ja)).toMatch(JA_CLAIM);
        expect(stopHowWord(stopped(how, true), ja)).toMatch(JA_CLAIM);
    });
    it("promises the ECU's own time-out only where its SGBD states one", () => {
        expect(stopSentence(stopped('stop', false, 10), 'X', ja)).toMatch(/ECU の時間切れは 10 秒/);
        expect(stopSentence(stopped('stop', false), 'X', ja)).not.toMatch(/時間切れ/);
        expect(ja.actuation_leftRunning('X', null)).not.toMatch(/時間切れ|止めました/);
        expect(ja.actuation_leftRunning('X', 10)).toMatch(/確かめられていません.*10 秒/);
    });
});
