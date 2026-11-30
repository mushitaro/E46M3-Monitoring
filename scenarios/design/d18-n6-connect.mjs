import { HUB, MAIN, NAVI, always, check, connectPractice, has } from './_design.mjs';

/** 設計 N6（CONNECT・ナビの幅）。部品ごとの表（element-table-v20 の N6）を一つずつ確かめる。 */
export default {
    id: 'D18',
    title: '設計 N6：つながる前は「DIAGNOSIS · つながっていない」、設計の文、モジュールの欄は「—」、HUB の下に「VEHICLE · 切断」',
    story: 'ナビの幅で、つなぐ前の画面を設計 N6 の盤と部品ごとに比べる。',
    viewport: NAVI,
    steps: always([
        { design: 'N6' },
        { wait: 1500 },
        { shot: 'disconnected' },
        check('N6-1 頭は「DIAGNOSIS · つながっていない」（LINK 0x12 MSS54 を出さない）', (page) => has(page, MAIN, ['DIAGNOSIS · つながっていない'], ['LINK 0x12'])),
        check('N6-2 文は「ケーブルにつなぐと、ここにモジュールが並ぶ。前に読んだものは MEMORY に。」', (page) =>
            has(page, MAIN, ['ケーブルにつなぐと、ここにモジュールが並ぶ。前に読んだものは MEMORY に。'])),
        check('N6-3 モジュールの欄は「— ▾」', (page) => has(page, 'body', ['— ▾'], ['ALL MODULES ▾'])),
        check('N6-4 HUB の下に「VEHICLE · 切断」', (page) => has(page, 'body', ['VEHICLE · 切断'])),
        check('N6-2b 文の下に、押すものの一行（決めて：運営者 2026-11-02 の決まり「何をすればよいかが一行」。盤には無い）', (page) =>
            has(page, MAIN, [/PRACTICE を入れて CONNECT/])),
        ...connectPractice,
        { wait: 1500 },
        { shot: 'connected' },
        check('N6-6 つながると「DIAGNOSIS · 全モジュール」とモジュールの行、HUB に DISCONNECT', (page) =>
            Promise.all([has(page, MAIN, ['全モジュール']), has(page, HUB, ['DISCONNECT'])]).then(([a, b]) => (a === true && b === true ? true : [a, b].filter((x) => x !== true).join('／')))),
    ]),
};
