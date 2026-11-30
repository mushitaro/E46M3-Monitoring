import { MAIN, MULTI, always, check, connectPractice, has } from './_design.mjs';

/** 設計 J1（DSC MK60 の DATALOG）。部品ごとの表（element-table-v20 の J1）を一つずつ確かめる。 */
export default {
    id: 'D14',
    title: '設計 J1：DSC MK60 の DATALOG は「DSC MK60 · 値を見る」の行が頭、MSS54 の記録の部品と断りが無い、HUB は READ',
    story: '練習の車で DSC MK60 の DATALOG を開き、設計 J1 の盤と部品ごとに比べる。',
    car: { speedKmh: 0 },
    steps: always([
        { design: 'J1' },
        ...connectPractice,
        { ai: 'monitoring_module', args: { module: 'dsc_mk60' } },
        { wait: 2500 },
        { ui: 'tab', name: 'DATALOG' },
        { wait: 1000 },
        { shot: 'list' },
        check('J1-2 頭は「DSC MK60 · 値を見る」、MSS54 の記録の部品が先に出ない', async (page) => {
            const t = (await page.locator(MAIN).innerText()).replace(/\s+/g, ' ');
            const i = t.indexOf('DSC MK60 · 値を見る');
            if (i < 0) return '頭が無い';
            return !/記録するチャンネルを選ぶ|実効レート|サンプル \d+ ·/.test(t.slice(0, i)) ? true : 'MSS54 の記録の部品が先にある';
        }),
        check('J1-3 値を見るの行が頭に並ぶ（READ つき）', async (page) => {
            const n = await page.locator(`${MAIN} li[data-row]`).count();
            return n >= 5 ? true : `行 ${n}`;
        }),
        check('J1-1 絞り込みがある', (page) => has(page, MAIN, ['⌕ 絞り込み'])),
        check('J1-4 行は 8 つと「… ほか n（…）」', async (page) => {
            const open = await page.locator(`${MAIN} section li[data-row]:visible`).count();
            const more = await has(page, MAIN, [/… ほか \d+（/]);
            return open === 8 && more === true ? true : `開いた行 ${open}、${more}`;
        }),
        check('J1-4b 行の順は車輪の速さ・センサ・センサの 0 点のずれ・スイッチが先', async (page) => {
            const rows = await page.locator(`${MAIN} li[data-row]:visible`).evaluateAll((lis) => lis.map((li) => li.getAttribute('data-row')));
            const want = ['STATUS_RADGESCHWINDIGKEIT', 'STATUS_SENSOREN', 'STATUS_SENSOREN_OFFSET', 'STATUS_SCHALTER'];
            return want.every((w, i) => rows[i] === w) ? true : `先頭：${rows.slice(0, 4).join('、')}`;
        }),
        check('J1-5 行ごとに「記録」の印', async (page) => {
            const n = await page.locator(`${MAIN} [data-record-mark]:visible`).count();
            return n >= 8 ? true : `記録の印 ${n}`;
        }),
        check('J1-9 HUB の下に「記録に入れる」（意匠：ボタンの語は大文字の技術語で ADD TO LOG）', (page) => has(page, 'aside', [/ADD TO LOG|REMOVE FROM LOG/i])),
        { ui: 'click', selector: '#narrow-list li[data-row="STATUS_RADGESCHWINDIGKEIT"] button:has-text("READ")', settle: 2000 },
        { shot: 'read' },
        check('J1-7 右の窓は「車輪の速さ」と MULTI、前後 4 輪の値、「に読取・停車中／走行中」', (page) =>
            has(page, MULTI, [/車輪の速さ/, 'MULTI', '左前', '右前', '左後', '右後', /に読取・(停車中|走行中)/])),
        check('J1-8 HUB の丸は READ（RECORD ではない）', (page) => has(page, '[data-region="hub"]', ['READ'], ['RECORD'])),
        check('J1-10 通知の行に MSS54 の断りが無い', (page) => has(page, 'aside', [], ['ライブ値のブロック配置', 'MSS54 だけ'])),
    ]),
};
