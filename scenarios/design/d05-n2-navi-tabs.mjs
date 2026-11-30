import { MAIN, NAVI, always, check, connectPractice, has } from './_design.mjs';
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
    steps: always([
        { design: 'N2' },
        ...connectPractice,
        { ai: 'monitoring_module', args: { module: 'smg2' } },
        { wait: 2500 },
        { ai: 'monitoring_display', args: { show: 'actuator', pane: 'list' } },
        { wait: 1000 },
        { shot: 'list' },
        check('絞り込みが MAIN の頭にある', (page) => has(page, MAIN, ['絞り込み'])),
        check('「油圧ポンプを入れる」の行に「停車中」が見える', async (page) => {
            const row = page.locator(`${MAIN} li[data-row]`).filter({ hasText: '油圧ポンプを入れる' }).first();
            if ((await row.count()) === 0) return '「油圧ポンプを入れる」の行が無い';
            const tag = row.getByText('停車中', { exact: true }).first();
            return (await tag.count()) && (await tag.isVisible()) ? true : `行：${(await row.innerText()).replace(/\s+/g, ' ')}`;
        }),
        check('行に SGBD の名前が見えない', async (page) => {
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
    ]),
};
