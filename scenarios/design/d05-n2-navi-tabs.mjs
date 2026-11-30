import { HUB, MAIN, NAVI, always, check, connectPractice, has } from './_design.mjs';
import { runRowNamed } from './_actuate.mjs';

/**
 * 設計 N2（ナビの幅・ほかのタブ）：
 * - 絞り込みを MAIN の頭に（ナビでも同じ）
 * - 行の印は「停車中」「走行中も」。SGBD の名前は行に出さない
 * - ACTUATOR の作動中は HUB の輪が STOP になり、残り時間を出す
 */
export default {
    id: 'D05',
    title: '設計 N2：ナビの幅で、行に「停車中」、作動中は HUB の輪が STOP と残り時間',
    story: 'ナビの幅（683×400）で SMG II の ACTUATOR を開き、行の札と、油圧ポンプを入れている間の HUB を設計 N2 の盤と比べる。',
    viewport: NAVI,
    car: { speedKmh: 0 },
    steps: always([
        { design: 'N2' },
        ...connectPractice,
        { ai: 'monitoring_module', args: { module: 'smg2' } },
        { wait: 2500 },
        { ai: 'monitoring_display', args: { show: 'actuator', pane: 'list' } },
        { wait: 1000 },
        { shot: 'list' },
        check('N2-11 頭は「ACTUATOR · SMG II」と右に数', (page) => has(page, MAIN, [/ACTUATOR · SMG II \d+/], ['名前つき項目', '実行可能'])),
        check('絞り込みが MAIN の頭にある', (page) => has(page, MAIN, ['絞り込み'])),
        check('「油圧ポンプを入れる」の行に「停車中」が見える', async (page) => {
            const row = page.locator(`${MAIN} li[data-row]`).filter({ hasText: '油圧ポンプを入れる' }).first();
            if ((await row.count()) === 0) return '「油圧ポンプを入れる」の行が無い';
            const tag = row.getByText('停車中', { exact: true }).first();
            return (await tag.count()) && (await tag.isVisible()) ? true : `行：${(await row.innerText()).replace(/\s+/g, ' ')}`;
        }),
        check('N2-12 行は短い形（重さ・訳案の札が無い）', async (page) => {
            const row = page.locator(`${MAIN} li[data-row]`).filter({ hasText: '油圧ポンプを入れる' }).first();
            const t = (await row.innerText()).replace(/\s+/g, ' ');
            return /高|訳案/.test(t) ? `行：${t}` : true;
        }),
        check('N2-12 行に SGBD の名前が見えない', async (page) => {
            const seen = await page.locator(`${MAIN} li[data-row]`).evaluateAll((lis) =>
                lis.filter((li) => {
                    const job = li.getAttribute('data-row') ?? '';
                    return [...li.querySelectorAll('*')].some((e) => e.children.length === 0 && (e.textContent ?? '').trim() === job && e.getBoundingClientRect().width > 0);
                }).length,
            );
            return seen ? `${seen} 行に SGBD の名前が見える` : true;
        }),
        check('油圧ポンプを入れている間、HUB の輪が STOP で、残り秒数が出る', async (page) => {
            const ran = await runRowNamed(page, '油圧ポンプを入れる');
            if (ran !== true) return ran;
            await page.getByRole('button', { name: 'LIST', exact: true }).first().click().catch(() => {});
            return has(page, 'main', ['STOP', /残り\s*\d+\s*秒/]);
        }),
        { shot: 'running' },
        check('N2-13 作動中の HUB は通知「油圧ポンプが作動中。止めるなら STOP。」· STOP · 「油圧ポンプ · 残り n 秒」', (page) =>
            has(page, HUB, ['油圧ポンプ', 'STOP', /残り\s*\d+\s*秒/])),
        { ai: 'monitoring_stop_outputs' },
        { wait: 1000 },

        // SERVICE（SMG II）
        { ai: 'monitoring_display', args: { show: 'service', pane: 'list' } },
        { wait: 1000 },
        { ui: 'click', text: 'クラッチ食いつき点の学習', settle: 800 },
        { ai: 'monitoring_display', args: { show: 'service', pane: 'list' } },
        { wait: 500 },
        { shot: 'service' },
        check('N2-8 SERVICE の頭は「SERVICE · SMG II 14」', (page) => has(page, MAIN, [/SERVICE · SMG II 14/], ['ガイド手順'])),
        check('N2-9 手順の行は 名前 · 時間 · 停車中（重さと番号が無い）', async (page) => {
            const row = page.locator(`${MAIN} [data-procedure="0x02"]`).first();
            if ((await row.count()) === 0) return '0x02 の行が無い';
            const t = (await row.innerText()).replace(/\s+/g, ' ');
            return /クラッチ食いつき点の学習 10 sek 停車中/.test(t) && !/0x02|中 |高 /.test(t.split('クラッチ食いつき点の学習')[0]) ? true : `行：${t.slice(0, 120)}`;
        }),
        check('N2-10 SERVICE の HUB は START · STOP', (page) => has(page, HUB, [/START STOP/])),

        // DATALOG（MSS54）
        { ai: 'monitoring_module', args: { module: 'mss54' } },
        { wait: 2500 },
        { ai: 'monitoring_display', args: { show: 'datalog', pane: 'list' } },
        { wait: 1500 },
        { shot: 'datalog' },
        check('N2-1 DATALOG の頭は「DATALOG · 記録」と右に「n チャンネル」', (page) => has(page, MAIN, [/DATALOG · 記録 \d+ チャンネル/])),
        check('N2-2 チャンネルの行に名前 · 値 · 単位（エンジン回転数）', (page) => has(page, MAIN, ['エンジン回転数'])),
        check('N2-3 「1 秒あたり n 回（モジュール n つ）」', (page) => has(page, MAIN, [/1 秒あたり \S+ 回（モジュール \d+ つ）/])),
        check('N2-4 DATALOG の HUB は RECORD', (page) => has(page, HUB, ['RECORD'])),

        // ADAPTATION（DSC MK60、走行中）
        { ai: 'monitoring_module', args: { module: 'dsc_mk60' } },
        { wait: 2500 },
        { car: { speedKmh: 30 } },
        { ai: 'monitoring_display', args: { show: 'adaptation', pane: 'list' } },
        { wait: 2500 },
        { shot: 'adaptation' },
        check('N2-5 ADAPTATION の頭は「ADAPTATION · DSC MK60」と右に数', (page) => has(page, MAIN, [/ADAPTATION · DSC MK60 \d+/])),
        check('N2-6 行は 名前 · 停車中 / 走行中も（舵角センサの 0 点を合わせる · 停車中）', async (page) => {
            const row = page.locator(`${MAIN} li[data-row="LENKWINKEL_DSC_ABGLEICHEN"]`).first();
            if ((await row.count()) === 0) return '舵角の行が無い';
            const t = (await row.innerText()).replace(/\s+/g, ' ');
            return /停車中/.test(t) && !/訳案|高/.test(t) ? true : `行：${t.slice(0, 120)}`;
        }),
        check('N2-7 ADAPTATION の HUB は通知「走っています（n km/h）。止まると始められます。」· RUN · STOP', (page) =>
            has(page, HUB, [/走っています（\d+ km\/h）/, /RUN STOP/])),
        { car: { speedKmh: 0 } },
    ]),
};
