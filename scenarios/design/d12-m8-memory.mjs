import { HUB, MAIN, MULTI, always, check, connectPractice, has, multiTitled } from './_design.mjs';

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
        check('M8-13 HUB の下の字は SYNC', (page) => has(page, 'aside', ['SYNC'], ['UNREACHABLE', 'SYNCED'])),
        check('M8-3 「まだ残していない」に止めた記録の行「… からの記録（チャンネル）」と SAVE（データ：盤の n・tmot は例。練習の車は gang も記録する）', (page) =>
            has(page, `${MAIN} [data-unkept-now]`, [/からの記録（[^）]+）/, 'SAVE'])),
        check('M8-1b 「この接続」の行に SAVE の押しが無い', async (page) => {
            const head = page.locator(`${MAIN} [data-memory-keeps]`).first();
            const row = head.locator('xpath=..');
            return (await row.locator('button').count()) === 0 ? true : '「この接続」の行にボタンがある';
        }),
        check('M8-9 アシスタントの一行（ON／OFF）', (page) => has(page, MAIN, ['アシスタント', /\b(ON|OFF)\b/])),
        check('M8-10 走行中も許すもの（台帳）の一行と数', (page) => has(page, MAIN, [/走行中も許すもの（台帳） \d+/])),
        { ai: 'monitoring_save', args: { confirmed: true } },
        { wait: 1500 },
        { shot: 'saved' },
        check('M8-15 保存の結果は HUB の通知の一行（意匠：押した結果は予約した一行。MAIN に置かない）', async (page) => {
            const hub = await has(page, HUB, ['この端末に保存しました']);
            if (hub !== true) return hub;
            return has(page, MAIN, [], ['この端末に保存しました']);
        }),
        check('M8-4 「保存した故障」に一行「日時 · モジュール · コード 名前」と「詳細」', (page) =>
            has(page, `${MAIN} [data-saved-fault]`, [/\d{1,2}:\d{2}.* · MSS54 · /, '詳細'])),
        check('M8-6 「この端末」に保存したセッションの行', (page) => has(page, MAIN, ['この端末', /保存|送信/])),
        check('M8-7 「落ちた記録」の頭がある', (page) => has(page, MAIN, ['落ちた記録'])),
        check('M8-14 並びはこの接続 → まだ残していない → 保存した故障 → この端末 → 落ちた記録 → アシスタント → 台帳', async (page) => {
            // Each head is a line of its own.
            const lines = (await page.locator(MAIN).innerText()).split('\n').map((x) => x.trim());
            const order = ['この接続', 'まだ残していない', '保存した故障', 'この端末', '落ちた記録', 'アシスタント', '走行中も許すもの（台帳）'];
            const at = order.map((w) => lines.indexOf(w));
            return at.every((x, i) => x >= 0 && (i === 0 || x > at[i - 1])) ? true : `位置 ${at.join('、')}`;
        }),
        { ui: 'click', selector: '#narrow-list [data-saved-fault] >> nth=0', settle: 800 },
        check('M8-4b 保存した故障の「詳細」で右の窓に M3 と同じ詳細', (page) => has(page, MULTI, ['六つの問い'])),
    ]),
};
