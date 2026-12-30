/**
 * The check that stops the assistant's texts from only ever growing (scripts/ai-text.mjs), seen to fail.
 *
 * scripts/ai-text.mjs is the same file as matrix-tsunagi-dev's.
 */
import { expect, it } from 'vitest';
import { growth, measure, textOf } from '../../scripts/ai-text.mjs';

const GROUPS = { 手順書: ['guide/'], Skill: ['skills/'] };
const tree = (guide: string, skill = '決まり'): Record<string, string> => ({ 'guide/a.md': guide, 'skills/x/SKILL.md': skill });
const judge = (before: Record<string, string>, after: Record<string, string>, added: object[] = []) => growth(measure(GROUPS, before), measure(GROUPS, after), added);

it('the same size, a move inside a group and a cut pass', () => {
    expect(judge(tree('あいうえお'), tree('あいうえお'))).toEqual([]);
    expect(judge(tree('あいうえお'), { 'guide/a.md': 'あい', 'guide/b.md': 'うえお', 'skills/x/SKILL.md': '決まり' })).toEqual([]);
    expect(judge(tree('あいうえお'), tree('あい'))).toEqual([]);
});

it('one more character fails, and a cut in another group does not pay for it', () => {
    expect(judge(tree('あいうえお'), tree('あいうえおか'))[0]).toMatch(/手順書：5 → 6 字/);
    expect(judge(tree('あいうえお', '決まり'), tree('あいうえおか', ''))[0]).toMatch(/手順書/);
});

it('the operator\'s words open as much room as they say, and an entry without them opens none', () => {
    const ok = { group: '手順書', by: 1, date: '2026-12-30', words: 'これは足して' };
    expect(judge(tree('あいうえお'), tree('あいうえおか'), [ok])).toEqual([]);
    expect(judge(tree('あいうえお'), tree('あいうえおかき'), [ok]).length).toBe(1);
    expect(judge(tree('あいうえお'), tree('あいうえおか'), [{ ...ok, words: '' }]).length).toBe(2);
});

it('a new date fails even in a shorter text; texts that disappear fail', () => {
    expect(judge(tree('長い文がここにあり、もっと続く'), tree('2026-12-30 決定'))[0]).toMatch(/日付が 0 → 1/);
    expect(judge(tree('あ'), { 'skills/x/SKILL.md': '決まり' })[0]).toMatch(/見つからない/);
});

it('a comment in a source file is not sent, so it is not counted', () => {
    expect(textOf('guide.ts', '/**\n * 運営者、2026-12-23\n */\n// 理由\nconst a = "文";')).toBe('const a = "文";');
});
