import { MAIN, always, check, connectPractice, has } from './_design.mjs';

/** 設計 G（DSC MK60 の合わせる・学習）。部品ごとの表（element-table-v20 の G）を一つずつ確かめる。 */
export default {
    id: 'D13',
    title: '設計 G：DSC MK60 の ADAPTATION は「DSC MK60 · 合わせる・学習」、舵角が先、選ぶと 0x57 にも送ると言う、HUB は RUN',
    story: '練習の車で DSC MK60 の ADAPTATION を開き、舵角の行を選んで、設計 G の盤と部品ごとに比べる。',
    car: { speedKmh: 0 },
    steps: always([
        { design: 'G' },
        ...connectPractice,
        { ai: 'monitoring_module', args: { module: 'dsc_mk60' } },
        { wait: 2500 },
        { ui: 'tab', name: 'ADAPTATION' },
        { wait: 1000 },
        { shot: 'list' },
        check('G-1 頭は「DSC MK60 · 合わせる・学習」で、読めない学習値の段が無い', (page) =>
            has(page, MAIN, ['DSC MK60 · 合わせる・学習'], ['適応値（学習値）', 'このアプリでは読めません'])),
        check('G-2 行の順は舵角が先', async (page) => {
            const rows = await page.locator(`${MAIN} li[data-row]:visible`).evaluateAll((lis) => lis.map((li) => li.getAttribute('data-row')));
            return rows[0] === 'LENKWINKEL_DSC_ABGLEICHEN' ? true : `先頭：${rows[0]}`;
        }),
        { ui: 'click', selector: '#narrow-list li[data-row="LENKWINKEL_DSC_ABGLEICHEN"] [data-row-name]', settle: 800 },
        { shot: 'selected' },
        check('G-9 選んだ舵角の行の下に「このジョブは舵角センサ（0x57）にも送ります」', (page) =>
            has(page, MAIN, ['このジョブは舵角センサ（0x57）にも送ります'])),
        check('G-12 HUB の丸は RUN（READ ではない）、通知の行に「読めません」が無い', (page) =>
            has(page, '[data-region="hub"]', ['RUN'], ['このモジュールの学習値は'])),
    ]),
};
