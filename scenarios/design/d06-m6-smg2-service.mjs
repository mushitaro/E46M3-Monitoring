import { HUB, MAIN, MULTI, always, check, connectPractice, has, multiTitled } from './_design.mjs';

/**
 * 設計 M6（SERVICE）。SMG II：
 * - 選んだ手順の下に条件と門の答え（停車・電圧・エンジン、ニュートラルは SGBD の説明からの表示だけ）
 * - 右に段の進み具合、見出しは「手順の進み」
 * - 「稼働」など意味の分からない札をやめる
 * - SERVICE は段を踏む手順と、メモリを読むジョブ（畳む）。部品を動かすものは ACTUATOR へ
 */
export default {
    id: 'D06',
    title: '設計 M6：SMG II の SERVICE は、選んだ手順の下に条件、右に段の進み',
    story: '練習の車で SMG II の SERVICE を開き、クラッチ食いつき点の学習を選んで、設計 M6 の盤と部品ごとに比べる。',
    steps: always([
        { design: 'M6' },
        ...connectPractice,
        { ai: 'monitoring_module', args: { module: 'smg2' } },
        { wait: 2500 },
        { ai: 'monitoring_display', args: { show: 'service', pane: 'list' } },
        { wait: 1000 },
        { shot: 'list' },
        check('手順の行に「稼働」「停止」の札が無い', (page) => has(page, MAIN, ['クラッチ食いつき点の学習'], ['稼働', /\b停止\b/])),
        // 設計 M6 の行は「▸ メモリを読む（SPEICHER_LESEN ほか）」。畳みの見出しにその名があり、畳みは閉じている。
        check('M6-11 メモリを読むジョブは「▸ メモリを読む（SPEICHER_LESEN ほか）」に畳んである', async (page) => {
            const fold = page.locator(`${MAIN} details[data-rows-fold="memory"]:visible`).first();
            if ((await fold.count()) === 0) return '畳みが無い';
            const summary = await fold.locator('summary').innerText();
            const open = await fold.evaluate((d) => d.open);
            return /メモリを読む（SPEICHER_LESEN/.test(summary) && !open ? true : `見出し「${summary}」、${open ? '開いている' : '閉じている'}`;
        }),
        check('部品を動かすものは ACTUATOR へ、と言う', (page) => has(page, MAIN, ['ACTUATOR'])),
        check('M6-5 手順を選ぶと、その下に条件 4 行（停車・電圧・エンジン、ニュートラルは表示だけ）', async (page) => {
            await page.locator(MAIN).getByText('クラッチ食いつき点の学習', { exact: true }).first().click();
            await page.waitForTimeout(700);
            return has(page, MAIN, ['停車', /12\s*V/, 'エンジン', 'ニュートラル']);
        }),
        multiTitled('手順の進み'),
        // 部品ごとの表（element-table-v20 の M6）。
        check('M6-1 絞り込みの欄がある', (page) => has(page, MAIN, ['⌕ 絞り込み'])),
        check('M6-2 頭は「ガイド手順（試験プログラム） · 14」', (page) => has(page, MAIN, [/ガイド手順（試験プログラム） 14/])),
        check('M6-3 手順の行は 重さ · 番号 · 名前 · 時間（高 0x01 クラッチ／油圧系のエア抜き 2 min）', (page) =>
            has(page, MAIN, [/高 0x01 クラッチ／油圧系のエア抜き 2 min/])),
        check('M6-4 選んだ行の下に SGBD の説明（クラッチのつながり始め（食いつき点）を学習します。）', (page) =>
            has(page, MAIN, ['クラッチのつながり始め（食いつき点）を学習します。'])),
        check('M6-6 次の手の文（エンジンの状態どおり：「START で始められます。」か「エンジンをかけると始められます。」）', (page) =>
            has(page, MAIN, [/START で始められます。|エンジンをかけると始められます。/])),
        check('M6-8 残りの手順は「ほか n 件」', (page) => has(page, MAIN, [/ほか \d+ 件/])),
        check('M6-9 ジョブの頭「ジョブ n 件」', (page) => has(page, MAIN, [/ジョブ \d+ 件/])),
        check('M6-10 ほかのジョブの畳み（決めて：盤には無い。どのジョブにも行がある決まりで置いた）', (page) => has(page, MAIN, [/ほかのジョブ（SG_RESET ほか） \d+/])),
        check('M6-14 HUB の丸は START', (page) => has(page, HUB, [/START STOP/])),
        check('M6-7 「測り直す」のボタンが無い（押すときに測る）', (page) => has(page, MAIN, [], ['測り直す'])),
        check('M6-12 「部品を動かすものは ACTUATOR ›」', (page) => has(page, MAIN, ['部品を動かすものは ACTUATOR ›'])),
        check('M6-13 右の窓の見出しに MULTI', (page) => has(page, MULTI, ['手順の進み', 'MULTI'])),
        check('M6-15 HUB の下の字は STOP（ABORT ではない）', (page) => has(page, 'aside', ['STOP'], ['ABORT'])),
        check('右の窓に段の並び（条件を測る → … → 結果を読む）', (page) => has(page, MULTI, ['クラッチ食いつき点の学習', '条件を測る', '結果'])),
        { shot: 'selected' },
    ]),
};
