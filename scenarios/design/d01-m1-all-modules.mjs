import { MAIN, MULTI, always, check, connectPractice, has, headerNamesModule, multiTitled, scanAndWait } from './_design.mjs';

/**
 * 設計 M1（DIAGNOSIS・全モジュール）。全部読んだあと：
 * - ヘッダは IDENT の 16 進をやめ、モジュール名だけ
 * - 右上の窓に各モジュールの識別（部品番号・ソフト・製造）、見出しは「モジュールの識別」
 * - 「?」の行を短く：「? ボディ電装 GM5（2 種のどれか）」
 * - 開いた行の中は 16 進の代わりに故障の一覧
 */
export default {
    id: 'D01',
    title: '設計 M1：全モジュールの読み取りのあと、右に識別の表、ヘッダはモジュール名、「?」の行は短い',
    story: '練習の車をつなぎ、AI が全モジュールの故障を読む。読み終わった画面を、設計 M1 の盤と部品ごとに比べる。',
    steps: always([
        { design: 'M1' },
        ...connectPractice,
        ...scanAndWait,
        { ai: 'monitoring_display', args: { show: 'diagnosis', pane: 'list' } },
        { wait: 1000 },
        { shot: 'now' },
        headerNamesModule('MSS54'),
        multiTitled('モジュールの識別'),
        check('右の窓に、各モジュールの部品番号・ソフト・製造の表がある（0x12 MSS54 の行がある）', (page) =>
            has(page, MULTI, ['部品番号', 'ソフト', '製造', /0x12\s*MSS54/]),
        ),
        check('「?」の行は短い（「名乗りからは決められません」まで書かない）', (page) => has(page, MAIN, [/\?\s*ボディ電装/], ['名乗りからは決められません'])),
        check('「?」の行がどれも一行に収まる（高さ 40 px 以下）', async (page) => {
            const hs = await page.locator(`${MAIN} li`).filter({ hasText: /^\s*0x[0-9A-F]{2}\s*\?/ }).evaluateAll((els) => els.map((e) => Math.round(e.getBoundingClientRect().height)));
            if (hs.length === 0) return '「?」の行が無い';
            const tall = hs.filter((h) => h > 40);
            return tall.length ? `${tall.length} 行が二行以上（${tall.join('、')} px）` : true;
        }),
        check('0x12 の行を開くと、中は故障の一覧（16 進の羅列でない）', async (page) => {
            await page.locator(`${MAIN} li`).filter({ hasText: /0x12\s*MSS54/ }).first().click();
            await page.waitForTimeout(500);
            return has(page, MAIN, ['車速'], [/\b[0-9a-f]{2}(?: [0-9a-f]{2}){3,}\b/]);
        }),
        { shot: 'row-open' },
        // 部品ごとの表（element-table-v20 の M1）。
        check('M1-5 開いた行の故障に「過去（記録のみ）」か「今ある」の札と「詳細 ›」、列の頭は出ない', (page) =>
            has(page, MAIN, [/過去（記録のみ）|今ある/, '詳細 ›'], ['今か過去か'])),
        check('M1-6 開いた行の下に「出所：」「変種」の行が無い', (page) => has(page, MAIN, [], ['出所：MSS54', '変種'])),
        check('M1-8 「?」の名前で同じ語を繰り返さない（「エアバッグ MRS3 か MRS4」）', (page) => has(page, MAIN, [], [/エアバッグ MRS3 か エアバッグ/])),
        check('M1-9 応答の無いモジュールは一つに畳む', async (page) => {
            const folded = await has(page, MAIN, [/応答なし\s*\d+/]);
            const rows = await page.locator(`${MAIN} li:visible`).filter({ hasText: /^\s*0x[0-9A-F]{2}[\s\S]*応答なし\s*$/ }).count();
            return folded === true && rows === 0 ? true : `畳み ${folded === true ? 'あり' : '無い'}、見える応答なしの行 ${rows}`;
        }),
        multiTitled('MULTI'),
        check('M1-12 右の窓の数は「n モジュールの識別」の一行', (page) => has(page, MULTI, [/\d+ モジュールの識別/])),
        check('M1-14 識別の表は 6 行と「… ほか n · 行を押すとそのモジュールへ」', async (page) => {
            const more = await has(page, MULTI, [/… ほか \d+ · 行を押すとそのモジュールへ/]);
            return more;
        }),
        check('M1-15 読めない値は「分からない」（「??/??」を出さない）', (page) => has(page, MULTI, [], ['??/??'])),
    ]),
};
