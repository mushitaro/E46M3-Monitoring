import { HUB, MAIN, MULTI, NAVI, always, check, connectPractice, has } from './_design.mjs';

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
        check('N5-2 一覧は開き直した今の画面（つながっていない）', (page) => has(page, MAIN, ['DIAGNOSIS · つながっていない'])),
        check('N5-8 HUB はつながっていないので CONNECT', (page) => has(page, HUB, ['CONNECT'])),
        check('N5-9 下の帯に LIST · VISU · ///', async (page) => {
            const list = await page.getByRole('button', { name: 'LIST', exact: true }).first().isVisible();
            const visu = await page.getByRole('button', { name: 'VISU', exact: true }).first().isVisible();
            return list && visu ? true : `LIST ${list}、VISU ${visu}`;
        }),
        { ui: 'click', selector: 'button[aria-label="COMMS LOG"]:visible', settle: 800 },
        { shot: 'log' },
        check('N5-3 · N4-3 >_ の先頭は「落ちた · 前回はきちんと閉じずに終わった · … READ」', async (page) => {
            const t = (await page.locator('[data-crash-record]').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
            return /落ちた/.test(t) && /前回はきちんと閉じずに終わった/.test(t) && /DIAGNOSIS/.test(t) ? true : `先頭：${t}`;
        }),
        check('N5-4 >_ のアプリの行「開き直した · 記録は … まで残っている」', (page) => has(page, '[data-log-panel]', [/開き直した · 記録は .+ まで残っている/])),
        check('>_ を閉じる', async (page) => {
            await page.keyboard.press('Escape');
            await page.waitForTimeout(300);
            return true;
        }),
        { ai: 'monitoring_display', args: { show: 'memory', pane: 'list' } },
        { wait: 800 },
        { shot: 'memory' },
        check('N5-5 落ちた記録は一行「時刻 · 画面 · 直前の操作：…」と「開く ›」', async (page) => {
            const row = page.locator(`${MAIN} [data-crash-row]`).first();
            if ((await row.count()) === 0) return '落ちた記録の行が無い';
            const t = (await row.innerText()).replace(/\s+/g, ' ');
            const box = await row.boundingBox();
            return /· 直前の操作：/.test(t) && /OPEN ›/i.test(t) && box && box.height <= 48 ? true : `行：${t}（${Math.round(box?.height ?? 0)} px）`;
        }),
        { ui: 'click', selector: '#narrow-list [data-crash-row] button', settle: 800 },
        { shot: 'detail' },
        check('N5-7 「開く」で右の窓に落ちた記録（いつ・画面・直前の操作・そのとき・メモリ）', (page) =>
            has(page, MULTI, ['落ちた記録', 'いつ', '画面', '直前の操作', 'そのとき', 'メモリ'])),
    ]),
};
