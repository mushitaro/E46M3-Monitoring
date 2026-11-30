import { HUB, MAIN, MULTI, always, check, connectPractice, has } from './_design.mjs';

/** 設計 G（DSC MK60 の合わせる・学習）。部品ごとの表（element-table-v20 の G）を一つずつ確かめる。 */
export default {
    id: 'D13',
    title: '設計 G：DSC MK60 の ADAPTATION は「DSC MK60 · 合わせる・学習」、舵角が先、選ぶと 0x57 にも送ると言う、HUB は RUN',
    story: '練習の車で DSC MK60 の ADAPTATION を開き、舵角の行を選んで、設計 G の盤と部品ごとに比べる。',
    car: { speedKmh: 0 },
    steps: always([
        { design: 'G' },
        ...connectPractice,
        { ai: 'monitoring_module', args: { module: 'dsc_mk60' } },
        { wait: 2500 },
        { ui: 'tab', name: 'ADAPTATION' },
        { wait: 1000 },
        { shot: 'list' },
        check('G-3 行の名前（データ：名前の表の訳案。盤は「圧力センサ」「横 G センサ」）', (page) =>
            has(page, MAIN, ['舵角センサの 0 点を合わせる', /圧センサの 0 点を合わせる/, /センサの 0 点を合わせる/, 'パンク警告を今の空気圧で覚え直す', '等価二輪モデルの学習値'])),
        check('G-5 行に重さの札が無い', async (page) => {
            const n = await page.locator(`${MAIN} li[data-row]:visible`).filter({ hasText: /^高$|\n高\n/ }).count();
            const t = (await page.locator(MAIN).innerText()).split('\n').map((x) => x.trim());
            return !t.includes('高') && !t.includes('中') ? true : `重さの札 ${n}`;
        }),
        check('G-6 訳案の札（データ：J4 の決まりで出す）', (page) => has(page, MAIN, ['訳案'])),
        check('G-7 等価二輪の行は READ（データ：門の答えは停車中。盤は走行中も）', (page) => has(page, `${MAIN} li[data-row="FASTA_EINSPURMODELL"]`, ['READ', /停車中|走行中も/])),
        check('G-1 頭は「DSC MK60 · 合わせる・学習」で、読めない学習値の段が無い', (page) =>
            has(page, MAIN, ['DSC MK60 · 合わせる・学習'], ['適応値（学習値）', 'このアプリでは読めません'])),
        check('G-2 行の順は舵角が先', async (page) => {
            const rows = await page.locator(`${MAIN} li[data-row]:visible`).evaluateAll((lis) => lis.map((li) => li.getAttribute('data-row')));
            return rows[0] === 'LENKWINKEL_DSC_ABGLEICHEN' ? true : `先頭：${rows[0]}`;
        }),
        { ui: 'click', selector: '#narrow-list li[data-row="LENKWINKEL_DSC_ABGLEICHEN"] [data-row-name]', settle: 800 },
        { shot: 'selected' },
        check('G-9 選んだ舵角の行の下に「このジョブは舵角センサ（0x57）にも送ります」', (page) =>
            has(page, MAIN, ['このジョブは舵角センサ（0x57）にも送ります'])),
        check('G-4 選んだ舵角の行の下に段の並び（1 DSC の識別 › 2 舵角センサ（0x57）の識別 › 3 舵角センサの故障を消す › 4 0 点合わせ）', (page) =>
            has(page, `${MAIN} [data-job-steps]`, [/1 DSC MK60 の識別/, '2 舵角センサ（0x57）の識別', '3 舵角センサの故障を消す', '4 0 点合わせ'])),
        check('G-11 右の窓は「舵角センサ」と MULTI、「ズレ」と STATUS_SENSOREN_OFFSET', (page) => has(page, MULTI, ['舵角センサ', 'MULTI', 'ズレ', 'STATUS_SENSOREN_OFFSET'])),
        check('G-13 HUB の下に STOP', (page) => has(page, 'aside', ['STOP'])),
        check('G-12 HUB の丸は RUN（READ ではない）、通知の行に「読めません」が無い', (page) =>
            has(page, '[data-region="hub"]', ['RUN'], ['このモジュールの学習値は'])),
        // 停車中に舵角の RUN を押すと、確かめの重ね（設計 N3）。部品ごとに比べて、キャンセルで閉じる。
        { ui: 'click', selector: '#narrow-list li[data-row="LENKWINKEL_DSC_ABGLEICHEN"] button:has-text("RUN")', settle: 1200 },
        { shot: 'overlay' },
        check('N3-1 重ねの頭は「舵角センサの 0 点を合わせる」と PRACTICE', (page) => has(page, '[role=dialog]', ['舵角センサの 0 点を合わせる', 'PRACTICE'])),
        check('N3-2 何が起きるかの文がある', (page) => has(page, '[role=dialog]', ['何が起きるか'])),
        check('N3-3 ほかのモジュールにも起きること「舵角センサ（0x57）」', (page) => has(page, '[role=dialog]', ['舵角センサ（0x57）'])),
        check('N3-4 押すと測ること（車速 0 · 電圧 12 V 以上 · エンジン）', (page) => has(page, '[role=dialog]', ['車速', /12\s*V/, 'エンジン'])),
        check('N3-5 止まり方「一度だけ送ります」', (page) => has(page, '[role=dialog]', ['一度だけ送ります'])),
        check('N3-6 押す前に（SGBD の説明）', (page) => has(page, '[role=dialog]', ['押す前に'])),
        check('N3-7 「▸ 送る電文（バイト）」は畳んであり「一致」と言う', async (page) => {
            const fold = page.locator('[role=dialog] details').filter({ hasText: '送る電文' }).first();
            if ((await fold.count()) === 0) return '送る電文の畳みが無い';
            const open = await fold.evaluate((d) => d.open);
            const t = await fold.locator('summary').innerText();
            return !open && /一致/.test(t) ? true : `「${t}」、${open ? '開いている' : '閉じている'}`;
        }),
        check('N3-8 ボタンは CANCEL と操作の動詞（意匠：ボタンの語は訳さない大文字の技術語。盤は「キャンセル」「始める」）', (page) => has(page, '[role=dialog]', [/\bCANCEL\b/i, /\b(RUN|START)\b/i])),
        { ui: 'click', selector: '[role=dialog] button:has-text("Cancel")', settle: 600 },
        // 走っているときに舵角の RUN を押すと、HUB の一行に断り、行の札に S 番号（G-8）。画面が数秒ごとに
        // 車速を読む（N2-7）ので、押す前に走っていると分かれば RUN は押せず、HUB が「止まると始められます」と言う。
        // どちらになったかを記録し、その場合の盤（G-8 か N2-7）で確かめる。
        { car: { speedKmh: 30 } },
        check('走行中に舵角の RUN を押す（押せたら「始める」まで）', async (page, st) => {
            const run = page.locator('#narrow-list li[data-row="LENKWINKEL_DSC_ABGLEICHEN"] button:has-text("RUN")').first();
            st.pressed = await run.click({ timeout: 1500 }).then(() => true, () => false);
            if (st.pressed) {
                await page.waitForTimeout(1200);
                const dialog = page.locator('[role=dialog]').first();
                for (const box of await dialog.locator('input[type=checkbox]').all()) await box.check().catch(() => {});
                const go = page.locator('[data-test="gate-run"]');
                // While moving the dialog may already hold START back (the gate measured the speed): then nothing is pressed.
                if (await go.count()) await go.first().click({ timeout: 3000 }).catch(() => {});
                await page.locator('[data-test="gate-cancel"]').first().click({ timeout: 1000 }).catch(() => {});
            }
            await page.waitForTimeout(2500);
            return true;
        }),
        { shot: 'moving' },
        check('G-8 走行中は、押した結果を HUB の予約の一行に「走っています（n km/h）。止まってから、もう一度。」、行の札は「S1 走行中」（意匠：押した結果は予約した一行、理由は操作の隣の札。盤は行の下の囲み）。押す前に分かっていたら RUN は押せず、HUB は N2-7 の一行', async (page, st) => {
            const row = `${MAIN} li[data-row="LENKWINKEL_DSC_ABGLEICHEN"]`;
            const r = st.pressed
                ? await Promise.all([has(page, HUB, [/走っています（\d+ km\/h）。止まってから/]), has(page, row, [/S1\s*走行中/])])
                : await Promise.all([
                      has(page, HUB, [/走っています（\d+ km\/h）。止まると始められます/]),
                      has(page, row, ['停車中']),
                      page.locator(`${row} button:has-text("RUN")`).first().isDisabled().then((d) => (d ? true : 'RUN が押せる')),
                  ]);
            return r.every((x) => x === true) ? true : `${st.pressed ? '押せた' : '押せない'}：${r.filter((x) => x !== true).join('／')}`;
        }),
        { car: { speedKmh: 0 } },
    ]),
};
