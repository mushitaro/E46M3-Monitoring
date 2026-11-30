import { connectPractice, scanAndWait, tool } from './_lib.mjs';

/**
 * 要望 #14（2026-11-28 朝の走行）：SMG II の故障 0xB2 が、SGBD の名前（F_UW1_TEXT…）と独語と数の羅列で出た。
 * 故障表示の作り直し（PR 5）のあと、同じ故障が「六つの問い」で、画面（DIAGNOSIS・ALL MODULES・MEMORY）と
 * AI の答えの両方に、同じ形で出ることを確かめる。
 *
 * 練習の車の SMG II の故障読取の答え（`32 05 04 01`）は、エンジンの `PRACTICE_SMG2_SAFETY_LEVEL3`
 * （packages/monitoring-engine/src/practiceCar.ts）と同じバイト。SMG II 自身の FS_LESEN がこれを、
 * 0xB2「安全コンセプト レベル3」、173,480 km、17 °C、11.35 V、MU の故障コード 5、MU のリセット 1 回と読む
 * （faultEntry.test.ts が同じバイトをジョブで確かめる）。
 */
const RECORD = [0x43, 0xc4, 0x00, 0x41, 0x01, 0xc6, 0x00, 0x05, 0x00, 0x00, 0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x00, 0x00, 0x00];
const SMG2_B2 = [0x01, 0xb2, 0x80, 0x00, ...RECORD, ...RECORD, ...RECORD, 0x00, 0x00];

/** The screen's text with its no-break spaces as spaces. */
const screen = async (page) => (await page.evaluate(() => document.body.innerText)).replace(/[\s ]+/g, ' ');

/** What a person must read on the screen for this fault, and what must not stand where a person reads. */
const SEEN = ['0xB2', '安全コンセプト レベル3', '173,480 km', '外気温', '17 °C', '11.35 V', '故障コード MU', '散発'];
const UNSEEN = ['F_UW', 'F_HFK', '32 05 04 01'];

function sixOk(f) {
    if (!f) return 'no fault';
    const why = [];
    if (f.code !== '0xB2') why.push(`code ${f.code}`);
    if (f.textJa !== '安全コンセプト レベル3') why.push(`textJa ${f.textJa}`);
    if (f.text !== 'Sicherheitskonzept Ebene 3') why.push(`text ${f.text}`);
    if (!(f.when?.[0]?.value === 173480 && f.when[0].unit === 'km')) why.push(`when ${JSON.stringify(f.when?.[0])}`);
    const c = (ja) => (f.conditions ?? []).find((x) => x.record === 1 && x.nameJa === ja);
    if (!(c('外気温')?.value === 17 && c('外気温').unit === '°C' && c('外気温').sgbd === 'Umgebungstemperatur')) why.push(`外気温 ${JSON.stringify(c('外気温'))}`);
    if (!(c('電源電圧 UBATT')?.value === 11.35 && c('電源電圧 UBATT').unit === 'V')) why.push(`電圧 ${JSON.stringify(c('電源電圧 UBATT'))}`);
    if (c('故障コード MU')?.value !== 5) why.push(`MU ${JSON.stringify(c('故障コード MU'))}`);
    if (f.count !== 1) why.push(`count ${f.count}`);
    if (f.present !== null || f.stateJa !== 'SGBD は言っていない') why.push(`present ${f.present} ${f.stateJa}`);
    if (f.sporadic !== true) why.push(`sporadic ${f.sporadic}`);
    const s = JSON.stringify(f);
    if (/F_UW|F_HFK/.test(s)) why.push('SGBD の結果の名前が答えに残る');
    if ('severity' in f || 'values' in f) why.push('重要度か結果の羅列が答えにある');
    return why.length ? why.join('、') : true;
}

const scenario = {
    id: 'S34',
    title: 'SMG II の故障 0xB2：六つの問いで、画面と AI の答えが同じことを言う（DIAGNOSIS・ALL MODULES・MEMORY）',
    story:
        '2026-11-28 朝の SMG II の故障 0xB2 を練習の車に入れる。AI が SMG II を読むと、答えは「何が・今か過去か・いつ・条件・何回・印」の形で、' +
        'SGBD の結果の名前は人の読む所に無い。DIAGNOSIS には同じ故障が日本語の名前と 173,480 km・17 °C・11.35 V つきで出て、バイトは畳まれている。' +
        '全モジュールの読み取りで 0x32 を開いても、保存した記録を開いても、同じ部品で同じことが出る。重要度はどこにも無い。',
    car: { moduleFaults: { 0x32: SMG2_B2 } },
    steps: [
        { say: 'SMG の故障を見て' },
        ...connectPractice,
        {
            ai: 'monitoring_module',
            args: { module: 'smg2' },
            means: '画面のモジュールを SMG II に',
            expect: (r) => (JSON.stringify(r).includes('smg2') ? true : JSON.stringify(r).slice(0, 200)),
        },
        { wait: 2500 },
        {
            ai: 'monitoring_faults',
            args: { module: 'smg2', refresh: true },
            means: 'SMG II 自身の FS_LESEN で読む。答えは六つの問いの形',
            expect: (r) => {
                const f = (r?.faults ?? r)?.sgbdRead;
                if (!f || f.complete !== true) return JSON.stringify(r).slice(0, 300);
                return sixOk(f.faults?.[0]);
            },
        },
        { ai: 'monitoring_display', args: { show: 'diagnosis', pane: 'list' }, means: 'DIAGNOSIS を出す', expect: () => true },
        { wait: 800 },
        {
            check: {
                desc: 'DIAGNOSIS：0xB2 は一行で、いつ・条件は一覧に出さない。「詳細」で右の窓に六つの問い（設計 v20、M2・M3）',
                run: async (page) => {
                    const row = page.locator('#narrow-list [data-fault="0xB2"]:visible').first();
                    if ((await row.count()) === 0) return '0xB2 の行が無い';
                    const list = (await page.locator('#narrow-list').innerText()).replace(/[\s ]+/g, ' ');
                    if (list.includes('173,480 km')) return '一覧に詳細が出ている';
                    await row.getByText('詳細', { exact: true }).click();
                    await page.waitForTimeout(500);
                    return (await page.locator('#narrow-visu [data-fault-detail="0xB2"]').count()) > 0 ? true : '右の窓に詳細が無い';
                },
            },
        },
        {
            check: {
                desc: 'DIAGNOSIS：0xB2 が日本語の名前と、いつ・条件（単位つき）で読める。SGBD の結果の名前と 16 進は人の読む所に無い（バイトは畳む）',
                run: async (page) => {
                    const t = await screen(page);
                    const missing = SEEN.filter((x) => !t.includes(x));
                    const present = UNSEEN.filter((x) => t.includes(x));
                    if (missing.length || present.length) return `無い：${missing.join('、') || 'なし'}／ある：${present.join('、') || 'なし'}`;
                    return (await page.locator('[data-fault-list] summary:has-text("バイトを見る")').count()) > 0 ? true : '「バイトを見る」の畳みが無い';
                },
            },
        },
        {
            check: {
                desc: '畳んだバイトを開くと、送った電文と返ったバイトが出る（記録からは消さない、K4）',
                run: async (page) => {
                    await page.locator('[data-fault-list] summary:has-text("バイトを見る")').first().click();
                    await page.waitForTimeout(300);
                    const t = await screen(page);
                    await page.locator('[data-fault-list] summary:has-text("バイトを見る")').first().click();
                    return t.includes('32 05 04 01') ? true : '開いても電文が無い';
                },
            },
        },
        { screen: { desc: '重要度は出さない（D5）', hasNot: ['重要度'] } },
        { shot: 'smg2-fault-diagnosis' },
        ...scanAndWait,
        {
            check: {
                desc: '全モジュール：0x32 の答えも同じ形',
                run: async (page, st) => {
                    const f = await tool(page, 'monitoring_faults');
                    const mods = f?.faults?.scan?.modules ?? f?.scan?.modules ?? [];
                    const smg = mods.find((m) => m.address === '0x32');
                    st.scanSmg = smg;
                    return sixOk(smg?.sgbdRead?.faults?.[0]);
                },
            },
        },
        {
            check: {
                desc: '全モジュールの一覧で 0x32 を開くと、DIAGNOSIS と同じ部品で同じことが出る',
                run: async (page) => {
                    await tool(page, 'monitoring_display', { show: 'diagnosis', pane: 'list' });
                    await page.waitForTimeout(600);
                    const row = page.locator('li button:has-text("0x32")').first();
                    if ((await row.count()) === 0) return '0x32 の行が無い';
                    await row.click();
                    await page.waitForTimeout(600);
                    await page.locator('#narrow-list [data-fault="0xB2"]:visible').first().click();
                    await page.waitForTimeout(500);
                    const t = await screen(page);
                    const missing = SEEN.filter((x) => !t.includes(x));
                    const present = UNSEEN.filter((x) => t.includes(x));
                    return missing.length || present.length ? `無い：${missing.join('、') || 'なし'}／ある：${present.join('、') || 'なし'}` : true;
                },
            },
        },
        { shot: 'smg2-fault-scan' },
        { ai: 'monitoring_save', args: { confirmed: true }, means: '保存する', expect: (r) => (r?.saved ? true : JSON.stringify(r).slice(0, 200)) },
        {
            check: {
                desc: 'MEMORY：保存した記録を開くと、同じ部品で同じ故障が出る（バイトは記録に残り、畳まれている）',
                run: async (page) => {
                    const list = await tool(page, 'monitoring_sessions');
                    const pick = list?.saved?.[0];
                    if (!pick) return `保存した記録が無い：${JSON.stringify(list).slice(0, 200)}`;
                    const r = await tool(page, 'monitoring_session', { action: 'open', record: pick.id });
                    await page.waitForTimeout(1200);
                    const opened = page.locator('li button:has-text("0x32")').first();
                    if (await opened.count()) await opened.click();
                    await page.waitForTimeout(800);
                    const fault = page.locator('[data-fault="0xB2"]:visible').first();
                    if (await fault.count()) await fault.click();
                    await page.waitForTimeout(500);
                    const t = await screen(page);
                    const missing = SEEN.filter((x) => !t.includes(x));
                    const present = UNSEEN.filter((x) => t.includes(x));
                    if (missing.length || present.length) return `無い：${missing.join('、') || 'なし'}／ある：${present.join('、') || 'なし'}（${JSON.stringify(r).slice(0, 120)}）`;
                    return (await page.locator('[data-fault-list] summary:has-text("バイトを見る")').count()) > 0 ? true : '記録に畳んだバイトが無い';
                },
            },
        },
        { shot: 'smg2-fault-memory' },
    ],
};

export default scenario;
