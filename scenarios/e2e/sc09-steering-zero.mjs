import { always, bodyText, confirmRun, tool, until } from './_owner.mjs';

/**
 * SC09（docs/VIRTUAL-CAR-TESTS.md M1）：調整（画面）— 舵角のゼロ点。
 * ADAPTATION で舵角のゼロ点を選ぶと前提（ハンドルをまっすぐ・停車）が出て、SERVICE で実行すると応答 OK。
 * 後期 M3 の練習の車では、舵角のゼロ点は DSC（0x56、DSC_E46）の ABGLEICH_LWS_AQ_SENSOREN（舵角センサに直接アクセスしゼロ点較正）。
 * このジョブは自分のコードで舵角センサ（0x57）にも 2 通送る。0x57 が IDENT に答えたときだけそこへ送り、読み返しが
 * 舵角センサとアドレスを言う（運営者の決定 D1、2026-11-29。T5）。
 */
const JOB = 'ABGLEICH_LWS_AQ_SENSOREN';
const NAME = '舵角センサ(LWS)に直接アクセスしゼロ点較正を実行';

const scenario = {
    id: 'SC09',
    title: '調整（画面）：舵角のゼロ点 → 前提と 0x57 の読み返し → 実行 → 応答 OK と 0x57 への電文',
    story:
        '停車中、オーナーが PC で DSC を選んでつなぎ、ADAPTATION で舵角のゼロ点を選ぶ。前提（ハンドルをまっすぐ・停車）が出る。' +
        'SERVICE で実行すると、確認が舵角センサ（0x57）にも送ることを言い、応答 OK が出て、>_ に 0x57 への電文が残る。',
    car: { speedKmh: 0 },
    steps: always([
        { ui: 'module', value: 'dsc_e46', means: 'DSC を選ぶ（舵角のゼロ点は DSC が持つ）' },
        { ui: 'practice' },
        { ui: 'click', text: 'CONNECT', settle: 2500, means: '人が画面で PRACTICE につなぐ（停車中）' },
        {
            ai: 'monitoring_variant',
            args: { module: 'dsc_e46', owner_said: '後期の DSC だよ' },
            means: '0x56 は IDENT で分けられないので、オーナーの言葉で後期の DSC と残す',
            expect: (r) => (r && !r.error ? true : JSON.stringify(r).slice(0, 200)),
        },
        { ui: 'tab', name: 'ADAPTATION', means: 'ADAPTATION を開く' },
        { shot: 's01-adaptation' },
        {
            check: {
                desc: 'ADAPTATION に舵角のゼロ点が出て、選べる',
                run: async (page) => {
                    const text = await bodyText(page);
                    if (!/舵角/.test(text)) return `ADAPTATION に舵角のゼロ点が無い: ${text.slice(text.indexOf('適応値'), text.indexOf('適応値') + 160).replace(/\n/g, ' ')}`;
                    const row = page.locator(`text=${NAME}`).first();
                    if ((await row.count()) === 0) return '舵角の行が押せない';
                    await row.click();
                    await page.waitForTimeout(600);
                    return true;
                },
            },
        },
        {
            check: {
                desc: 'ADAPTATION の行は「SERVICE で、確認のあとに実行できます」と言う。SERVICE に同じジョブを出す（AI が置く口と同じ）',
                run: async (page) => {
                    const text = await bodyText(page);
                    if (!/SERVICE で、確認のあとに実行できます/.test(text)) return 'ADAPTATION の行が、どこで実行するかを言わない';
                    const r = await tool(page, 'monitoring_stage', { module: 'dsc_e46', job: JOB });
                    return r?.staged ? true : JSON.stringify(r).slice(0, 200);
                },
            },
        },
        { screen: { desc: '前提（ハンドルをまっすぐ・停車）が出る', has: ['まっすぐ', '停車'] } },
        {
            ai: 'monitoring_catalog',
            args: { module: 'dsc_e46', query: 'ABGLEICH_LWS' },
            means: 'AI の読み返しが、舵角センサ（0x57）にも送ることを言う（D1）',
            expect: (r) => {
                const j = (r?.jobs ?? []).find((x) => x.job === JOB);
                const also = j?.readBack?.alsoTo ?? [];
                return also.some((o) => o.address === '0x57' && o.partJa === '舵角センサ') && /舵角センサ（0x57）にも/.test(j.readBack.say) ? true : JSON.stringify(j?.readBack ?? j ?? r).slice(0, 300);
            },
        },
        { shot: 's01-preconditions' },
        {
            check: {
                desc: '実行できる：実行のボタンが押せる。押せないなら、理由とどうすれば動くかが日本語で出る（U2）',
                run: async (page) => {
                    const start = page.locator('button.rounded-full:not([disabled])').filter({ hasText: /^(Start|Run|実行)$/ }).first();
                    const can = await until(page, async () => (await start.count()) > 0, 3000, 250);
                    if (can) return true;
                    const text = await bodyText(page);
                    const reason = /送りません|確定していません/.test(text) ? text.match(/[^\n]*(送りません|確定していません)[^\n]*/)?.[0] : null;
                    return `実行できない。画面の理由：「${reason ?? 'なし'}」（どうすれば動くかは言っていない）`;
                },
            },
        },
        {
            check: {
                desc: '実行 → 確認に「舵角センサ（0x57）にも」が出て、実行してもエラーにならない',
                run: async (page) => {
                    const start = page.locator('button.rounded-full:not([disabled])').filter({ hasText: /^(Start|Run|実行)$/ }).first();
                    if ((await start.count()) === 0) return '実行のボタンが無いので実行できない';
                    await start.click();
                    const said = await until(page, async () => /舵角センサ（0x57）にも/.test(await bodyText(page)), 3000, 250);
                    if (!said) return '確認の画面が、舵角センサ（0x57）にも送ることを言わない';
                    if (!(await confirmRun(page))) return '確認が出ない';
                    await page.waitForTimeout(2000);
                    const s = await tool(page, 'monitoring_status');
                    return !s.error ? true : `エラー：${s.error}`;
                },
            },
        },
        { ui: 'click', selector: 'button[title="COMMS LOG"]', settle: 500, means: '>_ を開く' },
        {
            check: {
                desc: '>_ に、0x57 への IDENT、舵角センサ（lws5、0x57）へ送った電文と答え、DSC への 6 通目までが残る',
                run: async (page) => {
                    const text = await bodyText(page);
                    if (!/IDENT 57 04 00 53/.test(text)) return '0x57 への IDENT が >_ に無い';
                    if (!/to lws5 at 0x57\)\s*\n?[^\n]*bytes \(lws5\)/.test(text)) return '舵角センサへの電文と答えが >_ に無い';
                    return /\[6\/6\][^\n]*\n?[^\n]*bytes/.test(text) ? true : 'DSC への 6 通目の答えが >_ に無い';
                },
            },
        },
        { shot: 's02-done' },
        {
            ai: 'monitoring_catalog',
            args: { module: 'dsc_mk60', query: 'LENKWINKEL' },
            means: '（参考）DSC MK60 の舵角の較正（LENKWINKEL_DSC_ABGLEICHEN）も、送れるかと理由が分かる',
            expect: (r) => {
                const j = (r?.jobs ?? []).find((x) => x.job === 'LENKWINKEL_DSC_ABGLEICHEN');
                if (!j) return `ジョブが無い: ${JSON.stringify(r).slice(0, 200)}`;
                return j.mayRunNow || j.reason ? true : JSON.stringify(j).slice(0, 200);
            },
        },
    ]),
};

export default scenario;
