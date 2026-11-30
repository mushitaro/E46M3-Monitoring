import { HEX_RUN, MAIN, MULTI, always, check, connectPractice, has, multiTitled } from './_design.mjs';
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
        check('M7-1 絞り込みが MAIN の頭にある', (page) => has(page, MAIN, ['絞り込み'])),
        // 部品ごとの表（element-table-v20 の M7）。
        check('M7-2 頭は「ACTUATOR SMG II · 名前つき項目 n 件」（「2 / 41」「実行可能」の数え方は出さない）', (page) =>
            has(page, MAIN, ['ACTUATOR', /SMG II · 名前つき項目 \d+ 件/], ['件が実行可能'])),
        check('M7-3 項目は「部品を動かす（SMG II の作動テスト）」の群の中', async (page) => {
            const g = page.locator(`${MAIN} [data-actuator-group]`).first();
            if ((await g.count()) === 0) return '群が無い';
            const t = await g.innerText();
            return t.includes('部品を動かす（SMG II の作動テスト）') && t.includes('油圧ポンプを入れる') ? true : `群：${t.slice(0, 120)}`;
        }),
        check('M7-4 準備の行（ANSTEUERUNG_VORBEREITEN）は先頭の行に無い', async (page) => {
            const g = page.locator(`${MAIN} [data-actuator-group]`).first();
            return (await g.count()) && !(await g.innerText()).includes('ANSTEUERUNG_VORBEREITEN') ? true : '群の中に準備の行がある';
        }),
        check('M7-6 選んだ行の下に「時間切れで止まる · 一度に一つ」「停車・電圧・エンジンを直前に測る」', (page) =>
            has(page, `${MAIN} [data-actuator-group]`, ['時間切れで止まる · 一度に一つ', '停車・電圧・エンジンを直前に測る'])),
        check('M7-7 値を選ぶ行は選ぶ欄（値の一覧が開いて並ばない）', async (page) => {
            const row = page.locator(`${MAIN} li[data-row]`).filter({ hasText: 'クラッチの電磁弁' }).first();
            if ((await row.count()) === 0) return '行が無い';
            return (await row.locator('select').count()) === 1 ? true : '選ぶ欄が無い';
        }),
        check('M7-8 開いて見える行は 5 つ（群の 4 つと終える行）', async (page) => {
            const n = await page.locator(`${MAIN} li[data-row]:visible`).count();
            return n === 5 ? true : `${n} 行`;
        }),
        check('M7-9 ほかの畳みは中身の種類を言う（「… ほか（…）」）', (page) => has(page, `${MAIN} [data-items-more] summary`, [/… ほか（.+）/])),
        check('M7-10 終える行（TESTPRG_STOP）は群の外、最後にある', async (page) => {
            const rows = await page.locator(`${MAIN} li[data-row]`).evaluateAll((lis) => lis.filter((li) => li.getBoundingClientRect().height > 0).map((li) => li.getAttribute('data-row')));
            return rows[rows.length - 1] === 'TESTPRG_STOP' ? true : `最後の行：${rows[rows.length - 1]}`;
        }),
        check('M7-13 HUB の丸は RUN（行を選ぶと押せる）', (page) => has(page, '[data-region="hub"]', ['RUN'], ['LINKED'])),
        check('M7-14 HUB の下の字は STOP ALL', (page) => has(page, 'aside', ['STOP ALL'])),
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
        check('M7-5 項目の行に「停車中」の札がある（重さ · 名前 · 停車中 · RUN）', async (page) => {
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
        check('M7-12 動いているときの右の窓に 16 進の電文が無い（バイトは >_ に）', (page) => has(page, MULTI, ['油圧ポンプ'], [HEX_RUN, '送信'])),
        check('M7-11 止めたあと、右の窓に「直前」の油圧ポンプが残る', async (page) => {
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
