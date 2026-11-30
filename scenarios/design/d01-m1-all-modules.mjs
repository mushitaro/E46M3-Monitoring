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
    ]),
};
