/**
 * The ACW build as someone who has not signed in meets it (operator 2026-12-02; tsunagi-m docs/acw/PLAN.md
 * §3.2). The gate lets everyone in, but the module tables (BMW-derived, m3 ledger §3a decision 18) and
 * the API are for a signed-in owner. Before this build a visitor's first screen asked for thirteen tables,
 * was refused each time, and showed "Could not load the catalogue for mss54 (HTTP 401)"; PRACTICE and
 * READ did nothing (measured on `wrangler pages dev`, 2026-12-14).
 *
 * Now: the tables are not asked for, the panes say what a sign-in adds with the way to sign in, the AI
 * switch says it needs a sign-in, and nothing goes to the API. The one line about MOROMI and MESH is where
 * the AI is connected, not in the panes (2026-12-16). READ pressed in PRACTICE says, under the ring, why
 * nothing comes back.
 */
const NOTICE = 'サインインすると使えます';
// The hub's line once READ is pressed without the tables (2026-12-16: before, the press showed nothing).
const REFUSED = 'BMW 由来の診断データが無いため、読めません。';
// The pane names the data with what it is, once (operator 2026-12-14: 「モジュールの表」 was not understood).
const DATA = 'BMW 由来の診断データ（車両の各モジュールに何を問い、返ってきた答えをどう読むかを定めたデータ。車両から読み取った結果のことではありません）は、';

const textOf = (page) => page.evaluate(() => document.body.innerText);

const scenario = {
    id: 'S37',
    title: 'ACW 版をサインインせずに開く：BMW 由来の診断データと AI はサインインすると使えると言い、何も送らない',
    story:
        'サインインしていない人が ACW 版を開く。BMW 由来の診断データは、サインインした方にだけ渡す。' +
        '画面は、BMW 由来の診断データを求めて断られ続けるのではなく、サインインすると使えることと、MESH とサインインへの道を言う。AI のボタンもサインインが要ると言う。' +
        'PRACTICE を押して CONNECT しても、BMW 由来の診断データと API へは一度も問い合わせない。',
    gate: 'visitor',
    steps: [
        {
            check: {
                desc: 'MAIN が「BMW 由来の診断データ（…）は、サインインすると使えます」と言い、サインインへの道がある。MOROMI と MESH の案内は MAIN に無い（AI をつなぐ所だけ）。HTTP 401 の文字は出ない',
                run: async (page) => {
                    await page.waitForTimeout(1500);
                    const text = await textOf(page);
                    const mesh = await page.locator('a[href^="https://m3.tsunagi.app/mesh"]:visible').count();
                    const signIn = await page.locator('button:visible:has-text("Sign in")').count();
                    const ok = text.includes(`${DATA}${NOTICE}`) && mesh === 0 && !text.includes('MOROMI') && signIn > 0 && !/HTTP 401|Could not load/.test(text);
                    return ok ? true : JSON.stringify({ notice: text.includes(NOTICE), mesh, moromi: text.includes('MOROMI'), signIn, error: /HTTP 401|Could not load/.test(text) });
                },
            },
        },
        {
            check: {
                desc: 'ヘッダの ACW は押せず、サインインが要ると言う',
                run: async (page) => {
                    const ai = page.locator('header button[role="switch"][aria-label="ACW ASSISTANT"]').first();
                    if (!(await ai.count())) return 'ACW のボタンが無い';
                    const title = (await ai.getAttribute('title')) ?? '';
                    return (await ai.isDisabled()) && title.includes(NOTICE) ? true : JSON.stringify({ disabled: await ai.isDisabled(), title });
                },
            },
        },
        { ui: 'practice', means: 'PRACTICE に印が付く' },
        { ui: 'click', text: 'CONNECT', settle: 2500, means: '模擬の車につなぐ（BMW 由来の診断データが無いので、読むものは出ない）' },
        { ui: 'click', text: 'READ', settle: 1500, means: 'READ を押す（読むものは出ない）' },
        {
            check: {
                desc: '押したハブの上の一行が、なぜ何も出ないかを言う（「BMW 由来の診断データが無いため、読めません。」）',
                run: async (page) => {
                    const text = await textOf(page);
                    return text.includes(REFUSED) ? true : `無い：${REFUSED}`;
                },
            },
        },
        {
            check: {
                desc: 'BMW 由来の診断データと API へは一度も問い合わせない。サインインの問い合わせ（/_gate/status）は 2 回まで',
                run: async (page, st) => {
                    await page.waitForTimeout(1000);
                    const r = st.requests ?? [];
                    const tables = r.filter((x) => x.includes('/ecu-data/') || x.includes('/review/')).length;
                    const api = r.filter((x) => x.includes('/api/')).length;
                    const gate = r.filter((x) => x.endsWith('/_gate/status')).length;
                    return tables === 0 && api === 0 && gate >= 1 && gate <= 2 ? true : JSON.stringify({ tables, api, gate, other: r.filter((x) => !/\/_next\/|\.(png|ico|woff2|css|js|webmanifest)$/.test(x)) });
                },
            },
        },
        { ui: 'tab', name: 'MEMORY', settle: 1500, means: 'MEMORY を開く' },
        {
            check: {
                desc: 'MEMORY にアカウントの行は無く（サインインした方だけ。2026-12-18）、API へは一度も問い合わせない',
                run: async (page, st) => {
                    const text = await textOf(page);
                    const line = await page.locator('[data-memory-account]').count();
                    const api = (st.requests ?? []).filter((x) => x.includes('/api/')).length;
                    return line === 0 && !text.includes('アカウントに ') && api === 0 ? true : JSON.stringify({ line, api });
                },
            },
        },
    ],
};

export default scenario;
