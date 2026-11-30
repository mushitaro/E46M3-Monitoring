import { always, check, connectPractice, has, tool } from './_design.mjs';
import { B2_CAR } from './_smg2.mjs';

/** 設計 N4（>_ ログ）。部品ごとの表（element-table-v20 の N4）を一つずつ確かめる。 */
const LOG = '[role="dialog"], [data-log-panel]';
export default {
    id: 'D16',
    title: '設計 N4：>_ ログは右の帯から右上に開き、頭は「>_ ログ」と絞りが一段、行は日本語でモジュールの名前つき',
    story: '練習の車で SMG II の故障を AI が読み、>_ ログを開いて、設計 N4 の盤と部品ごとに比べる。',
    car: B2_CAR,
    steps: always([
        { design: 'N4' },
        ...connectPractice,
        { ai: 'monitoring_module', args: { module: 'smg2' } },
        { wait: 2500 },
        { ai: 'monitoring_faults', args: { module: 'smg2', refresh: true } },
        { wait: 800 },
        check('S4・S5 右の列の帯に「>_ AI」、VISUALIZATION & CONTROLS が無い', (page) => has(page, 'body', ['>_ AI'], ['VISUALIZATION & CONTROLS'])),
        // 走っているときに AI が油圧ポンプを入れようとすると、門が断る（S1）。その断りがログに残る（N4-8）。
        { car: { speedKmh: 30 } },
        { wait: 2500 },
        check('走行中に AI が油圧ポンプを頼むと断られる（S1）', async (page) => {
            const args = { module: 'smg2', job: 'STEUERN_STELLGLIED', phase: 'pulse', owner_said: 'いいよ' };
            const sets = await tool(page, 'monitoring_actuate', args);
            const values = Array.isArray(sets?.sets) ? sets.sets.find((v) => JSON.stringify(v).includes('HYDROPUMPE')) ?? sets.sets[0] : undefined;
            const r = await tool(page, 'monitoring_actuate', values ? { ...args, values } : args);
            return r?.started === true ? `始まってしまった：${JSON.stringify(r).slice(0, 160)}` : true;
        }),
        { car: { speedKmh: 0 } },
        { wait: 1500 },
        { ui: 'click', selector: 'button[aria-label="COMMS LOG"]:visible', settle: 800 },
        { shot: 'log' },
        check('N4-1 / S12 窓は右上に開く（画面の右半分）', async (page) => {
            const box = await page.locator('[data-log-kind]').first().boundingBox();
            const w = page.viewportSize()?.width ?? 0;
            return box && box.x > w * 0.3 ? true : `左端 ${Math.round(box?.x ?? -1)} px（幅 ${w}）`;
        }),
        check('N4-2 頭は「ログ」と絞り（すべて・AI・エラー・送受）が同じ段', (page) => has(page, 'body', ['ログ', 'すべて', 'AI', 'エラー', '送受'])),
        check('N4-4 AI の行は「monitoring_faults を呼んだ（SMG II）」', (page) => has(page, 'body', ['monitoring_faults を呼んだ（SMG II）'])),
        check('N4-5・N4-6 送受の行は日本語でモジュールの名前つき', (page) => has(page, 'body', [/SMG II · 識別を読む（IDENT）|SMG II · 故障を読む（FS_LESEN）/, /SMG II · \d+ バイト/], ['(SGBD telegram)'])),
        check('N4-8 断りの行は「断り S1 …」と理由', (page) => has(page, LOG, [/断り\s*S1|S1\s*走/])),
        check('N4-10 消すボタンが無い', (page) => has(page, LOG, [], ['クリア', 'Clear'])),
        check('N4-11 書き出し（↓）がある', async (page) => ((await page.locator('[data-log-panel] [aria-label*="書き出"], [data-log-panel] [aria-label*="保存"], [data-log-panel] [aria-label*="Export"], [data-log-panel] [title*="書き出"], [data-log-panel] [title*="Export"]').count()) > 0 ? true : '書き出しが無い')),
        check('N4-7 アプリの行は日本語（PRACTICE mode — … を出さない）', (page) => has(page, 'body', ['練習：車はつながっていない'], ['PRACTICE mode —'])),
    ]),
};
