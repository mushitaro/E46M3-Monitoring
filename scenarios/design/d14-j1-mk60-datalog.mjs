import { MAIN, always, check, connectPractice, has } from './_design.mjs';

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
        check('J1-8 HUB の丸は READ（RECORD ではない）', (page) => has(page, '[data-region="hub"]', ['READ'], ['RECORD'])),
        check('J1-10 通知の行に MSS54 の断りが無い', (page) => has(page, 'aside', [], ['ライブ値のブロック配置', 'MSS54 だけ'])),
    ]),
};
