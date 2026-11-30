import { MAIN, MULTI, always, check, connectPractice, has, multiTitled } from './_design.mjs';
import { runRowNamed } from './_actuate.mjs';

/**
 * 設計 M7（ACTUATOR）。SMG II：
 * - 値のあるジョブを名前つきの項目に分け、一つずつ RUN（「油圧ポンプを入れる」）
 * - 各行に表の答え（「停車中」ほか）
 * - 動いているもの・直前のものを右と status に。見出しは「作動中のもの」
 * - STOP ALL の場所を空でも保つ
 * - MAIN の頭に絞り込み
 */
const ITEMS = ['油圧ポンプを入れる', '油圧ポンプを切る', 'シフトロックを入れる', 'クラッチの電磁弁'];

export default {
    id: 'D04',
    title: '設計 M7：SMG II の ACTUATOR は名前つきの項目が一つずつ、右に作動中と直前、STOP ALL の場所',
    story: '練習の車で SMG II の ACTUATOR を開き、設計 M7 の盤と部品ごとに比べる。油圧ポンプを入れて、右の窓と HUB を見る。',
    steps: always([
        { design: 'M7' },
        ...connectPractice,
        { ai: 'monitoring_module', args: { module: 'smg2' } },
        { wait: 2500 },
        { ai: 'monitoring_display', args: { show: 'actuator', pane: 'list' } },
        { wait: 1000 },
        { shot: 'list' },
        check('絞り込みが MAIN の頭にある', (page) => has(page, MAIN, ['絞り込み'])),
        check('名前つきの項目が一つずつ行になる（油圧ポンプを入れる・切る、シフトロック、クラッチの電磁弁）', async (page) => {
            const missing = [];
            for (const name of ITEMS) if ((await page.locator(`${MAIN} li[data-row]`).filter({ hasText: name }).count()) === 0) missing.push(name);
            return missing.length ? `行が無い：${missing.join('、')}` : true;
        }),
        check('どの行も名前が見える（名前の欄が空や 0 幅でない）', async (page) => {
            const empty = await page.locator(`${MAIN} li[data-row]`).evaluateAll((lis) =>
                lis
                    .filter((li) => {
                        const n = li.querySelector('[data-row-name]') ?? li.querySelector('.flex-1.truncate');
                        return !n || n.getBoundingClientRect().width < 24 || !(n.textContent ?? '').trim();
                    })
                    .map((li) => li.getAttribute('data-row')),
            );
            return empty.length ? `名前が見えない行：${empty.join('、')}` : true;
        }),
        check('項目の行に「停車中」の札がある', async (page) => {
            const row = page.locator(`${MAIN} li[data-row]`).filter({ hasText: '油圧ポンプを入れる' }).first();
            if ((await row.count()) === 0) return '「油圧ポンプを入れる」の行が無い';
            return (await row.innerText()).includes('停車中') ? true : `行：${(await row.innerText()).replace(/\s+/g, ' ')}`;
        }),
        multiTitled('作動中のもの'),
        check('動いていないとき、右の窓が「作動中のものはありません」と言う', (page) => has(page, MULTI, ['作動中のものはありません'])),
        check('STOP ALL の場所が、動いていないときもある', (page) => has(page, 'aside', ['STOP ALL'])),
        check('油圧ポンプを入れると、右の窓に油圧ポンプと残り秒数', async (page) => {
            const ran = await runRowNamed(page, '油圧ポンプを入れる');
            if (ran !== true) return ran;
            return has(page, MULTI, ['油圧ポンプ', /残り\s*\d+\s*秒/]);
        }),
        { shot: 'running' },
        check('止めたあと、右の窓に「直前」の油圧ポンプが残る', async (page) => {
            await page.getByText('STOP ALL', { exact: true }).first().click().catch(() => {});
            await page.waitForTimeout(1500);
            return has(page, MULTI, ['直前', '油圧ポンプ']);
        }),
        check('status にも作動中と直前がある', async (page) => {
            const s = await page.evaluate(() => window.__monitoringE2E.tool('monitoring_status', {}));
            return s && s.lastStop && /HYDROPUMPE|油圧ポンプ/.test(JSON.stringify(s.lastStop)) ? true : `lastStop ${JSON.stringify(s?.lastStop)}`;
        }),
    ]),
};
