/**
 * MEMORY says the account's sessions, and the hub and the rows are not cut at 900 (round 2, 2026-12-18).
 *
 * Round 1 (2026-12-17, with the operator): the account held 17 sessions, but MEMORY said only 「この端末 0」 —
 * they were in the SYNC window alone. Now MEMORY has an 「アカウント」 line for a signed-in person: how many,
 * how many are not on this device, and SYNC を開く, and the right column counts them beside the device's.
 * Someone not signed in is shown nothing of an account (S37).
 *
 * At 900 the hub is 344px wide: connected, the module chip read 「AL…」, and on the tabs the rows' names gave
 * their width to the SGBD's name beside them (「燃料ポンプリ…」 beside STEUERN_EKP in full).
 */
const now = Date.now();
const sessions = [1, 2, 3].map((i) => ({
    id: `acct-${i}`,
    label: `2026-12-0${i} 10:0${i} MSS54`,
    created_at: now - i * 86400000,
    synced_at: now - i * 86400000,
    ecu: 'mss54',
    mock: 0,
    fault_count: i,
    sample_count: 120 * i,
    failure_count: 0,
    session_bytes: 4096 * i,
}));

/** Whether an element's text is drawn whole (not cut to an ellipsis). */
const whole = (el) => !!el && el.scrollWidth <= el.clientWidth + 1;

const scenario = {
    id: 'S38',
    title: 'MEMORY がアカウントのセッションの件数と開き方を言う。幅 900 でハブのモジュールと行の名前が切れない',
    story:
        'サインインしたオーナーが、幅 900 の画面で MEMORY を開く。この端末には何も無いが、アカウントには 3 件ある。' +
        'MEMORY は「アカウントに 3 件（この端末に無いもの 3 件）」と開き方を言い、SYNC を開くとその 3 件が RESTORE とともに並ぶ。' +
        'PRACTICE につなぐと、ハブのモジュールの選択は ALL MODULES と読め、ACTUATOR の行の名前は SGBD の名前に場所を取られない。',
    viewport: { width: 900, height: 700 },
    api: { '/api/sessions': { sessions } },
    steps: [
        { ui: 'tab', name: 'MEMORY', settle: 1500, means: 'MEMORY を開く' },
        {
            screen: {
                desc: 'アカウントの件数と開き方が MEMORY にある',
                has: ['アカウントに 3 件（この端末に無いもの 3 件）。SYNC を開き、RESTORE でこの端末に戻すと、VIEW で開けます。', 'SYNC を開く', 'この端末に保存したセッションはありません。'],
            },
        },
        {
            check: {
                desc: '右の列が、端末の 0 とアカウントの 3 を並べる',
                run: async (page) => {
                    const t = await page.evaluate(() => document.querySelector('#narrow-visu')?.innerText ?? '');
                    return /0\s*端末に保存/.test(t) && /3\s*アカウント/.test(t) ? true : JSON.stringify(t);
                },
            },
        },
        { shot: 'memory-account' },
        { ui: 'click', text: 'SYNC を開く', settle: 800, means: 'SYNC の窓を開く' },
        {
            check: {
                desc: 'SYNC の窓に、アカウントの 3 件が RESTORE とともに並ぶ',
                run: async (page) => {
                    const t = await page.evaluate(() => document.querySelector('[role=dialog]')?.innerText ?? '');
                    const rows = sessions.filter((x) => t.includes(x.label)).length;
                    const restore = (t.match(/RESTORE/gi) ?? []).length;
                    return rows === 3 && restore >= 3 ? true : JSON.stringify({ rows, restore });
                },
            },
        },
        { shot: 'sync-window' },
        { wait: 200 },
        {
            check: {
                desc: '窓を閉じる',
                run: async (page) => {
                    await page.keyboard.press('Escape');
                    await page.waitForTimeout(300);
                    return (await page.locator('[role=dialog]').count()) === 0 ? true : '窓が閉じない';
                },
            },
        },
        { ui: 'tab', name: 'DIAGNOSIS' },
        { ui: 'practice', means: 'PRACTICE に印が付く' },
        { ui: 'click', text: 'CONNECT', settle: 2500, means: '模擬の車につなぐ' },
        {
            check: {
                desc: 'つないだハブで、モジュールの選択が ALL MODULES と全部読める（前は「AL…」）',
                run: async (page) => {
                    const r = await page.evaluate((w) => {
                        const sel = document.querySelector('[data-region="hub"] select');
                        const chip = sel?.previousElementSibling;
                        return { text: chip?.textContent ?? null, whole: new Function('el', `return (${w})(el)`)(chip), width: chip?.clientWidth };
                    }, whole.toString());
                    return r.whole && r.text?.includes('ALL MODULES') ? true : JSON.stringify(r);
                },
            },
        },
        { ui: 'tab', name: 'ACTUATOR', settle: 1500 },
        {
            check: {
                desc: 'ACTUATOR の行で、名前が SGBD の名前より先に切れない（燃料ポンプリレー駆動）',
                run: async (page) => {
                    const r = await page.evaluate((w) => {
                        const ok = new Function('el', `return (${w})(el)`);
                        const name = document.querySelector('[data-row="STEUERN_EKP"] [data-row-name]');
                        return { text: name?.textContent ?? null, whole: ok(name), width: name?.clientWidth };
                    }, whole.toString());
                    return r.whole ? true : JSON.stringify(r);
                },
            },
        },
        { shot: 'actuator-900' },
    ],
};

export default scenario;
