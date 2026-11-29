import { readFileSync } from 'node:fs';

const VERSION = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf-8')).version;

/**
 * 運営者 2026-11-29：「アプリを更新しましたが、新版が配信されているように見えません。アプリのバージョンはいつまで 0.1.0 なのですか？」
 * 「バージョンの出し方や上げ方、記述はTUNERとあわせて」と、名前の確認ページ（J5）を「ワークス版の中に置く」。
 *
 * 版は TUNER と同じく、配信のたびに上げる semver を「V0.2.0 β」の形で見出しに出す（package.json と同じ数）。
 * 確認ページは public/review/names.html（データ repo の labels/review.html、配信のときに置く）で、
 * オーナーのゲートの内側にあり、service worker はアプリの画面で答えずに、そのページを開く。
 */
const scenario = {
    id: 'S35',
    title: '見出しに版が TUNER と同じ形で出る・名前の確認ページがアプリの中から開ける',
    story:
        'オーナーが見出しの版を見ると、TUNER と同じ形（V0.2.0 β）で今の版が出ている。' +
        '名前の確認ページの住所（/review/names.html）を開くと、アプリの画面ではなく確認ページが出て、「書き出す」がある。',
    steps: [
        {
            check: {
                desc: '見出しに版が TUNER と同じ形で出る（package.json の版）',
                run: async (page) => {
                    const label = `V${VERSION} β`;
                    const shown = await page.locator('header').first().getByText(label, { exact: true }).isVisible().catch(() => false);
                    return shown ? true : `見出しに「${label}」が見えない`;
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
