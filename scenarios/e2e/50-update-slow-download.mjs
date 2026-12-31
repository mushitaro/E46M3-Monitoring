import { readFileSync } from 'node:fs';

/**
 * S50：新しい版のダウンロードが長くかかるあいだ（2026-12-31、ナビ）。
 * 前は、つないでいない画面が 1 分ごとにダウンロードを待ち、済まないと同じ版のまま開き直していた。
 * 済むまで何分でもくり返し、そのたびに AI との接続も切れた。いまは、済んだときに一度だけ開き直す。
 * 新しい版は、このサーバーが途中から別の版（文書の build-id と sw.js のキャッシュ名が違う）を出して作り、
 * 表の一つを渡さずに止めて「ダウンロード中」にする。時間はページの時計を進める。
 */
const NEXT = '9999.abcdef0';
const HELD = '/ecu-data/mss54.jobs.json';
let next = false;
let release = null;
let held = null;

const deployNext = () => {
    held = new Promise((r) => (release = r));
    next = true;
};
const serve = async (path, file) => {
    if (!next) return undefined;
    if (path === HELD) await held;
    if (path === '/sw.js') return readFileSync(file, 'utf8').replace(/e46m3mon-[0-9a-f]{12}/, 'e46m3mon-abcdef012345');
    if (file.endsWith('.html')) return readFileSync(file, 'utf8').replace(/(<meta name="build-id" content=")[^"]*/, `$1${NEXT}`);
    return undefined;
};

const ready = (page) => page.waitForFunction(() => !!window.__monitoringE2E, null, { timeout: 20000 });
const build = (page) => page.evaluate(() => document.querySelector('meta[name="build-id"]').content);
/** The page's clock forward, a little at a time, so what each timer starts has a moment to happen. */
const pass = async (page, minutes) => {
    for (let i = 0; i < minutes * 6; i++) {
        await page.clock.runFor(10_000).catch(() => {});
        await page.waitForTimeout(60);
    }
    await page.waitForTimeout(400);
    await ready(page);
};
const installing = (page) => page.evaluate(async () => !!(await navigator.serviceWorker.getRegistration())?.installing);

export default {
    id: 'S50',
    title: '新しい版のダウンロードが長い：済むまで開き直さず、済んだら一度だけ開き直す',
    story:
        'ナビで、車につながないまま新しい版が配信された。回線が遅く、ダウンロードに何分もかかる。画面は開き直しをくり返さず、' +
        'AI は何度でも答える。UPDATE を押して待つあいだに車につないだら、開き直してつながりを切らない。済むと、一度だけ新しい版で開く。',
    viewport: { width: 683, height: 400 },
    serve,
    steps: [
        {
            check: {
                desc: '開いている版が端末に入っている',
                run: async (page, st) => {
                    await page.evaluate(async () => {
                        const r = await navigator.serviceWorker.ready;
                        while (r.active?.state !== 'activated') await new Promise((s) => setTimeout(s, 100));
                    });
                    await page.clock.install();
                    await page.reload();
                    await ready(page);
                    st.was = await build(page);
                    st.loads = 0;
                    page.on('load', () => st.loads++);
                    return true;
                },
            },
        },
        {
            check: {
                desc: '新しい版が配信され、ダウンロードが済まないまま 8 分：一度も開き直さず、UPDATE を出したまま',
                run: async (page, st) => {
                    deployNext();
                    await pass(page, 8);
                    if (!(await installing(page))) return 'ダウンロード中になっていない（この試験の前提）';
                    if (st.loads !== 0) return `${st.loads} 回開き直した`;
                    return (await page.locator('button:visible:has-text("UPDATE")').count()) > 0 ? true : 'UPDATE が無い';
                },
            },
        },
        { ai: 'monitoring_status', means: 'そのあいだも AI に答える', expect: (r) => (r?.newBuildWaiting === true ? true : JSON.stringify(r).slice(0, 200)) },
        { shot: 's01-downloading' },
        { ui: 'click', text: 'UPDATE', settle: 500, means: '人が UPDATE を押す（ダウンロードを待つ）' },
        { ui: 'practice' },
        { ui: 'click', text: 'CONNECT', settle: 200, means: '待つあいだに、PRACTICE につなぐ' },
        {
            check: {
                desc: 'つないだあとは、待ちが終わっても開き直さない（つながりを切らない）。UPDATE に戻る',
                run: async (page, st) => {
                    await pass(page, 2);
                    if (st.loads !== 0) return `${st.loads} 回開き直した`;
                    const s = await page.evaluate(() => window.__monitoringE2E.tool('monitoring_status', {}));
                    if (s.link === 'disconnected') return `つながりが切れた：${s.link}`;
                    return (await page.locator('button:visible:has-text("UPDATE")').count()) > 0 ? true : 'UPDATE に戻らない';
                },
            },
        },
        { ai: 'monitoring_disconnect', args: { confirmed: true }, means: '切断する', expect: (r) => (r?.disconnected ? true : JSON.stringify(r)) },
        {
            check: {
                desc: 'ダウンロードが済み、切断して 1 分：一度だけ開き直し、新しい版になる',
                run: async (page, st) => {
                    release();
                    await page.waitForFunction(async () => !!(await navigator.serviceWorker.getRegistration())?.waiting, null, { timeout: 20000, polling: 200 });
                    await pass(page, 5);
                    const now = await build(page);
                    if (now !== NEXT) return `版 ${now}（前 ${st.was}）`;
                    return st.loads === 1 ? true : `${st.loads} 回開き直した`;
                },
            },
        },
        { shot: 's02-updated' },
    ],
};
