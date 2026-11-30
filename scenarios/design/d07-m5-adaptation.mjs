import { HUB, MAIN, MULTI, always, behindInfo, check, connectPractice, has, multiTitled } from './_design.mjs';

/**
 * 設計 M5（ADAPTATION）。MSS54：
 * - 学習値の表を画面と AI に（名前・値・単位、出所と読んだ時刻）
 * - リセットの名前を人の言葉に（ジョブ名は小さく）
 * - 止める理由は S1〜S7 の言い方（「テレグラム未確定」の札でなく）
 */
export default {
    id: 'D07',
    title: '設計 M5：MSS54 の ADAPTATION は学習値の表、右に読んだ項目の数',
    story: '練習の車で MSS54 の ADAPTATION を開き、READ で学習値を読んで、設計 M5 の盤と部品ごとに比べる。',
    steps: always([
        { design: 'M5' },
        ...connectPractice,
        { ai: 'monitoring_display', args: { show: 'adaptation', pane: 'list' } },
        { wait: 800 },
        { ui: 'click', text: 'READ', settle: 3000 },
        { shot: 'read' },
        check('学習値の表に、値のある行が 5 つ以上', async (page) => {
            const rows = page.locator(`${MAIN} [data-adapt-value]`);
            const n = await rows.count();
            return n >= 5 ? true : `値のある行が ${n}`;
        }),
        check('表の頭に出所と読んだ時刻', (page) => has(page, MAIN, ['適応値（学習値）', '出所', '読取'])),
        check('「テレグラム未確定」の札が無い', (page) => has(page, MAIN, [], ['テレグラム未確定'])),
        multiTitled('学習値'),
        // 部品ごとの表（element-table-v20 の M5）。
        check('M5-1 絞り込みの欄「⌕ 絞り込み」がある', (page) => has(page, MAIN, ['⌕ 絞り込み'])),
        check('M5-9 右の窓の数は読んだ項目の実際の数と「項目を読取」', (page) => has(page, MULTI, [/学習値 MULTI \d+ 項目を読取/])),
        check('M5-10 HUB は READ だけ（下の字が無い）', async (page) => {
            const t = await has(page, HUB, [/DISCONNECT READ MODE/]);
            return t;
        }),
        check('M5-2 頭は一行「適応値（学習値） · 出所 MSS54 の SGBD · 読取 HH:MM」（karter16 は詳しくの中）', (page) =>
            has(page, `${MAIN} [data-adapt-head]`, [/出所 MSS54 の SGBD · 読取 \d{1,2}:\d{2}/], ['karter16'])),
        check('M5-3 名前に単位の括弧が入らない（単位は単位の列）', async (page) => {
            const names = await page.locator(`${MAIN} [data-adapt]`).evaluateAll((lis) => lis.map((li) => (li.querySelector('[data-row-name]') ?? li).textContent ?? ''));
            const bad = names.filter((n) => /\((ms|Nm|km\/h|1\/min|s|V|%\/V)\)/.test(n));
            return bad.length ? `単位つきの名前：${bad.slice(0, 3).join('、')}` : true;
        }),
        check('M5-4 見える行は 8 つ、残りは「ほか n」に畳む', async (page) => {
            const n = await page.locator(`${MAIN} [data-adapt]:visible`).count();
            const fold = await has(page, MAIN, [/ほか \d+/]);
            return n === 8 && fold === true ? true : `見える行 ${n}、畳み ${fold === true ? 'あり' : '無い'}`;
        }),
        check('M5-5 「学習値のリセット」の段が開いて出る', (page) => has(page, `${MAIN} [data-adapt-resets]`, ['学習値のリセット'])),
        check('M5-6 「リセットは停車中に、読み返してから。」はリセットの ⓘ の中（意匠：主画面に説明を置かない。盤はリストの下）', (page) => behindInfo(page, `${MAIN} [data-adapt-resets]`, 'リセットは停車中に、読み返してから。')),
        check('M5-8 右の窓にブロックの行が無い', (page) => has(page, '#narrow-visu', ['学習値'], ['復号できたブロック'])),
        check('M5-11 英語だけの名前の行が無い（名前の表に無いものは「未訳」）', async (page) => {
            const names = await page.locator(`${MAIN} [data-adapt]`).evaluateAll((lis) => lis.map((li) => (li.querySelector('[data-row-name]') ?? li).textContent ?? ''));
            const en = names.filter((n) => /^[A-Za-z][A-Za-z0-9 /.,()-]{8,}/.test(n.trim()));
            return en.length ? `英語の名前：${en.slice(0, 3).join('、')}` : true;
        }),
        check('AI にも学習値の表が届く', async (page) => {
            const s = await page.evaluate(() => window.__monitoringE2E.tool('monitoring_status', {}));
            return s && Array.isArray(s.adaptations) && s.adaptations.length >= 5 ? true : `adaptations ${JSON.stringify(s?.adaptations)?.slice(0, 200)}`;
        }),
    ]),
};
