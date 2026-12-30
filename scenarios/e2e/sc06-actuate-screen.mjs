import { all, ask, pressAndTime, rowText, screenText, wire } from './_sc01-07.mjs';

/**
 * SC06 部品を動かす（画面）— SMG II の油圧ポンプ。docs/VIRTUAL-CAR-TESTS.md M1。
 * テスト用のビルドは実車につながらない。実車モードでつながっていない画面で札を見て（「練習から」は 2026-11-26 に
 * 無くなった）、PRACTICE で動かし、実車モードに戻って見る。実車で START → 実行（手順 7）は実車のみ（FINDINGS に書く）。
 * 時間切れで止まるところは、PRACTICE で確かめる。
 */
// 設計 v20（M7、2026-11-29）：値のあるジョブは名前つきの項目の行に分かれる。油圧ポンプを入れるのは一つの行。
const ITEM = 'STEUERN_STELLGLIED:HYDROPUMPE/AKTIV';
const START_FRAME = /^32 07 0c 05 01 00 3d$/;
const STOP_FRAME = /^32 07 0c 05 00 00 3c$/;

const row = (page) => page.locator(`li[data-row="${ITEM}"]`).first();

const scenario = {
    id: 'SC06',
    title: '部品を動かす（画面）：SMG II の油圧ポンプ — 実車モードに「練習から」は出ない → PRACTICE で「油圧ポンプを入れる」の RUN → 確認 → 動作中 → STOP → 実車モードでも出ない',
    story:
        '実車モード・停車で SMG II の ACTUATOR を開いても、油圧ポンプの行に「練習から」は出ない（2026-11-26 から練習はビルドが済ませる）。PRACTICE にして「油圧ポンプを入れる」の RUN を押すと、確認に何が動くか・前提・秒数が出る。' +
        '実行すると「動作中 残り n 秒」と STOP、結果欄に送信と応答。STOP で「止まった」。実車モードに戻っても「練習から」は出ない。実車では測ってから動き、時間切れで止まる。',
    steps: all([
        // 1. 実車モード・停車で、SMG II の ACTUATOR を開く
        { ui: 'module', value: 'smg2', means: 'SMG II を選ぶ（実車モード：PRACTICE は入れない）' },
        { ui: 'tab', name: 'ACTUATOR', settle: 1500 },
        {
            check: {
                desc: '手順 1：油圧ポンプを選んでも「練習から」の札は出ない（練習はビルドが済ませる。2026-11-26）。押せないなら、行の札がその理由を言う',
                run: async (page) => {
                    const r = row(page);
                    for (let i = 0; i < 20 && (await r.count()) === 0; i++) await page.waitForTimeout(250);
                    if ((await r.count()) === 0) return '「油圧ポンプを入れる」の行が無い';
                    const t = await rowText(r);
                    if (t.includes('練習から')) return `札：${t.replace(/\n/g, ' / ')}`;
                    return true;
                },
            },
        },
        { shot: 's01-no-practice-first' },
        // 2. PRACTICE にして、値を選ぶ
        { ui: 'practice' },
        { ui: 'click', text: 'CONNECT', settle: 2500, means: '練習の車につなぐ' },
        { ui: 'tab', name: 'ACTUATOR', settle: 800 },
        {
            check: {
                desc: '手順 2：油圧ポンプを入れる行は、選ぶ値が無く、停車中なら RUN が押せる（値の組の一覧から選ばない。設計 M7）',
                run: async (page) => {
                    const r = row(page);
                    if ((await r.locator('select').count()) > 0) return '値を選ぶ欄がある';
                    return (await r.locator('[data-test="tj-run"]').isEnabled()) ? true : 'RUN が押せない';
                },
            },
        },
        {
            check: {
                desc: '手順 2：部品ごとの項目が名前で並ぶ（番号ではない）：入れる・切る・位置で動かす',
                run: async (page) => {
                    const names = await page.locator('li[data-row^="STEUERN_STELLGLIED:"] [data-row-name]').allTextContents();
                    const want = ['油圧ポンプを入れる', '油圧ポンプを切る', 'クラッチの電磁弁を位置で動かす'];
                    const missing = want.filter((w) => !names.includes(w));
                    if (missing.length) return `無い：${missing.join('、')}`;
                    return names.some((l) => /0x[0-9A-F]{2}/i.test(l)) ? 'PIN の番号が混じる' : true;
                },
            },
        },
        {
            check: {
                desc: '手順 2：部品の名前が日本語で読める（「油圧ポンプ」。HYDROPUMPE のままでない）',
                run: async (page) => {
                    const name = await row(page).locator('[data-row-name]').innerText();
                    return name.includes('油圧ポンプ') ? true : `行の名前：${name}`;
                },
            },
        },
        // 3. START
        {
            check: {
                desc: '手順 3：RUN を押すと、1 秒以内に確認が出る（U1）',
                run: async (page, st) => {
                    const r = row(page);
                    st.runBox = await r.locator('[data-test="tj-run"]').boundingBox();
                    const ms = await pressAndTime(page, r.locator('[data-test="tj-run"]'));
                    await page.locator('[role=dialog]').first().waitFor({ timeout: 3000 });
                    st.dialog = await page.locator('[role=dialog]').first().innerText();
                    return ms !== null && ms <= 1000 ? true : `${ms} ms`;
                },
            },
        },
        { shot: 's03-confirm' },
        {
            check: {
                desc: '手順 3：確認に、何が動くか（油圧ポンプ）が出る',
                run: async (_page, st) => (/油圧ポンプ/.test(st.dialog ?? '') ? true : `確認：${(st.dialog ?? '').slice(0, 200)}`),
            },
        },
        {
            check: {
                desc: '手順 3：確認に、前提（停車・12 V 以上）が出る',
                run: async (_page, st) => {
                    const d = st.dialog ?? '';
                    const why = [];
                    if (!/停車/.test(d)) why.push('停車が無い');
                    if (!/12\s*V/.test(d)) why.push('「12 V 以上」が無い（「電圧」だけ）');
                    return why.length ? why.join('、') : true;
                },
            },
        },
        {
            check: {
                desc: '手順 3：確認に、止まるまでの秒数（このアプリが自分で止めるまで）が出る',
                run: async (_page, st) => {
                    const d = st.dialog ?? '';
                    return /\d+\s*秒(後|で|たつと)[^。\n]{0,8}止/.test(d) ? true : 'アプリが止めるまでの秒数が無い（SGBD の「最大60秒」「タイムアウト10秒」の文はある）';
                },
            },
        },
        {
            check: {
                desc: '手順 3：確認の読む順が「何が → いつまで → 押すと何が起きる」（D3-3）。何が（油圧ポンプ）が電文より先',
                run: async (_page, st) => {
                    const d = st.dialog ?? '';
                    const what = d.indexOf('油圧ポンプ');
                    const frame = d.search(/32 07 0c/);
                    return what >= 0 && (frame < 0 || what < frame) ? true : '電文（32 07 0c …）と SGBD の呼び出しが、何が動くかより先に出る';
                },
            },
        },
        // 4. 実行
        {
            check: {
                desc: '手順 4：実行すると、始めの電文が車に届き、動作中になる',
                run: async (page, st) => {
                    const dialog = page.locator('[role=dialog]').first();
                    for (const box of await dialog.locator('input[type=checkbox]').all()) await box.check();
                    st.t0 = Date.now();
                    await page.locator('[data-test="gate-run"]').click();
                    await page.waitForTimeout(1200);
                    const heard = await wire(page, st.t0);
                    const t = await rowText(row(page));
                    if (!heard.some((h) => START_FRAME.test(h))) return `始めの電文が無い：${heard.join(' | ')}`;
                    return /残り\s*\d+\s*秒/.test(t) ? true : `行：${t.replace(/\n/g, ' / ')}`;
                },
            },
        },
        { shot: 's04-running' },
        {
            check: {
                desc: '手順 4：「動作中 残り n 秒」と STOP が見える（U4：何が・残り秒数・STOP）',
                run: async (page) => {
                    const t = await screenText(page);
                    const why = [];
                    if (!/残り\s*\d+\s*秒/.test(t)) why.push('残り秒数が無い');
                    if (!(await row(page).locator('[data-test="tj-stop"]').isEnabled())) why.push('STOP が押せない');
                    if (!/油圧ポンプ/.test(await page.locator('#narrow-visu').innerText())) why.push('何が動いているか（油圧ポンプ）が右の窓に無い');
                    return why.length ? why.join('、') : true;
                },
            },
        },
        {
            check: {
                // Design v20 M7-12 (owner OK, 2026-11-29): MULTI no longer prints the frame sent and the answer; the
                // bytes are in >_, said in Japanese with the module's name (N4-5, N4-6). The send and its answer
                // are read there.
                desc: '手順 4：送ったことと答えが >_ に「SMG II · … バイト」で残る（設計 M7-12・N4-6）',
                run: async (page) => {
                    await page.locator('button[aria-label="COMMS LOG"]:visible').first().click();
                    await page.locator('[data-log-panel]').waitFor({ timeout: 3000 }).catch(() => {});
                    const t = (await page.locator('[data-log-panel]').first().innerText().catch(() => '')).replace(/\s+/g, ' ');
                    await page.keyboard.press('Escape');
                    await page.waitForTimeout(200);
                    return /SMG II · \d+ バイト/.test(t) ? true : `>_ に送受の行が無い：${t.slice(0, 300)}`;
                },
            },
        },
        // 5. STOP
        {
            check: {
                desc: '手順 5：STOP で止めの電文が届き、動作中の表示が消える',
                run: async (page, st) => {
                    const t0 = Date.now();
                    const before = st.runBox;
                    await row(page).locator('[data-test="tj-stop"]').click();
                    await page.waitForTimeout(1200);
                    st.afterStop = await screenText(page);
                    const after = await row(page).locator('[data-test="tj-run"]').boundingBox();
                    const heard = await wire(page, t0);
                    const why = [];
                    if (!heard.some((h) => STOP_FRAME.test(h))) why.push(`止めの電文が無い：${heard.join(' | ')}`);
                    if (/残り\s*\d+\s*秒/.test(await rowText(row(page)))) why.push('作動中のまま');
                    if (before && after && (Math.abs(before.x - after.x) > 1 || Math.abs(before.y - after.y) > 1)) why.push(`RUN の位置が動いた（U7）：${JSON.stringify([before, after])}`);
                    return why.length ? why.join('、') : true;
                },
            },
        },
        {
            check: {
                desc: '手順 5：「止まった」と出る（U4：止まったら「止まった」が残る）',
                run: async (_page, st) => (/止まりました|止めました|停止しました|止まった|止めた/.test(st.afterStop ?? '') ? true : '「止まった」が出ない（「作動中のものはありません」だけ）'),
            },
        },
        { shot: 's05-stopped' },
        // 時間切れ（PRACTICE で確かめる）
        {
            check: {
                desc: '手順 7（PRACTICE で）：もう一度動かすと、自分で止まり「時間切れで止まった」と出る（合格は 10 秒）',
                run: async (page) => {
                    const r = row(page);
                    await r.locator('[data-test="tj-run"]').click();
                    const dialog = page.locator('[role=dialog]').first();
                    await dialog.waitFor({ timeout: 3000 });
                    for (const box of await dialog.locator('input[type=checkbox]').all()) await box.check();
                    const t0 = Date.now();
                    await page.locator('[data-test="gate-run"]').click();
                    let off = null;
                    while (Date.now() - t0 < 75000) {
                        await page.waitForTimeout(1000);
                        if (!/残り\s*\d+\s*秒/.test(await rowText(r))) {
                            off = Date.now() - t0;
                            break;
                        }
                    }
                    // The row clears first. A stop that falls on the 2 s speed read goes behind it and the
                    // rest between two modules (carLink REST_MS), up to some 0.2 s later.
                    let heard = await wire(page, t0);
                    for (let i = 0; i < 10 && !heard.some((h) => STOP_FRAME.test(h)); i++) {
                        await page.waitForTimeout(100);
                        heard = await wire(page, t0);
                    }
                    const t = await screenText(page);
                    const why = [];
                    if (off === null) why.push('75 秒たっても止まらない');
                    else if (off > 12000) why.push(`止まったのは ${Math.round(off / 1000)} 秒後（合格は 10 秒）`);
                    if (!heard.some((h) => STOP_FRAME.test(h))) why.push('止めの電文が無い');
                    if (!/時間切れ/.test(t)) why.push('「時間切れで止まった」が出ない');
                    return why.length ? why.join('、') : true;
                },
            },
        },
        { shot: 's07-timeout' },
        // 6. 実車モードに戻る
        { ui: 'click', text: 'DISCONNECT', settle: 1500, means: '練習の車を離す' },
        { ui: 'practice', means: 'PRACTICE を外す（実車モード）' },
        { ui: 'tab', name: 'ACTUATOR', settle: 800 },
        {
            check: {
                desc: '手順 6：実車モードで同じ行に「練習から」の札が出ない',
                run: async (page) => {
                    const r = row(page);
                    for (let i = 0; i < 20 && (await r.count()) === 0; i++) await page.waitForTimeout(250);
                    const t = await rowText(r);
                    return t.includes('練習から') ? `札が残る：${t.replace(/\n/g, ' / ')}` : true;
                },
            },
        },
        { shot: 's06-vehicle-mode' },
        {
            check: {
                desc: '台帳に「練習で動かした」が残る（AI からも読める）',
                run: async (page, st) => {
                    const l = await ask(page, st, 'monitoring_ledger', { module: 'smg2' });
                    const rec = (l.records ?? []).find((x) => x.id.startsWith('smg2:STEUERN_STELLGLIED'));
                    return rec ? true : `台帳に STEUERN_STELLGLIED が無い：${JSON.stringify(l).slice(0, 300)}`;
                },
            },
        },
    ]),
};

export default scenario;
