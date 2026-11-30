import { MAIN, MULTI, always, check, connectPractice, has, multiTitled } from './_design.mjs';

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
        check('メモリを読むジョブは畳んである', async (page) => {
            const fold = page.locator(`${MAIN} details[data-rows-fold="memory"]:visible`).first();
            if ((await fold.count()) === 0) return '畳みが無い';
            const summary = await fold.locator('summary').innerText();
            const open = await fold.evaluate((d) => d.open);
            return /メモリを読む（SPEICHER_LESEN/.test(summary) && !open ? true : `見出し「${summary}」、${open ? '開いている' : '閉じている'}`;
        }),
        check('部品を動かすものは ACTUATOR へ、と言う', (page) => has(page, MAIN, ['ACTUATOR'])),
        check('手順を選ぶと、その下に条件（停車・電圧・エンジン、ニュートラルは表示だけ）', async (page) => {
            await page.locator(MAIN).getByText('クラッチ食いつき点の学習', { exact: true }).first().click();
            await page.waitForTimeout(700);
            return has(page, MAIN, ['停車', /12\s*V/, 'エンジン', 'ニュートラル']);
        }),
        multiTitled('手順の進み'),
        // 部品ごとの表（element-table-v20 の M6）。
        check('M6-7 「測り直す」のボタンが無い（押すときに測る）', (page) => has(page, MAIN, [], ['測り直す'])),
        check('M6-12 「部品を動かすものは ACTUATOR ›」', (page) => has(page, MAIN, ['部品を動かすものは ACTUATOR ›'])),
        check('M6-13 右の窓の見出しに MULTI', (page) => has(page, MULTI, ['手順の進み', 'MULTI'])),
        check('M6-15 HUB の下の字は STOP（ABORT ではない）', (page) => has(page, 'aside', ['STOP'], ['ABORT'])),
        check('右の窓に段の並び（条件を測る → … → 結果を読む）', (page) => has(page, MULTI, ['クラッチ食いつき点の学習', '条件を測る', '結果'])),
        { shot: 'selected' },
    ]),
};
