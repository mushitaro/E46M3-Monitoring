import { MULTI, always, check, connectPractice, has } from './_design.mjs';

/** 設計 P1・P2（PROBE）。部品ごとの表（element-table-v20 の P1・P2）のうち、画面の見出しを確かめる。 */
export default {
    id: 'D19',
    title: '設計 P1・P2：STARTUP の右は「セッションの系列」、PROBE のボードの右は見出しつき',
    story: '練習の車で新しいセッションを開き、STARTUP と PROBE を設計 P1・P2 の盤と比べる。',
    car: { speedKmh: 0 },
    steps: always([
        { design: 'P1' },
        { design: 'P2' },
        ...connectPractice,
        { ai: 'monitoring_session', args: { action: 'new', confirmed: true } },
        { wait: 1200 },
        { shot: 'startup' },
        check('P1-7 右の窓の見出しは「セッションの系列」（SERIES ではない）', (page) => has(page, MULTI, ['セッションの系列'], ['SERIES'])),
        { ui: 'tab', name: 'PROBE' },
        { wait: 1200 },
        { shot: 'board' },
        check('P2-6 右の窓に見出し（ボード／自動のグラフ）と MULTI', (page) => has(page, MULTI, [/ボード|自動のグラフ/, 'MULTI'])),
    ]),
};
