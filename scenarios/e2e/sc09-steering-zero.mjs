import { always, bodyText, confirmRun, tool, until } from './_owner.mjs';
import { logText } from './_lib.mjs';

/**
 * SC09（docs/VIRTUAL-CAR-TESTS.md M1）：調整（画面）— 舵角のゼロ点。
 * ADAPTATION の舵角のゼロ点の行は「停車中」と言い、その行で実行すると前提（ハンドルをまっすぐ）と 0x57 の読み返しが出て、応答 OK。
 * 後期 M3 の練習の車では、舵角のゼロ点は DSC（0x56、DSC_E46）の ABGLEICH_LWS_AQ_SENSOREN（舵角センサに直接アクセスしゼロ点較正）。
 * このジョブは自分のコードで舵角センサ（0x57）にも 2 通送る。0x57 が IDENT に答えたときだけそこへ送り、読み返しが
 * 舵角センサとアドレスを言う（運営者の決定 D1、2026-11-29。T5）。
 */
const JOB = 'ABGLEICH_LWS_AQ_SENSOREN';

const scenario = {
    id: 'SC09',
    title: '調整（画面）：舵角のゼロ点 → 前提と 0x57 の読み返し → 実行 → 応答 OK と 0x57 への電文',
    story:
        '停車中、オーナーが PC で DSC を選んでつなぎ、ADAPTATION で舵角のゼロ点の行を選ぶ。行は「停車中」と言う。' +
        'その行で実行すると、確認が前提（ハンドルをまっすぐ）と舵角センサ（0x57）にも送ることを言い、応答 OK が出て、>_ に 0x57 への電文が残る。',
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
                desc: 'ADAPTATION に舵角のゼロ点の行があり、選べる（PR 4：調整はその行で実行する）',
                run: async (page) => {
                    const row = page.locator(`li[data-row="${JOB}"]`).first();
                    if ((await row.count()) === 0) return `ADAPTATION に ${JOB} の行が無い`;
                    if (!/舵角/.test(await row.innerText())) return `行の名前が舵角を言わない: ${(await row.innerText()).slice(0, 120)}`;
                    await row.locator('button[aria-pressed]').first().click();
                    await page.waitForTimeout(400);
                    return true;
                },
            },
        },
        {
            check: {
                desc: '行は「停車中」と言い、Run が押せる。AI の status の行も同じ（T7）',
                run: async (page) => {
                    const row = page.locator(`li[data-row="${JOB}"]`).first();
                    const text = await row.innerText();
                    if (!/停車中/.test(text)) return `行が「停車中」と言わない: ${text.slice(0, 160)}`;
                    if (await row.locator('button:has-text("Run")').first().isDisabled()) return 'Run が押せない';
                    const s = await tool(page, 'monitoring_status', { tab: 'adaptation', filter: 'ABGLEICH_LWS' });
                    const r = (s?.rows?.list ?? []).find((x) => x.job === JOB);
                    return r?.when === 'parked' ? true : `status の行: ${JSON.stringify(s?.rows ?? s).slice(0, 240)}`;
                },
            },
        },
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
        {
            check: {
                desc: '行の Run → 確認に前提（ハンドルをまっすぐ）と「舵角センサ（0x57）にも」が出て、実行してもエラーにならない',
                run: async (page) => {
                    await page.locator(`li[data-row="${JOB}"] button:has-text("Run")`).first().click();
                    const said = await until(page, async () => /舵角センサ（0x57）にも/.test(await bodyText(page)), 3000, 250);
                    if (!said) return '確認の画面が、舵角センサ（0x57）にも送ることを言わない';
                    if (!/まっすぐ/.test(await bodyText(page))) return '確認の画面が、前提（ハンドルをまっすぐ）を言わない';
                    if (!(await confirmRun(page))) return '確認が出ない';
                    await page.waitForTimeout(2000);
                    const s = await tool(page, 'monitoring_status');
                    return !s.error ? true : `エラー：${s.error}`;
                },
            },
        },
        { shot: 's01-preconditions' },
        { ui: 'click', selector: 'button[title="COMMS LOG"]', settle: 500, means: '>_ を開く' },
        {
            check: {
                desc: '>_ に、0x57 への IDENT、舵角センサ（lws5、0x57）へ送った電文と答え、DSC への 6 通目までが残る（バイトは行を開くと出る）',
                run: async (page) => {
                    const text = await logText(page);
                    if (!/IDENT 57 04 00 53/.test(text)) return '0x57 への IDENT が >_ に無い';
                    if (!/to lws5 at 0x57\)\s*\n?[^\n]*bytes \(lws5\)/.test(text)) return '舵角センサへの電文と答えが >_ に無い';
                    // The answer's line reads 「DSC · 0 バイト」 in Japanese (lib/logWords), 「0 bytes」 in English.
                    return /\[6\/6\][^\n]*\n?[^\n]*(bytes|バイト)/.test(text) ? true : 'DSC への 6 通目の答えが >_ に無い';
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
