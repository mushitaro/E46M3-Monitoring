/**
 * 運営者 2026-11-29：「アプリを更新しましたが、新版が配信されているように見えません。アプリのバージョンはいつまで 0.1.0 なのですか？」
 * と、名前の確認ページ（J5）を「ワークス版の中に置く」。
 *
 * 見出しは手で決めた 0.1.0 だけを出していたので、配信ごとに変わる番号（scripts/build-id.mjs）を添える。
 * 確認ページは public/review/names.html（データ repo の labels/review.html、配信のときに置く）で、
 * オーナーのゲートの内側にあり、service worker はアプリの画面で答えずに、そのページを開く。
 */
const scenario = {
    id: 'S35',
    title: '見出しに配信の番号が出る・名前の確認ページがアプリの中から開ける',
    story:
        'オーナーが見出しの版を見ると、0.1.0 のあとに配信ごとに変わる番号が並ぶ。' +
        '名前の確認ページの住所（/review/names.html）を開くと、アプリの画面ではなく確認ページが出て、「書き出す」がある。',
    steps: [
        {
            check: {
                desc: '見出しの版に、配信の番号（build-id）が並ぶ',
                run: async (page) => {
                    const id = await page.evaluate(() => document.querySelector('meta[name="build-id"]')?.getAttribute('content') ?? '');
                    if (!id) return 'build-id が無い（このビルドに番号が付いていない）';
                    const text = await page.evaluate(() => document.body.textContent ?? '');
                    return text.includes(`0.1.0 · ${id}`) ? true : `「0.1.0 · ${id}」が無い`;
                },
            },
        },
        {
            check: {
                desc: '確認ページを開くと、アプリの画面ではなく確認ページが出る（service worker が横取りしない）',
                run: async (page) => {
                    const origin = new URL(page.url()).origin;
                    await page.evaluate(async () => {
                        if ('serviceWorker' in navigator) await Promise.race([navigator.serviceWorker.ready, new Promise((r) => setTimeout(r, 15000))]);
                    });
                    const res = await page.goto(`${origin}/review/names.html`);
                    if (!res) return '答えが無い';
                    const title = await page.title();
                    const has = (await page.evaluate(() => document.body.innerText)).includes('書き出す');
                    await page.goto(`${origin}/`);
                    await page.waitForFunction(() => !!window.__monitoringE2E, null, { timeout: 30000 });
                    if (res.status() === 404) return '404（配信のときに置いていない。public/review/names.html）';
                    return title === '言葉の確認' && has ? true : `題が「${title}」、書き出す ${has}`;
                },
            },
        },
    ],
};

export default scenario;
