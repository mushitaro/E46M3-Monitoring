import { connectPractice } from './_lib.mjs';
import { PUMP_OFF, PUMP_ON, always, armedOnScreen, check, pageNow, screenText, setCar, wireSince } from './_ij.mjs';

/**
 * One press is enough when one answer goes missing (the operator, 2026-12-30: 「六つとも戻す」).
 *
 * From 0.10.10 to 0.10.12 the start of an actuator test and a fault clear went out once, and a lost
 * answer came back to the owner as an error to press again. Both are asked again by the app, as
 * they were before: the start only with the hold that stops it already in hand. And a STOP nobody
 * answers is said within seconds, not after every retry has run out.
 */
const PUMP_ROW = 'li[data-row="STEUERN_STELLGLIED:HYDROPUMPE/AKTIV"]';
const until = async (page, ask, ms = 15000) => {
    const t0 = Date.now();
    let r = await ask();
    while (r !== true && Date.now() - t0 < ms) {
        await page.waitForTimeout(100);
        r = await ask();
    }
    return r;
};
const press = (page, name) => page.locator(`button:visible:has-text("${name}")`).last().click({ timeout: 8000 });
const pressPump = async (page) => {
    await page.locator(PUMP_ROW).first().locator('[data-test="tj-run"]').click({ timeout: 8000 });
    const dialog = page.locator('[role=dialog]').first();
    await dialog.waitFor({ timeout: 5000 });
    for (const box of await dialog.locator('input[type=checkbox]').all()) await box.check();
    await page.locator('[data-test="gate-run"]').click();
};
const count = async (page, t, test) => (await wireSince(page, t)).filter((f) => test(f.hex)).length;

const scenario = {
    id: 'S48',
    title: '答えが一度来なくても、押し直さずに済む',
    story:
        '作動テストの始めと故障の消去は、答えが一度来なくても、アプリが自分で聞き直して終わらせる。人は一度押すだけ。' +
        'STOP に答えが無い時は、聞き直しが全部終わるのを待たせず、3 秒以内に「確かめられていません」と言う。',
    steps: always([
        connectPractice[0],
        { ui: 'module', value: 'smg2', means: 'SMG II を選ぶ' },
        connectPractice[1],
        check('ACTUATOR のタブを押す', async (page) => {
            await page.locator('[role=tab]:visible:has-text("ACTUATOR")').first().click();
            return until(page, async () => ((await page.locator(PUMP_ROW).count()) > 0 ? true : '油圧ポンプの行が無い'));
        }),
        check('始めの答えが一度来ない：RUN を一度押しただけで動く。始めは 2 通、止めは 0 通', async (page, st) => {
            await setCar(page, { inject: [{ to: 0x32, ctrl: 0x0c, data: '05 01', kind: 'silent', times: 1 }] });
            st.t0 = await pageNow(page);
            await pressPump(page);
            const on = await until(page, async () => (await armedOnScreen(page)) || (await screenText(page)).slice(-300));
            if (on !== true) return `動かない：${on}`;
            const [starts, stops] = [await count(page, st.t0, (h) => h === PUMP_ON), await count(page, st.t0, (h) => h === PUMP_OFF)];
            return starts === 2 && stops === 0 ? true : `始め ${starts} 通、止め ${stops} 通`;
        }),
        { shot: 's01-started' },
        check('STOP に答えが無い：3 秒以内に、止まったか確かめられていないと言う', async (page) => {
            await setCar(page, { inject: [{ to: 0x32, ctrl: 0x0c, kind: 'silent', times: 99 }] });
            const t0 = Date.now();
            await press(page, 'STOP');
            const said = await until(page, async () => (/油圧ポンプ[^\n]*確かめられていません/.test(await screenText(page)) ? true : '言わない'));
            const ms = Date.now() - t0;
            return said === true ? (ms <= 3000 ? true : `言うまで ${ms} ms`) : said;
        }),
        { shot: 's02-not-confirmed' },
        check('答えが戻ると、もう一度の STOP で止まる', async (page) => {
            await setCar(page, { inject: [] });
            await page.waitForTimeout(4000);
            if ((await armedOnScreen(page)) === true) await press(page, 'STOP');
            return until(page, async () => ((await armedOnScreen(page)) ? '動いたまま' : true));
        }),
        { ui: 'click', text: 'DISCONNECT', settle: 1500 },
        { ui: 'module', value: 'mss54', means: 'エンジン（MSS54）を選ぶ' },
        connectPractice[1],
        check('故障の消去の答えが一度来ない：一度押しただけで消える。電文は 2 通', async (page) => {
            await setCar(page, { dmeFaults: [{ code: 0x43, type: 0x84, frequency: 2 }] });
            await page.locator('[role=tab]:visible:has-text("DIAGNOSIS")').first().click();
            await press(page, 'READ');
            await until(page, async () => ((await screenText(page)).includes('0x43') ? true : '故障が出ない'));
            await setCar(page, { inject: [{ to: 0x12, ctrl: 0x05, kind: 'silent', times: 1 }] });
            const from = await pageNow(page);
            await page.getByRole('button', { name: /clear faults/i }).locator('visible=true').last().click({ timeout: 20000 });
            await page.locator('button:visible:has-text("消去する")').last().click({ timeout: 8000 });
            await until(page, async () => ((await count(page, from, (h) => h.startsWith('12 04 05'))) >= 2 ? true : 'まだ'), 8000);
            await page.waitForTimeout(3000);
            const n = await count(page, from, (h) => h.startsWith('12 04 05'));
            return n === 2 && !(await screenText(page)).includes('0x43') ? true : `消去 ${n} 通、画面：${(await screenText(page)).slice(-300)}`;
        }),
        { shot: 's03-cleared' },
    ]),
};

export default scenario;
