import { HUB, MAIN, MULTI, always, check, connectPractice, has, multiTitled } from './_design.mjs';

/** 設計 M4（DATALOG・記録中）。部品ごとの表（element-table-v20 の M4）を一つずつ確かめる。 */
export default {
    id: 'D11',
    title: '設計 M4：MSS54 の DATALOG は記録の頭が一行、チャンネル（今の値）、区切り、畳んだチャンネルの選び、右に記録のグラフ',
    story: '練習の車で記録を始め、印を一つ置いて、設計 M4 の盤と部品ごとに比べる。',
    car: { speedKmh: 0 },
    steps: always([
        { design: 'M4' },
        ...connectPractice,
        { ai: 'monitoring_display', args: { show: 'datalog', pane: 'list' } },
        { ai: 'monitoring_start_log', args: {} },
        { wait: 4000 },
        { shot: 'rec' },
        check('M4-1 絞り込みの欄がある（J1 と同じ）', (page) => has(page, MAIN, ['⌕ 絞り込み'])),
        check('M4-11 記録中の HUB の輪は次の操作の STOP（意匠：輪は今押せる一手を状態から出す。盤は RECORD・下に STOP）', async (page) => {
            const ring = page.locator(`${HUB} button`).filter({ hasText: /^stop$/i }).first();
            return (await ring.count()) && (await ring.isVisible()) ? true : '記録中の輪が STOP でない';
        }),
        check('M4-2 頭は「記録」と右に「記録中 · 経過」。往復の行と三つの大きな数は無い', (page) =>
            has(page, `${MAIN} [data-datalog-head]`, [/記録中 · \d+:\d{2}/]).then(async (r) => (r === true ? has(page, MAIN, ['記録'], ['実効レート', '1サンプルあたり']) : r))),
        check('M4-3 数の行は一行「サンプル n · 1 秒あたり n 回（モジュール n つ）」', (page) =>
            has(page, `${MAIN} [data-datalog-rate]`, [/サンプル \d+ · 1 秒あたり [\d.]+ 回（モジュール \d+ つ）/])),
        check('M4-4 ギアのブロックの文が無い', (page) => has(page, MAIN, [], ['ブロック 83', 'ギア（DME'])),
        check('M4-5 チャンネルの頭は「チャンネル（今の値）」', (page) => has(page, MAIN, ['チャンネル（今の値）'])),
        check('M4-6 チャンネルの行の前にブロックの数が無い', async (page) => {
            const first = await page.locator(`${MAIN} li`).filter({ hasText: 'エンジン回転数' }).first().innerText().catch(() => '');
            return /^\s*\d+\s*\n/.test(first) ? `行：${first.replace(/\n/g, ' / ')}` : first ? true : '回転数の行が無い';
        }),
        check('M4-7 「区切り」の箱に開始の行', (page) => has(page, MAIN, ['区切り', '開始'])),
        check('M4-8 チャンネルを選ぶのは「記録するチャンネルを選ぶ（n）」に畳んである', async (page) => {
            const d = page.locator(`${MAIN} details[data-channel-picker]`).first();
            if ((await d.count()) === 0) return '畳みが無い';
            const open = await d.evaluate((x) => x.open);
            const t = await d.locator('summary').innerText();
            return !open && /記録するチャンネルを選ぶ（\d+）/.test(t) ? true : `「${t}」${open ? '開いている' : ''}`;
        }),
        { ai: 'monitoring_display', args: { show: 'datalog', pane: 'visu' } },
        { wait: 800 },
        { shot: 'visu' },
        multiTitled('記録のグラフ'),
        check('M4-10 右の窓は一つのグラフに線 2 本、下に凡例（n · tmot · 直近 n 秒）', async (page) => {
            const lines = await page.locator(`${MULTI} svg polyline`).count();
            const legend = await has(page, `${MULTI} [data-graph-legend]`, ['n', 'tmot', /直近 \d+ 秒/]);
            return lines === 2 && legend === true ? true : `線 ${lines} 本、凡例 ${legend}`;
        }),
    ]),
};
