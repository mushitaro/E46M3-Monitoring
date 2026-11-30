import { HEX_RUN, HUB, MAIN, MULTI, always, textOf, check, connectPractice, has, headerNamesModule, multiTitled } from './_design.mjs';
import { B2_CAR, FAULT_ROW } from './_smg2.mjs';

/**
 * 設計 M2（DIAGNOSIS・1 モジュールの故障）と M3（故障の詳細、MULTI）。SMG II の 0xB2：
 * - 故障は一行ずつ：コード・名前・今か過去か・回数・SGBD が言う印・詳細
 * - 「詳細」で右の MULTI に六つの問い（何が・今か過去か・いつ・条件・何回・印）、見出しは「故障 0xB2 の詳細」
 * - 生の答えは「バイトを見る」に畳む
 * - 識別・消去は HUB、ジョブの行は畳む。ヘッダはモジュール名だけ
 */
export default {
    id: 'D02',
    title: '設計 M2・M3：SMG II の故障は一行ずつ、「詳細」で右に六つの問い',
    story: '練習の車の SMG II に 0xB2 を入れ、SMG II の故障を読む。一覧と詳細を設計 M2・M3 の盤と部品ごとに比べる。',
    car: B2_CAR,
    steps: always([
        { design: 'M2' },
        { design: 'M3' },
        ...connectPractice,
        { ai: 'monitoring_module', args: { module: 'smg2' } },
        { wait: 2500 },
        { ai: 'monitoring_faults', args: { module: 'smg2', refresh: true } },
        { ai: 'monitoring_display', args: { show: 'diagnosis', pane: 'list' } },
        { wait: 1000 },
        { shot: 'list' },
        headerNamesModule('SMG II'),
        check('0xB2 が一行（高さ 48 px 以下）で、名前・回数・印・「詳細」が並ぶ', async (page) => {
            const row = page.locator(FAULT_ROW).first();
            if ((await row.count()) === 0) return '0xB2 の行（data-fault）が無い';
            const box = await row.boundingBox();
            const t = (await row.innerText()).replace(/\s+/g, ' ');
            const missing = ['安全コンセプト', '回', '詳細'].filter((w) => !t.includes(w));
            if (missing.length) return `行に無い：${missing.join('、')}`;
            return box && box.height <= 48 ? true : `行の高さ ${Math.round(box?.height ?? 0)} px`;
        }),
        check('一覧には詳細（いつ・条件）を展開しない', (page) => has(page, MAIN, ['0xB2'], ['173,480 km', '11.35 V'])),
        check('ジョブの行は畳んである', (page) => has(page, MAIN, [/ジョブ/], ['IDENT_LESEN'])),
        // 部品ごとの表（element-table-v20 の M2）。
        check('M2-3 故障の頭は「故障」と「n 件 · HH:MM に読取 · 出所 SMG II 自身の FS_LESEN（アプリの中で動かす）」', (page) =>
            has(page, `${MAIN} [data-faults-head]`, [/\d+ 件 · \d{1,2}:\d{2} に読取 · 出所 SMG II 自身の FS_LESEN（アプリの中で動かす）/])),
        check('S8 閉じたモジュールの欄は短い名前「SMG II (E46 M3) ▾」', (page) => has(page, HUB, ['SMG II (E46 M3) ▾'])),
        check('M2-1 絞り込みの欄が MAIN の頭にある（決めて：M1-1 と同じ）', (page) => has(page, MAIN, ['⌕ 絞り込み'])),
        check('M2-2 モジュールの頭は「SMG II (E46 M3 変速機) · 0x32」', (page) => has(page, MAIN, [/SMG II \(E46 M3 変速機\) 0x32/])),
        check('M2-4 列の頭は CODE · NAME · NOW OR PAST · COUNT · LAMP（意匠：列の頭は訳さない大文字の語。盤は日本語）', (page) => has(page, MAIN, [/CODE NAME NOW OR PAST COUNT LAMP/])),
        check('M2-5 行は「0xB2 · 安全コンセプト レベル3」（記録時の値は名前に入れない）', (page) => has(page, MAIN, [/0xB2 安全コンセプト レベル3/], [/レベル3\s*（MU/])),
        check('M2-7 回数は「n 回」', (page) => has(page, MAIN, [/0xB2[^]*?\d+ 回/])),
        check('M2-9 行の右に「詳細」', (page) => has(page, MAIN, [/0xB2[^]*?詳細/])),
        check('M2-17 丸ボタンは READ の字だけ（アイコンが無い）', async (page) => {
            const ring = page.locator(`${HUB} button`).filter({ hasText: /^read$/i }).first();
            if ((await ring.count()) === 0) return 'READ の丸が無い';
            return (await ring.locator('svg').count()) === 0 ? true : 'アイコンがある';
        }),
        check('M2-3 表の下に出所の別の行が無い', (page) => has(page, MAIN, [], ['出所：このモジュール自身'])),
        check('M2-6 今か過去かの札がいつもある（言わないときは「分からない」）', async (page) => {
            const t = (await page.locator(FAULT_ROW).first().innerText()).replace(/\s+/g, ' ');
            return /今ある|過去（記録のみ）|分からない/.test(t) ? true : `行：${t}`;
        }),
        check('M2-8 警告灯の札がいつもある', async (page) => {
            const t = (await page.locator(FAULT_ROW).first().innerText()).replace(/\s+/g, ' ');
            return /警告灯/.test(t) ? true : `行：${t}`;
        }),
        check('M2-12 ジョブの畳みは「ジョブ（識別・故障の読み出し・消去ほか）n」', (page) =>
            has(page, `${MAIN} details[data-rows-fold="diagnosis"] summary`, [/ジョブ（識別・故障の読み出し・消去ほか） \d+/])),
        check('M2-13 故障コード一覧の畳みは「故障コード一覧（n）」', (page) => has(page, `${MAIN} details[data-fault-table] summary`, [/故障コード一覧（\d+）/])),
        check('M2-14 畳みは窓の下に寄せてある（故障の表から離れている）', async (page) => {
            const r = await page.evaluate(() => {
                const fold = document.querySelector('#narrow-list details[data-rows-fold="diagnosis"]')?.getBoundingClientRect();
                const pane = document.querySelector('#narrow-list')?.getBoundingClientRect();
                return fold && pane ? { foldBottom: fold.bottom, paneBottom: pane.bottom } : null;
            });
            if (!r) return '畳みが無い';
            return r.paneBottom - r.foldBottom < 120 ? true : `畳みの下に ${Math.round(r.paneBottom - r.foldBottom)} px の空き`;
        }),
        check('M2-15 右の窓は「SMG II の識別」の表、「バイトを見る」、「故障 n 件 · 今ある n · 過去 n」', (page) =>
            has(page, MULTI, ['SMG II の識別', '部品番号', 'ハードウェア', 'ソフト', 'コーディング', '製造（週/年）', '供給元', /故障 \d+ 件/])),
        check('M2-16 AI が読んだときも HUB の下に CLEAR FAULTS', (page) => has(page, 'aside', ['CLEAR FAULTS'])),
        check('「詳細」を押すと、右の窓に六つの問い', async (page) => {
            const row = page.locator(FAULT_ROW).first();
            if ((await row.count()) === 0) return '0xB2 の行が無い';
            await row.getByText('詳細', { exact: true }).first().click();
            await page.waitForTimeout(600);
            return has(page, MULTI, ['0xB2', '安全コンセプト', '何が', '今か過去か', 'いつ', '173,480 km', '条件', '11.35 V', '何回', '印']);
        }),
        multiTitled('故障 0xB2 の詳細'),
        // 部品ごとの表（element-table-v20 の M3）。
        check('M3-1 見出しの右に MULTI', (page) => has(page, MULTI, ['故障 0xB2 の詳細', 'MULTI'])),
        check('M3-3 出所は短い札「出所 SMG II の FS_LESEN」', (page) => has(page, MULTI, ['出所 SMG II の FS_LESEN'], ['出所：このモジュール自身'])),
        check('M3-6 今か過去かが分からないときは「分からない」（「SGBD は言っていない」と書かない）', (page) => has(page, MULTI, [], ['SGBD は言っていない'])),
        check('M3-7 いつに「（記録したときの走行距離）」', (page) => has(page, MULTI, ['（記録したときの走行距離）'])),
        check('M3-8 条件は単位のある値を一行に、残りは畳む', async (page) => {
            const line = page.locator(`${MULTI} [data-conditions-line]`).first();
            if ((await line.count()) === 0) return '条件の一行が無い';
            const t = await line.innerText();
            return /°C/.test(t) && /V/.test(t) && t.includes(' · ') ? true : `条件：${t}`;
        }),
        check('M3-2 コードと名前「0xB2 安全コンセプト レベル3」', (page) => has(page, MULTI, [/0xB2 安全コンセプト レベル3/])),
        check('M3-4 六つの問いの頭「六つの問い · SGBD の結果から」', (page) => has(page, MULTI, [/六つの問い SGBD の結果から/])),
        check('M3-5 何がは名前だけ（独語の原文を続けない）', async (page) => {
            const t = await textOf(page, MULTI);
            const what = /何が (.*?) 今か過去か/.exec(t)?.[1] ?? '';
            return what && !/[a-zäöüß]{5,}/.test(what) ? true : `何が：${what}`;
        }),
        check('M3-9 何回は「n 回」', (page) => has(page, MULTI, [/何回 \d+ 回/])),
        check('M3-11 バイトは「▸ バイトを見る（生の答え）」に畳む', (page) => has(page, MULTI, ['バイトを見る（生の答え）'])),
        check('M3-12 消す前の文「消すときは、停車を確かめて読み返してから。」', (page) => has(page, MULTI, ['消すときは、停車を確かめて読み返してから。'])),
        check('M3-10 印に警告灯の札（分からないときも）', (page) => has(page, MULTI, [/警告灯/])),
        check('生の答えは「バイトを見る」に畳んである（右の窓に 16 進の羅列が無い）', (page) => has(page, MULTI, ['バイトを見る'], [HEX_RUN])),
        { shot: 'detail' },
    ]),
};
