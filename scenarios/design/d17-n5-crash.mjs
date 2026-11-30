import { MAIN, MULTI, NAVI, always, check, connectPractice, has } from './_design.mjs';

/** 設計 N5（落ちたあと・ナビの幅）。部品ごとの表（element-table-v20 の N5）を一つずつ確かめる。 */
export default {
    id: 'D17',
    title: '設計 N5：落ちたあとは一行のお知らせ、MEMORY の落ちた記録は一行と「開く ›」、右の窓に詳しく',
    story: 'ナビの幅でページが落ちたあと開き直し、設計 N5 の盤と部品ごとに比べる。',
    viewport: NAVI,
    steps: always([
        { design: 'N5' },
        ...connectPractice,
        { wait: 1500 },
        { crash: true },
        { wait: 1500 },
        { shot: 'reopened' },
        check('N5-1 お知らせは「前回は … に閉じずに終わりました。>_ と MEMORY に残っています。」', (page) =>
            has(page, 'body', [/前回は .+ に閉じずに終わりました。>_ と MEMORY に残っています。/])),
        { ai: 'monitoring_display', args: { show: 'memory', pane: 'list' } },
        { wait: 800 },
        { shot: 'memory' },
        check('N5-5 落ちた記録は一行「時刻 · 画面 · 直前の操作：…」と「開く ›」', async (page) => {
            const row = page.locator(`${MAIN} [data-crash-row]`).first();
            if ((await row.count()) === 0) return '落ちた記録の行が無い';
            const t = (await row.innerText()).replace(/\s+/g, ' ');
            const box = await row.boundingBox();
            return /· 直前の操作：/.test(t) && t.includes('開く ›') && box && box.height <= 48 ? true : `行：${t}（${Math.round(box?.height ?? 0)} px）`;
        }),
        { ui: 'click', selector: '#narrow-list [data-crash-row] button', settle: 800 },
        { shot: 'detail' },
        check('N5-7 「開く」で右の窓に落ちた記録（いつ・画面・直前の操作・そのとき・メモリ）', (page) =>
            has(page, MULTI, ['落ちた記録', 'いつ', '画面', '直前の操作', 'そのとき', 'メモリ'])),
    ]),
};
