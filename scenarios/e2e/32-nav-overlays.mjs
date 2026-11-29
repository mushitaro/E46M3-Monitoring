import { connectPractice, tool } from './_lib.mjs';

/** The footer's >_ (below 900 the log's trigger is there), opened. */
const openLog = async (page) => {
    await page.locator('button[aria-label="COMMS LOG"]:visible').first().click();
    await page.locator('[data-log-panel]').waitFor({ timeout: 3000 });
};
const closeLog = (page) => page.keyboard.press('Escape');

/** The head unit's 683×400 (canvas N1, N2, N4, N6; audit M6, M8, U6). */
const scenario = {
    id: 'S32',
    title: 'ナビ幅：「詳細」で左が VISU に替わる、>_ は絞り込みがあり消すボタンが無い（PR 6）',
    story:
        'ナビ（683×400）では右の HUB がいつも出ていて、左は LIST と VISU が交互に出る。SERVICE で手順を選ぶと、その詳細を描く MULTI に左が替わり、' +
        'フッタの LIST で一覧に戻る。AI も monitoring_status の window でどちらが出ているかを読む。>_ ログは すべて・AI・エラー・送受 で絞れて、' +
        'AI が呼んだ道具も一行ずつ残る。バイトは行を開いたときだけ出る。ログを消すボタンは無い（#17 を調べる証拠を消さない）。',
    viewport: { width: 683, height: 400 },
    steps: [
        ...connectPractice,
        { ai: 'monitoring_status', means: 'ナビ幅では左は LIST', expect: (r) => (r?.window === 'list' ? true : `window: ${r?.window}`) },
        { ai: 'monitoring_display', args: { show: 'service' }, means: 'AI が SERVICE を出す', expect: (r) => (r?.shown === 'service' ? true : JSON.stringify(r)) },
        {
            check: {
                desc: 'SERVICE の行を押すと、左が VISU（MULTI）に替わり、選んだジョブの詳細が見える',
                run: async (page) => {
                    const row = page.locator('#pane-service [data-row] button').first();
                    if ((await row.count()) === 0) return 'SERVICE に行が無い';
                    st0.job = await page.locator('#pane-service [data-row]').first().getAttribute('data-row');
                    await row.click();
                    await page.waitForTimeout(500);
                    const s = await tool(page, 'monitoring_status');
                    const visuUp = await page.evaluate(() => !document.getElementById('narrow-visu')?.className.includes('invisible'));
                    const pressed = await page.locator('button[aria-pressed="true"]:has-text("VISU")').count();
                    return s.window === 'visu' && visuUp && pressed > 0 ? true : JSON.stringify({ window: s.window, visuUp, pressed });
                },
            },
        },
        { shot: 'service-detail' },
        { ui: 'click', text: 'LIST', settle: 400, means: 'フッタの LIST で一覧に戻る' },
        {
            check: {
                desc: '一覧に戻ると、選んだ行はそのまま選ばれている',
                run: async (page) => {
                    const s = await tool(page, 'monitoring_status');
                    const kept = await page.locator(`#pane-service [data-row="${st0.job}"] button[aria-pressed="true"]`).count();
                    return s.window === 'list' && kept === 1 ? true : JSON.stringify({ window: s.window, kept });
                },
            },
        },
        { ai: 'monitoring_module', args: { module: 'mss54' }, means: 'AI が MSS54 を画面に出す' },
        { ai: 'monitoring_faults', args: { refresh: true }, means: 'AI が MSS54 の識別と故障を読む（>_ に送受が残る）' },
        {
            check: {
                desc: '>_ を開くと、すべて・AI・エラー・送受 の絞り込みがあり、消すボタンは無い',
                run: async (page) => {
                    await openLog(page);
                    const panel = page.locator('[data-log-panel]');
                    const chips = await panel.locator('button[aria-pressed]').allInnerTexts();
                    const labels = chips.map((c) => c.replace(/\s*\d+$/, '').trim());
                    const clear = await panel.locator('button[title="クリア"], button[title="Clear"]').count();
                    const want = ['すべて', 'AI', 'エラー', '送受'];
                    return want.every((w, i) => labels[i] === w) && clear === 0 ? true : JSON.stringify({ labels, clear });
                },
            },
        },
        {
            check: {
                desc: 'AI の絞り込みに、AI が呼んだ道具が一行ずつ出る（答えは出さない）',
                run: async (page) => {
                    const panel = page.locator('[data-log-panel]');
                    await panel.locator('button[aria-pressed]:has-text("AI")').first().click();
                    await page.waitForTimeout(200);
                    const kinds = await panel.locator('[data-log-kind]').evaluateAll((xs) => xs.map((x) => x.getAttribute('data-log-kind')));
                    const text = await panel.innerText();
                    return kinds.length > 0 && kinds.every((k) => k === 'ai') && text.includes('monitoring_display') ? true : JSON.stringify({ kinds: [...new Set(kinds)], text: text.slice(0, 200) });
                },
            },
        },
        {
            check: {
                desc: '送受 の絞り込みは送ったものと受けたものだけで、バイトは行を開いたときだけ出る',
                run: async (page) => {
                    const panel = page.locator('[data-log-panel]');
                    await panel.locator('button[aria-pressed]:has-text("送受")').first().click();
                    await page.waitForTimeout(200);
                    const kinds = [...new Set(await panel.locator('[data-log-kind]').evaluateAll((xs) => xs.map((x) => x.getAttribute('data-log-kind'))))];
                    if (kinds.some((k) => k !== 'tx' && k !== 'rx')) return `送受 に ${kinds.join(',')}`;
                    const folded = panel.locator('details[data-log-kind]').first();
                    if ((await folded.count()) === 0) return 'バイトを畳んだ行が無い';
                    const hex = /\b[0-9a-f]{2} [0-9a-f]{2} [0-9a-f]{2}\b/;
                    const closed = await folded.innerText();
                    if (hex.test(closed)) return `閉じた行にバイトが出ている: ${closed.slice(0, 120)}`;
                    await folded.locator('summary').click();
                    await page.waitForTimeout(150);
                    const opened = await folded.innerText();
                    return hex.test(opened) ? true : `開いてもバイトが出ない: ${opened.slice(0, 120)}`;
                },
            },
        },
        { shot: 'log' },
        {
            check: {
                desc: '>_ を閉じる',
                run: async (page) => {
                    await closeLog(page);
                    await page.waitForTimeout(200);
                    return (await page.locator('[data-log-panel]').count()) === 0 ? true : '閉じない';
                },
            },
        },
    ],
};

/** What the steps above share (the job chosen on SERVICE). */
const st0 = {};

export default scenario;
