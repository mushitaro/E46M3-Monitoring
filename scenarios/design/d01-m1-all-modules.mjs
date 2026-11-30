import { HEADER, HUB, MAIN, MULTI, always, check, connectPractice, has, headerNamesModule, multiTitled, scanAndWait } from './_design.mjs';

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
            has(page, MULTI, ['PART NO.', 'SOFTWARE', 'MADE', /0x12\s*MSS54/]),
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
        // 共通の部品（element-table-v20 の S）。
        check('S1 ヘッダの左は E46M3 /// MONITORING · WORKS · PRACTICE · AI · 版 · モジュールの名前', (page) =>
            has(page, HEADER, [/E46M3\s*\/\/\/\s*MONITORING WORKS PRACTICE AI V\d+\.\d+\.\d+ β MSS54/])),
        check('S2 ヘッダの右のアイコン 4 つ（意匠：アイコンだけ・20px・16px 間隔。盤の広い画面には無い）', async (page) => {
            const n = await page.locator(`${HEADER} a[aria-label]:visible, ${HEADER} button[aria-label]:visible`).count();
            return n >= 4 ? true : `アイコン ${n}`;
        }),
        check('S3 タブの帯は DIAGNOSIS … MEMORY', (page) => has(page, 'body', [/DIAGNOSIS DATALOG ADAPTATION SERVICE ACTUATOR MEMORY/])),
        check('S6 右の窓の見出しの右端に MULTI', (page) => has(page, MULTI, [/^\S.* MULTI/])),
        check('S7 HUB の MODULE の行に歯車のアイコンが無い', async (page) => {
            const row = page.locator(HUB).getByText('MODULE', { exact: true }).first();
            if ((await row.count()) === 0) return 'MODULE の字が無い';
            const icons = await row.locator('xpath=..').locator('svg').count();
            return icons === 0 ? true : `アイコン ${icons}`;
        }),
        check('S9 丸ボタンは字だけ（READ にアイコンが無い）', async (page) => {
            const ring = page.locator(`${HUB} button`).filter({ hasText: /^read$/i }).first();
            if ((await ring.count()) === 0) return 'READ の丸が無い';
            return (await ring.locator('svg').count()) === 0 ? true : 'アイコンがある';
        }),
        check('S10 丸ボタンの下の字はタブの次の操作（DIAGNOSIS は CLEAR FAULTS）', (page) => has(page, HUB, ['CLEAR FAULTS'])),
        check('S11 MODE の行は MODE MANUAL PROBE', (page) => has(page, HUB, [/MODE MANUAL PROBE/])),
        check('M1-1 絞り込みの欄が MAIN の頭にある（決めて：J2 に合わせて残す）', (page) => has(page, MAIN, ['⌕ 絞り込み'])),
        check('M1-2 頭は「全モジュール · LINK 0x12 MSS54 · 数」', (page) => has(page, MAIN, [/全モジュール LINK 0x12 MSS54 \d+/])),
        check('M1-3 数の行は「n モジュール、故障 m 件 · HH:MM に読取」', (page) => has(page, MAIN, [/\d+ モジュール、故障 \d+ 件 · \d{2}:\d{2} に読取/])),
        check('M1-4 モジュールの行はアドレス · 名前 · 故障の数（0x12 MSS54 … 故障 2）', (page) => has(page, MAIN, [/0x12 MSS54[^]*?故障 \d+/])),
        check('M1-7 「? ボディ電装 GM5（2 種のどれか）」', (page) => has(page, MAIN, ['? ボディ電装 GM5（2 種のどれか）'])),
        check('M1-10 「0xC8 電話 · 故障読取なし（SGBD に無い）」', (page) => has(page, MAIN, [/0xC8 電話 故障読取なし（SGBD に無い）/])),
        check('M1-11 右の窓の見出しは「モジュールの識別」と右端に「MULTI」', (page) => has(page, MULTI, [/^モジュールの識別 MULTI/])),
        check('M1-13 識別の表の列は MODULE · PART NO. · SOFTWARE · MADE (WK/YR)（意匠：列の頭は訳さない大文字の語。盤は日本語）', (page) => has(page, MULTI, [/MODULE PART NO\. SOFTWARE MADE \(WK\/YR\)/])),
        check('M1-16 HUB は READ と下に CLEAR FAULTS', (page) => has(page, HUB, [/READ CLEAR FAULTS/])),
        check('M1-12 右の窓の数は「n モジュールの識別」の一行', (page) => has(page, MULTI, [/\d+ モジュールの識別/])),
        check('M1-14 識別の表は 6 行と「… ほか n · 行を押すとそのモジュールへ」', async (page) => {
            const more = await has(page, MULTI, [/… ほか \d+ · 行を押すとそのモジュールへ/]);
            return more;
        }),
        check('M1-15 読めない値は「分からない」（「??/??」を出さない）', (page) => has(page, MULTI, [], ['??/??'])),
    ]),
};
