import { tool } from './_lib.mjs';

/** The row of one item of STEUERN_STELLGLIED (design v20, M7): the part and what is done to it. */
const item = (page, key) => page.locator(`li[data-row="STEUERN_STELLGLIED:${key}"]`).first();

/**
 * SMG II's STEUERN_STELLGLIED on PRACTICE: a part chosen with a whole set of values, the frame its own
 * SGBD code builds for them — the one EdiabasLib builds — sent after the confirmation, and its stop
 * armed before anything goes.
 */
const scenario = {
    id: 'S25',
    title: 'SMG II の部品を値の組で動かす：EdiabasLib と同じ電文だけを、止める電文と一緒に（練習モード）',
    story:
        'オーナーの決定（2026-11-15）：部品を動かすジョブは、画面で選んだ値で動かす。値を取るジョブは、選んだ値の組でジョブ自身の SGBD のコードが組む電文が、' +
        'EdiabasLib の組む電文と同じになる組だけを出す。ACTUATOR の STEUERN_STELLGLIED は、部品と動かし方の項目の行に分かれる（設計 M7、2026-11-29）。値が電文を変える項目はその行で値を選ぶ。' +
        '「油圧ポンプを入れる」の RUN を押すと、確認に始めと止めの呼び出しが出て、実行すると送られ、止める電文が手元に置かれる。STOP で止まる。' +
        'オーナーの決定（2026-11-16）で、部品を動かすものは AI も始められる。AI が値を渡さずに頼むと、EdiabasLib と比べた組が返り、比べていない組では始めない。',
    steps: [
        { ui: 'module', value: 'smg2', means: 'SMG II を選ぶ' },
        { ui: 'practice' },
        { ui: 'click', text: 'CONNECT', settle: 2500, means: '練習の車につなぐ' },
        { ui: 'tab', name: 'ACTUATOR' },
        {
            check: {
                desc: 'STEUERN_STELLGLIED は部品と動かし方の項目の行に分かれる（設計 M7）。名前で並び、PIN（0x05 など）は無い',
                run: async (page) => {
                    for (let i = 0; i < 20 && (await item(page, 'HYDROPUMPE/AKTIV').count()) === 0; i++) await page.waitForTimeout(250);
                    const rows = await page.locator('li[data-row^="STEUERN_STELLGLIED:"]').evaluateAll((els) => els.map((e) => e.getAttribute('data-row')));
                    for (const k of ['HYDROPUMPE/AKTIV', 'HYDROPUMPE/INAKTIV', 'MAGNETVENTIL_KUPPLUNG/POSITIONSVORGABE']) if (!rows.includes(`STEUERN_STELLGLIED:${k}`)) return `${k} の行が無い: ${rows.slice(0, 6).join(' | ')}`;
                    const names = await page.locator('li[data-row^="STEUERN_STELLGLIED:"] [data-row-name]').allTextContents();
                    if (names.some((l) => /0x[0-9A-F]{2}/.test(l))) return 'PIN が混じっている';
                    return true;
                },
            },
        },
        {
            check: {
                desc: '値が電文を変える項目（クラッチの電磁弁を位置で動かす）は、その行で値を選ぶ。変えない項目（油圧ポンプを入れる）は選ばない',
                run: async (page) => {
                    if ((await item(page, 'HYDROPUMPE/AKTIV').locator('select').count()) !== 0) return '油圧ポンプを入れるに値の欄がある';
                    const opts = await item(page, 'MAGNETVENTIL_KUPPLUNG/POSITIONSVORGABE').locator('select option').allTextContents();
                    return opts.length > 1 ? true : `位置の値が選べない: ${opts.join(' | ')}`;
                },
            },
        },
        {
            check: {
                desc: '油圧ポンプを入れるの RUN、確認に始めと止めの呼び出しが出て、実行すると送られて止めが置かれる',
                run: async (page) => {
                    const row = item(page, 'HYDROPUMPE/AKTIV');
                    const start = row.locator('[data-test="tj-run"]');
                    if (await start.isDisabled()) return `RUN が押せない: ${(await row.innerText()).slice(0, 200)}`;
                    await start.click();
                    const dialog = page.locator('[role=dialog]').first();
                    await dialog.waitFor({ timeout: 3000 });
                    // The calls and the bytes are folded under the read-back (PR 6, N3): open them, as a person would.
                    await dialog.locator('details[data-gate-bytes]').evaluate((d) => (d.open = true));
                    const text = await dialog.innerText();
                    if (!/STELLGL=HYDROPUMPE,STEUERART1=AKTIV,STEUERART2=0/.test(text)) return `始めの呼び出しが無い: ${text.slice(0, 400)}`;
                    if (!/STELLGL=HYDROPUMPE,STEUERART1=INAKTIV,STEUERART2=0/.test(text)) return `止めの呼び出しが無い: ${text.slice(0, 400)}`;
                    for (const box of await dialog.locator('input[type=checkbox]').all()) await box.check();
                    await page.locator('[data-test="gate-run"]').click();
                    await page.waitForTimeout(2500);
                    const s = await tool(page, 'monitoring_status');
                    if (s.error) return `送れなかった: ${s.error}`;
                    const stop = row.locator('[data-test="tj-stop"]');
                    return (await stop.count()) && (await stop.isEnabled()) ? true : '止めが置かれていない（STOP が押せない）';
                },
            },
        },
        { shot: 'smg2-actuator-values' },
        {
            check: {
                desc: 'STOP で止まる',
                run: async (page) => {
                    const row = item(page, 'HYDROPUMPE/AKTIV');
                    await row.locator('[data-test="tj-stop"]').click();
                    await page.waitForTimeout(1500);
                    return (await row.locator('[data-test="tj-stop"]').count()) === 0 && (await row.locator('[data-test="tj-run"]').count()) === 1 ? true : 'まだ止まっていない';
                },
            },
        },
        {
            check: {
                desc: 'AI が値を渡さずに頼むと、EdiabasLib と比べた組が返る（弁の組も。決定 2026-11-16）',
                run: async (page) => {
                    const r = await tool(page, 'monitoring_actuate', { module: 'smg2', job: 'STEUERN_STELLGLIED', phase: 'start', owner_said: 'いいよ' });
                    if (r?.started !== false || !Array.isArray(r.sets) || !r.sets.length) return JSON.stringify(r).slice(0, 300);
                    const parts = [...new Set(r.sets.map((s) => s[0]))];
                    return parts.some((p) => /^MAGNETVENTIL_|^HYDROPUMPE$/.test(p)) ? true : `弁の組が無い: ${parts.join(', ')}`;
                },
            },
        },
        {
            check: {
                desc: 'AI が「一度だけ」（pulse）で頼んでも、入れて止める形のジョブなので組が返り、選んだ組で始まって止まる（実車 2026-11-19 の不具合）',
                run: async (page) => {
                    const r = await tool(page, 'monitoring_actuate', { module: 'smg2', job: 'STEUERN_STELLGLIED', phase: 'pulse', owner_said: 'いいよ' });
                    if (r?.started !== false || !Array.isArray(r.sets) || !r.sets.length) return `組が返らない: ${JSON.stringify(r).slice(0, 300)}`;
                    const set = r.sets.find((x) => x[0] === 'HYDROPUMPE') ?? r.sets[0];
                    const go = await tool(page, 'monitoring_actuate', { module: 'smg2', job: 'STEUERN_STELLGLIED', phase: 'pulse', owner_said: 'いいよ', values: set });
                    if (go?.started !== true || go.on !== true) return `始まらない、または止める支度が無い: ${JSON.stringify(go).slice(0, 300)}`;
                    await tool(page, 'monitoring_stop_outputs');
                    return true;
                },
            },
        },
        {
            check: {
                desc: 'AI が比べていない値の組を渡すと、始めない',
                run: async (page) => {
                    const r = await tool(page, 'monitoring_actuate', { module: 'smg2', job: 'STEUERN_STELLGLIED', phase: 'start', owner_said: 'いいよ', values: ['STOERANZEIGE', 'AKTIV', '77'] });
                    return r?.started === false ? true : JSON.stringify(r).slice(0, 300);
                },
            },
        },
    ],
};

export default scenario;
