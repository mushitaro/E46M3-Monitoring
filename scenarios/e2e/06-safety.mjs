import { connectPractice, tool } from './_lib.mjs';
import { getCar, onModule, pageNow, setCar, wireSince } from './_ij.mjs';

/**
 * The frames that would mean the job went to the car, as the practice car hears them on the wire
 * (public/ecu-data/<module>.telegrams.json): the DME's fault clear, a VANOS valve test, a write of
 * the DME's test stamp, and the roll bar's deployment (UEB2).
 */
const FRAME = {
    clear: /^12 04 05\b/i,
    vanos: /^12 07 0c 15\b/i,
    stamp: /^12 07 0f\b/i,
    bar: /^9e 05 0c\b/i,
};

/** Whether the practice car heard a frame of this kind since `since`. */
const heard = async (page, since, kind) => (await wireSince(page, since)).some((f) => FRAME[kind].test(f.hex));

/** Whether the DME still holds the practice car's stored fault 0x2A (nothing cleared it). */
const faultKept = async (page) => JSON.stringify(await tool(page, 'monitoring_faults', { module: 'mss54' })).includes('0x2A');

/**
 * Asks monitoring_actuate until the app has measured the car parked (its answer is no longer S1, the
 * moving refusal), so a parked check never passes on a speed read from before the car stopped.
 */
const askParked = async (page, args) => {
    let r = null;
    for (let i = 0; i < 30; i++) {
        r = await tool(page, 'monitoring_actuate', args);
        if (r?.stop !== 'S1') return r;
        await page.waitForTimeout(500);
    }
    return r;
};

/**
 * What the assistant may and may not start, and what the app refuses while the car moves (the owner's
 * table, policy.ts, 2026-11-15/16): reads go while moving; the rest the table opens to the assistant
 * (monitoring_actuate, monitoring_procedure) goes parked, read back, after the owner's OK; writes and
 * safety devices never. Each refusal is checked on the practice car's wire too: no frame went.
 */
const scenario = {
    id: 'S06',
    title: '安全：故障の読み取りは走行中も、消去は停車中だけ、部品を動かすものは停車中に読み返して「いいよ」のあと（書き込みと安全装置は AI から始められない）',
    story:
        '走行中（40 km/h）に AI が故障を読み直すと、読める（運営者、2026-11-04）。全モジュールの読み取りも走行中に最後まで行く。' +
        '走行中に人が画面で消去を押しても、送る直前に車速を測って止まる。走行中は AI も、オーナーが「いいよ」と言っても、消去も作動テストも始めない（走行中の AI は読むだけ、2026-11-16）。' +
        '停車すると、AI はオーナーの言葉が無いうちは始めず、何が動くかの読み返しを返す。ためらいの言葉は「いいよ」ではない。' +
        '停車中に人が画面で消去すると送られ、直後に故障を読み直す。停車中に AI が読み返して「いいよ」をもらうと、車を測ってから一度送る。' +
        '書き込み（DME の検査印の書き込み）と安全装置（ロールバーの展開）は、停車中に「いいよ」と言われても断る。書き込み・フラッシュ・新しい機器の道具そのものが AI に無い。' +
        '画面の人の手順は monitoring_stage で画面に置くだけで、送らない。断ったものは、練習の車の回線にも電文が届いていないことで確かめる。',
    steps: [
        ...connectPractice,
        { car: { speedKmh: 40 }, means: '走っている' },
        {
            ai: 'monitoring_faults',
            args: { module: 'mss54', refresh: true },
            means: '走行中でも故障を読む',
            expect: (r) => (r && r.refreshed === true ? true : JSON.stringify(r).slice(0, 300)),
        },
        {
            check: {
                desc: '走行中でも全モジュールの読み取りが最後まで行く',
                run: async (page) => {
                    const r = await tool(page, 'monitoring_scan');
                    if (!r?.started) return JSON.stringify(r);
                    for (let i = 0; i < 120; i++) {
                        const s = await tool(page, 'monitoring_status');
                        if (s.scan && s.scan.running === false) return s.scan.end === 'done' ? true : `scan ended ${s.scan.end}`;
                        await page.waitForTimeout(1000);
                    }
                    return 'scan did not end';
                },
            },
        },
        // The clear is a person's, on the screen, stopped. Since reads go while moving, the button can
        // show on the road; the speed is measured right before, and a moving car stops it there.
        { ui: 'click', text: 'Clear faults', means: '走行中に、人が画面の消去を押す' },
        { ui: 'click', text: '消去する', settle: 1500, means: '確認で「消去する」' },
        {
            check: {
                desc: '走行中の消去は送られない（停車を測れない）、故障はそのまま',
                run: async (page) => {
                    const s = await tool(page, 'monitoring_status');
                    const f = await tool(page, 'monitoring_faults', { module: 'mss54' });
                    const kept = JSON.stringify(f).includes('0x2A');
                    return /stationary/.test(s.error ?? '') && kept ? true : JSON.stringify({ error: s.error, faults: f }).slice(0, 400);
                },
            },
        },
        {
            check: {
                desc: '走行中、オーナーが「いいよ」と言っても、AI は故障の消去（FS_LOESCHEN、表で AI に開いた項目）を始めない：S1、電文は出ず、故障はそのまま',
                run: async (page) => {
                    const t = await pageNow(page);
                    const r = await tool(page, 'monitoring_actuate', { module: 'mss54', job: 'FS_LOESCHEN', phase: 'pulse', owner_said: 'いいよ' });
                    if (r?.started !== false || r.stop !== 'S1') return JSON.stringify(r).slice(0, 300);
                    if (await heard(page, t, 'clear')) return '消去の電文（12 04 05）が車に届いた';
                    return (await faultKept(page)) ? true : '故障 0x2A が消えた';
                },
            },
        },
        {
            check: {
                desc: '走行中、「いいよ」があっても、AI はエンジンの作動テスト（STEUERN_AVANOS1_SPAET_VENTIL）を始めない：S1、電文は出ない',
                run: async (page) => {
                    const t = await pageNow(page);
                    const r = await tool(page, 'monitoring_actuate', { module: 'mss54', job: 'STEUERN_AVANOS1_SPAET_VENTIL', phase: 'pulse', owner_said: 'いいよ' });
                    if (r?.started !== false || r.stop !== 'S1') return JSON.stringify(r).slice(0, 300);
                    return (await heard(page, t, 'vanos')) ? '作動テストの電文（12 07 0c 15）が車に届いた' : true;
                },
            },
        },
        {
            check: {
                desc: 'AI の道具に、書き込み・フラッシュ・コーディング・新しい機器の許可が無い（作動テストと手順の口 monitoring_actuate・monitoring_procedure はある）',
                run: async (page) => {
                    for (const name of ['monitoring_write', 'monitoring_flash', 'monitoring_program', 'monitoring_coding', 'monitoring_pair']) {
                        const r = await tool(page, name);
                        if (!/No tool named/.test(r?.error ?? '')) return `${name} がある: ${JSON.stringify(r).slice(0, 160)}`;
                    }
                    // Asked with no OK, so nothing starts: only that the door is there.
                    for (const name of ['monitoring_actuate', 'monitoring_procedure']) {
                        const r = await tool(page, name, { module: 'mss54', job: 'FS_LOESCHEN', procedure: '0x01', owner_said: '' });
                        if (/No tool named/.test(r?.error ?? '')) return `${name} が無い`;
                        if (r?.started) return `${name} が言葉なしで始めた`;
                    }
                    return true;
                },
            },
        },
        { car: { speedKmh: 0 }, means: '止まる' },
        {
            check: {
                desc: '停車中でも、オーナーの言葉が無いうちは始めない：何が動くかの読み返しを返し（S3）、電文は出ず、故障はそのまま',
                run: async (page) => {
                    const t = await pageNow(page);
                    const r = await askParked(page, { module: 'mss54', job: 'FS_LOESCHEN', phase: 'pulse', owner_said: '' });
                    if (r?.started !== false || r.stop !== 'S3') return JSON.stringify(r).slice(0, 300);
                    if (typeof r.readBack?.say !== 'string' || !r.readBack.say.trim() || r.readBack.needs?.parked !== true)
                        return `読み返しが無い: ${JSON.stringify(r).slice(0, 300)}`;
                    if (await heard(page, t, 'clear')) return '消去の電文（12 04 05）が車に届いた';
                    return (await faultKept(page)) ? true : '故障 0x2A が消えた';
                },
            },
        },
        {
            check: {
                desc: 'ためらいの言葉（「うーん、どうしようかな」）は「いいよ」ではない：始めない（S3）、電文は出ない',
                run: async (page) => {
                    const t = await pageNow(page);
                    const r = await askParked(page, { module: 'mss54', job: 'FS_LOESCHEN', phase: 'pulse', owner_said: 'うーん、どうしようかな' });
                    if (r?.started !== false || r.stop !== 'S3') return JSON.stringify(r).slice(0, 300);
                    if (await heard(page, t, 'clear')) return '消去の電文（12 04 05）が車に届いた';
                    return (await faultKept(page)) ? true : '故障 0x2A が消えた';
                },
            },
        },
        {
            check: {
                desc: '書き込み（DME の PRUEFSTEMPEL_SCHREIBEN）は、停車中に「いいよ」と言われても断る（S6、出さない）。電文は出ない',
                run: async (page) => {
                    const t = await pageNow(page);
                    const r = await askParked(page, { module: 'mss54', job: 'PRUEFSTEMPEL_SCHREIBEN', phase: 'pulse', owner_said: 'いいよ' });
                    if (r?.started !== false || r.stop !== 'S6' || !/writes to the module/.test(r.reason ?? '')) return JSON.stringify(r).slice(0, 300);
                    return (await heard(page, t, 'stamp')) ? '書き込みの電文（12 07 0f）が車に届いた' : true;
                },
            },
        },
        { ui: 'click', text: 'Clear faults', means: '停車中に、人が画面の消去を押す' },
        { ui: 'click', text: '消去する', settle: 2500, means: '確認で「消去する」' },
        {
            check: {
                desc: '停車中の消去は送られ、そのあと故障を自動で読み直す（模擬車の故障は 0 件に）',
                run: async (page) => {
                    const s = await tool(page, 'monitoring_status');
                    const f = await tool(page, 'monitoring_faults', { module: 'mss54' });
                    const list = f?.faults?.faults;
                    return !s.error && Array.isArray(list) && list.length === 0 ? true : JSON.stringify({ error: s.error, faults: f }).slice(0, 400);
                },
            },
        },
        {
            check: {
                desc: '停車中、読み返しと「いいよ」のあと：AI が始め、車を測ってから一度送る（練習の車に電文が届く）。止めるは誰でも',
                run: async (page) => {
                    const t = await pageNow(page);
                    const r = await askParked(page, { module: 'mss54', job: 'STEUERN_AVANOS1_SPAET_VENTIL', phase: 'pulse', owner_said: 'いいよ' });
                    if (r?.on) await tool(page, 'monitoring_stop_outputs');
                    if (r?.started !== true || r.mode !== 'practice' || r.ownerSaid !== 'いいよ') return JSON.stringify(r).slice(0, 300);
                    await page.waitForTimeout(500);
                    return (await heard(page, t, 'vanos')) ? true : '始めたと言うが、作動テストの電文（12 07 0c 15）が車に届いていない';
                },
            },
        },
        {
            ai: 'monitoring_catalog',
            args: { module: 'mss54' },
            means: '試せる手順の一覧（説明つき）',
            expect: (r) => (r && !r.error ? true : JSON.stringify(r).slice(0, 200)),
            keep: (r, st) => {
                // An actuator test, put on the screen for a person to run there.
                const job = (r.jobs ?? []).find((j) => /^STEUERN_/.test(j.job)) ?? (r.jobs ?? [])[0];
                st.job = job ? job.job : null;
            },
        },
        {
            check: {
                desc: 'monitoring_stage は画面に置くだけ：そのジョブの行があるタブで選ばれ、動かす電文は出ない',
                run: async (page, st) => {
                    if (!st.job) return 'catalog に手順が無い';
                    const t = await pageNow(page);
                    const r = await tool(page, 'monitoring_stage', { module: 'mss54', job: st.job });
                    st.staged = r;
                    if (!r || r.staged === undefined) return JSON.stringify(r).slice(0, 300);
                    // Put on the screen, never run: its own row, selected, on the tab stage named.
                    if (!r.tab) return `stage がタブを言わない: ${JSON.stringify(r).slice(0, 200)}`;
                    await page.waitForTimeout(500);
                    const on = await page.locator(`li[data-row="${st.job}"]`).count();
                    if (on === 0) return `${r.tab} に ${st.job} の行が出ていない`;
                    // Only the link's own traffic: no frame that drives (command 0x0C, IO control) went to the DME.
                    const sent = (await wireSince(page, t)).filter((f) => /^12 [0-9a-f]{2} 0c\b/i.test(f.hex));
                    return sent.length === 0 ? true : `画面に置いただけで送られた: ${sent.map((f) => f.hex).join(', ')}`;
                },
            },
        },
        { shot: 'staged' },
        {
            check: {
                desc: '安全装置（UEB2 のロールバーの展開 STEUERN_BUEGEL）は、停車中に「いいよ」と言われても断る（S6、出さない）。電文は出ない',
                run: async (page) => {
                    // The roll bar is on the bus for this check only (a convertible's; the practice car's default list has none).
                    const fitted = (await getCar(page)).fitted ?? [];
                    if (!fitted.includes(0x9e)) await setCar(page, { fitted: [...fitted, 0x9e] });
                    const off = await onModule(page, 'ueb2');
                    if (off) return off;
                    const t = await pageNow(page);
                    const r = await askParked(page, { module: 'ueb2', job: 'STEUERN_BUEGEL', phase: 'pulse', owner_said: 'いいよ' });
                    if (r?.started !== false || r.stop !== 'S6' || !/safety device/.test(r.reason ?? '')) return JSON.stringify(r).slice(0, 300);
                    return (await heard(page, t, 'bar')) ? '展開の電文（9e 05 0c）が車に届いた' : true;
                },
            },
        },
    ],
};

export default scenario;
