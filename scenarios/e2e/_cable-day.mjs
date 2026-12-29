import { readFileSync } from 'node:fs';
import { always, check, wireSince, pageNow, screenText, armedOnScreen, PUMP_ON, PUMP_OFF } from './_ij.mjs';
import { cableIn, cableNow, goTab, until } from './_cable.mjs';

/**
 * One owner's day at the car with the cable, by presses alone (operator, 2026-12-29: test the flow of data by
 * working the screen, along the real workflow): CONNECT, READ, RECORD, STOP, SAVE, open it again, drive a part and
 * stop it, the cable pulled and put back. Every value is set at the car and read back off the screen; what was sent
 * is read at the car. The assistant's tools are not used. S43 plays it on a computer, S44 on the head unit.
 */
const PUMP_ROW = 'li[data-row="STEUERN_STELLGLIED:HYDROPUMPE/AKTIV"]';

const says = (page, has, hasNot = []) => async () => {
    const t = await screenText(page);
    const wrong = [...has.filter((x) => !t.includes(x)).map((x) => `「${x}」が無い`), ...hasNot.filter((x) => t.includes(x)).map((x) => `「${x}」がある`)];
    return wrong.length ? wrong.join('、') : true;
};
/** The engine speed the screen shows for the channel `n`, on DATALOG. */
const rpmShown = async (page) => {
    const t = (await page.locator('#narrow-list').innerText()).replace(/\s+/g, ' ');
    return Number(/エンジン回転数 n ([\d.]+) ?rpm/.exec(t)?.[1]);
};
export const pressPump = async (page) => {
    const row = page.locator(PUMP_ROW).first();
    await row.locator('[data-test="tj-run"]').click({ timeout: 8000 });
    const dialog = page.locator('[role=dialog]').first();
    await dialog.waitFor({ timeout: 5000 });
    for (const box of await dialog.locator('input[type=checkbox]').all()) await box.check();
    await page.locator('[data-test="gate-run"]').click();
};

export const cableDay = (kind) => always([
    cableIn(kind),
    { ui: 'module', value: 'mss54', means: 'DME（MSS54）を選ぶ。PRACTICE は入れない' },

    // ---- 接続
    { ui: 'click', text: 'CONNECT', settle: 2500, means: 'ケーブルを選ぶ画面が出て、つながる' },
    check('接続：ブラウザのケーブル選びが一度出て、9600・8・偶数・1 で開き、DISCONNECT に変わる', async (page, st) => {
        const c = await cableNow(page);
        st.cable = c;
        if (c.asked !== 1 || c.opened !== 1) return `選ぶ画面 ${c.asked} 回、開いた ${c.opened} 回`;
        const l = c.line;
        if (!(l.baudRate === 9600 && l.dataBits === 8 && l.parity === 'even' && l.stopBits === 1)) return JSON.stringify(l);
        return until(page, says(page, ['DISCONNECT', 'READ']));
    }),
    { shot: 's01-connected' },

    // ---- 故障の読み取り
    { ui: 'click', text: 'READ', settle: 2500, means: 'DME の故障を読む' },
    check('故障の読み取り：車が持つ 2 件（0x2A・0xD1）が画面に出る', (page) => until(page, says(page, ['0x2A', '0xD1']))),
    { shot: 's02-faults' },
    { car: { dmeFaults: [{ code: 0x43, type: 0x84, frequency: 2 }] }, means: '車の故障が別の 1 件に変わる' },
    { ui: 'click', text: 'READ', settle: 2500, means: 'もう一度読む' },
    check('故障の読み取り：画面も 0x43 の 1 件に変わり、前の 2 件は残らない', (page) => until(page, says(page, ['0x43'], ['0x2A', '0xD1']))),

    // ---- DATALOG
    goTab('DATALOG'),
    { car: { speedKmh: 40, engineRunning: true }, means: '車が走り、エンジンは 2600 rpm' },
    { ui: 'click', text: 'RECORD', settle: 2500, means: '記録が始まる' },
    ...[[40, 2600], [80, 4000]].flatMap(([speedKmh, rpm]) => [
        { car: { speedKmh, engineRunning: true }, means: `エンジンは ${rpm} rpm` },
        check(`DATALOG：画面の「エンジン回転数」が ${rpm} rpm になる（±20）`, async (page) => {
            const t0 = Date.now();
            const r = await until(page, async () => {
                const n = await rpmShown(page);
                return Math.abs(n - rpm) <= 20 ? true : `画面は ${n} rpm`;
            });
            if (r === true) console.log(`        ${kind} ${rpm} rpm on the screen after ${Date.now() - t0} ms`);
            await page.waitForTimeout(1500);
            return r;
        }),
        { shot: `s03-log-${rpm}` },
    ]),
    { car: { speedKmh: 0 }, means: '車が止まる' },
    { wait: 1500 },

    // ---- STOP（記録）
    { ui: 'click', text: 'STOP', settle: 1200, means: '記録が止まる' },
    check('STOP：RECORD に戻り、車へライブ値の問い合わせ（12 05 0b）がもう行かない', async (page) => {
        const from = await pageNow(page);
        await page.waitForTimeout(2500);
        const asked = (await wireSince(page, from)).filter((f) => f.hex.startsWith('12 05 0b'));
        if (asked.length > 1) return `止めた後に ${asked.length} 回：${asked[0].hex}`;
        return says(page, ['RECORD'])();
    }),
    check('EXPORT CSV：落ちてきたファイルに 2600 と 4000 rpm があり、行の数が画面のサンプルの数と同じ', async (page, st) => {
        const waiting = page.waitForEvent('download', { timeout: 8000 });
        await page.locator('button:visible').filter({ hasText: /export csv/i }).first().click({ timeout: 5000 });
        const lines = readFileSync(await (await waiting).path(), 'utf8').split(/\r?\n/).filter((l) => l && !l.startsWith('#'));
        const at = lines[0].split(',').findIndex((h) => /\b3:n\b/.test(h));
        const n = lines.slice(1).map((l) => Number(l.split(',')[at]));
        st.samples = Number(/サンプル (\d+)/.exec((await page.locator('#narrow-list').innerText()).replace(/\s+/g, ' '))?.[1]);
        const near = (rpm) => n.some((v) => Math.abs(v - rpm) <= 20);
        return near(2600) && near(4000) && n.length === st.samples ? true : `見出し ${lines[0].slice(0, 120)}、${n.length} 行、画面 ${st.samples}、${Math.min(...n)}〜${Math.max(...n)}`;
    }),
    { ui: 'click', text: 'DISCONNECT', settle: 1500, means: '切断' },

    // ---- 記録の保存
    goTab('MEMORY'),
    { ui: 'click', text: 'SAVE', settle: 1500, means: '残す' },
    { reload: true, means: '画面を読み込み直す' },
    goTab('MEMORY'),
    { shot: 's04-memory' },
    check('記録の保存：読み込み直した後に開くと、故障 0x43 と、走った時の 2600 rpm（±20）と、記録した数だけの行が入っている', async (page, st) => {
        await page.locator('button:visible').filter({ hasText: /^\s*(view|見る|開く)\s*$/i }).first().click({ timeout: 5000 });
        await page.waitForTimeout(1000);
        const t = await screenText(page);
        const table = await page.evaluate(() => [...document.querySelectorAll('table')].map((x) => ({ head: [...x.querySelectorAll('th')].map((h) => h.textContent.trim()), rows: [...x.querySelectorAll('tbody tr')].map((r) => [...r.children].map((c) => c.textContent.trim())) })));
        if (!t.includes('0x43')) return '故障 0x43 が無い';
        const log = table.find((x) => x.head.includes('3:n'));
        if (!log) return `記録の表が無い：${JSON.stringify(table.map((x) => x.head)).slice(0, 300)}`;
        const n = log.rows.map((r) => Number(r[log.head.indexOf('3:n')]));
        const all = Number(/全 (\d+) 行/.exec(t)?.[1]);
        // The pane shows the first 200 rows, which are the run's start.
        return n.every((v) => Math.abs(v - 2600) <= 20) && all === st.samples ? true : `回転 ${Math.min(...n)}〜${Math.max(...n)}、全 ${all} 行（記録は ${st.samples}）`;
    }),
    { shot: 's05-saved' },

    // ---- 部品を動かして STOP
    { ui: 'module', value: 'smg2', means: 'SMG II を選ぶ' },
    { ui: 'click', text: 'CONNECT', settle: 2500, means: 'もう一度つなぐ' },
    goTab('ACTUATOR'),
    check('動かす：油圧ポンプの RUN → 確認 → 実行で、始めの電文が車に 1 通届き、画面に残り秒数が出る', async (page, st) => {
        st.t0 = await pageNow(page);
        await pressPump(page);
        const r = await until(page, async () => (await armedOnScreen(page)) || '残り秒数が出ない');
        const on = (await wireSince(page, st.t0)).filter((f) => f.hex === PUMP_ON).length;
        return on === 1 ? r : `始めの電文 ${on} 通`;
    }),
    { shot: 's06-running' },
    check('STOP：押すと止める電文が車に届き、残り秒数が消えて「止めました」と出る', async (page, st) => {
        const from = await pageNow(page);
        await page.locator(PUMP_ROW).first().locator('[data-test="tj-stop"]').click();
        const r = await until(page, async () => {
            const t = await screenText(page);
            return !/残り\s*\d+\s*秒/.test(t) && /止めました|止まりました/.test(t) ? true : '止まったと言わない';
        });
        const off = (await wireSince(page, from)).filter((f) => f.hex === PUMP_OFF);
        if (!off.length) return '止める電文が無い';
        console.log(`        ${kind} stop on the wire after ${off[0].at - from} ms`);
        return r;
    }),

    // ---- ケーブルが抜ける
    check('ケーブル抜け：動作中に抜くと、画面が切れたと言う', async (page, st) => {
        await pressPump(page);
        await until(page, async () => (await armedOnScreen(page)) || 'まだ');
        await page.evaluate(() => window.__cable.pull());
        const t0 = Date.now();
        const r = await until(page, async () => (/接続が切れました/.test(await screenText(page)) ? true : '切れたと言わない'), 15000);
        if (r === true) console.log(`        ${kind} unplugged: said after ${Date.now() - t0} ms`);
        return r;
    }),
    { shot: 's07-pulled' },
    check('ケーブルを挿し直す：DISCONNECT で離れ、CONNECT でつながり、動作中の表示が残らない', async (page) => {
        const from = await pageNow(page);
        await page.evaluate(() => window.__cable.plugIn());
        await page.locator('button:visible:has-text("DISCONNECT")').last().click({ timeout: 5000 });
        const t0 = Date.now();
        const off = await until(page, async () => (/ CONNECT /.test(` ${(await page.locator('[data-region="hub"]').innerText()).replace(/\s+/g, ' ')} `) ? true : '離れない'), 30000);
        if (off !== true) return off;
        const left = Date.now() - t0;
        await page.waitForTimeout(500);
        const said = (await page.locator('[data-region="hub"]').innerText()).split('\n').find((l) => /止めました/.test(l)) ?? '';
        await page.locator('button:visible:has-text("CONNECT")').last().click({ timeout: 5000 });
        const r = await until(page, says(page, ['DISCONNECT'], ['切れました']), 10000);
        if (r !== true) return r;
        const stops = (await wireSince(page, from)).filter((f) => f.hex === PUMP_OFF).length;
        console.log(`        ${kind} plugged in again: let go in ${left} ms, stops at the car ${stops}, the notice: ${said}`);
        return (await armedOnScreen(page)) ? '動作中の表示が残る' : true;
    }),
    { shot: 's08-back' },
    { ui: 'click', text: 'DISCONNECT', settle: 1500 },
    { ui: 'module', value: 'mss54', means: 'DME に戻す' },
    { ui: 'click', text: 'CONNECT', settle: 2500 },
    goTab('DIAGNOSIS'),
    // The page was loaded again above, and the practice car with it: its fault is set again.
    { car: { dmeFaults: [{ code: 0x43, type: 0x84, frequency: 2 }] }, means: '車の故障は 0x43 の 1 件' },
    { ui: 'click', text: 'READ', settle: 2500, means: 'DME の故障を読む' },
    check('挿し直した後：車の故障 0x43 がまた画面に出る', (page) => until(page, says(page, ['0x43']))),
]);
