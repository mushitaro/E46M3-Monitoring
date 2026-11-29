import { connectPractice, tool } from './_lib.mjs';
import { PUMP_OFF, PUMP_ON, armedOnScreen, onModule, pageNow, wireSince } from './_ij.mjs';

/** The STEUERN_STELLGLIED row on ACTUATOR. */
const pumpRow = (page) => page.getByText('STEUERN_STELLGLIED', { exact: true }).first().locator('xpath=ancestor::*[.//*[@data-test="tj-start"]][1]');
/** HUB's ring. */
const ring = (page) => page.locator('button.size-20:visible').first();

/** The confirmation in the form of canvas N3, and ACTUATOR's ring while a part is on (canvas N2). */
const scenario = {
    id: 'S33',
    title: '確認の重ね：押したときに測る 3 つを言い、バイトは畳む。動いている間、HUB の輪は STOP（PR 6）',
    story:
        '部品を動かすものを押すと、送る前に確認の重ねが出る。何が起きるかを人の言葉で言い、押したときに測ること（車速・電圧・エンジン）を並べる。' +
        '前提に手で印を付ける欄は無い（測るのはリンクで、測れなければ送らない）。送る電文のバイトは畳んであり、開くと出る。' +
        '油圧ポンプが動いている間、ACTUATOR の HUB の輪は STOP になり、押すと止まる。',
    steps: [
        ...connectPractice,
        { check: { desc: 'SMG II を画面に出してつなぐ', run: async (page) => (await onModule(page, 'smg2')) ?? true } },
        { ui: 'tab', name: 'ACTUATOR' },
        {
            check: {
                desc: '油圧ポンプの START で確認の重ねが出る：何が起きるか・押すと測ること 3 つ・止まり方',
                run: async (page) => {
                    const row = pumpRow(page);
                    for (let i = 0; i < 20 && (await row.locator('select').count()) === 0; i++) await page.waitForTimeout(250);
                    await row.locator('select').selectOption({ label: 'HYDROPUMPE · AKTIV · 0' });
                    await row.locator('[data-test="tj-start"]').click();
                    const dialog = page.locator('[role=dialog]').first();
                    await dialog.waitFor({ timeout: 3000 });
                    const text = await dialog.innerText();
                    const want = ['何が起きるか', '押すと測ること', '停車：車速 0 km/h なら送る', '電圧：12 V 以上なら送る', 'エンジン：', '止まり方', '一度に一つ'];
                    const missing = want.filter((w) => !text.includes(w));
                    const measures = await dialog.locator('[data-gate-measures] li').count();
                    return missing.length === 0 && measures === 3 ? true : JSON.stringify({ missing, measures });
                },
            },
        },
        {
            check: {
                desc: '前提に手で印を付ける欄は無く、送る電文のバイトは畳んである（開くと出る）',
                run: async (page) => {
                    const dialog = page.locator('[role=dialog]').first();
                    const text = await dialog.innerText();
                    if (text.includes('前提（すべて確認）')) return '「前提（すべて確認）」が残っている';
                    const bytes = dialog.locator('details[data-gate-bytes]');
                    if ((await bytes.count()) !== 1) return '畳んだバイトが無い';
                    if (await bytes.evaluate((d) => d.open)) return 'バイトが開いている';
                    const hex = /\b[0-9a-f]{2} [0-9a-f]{2} [0-9a-f]{2}\b/i;
                    if (hex.test(await dialog.innerText())) return '閉じているのにバイトが見える';
                    await bytes.locator('summary').click();
                    return hex.test(await bytes.innerText()) ? true : '開いてもバイトが出ない';
                },
            },
        },
        { shot: 'gate' },
        {
            check: {
                desc: '始める：ポンプが動き、HUB の輪が STOP になる',
                run: async (page, st) => {
                    const dialog = page.locator('[role=dialog]').first();
                    for (const box of await dialog.locator('input[type=checkbox]').all()) await box.check();
                    st.t0 = await pageNow(page);
                    await page.locator('[data-test="gate-run"]').click();
                    await page.waitForTimeout(2000);
                    const on = (await wireSince(page, st.t0)).some((f) => f.hex === PUMP_ON);
                    const label = (await ring(page).innerText()).trim();
                    return on && (await armedOnScreen(page)) && /STOP/i.test(label) ? true : JSON.stringify({ on, label });
                },
            },
        },
        { shot: 'ring-stop' },
        {
            check: {
                desc: 'HUB の輪の STOP で止まる',
                run: async (page, st) => {
                    st.t1 = await pageNow(page);
                    await ring(page).click();
                    await page.waitForTimeout(1500);
                    const off = (await wireSince(page, st.t1)).some((f) => f.hex === PUMP_OFF);
                    const s = await tool(page, 'monitoring_status');
                    const label = (await ring(page).innerText()).trim();
                    return off && (s.on ?? []).length === 0 && !/STOP/i.test(label) ? true : JSON.stringify({ off, on: s.on, label });
                },
            },
        },
    ],
};

export default scenario;
