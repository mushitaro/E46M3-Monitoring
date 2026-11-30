import { connectPractice, tool } from './_lib.mjs';

/**
 * DSC MK60 (operator, 2026-11-10: "read the DSC's faults first"). The car's DSC is a Conti/Teves MK60,
 * which speaks KWP2000-shaped frames on the DS2 line (wire 0xB8, target 0x29). It is read on its screen
 * and in the all-module scan, parked and moving alike (operator, 2026-11-12; the first version read it
 * parked only). Its answer is read by its own FS_LESEN (DSC_MK60.prg) replayed on the bytes that came
 * back (operator, 2026-11-13: read with the SGBD's own table), the bytes kept, and nothing but its
 * identity and fault read is ever sent to it.
 */
/** One all-module scan, waited for: the DSC MK60's row and the DME's, or what went wrong. */
async function scanned(page) {
    // The scan that was on the screen before this one is not this one's answer.
    const before = (await tool(page, 'monitoring_status')).scan?.at ?? null;
    const r = await tool(page, 'monitoring_scan');
    if (!r?.started) return JSON.stringify(r);
    let done = false;
    for (let i = 0; i < 240 && !done; i++) {
        await page.waitForTimeout(500);
        const s = await tool(page, 'monitoring_status');
        done = s.scan?.running === false && s.scan.at !== before;
    }
    if (!done) return 'scan did not end in 2 minutes';
    const f = await tool(page, 'monitoring_faults');
    const rows = (f?.faults ?? f)?.scan?.modules ?? [];
    const of = (id) => rows.find((x) => x.modules?.some((m) => m.id === id));
    return { mk60: of('dsc_mk60'), dme: of('mss54') };
}

/** The MK60's answer read to its end by its own FS_LESEN: 0x5D90 (= 23952), the wheel-speed sensor, with its kind. */
const bySgbd = (f) => {
    const read = f?.sgbdRead;
    const one = read?.faults?.find((x) => x.location === 0x5d90);
    return read?.complete === true && read.sgbd === 'dsc_mk60' && one && /Drehzahlfuehler/.test(one.text ?? '') && one.kinds?.length > 0 && !f.estimated;
};

const scenario = {
    id: 'S14',
    title: 'DSC MK60：停車中に故障を読む → MK60 自身の SGBD の読み方で表示 → 走行中も読める → 全モジュール読み取りでも走行中に読む',
    story:
        'AI が画面のモジュールを DSC MK60 に切り替え、停車中に故障を読む。模擬車の MK60 は 0x5D90（左前の回転センサ）を一件持っていて、' +
        '答えは MK60 自身の SGBD の故障読取（FS_LESEN）が読み、画面と AI の答えに SGBD の説明文と種類（記録のみ・警告灯）が出る。' +
        '走り出しても、読み直しは送られて同じ答えが返る。全モジュールの読み取りは、走行中でも MK60 を読んで、同じ読み方で返す。',
    car: { dmeFaults: [] },
    steps: [
        { say: 'DSC の故障を読んで' },
        ...connectPractice,
        {
            ai: 'monitoring_module',
            args: { module: 'dsc_mk60' },
            means: '画面のモジュールを DSC MK60 に（同じ口でつなぎ直す）',
            expect: (r) => (JSON.stringify(r).includes('dsc_mk60') ? true : JSON.stringify(r)),
        },
        { wait: 2500 },
        { ai: 'monitoring_status', means: '画面のモジュールが DSC MK60', expect: (r) => (r?.module?.id === 'dsc_mk60' && r.link === 'connected' ? true : JSON.stringify(r).slice(0, 200)) },
        {
            ai: 'monitoring_faults',
            args: { module: 'dsc_mk60', refresh: true },
            means: '停車中に読む：KWP の形の電文 b8 29 f1 04 18 02 ff ff 7e。答えは MK60 自身の FS_LESEN が最後まで読む',
            expect: (r) => {
                const f = r?.faults ?? r;
                const s = JSON.stringify(f);
                return bySgbd(f) && /b8 29 f1 04 18 02 ff ff 7e/.test(s) ? true : s.slice(0, 400);
            },
        },
        { screen: { desc: '画面：コード 0x5D90 と SGBD の説明文。推定の注記は出ない', has: ['0x5D90'], hasNot: ['MK60 の実車ではまだ確かめていません'] } },
        {
            check: {
                desc: '故障の「詳細」の、畳んだバイト（バイトを見る）を開くと、送った電文が出る',
                run: async (page) => {
                    // The bytes are in the fault's detail, in MULTI (design v20, M3): 「詳細」 first.
                    const row = page.locator('#narrow-list [data-fault="0x5D90"]:visible').first();
                    if ((await row.count()) > 0) await row.click();
                    await page.waitForTimeout(400);
                    const fold = page.locator('[data-fault-list] summary:has-text("バイトを見る")').first();
                    if ((await fold.count()) === 0) return '「バイトを見る」の畳みが無い';
                    await fold.click();
                    await page.waitForTimeout(300);
                    const t = (await page.evaluate(() => document.body.innerText)).toLowerCase();
                    await fold.click();
                    return t.includes('b8 29 f1 04 18 02 ff ff 7e') ? true : '開いても電文が無い';
                },
            },
        },
        { shot: 'faults' },
        { car: { speedKmh: 30 }, means: '走り出す' },
        {
            ai: 'monitoring_faults',
            args: { module: 'dsc_mk60', refresh: true },
            means: '走行中も読み直しが送られ、同じ読み方で返る',
            expect: (r) => {
                const f = r?.faults ?? r;
                const s = JSON.stringify(f);
                return bySgbd(f) && !/stationary/.test(s) ? true : s.slice(0, 400);
            },
        },
        {
            check: {
                desc: '走行中の全モジュールの読み取り：MK60 も読まれ、MK60 自身の FS_LESEN の読み方でバイトと一緒に返る。ほかも読まれる',
                run: async (page) => {
                    const m = await scanned(page);
                    if (typeof m === 'string') return m;
                    const s = JSON.stringify(m.mk60 ?? null);
                    return m.mk60?.outcome === 'answered' && bySgbd(m.mk60) && m.dme?.outcome === 'answered' ? true : JSON.stringify(m).slice(0, 500);
                },
            },
        },
        { car: { speedKmh: 0 }, means: '止まる' },
        {
            check: {
                desc: '停車中の全モジュールの読み取り：MK60 も読まれ、MK60 自身の FS_LESEN の読み方でバイトと一緒に返る',
                run: async (page) => {
                    const m = await scanned(page);
                    if (typeof m === 'string') return m;
                    const s = JSON.stringify(m.mk60 ?? null);
                    return m.mk60?.outcome === 'answered' && bySgbd(m.mk60) && /b8 29 f1 04 18 02 ff ff 7e/.test(s) ? true : s.slice(0, 500);
                },
            },
        },
        { ui: 'tab', name: 'DIAGNOSIS' },
        { screen: { desc: 'DIAGNOSIS は全モジュールの一覧', has: ['に読取'] } },
        { say: 'SMG を見せて' },
        {
            ai: 'monitoring_module',
            args: { module: 'smg2' },
            means: '読み取りのあとに、画面のモジュールを SMG II に',
            expect: (r) => (r?.switched === true ? true : JSON.stringify(r)),
        },
        { wait: 2500 },
        {
            ai: 'monitoring_status',
            means: 'タブは SMG II を、一覧ではなくモジュールとして見せている',
            expect: (r) => (r?.module?.id === 'smg2' && r.showing === 'module' ? true : JSON.stringify(r).slice(0, 300)),
        },
        // 2026-11-13：切り替えたと答えたのに、画面は全モジュールの一覧のままだった。
        { screen: { desc: '画面も SMG II に切り替わり、一覧は消えている', has: ['SMG II'], hasNot: ['に読取'] } },
        { shot: 'switched-after-scan' },
    ],
};

export default scenario;
