import { MAIN, always, check, connectPractice, has, multiTitled } from './_design.mjs';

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
        check('AI にも学習値の表が届く', async (page) => {
            const s = await page.evaluate(() => window.__monitoringE2E.tool('monitoring_status', {}));
            return s && Array.isArray(s.adaptations) && s.adaptations.length >= 5 ? true : `adaptations ${JSON.stringify(s?.adaptations)?.slice(0, 200)}`;
        }),
    ]),
};
