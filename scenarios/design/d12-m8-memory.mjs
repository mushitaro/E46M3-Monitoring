import { MAIN, MULTI, always, check, connectPractice, has, multiTitled } from './_design.mjs';

/** 設計 M8（MEMORY）。部品ごとの表（element-table-v20 の M8）を一つずつ確かめる。 */
export default {
    id: 'D12',
    title: '設計 M8：MEMORY は、この接続の状態の語、保存するものの数え方、右に「保存」、HUB は SAVE と SYNC',
    story: '練習の車で故障を読み、短く記録して止め、MEMORY を設計 M8 の盤と部品ごとに比べる。',
    car: { speedKmh: 0 },
    steps: always([
        { design: 'M8' },
        ...connectPractice,
        { ai: 'monitoring_faults', args: { refresh: true } },
        { ai: 'monitoring_start_log', args: {} },
        { wait: 3000 },
        { ai: 'monitoring_stop_log', args: { confirmed: true } },
        { ai: 'monitoring_display', args: { show: 'memory', pane: 'list' } },
        { wait: 1000 },
        { shot: 'list' },
        check('M8-1 「この接続」の右は状態の語だけ（SAVE の押しは行の中）', async (page) => {
            const state = page.locator(`${MAIN} [data-memory-state]`).first();
            if ((await state.count()) === 0) return '状態の語が無い';
            return (await state.locator('button').count()) === 0 ? true : '状態の所にボタンがある';
        }),
        check('M8-2 「保存するもの：故障の読み取り n · 記録 n」', (page) => has(page, `${MAIN} [data-memory-keeps]`, [/保存するもの：故障の読み取り \d+ · 記録 \d+/])),
        multiTitled('保存'),
        check('M8-11 右の窓の見出しは「保存」と MULTI', (page) => has(page, MULTI, ['保存', 'MULTI'])),
        check('M8-12 HUB の丸は SAVE', (page) => has(page, '[data-region="hub"]', ['SAVE'], ['LINKED'])),
        check('M8-13 HUB の下に SYNC の語', async (page) => {
            const t = await page.locator('aside').first().innerText();
            return /SYNC|同期|送信|SYNCED|NOTHING|UNREACHABLE|未送信|送る/.test(t) ? true : `HUB：${t.replace(/\n/g, ' / ').slice(0, 160)}`;
        }),
    ]),
};
