import { connectPractice, tool } from './_lib.mjs';
import { PUMP_OFF, PUMP_ON, always, armedOnScreen, check, getCar, pageNow, screenText, setCar, wireSince } from './_ij.mjs';

/**
 * A stop nobody answered is never said as a stop (2026-12-29).
 *
 * The cable is pulled while the oil pump is on, and the owner presses DISCONNECT. The app used to take
 * the end of the session for the line coming back, and said 「接続が戻りました。油圧ポンプを止めました。」
 * with no stop at the car. Pressed on the screen, as an owner does; the frames are counted at the car.
 */
const PUMP_ROW = 'li[data-row="STEUERN_STELLGLIED:HYDROPUMPE/AKTIV"]';
const CLAIMS = /止めました|止まりました|停止しました|止めてから|接続が戻りました|(で|て|に)止めた|・止めた|で止まった/;

const until = async (page, ask, ms = 15000) => {
    const t0 = Date.now();
    let r = await ask();
    while (r !== true && Date.now() - t0 < ms) {
        await page.waitForTimeout(300);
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
    return until(page, async () => (await armedOnScreen(page)) || '残り秒数が出ない');
};
/** What the screen says of the pump: the sentence that it is not known, and nothing that says it stopped. */
const notClaimed = async (page) => {
    const t = await screenText(page);
    const claim = t.split('\n').find((l) => /油圧ポンプ/.test(l) && CLAIMS.test(l));
    if (claim) return `止まったと言う：${claim}`;
    return /油圧ポンプ[^\n]*確かめられていません/.test(t) ? true : '確かめられていないと言わない';
};
const pumpOn = (when) =>
    check(`${when}：油圧ポンプの行の RUN を押し、確認して動かす`, async (page, st) => {
        st.t0 = await pageNow(page);
        const r = await pressPump(page);
        const on = (await wireSince(page, st.t0)).filter((f) => f.hex === PUMP_ON).length;
        return on === 1 ? r : `始めの電文 ${on} 通`;
    });
const dialogText = (page) => page.locator('[role=dialog]').first().innerText().catch(() => '');
/** SERVICE's 0x08, by its row, its hub button and its dialog, until it runs. */
const startProcedure = (when) =>
    check(`${when}：SERVICE で手順 0x08 を選び、前提に印を付けて始める`, async (page) => {
        await page.locator('[role=tab]:visible:has-text("SERVICE")').first().click();
        await page.waitForTimeout(1200);
        const more = page.locator('details[data-procedures-more]:visible > summary').first();
        if ((await more.count()) && !(await more.evaluate((s) => s.parentElement.open))) await more.click();
        await page.locator('button:has-text("0x08")').first().click();
        await page.waitForTimeout(800);
        await page.locator('button.rounded-full:has-text("Start"):not([disabled])').first().click();
        const dialog = page.locator('[role=dialog]').first();
        await dialog.waitFor({ timeout: 5000 });
        for (let i = 0; i < 6; i++) {
            for (const box of await dialog.locator('input[type=checkbox]').all()) if (await box.isEnabled()) await box.check();
            const start = dialog.locator('button:has-text("Start"):not([disabled])');
            if (await start.count()) {
                await start.first().click();
                return until(page, async () => (/ABORT/.test(await dialogText(page)) ? true : '始まらない'), 5000);
            }
            await dialog.locator('button:has-text("Next"):not([disabled])').first().click({ timeout: 5000 });
        }
        return '始められない';
    });
const pulled = (when) =>
    check(`${when}：ケーブルが抜け、画面が切れたと言う`, async (page, st) => {
        st.down = await pageNow(page);
        await setCar(page, { lineDown: true });
        return until(page, async () => (/接続が切れました/.test(await screenText(page)) ? true : '切れたと言わない'));
    });
const connected = async (page) => until(page, async () => ((await tool(page, 'monitoring_status')).link === 'connected' ? true : 'つながらない'));
const stopsSince = async (page, t) => (await wireSince(page, t)).filter((f) => f.hex === PUMP_OFF).length;

const scenario = {
    id: 'S47',
    title: '止まったと確かめられない時に「止めた」と言わない',
    story:
        '油圧ポンプの動作中にケーブルが抜け、DISCONNECT を押す。止める電文は車に届いていないので、画面は「止めました」とも' +
        '「接続が戻りました」とも言わず、確かめられていないことを言う。STOP を押した時も、画面を開き直した時も同じ。' +
        'CONNECT でつなぎ直すと、同じモジュールにだけ、止める電文を一度送り、答えを見てから「止めました」と言う。',
    steps: always([
        connectPractice[0],
        { ui: 'module', value: 'smg2', means: 'SMG II を選ぶ' },
        connectPractice[1],
        // Nothing on, and SMG II has not said who it is: the first thing it hears after the line is back has to be its IDENT.
        check('まだ名乗っていない SMG II の線が切れて戻ると、画面の「接続が切れました」が消える', async (page) => {
            await setCar(page, { lineDown: true });
            for (let i = 0; i < 5 && !(await tool(page, 'monitoring_status')).lineLost; i++) {
                await tool(page, 'monitoring_read', { module: 'smg2', job: 'IDENT' });
                await page.waitForTimeout(1500);
            }
            const said = await until(page, async () => (/接続が切れました/.test(await screenText(page)) ? true : '切れたと言わない'));
            await setCar(page, { lineDown: false });
            if (said !== true) return said;
            const back = await until(page, async () => ((await tool(page, 'monitoring_status')).lineLost ? '線が戻ったことに気づかない' : true));
            return back === true && /接続が切れました/.test(await screenText(page)) ? '切れたと言ったまま' : back;
        }),
        check('ACTUATOR のタブを押す', async (page) => {
            await page.locator('[role=tab]:visible:has-text("ACTUATOR")').first().click();
            return until(page, async () => ((await page.locator(PUMP_ROW).count()) > 0 ? true : '油圧ポンプの行が無い'));
        }),

        // ---- 抜けたあと DISCONNECT
        pumpOn('抜けて DISCONNECT'),
        pulled('抜けて DISCONNECT'),
        { shot: 's01-pulled' },
        check('抜けて DISCONNECT：DISCONNECT を押すと、確かめられていないと言い、止めたとは言わない', async (page) => {
            await press(page, 'DISCONNECT');
            const off = await until(page, async () => ((await tool(page, 'monitoring_status')).link === 'disconnected' ? true : '切断されない'));
            if (off !== true) return off;
            await page.waitForTimeout(1500);
            return notClaimed(page);
        }),
        { shot: 's02-disconnected' },
        check('抜けて DISCONNECT：AI の状態も、答えが無かったと言う', async (page) => {
            const l = (await tool(page, 'monitoring_status')).lastStop;
            return l && l.answered === false && l.how !== 'lineBack' && /not confirmed/i.test(l.note ?? '') ? true : JSON.stringify(l);
        }),
        // The operator, 2026-12-29: a stop nobody answered goes once more when the link is opened again.
        check('挿し直して CONNECT：止める電文が一度だけ車に届き、答えを見てから「止めました」と言う', async (page, st) => {
            st.up = await pageNow(page);
            await setCar(page, { lineDown: false });
            await press(page, 'CONNECT');
            const c = await connected(page);
            if (c !== true) return c;
            const said = await until(page, async () => (/接続が戻りました。油圧ポンプを止めました/.test(await screenText(page)) ? true : '止めたと言わない'));
            if (said !== true) return said;
            await page.waitForTimeout(1500);
            const off = await stopsSince(page, st.up);
            return off === 1 ? true : `止める電文 ${off} 通`;
        }),
        check('挿し直して CONNECT：動かす電文は送っていない', async (page, st) => {
            const on = (await wireSince(page, st.up)).filter((f) => f.hex === PUMP_ON).length;
            return on === 0 ? true : `動かす電文 ${on} 通`;
        }),
        check('もう一度 DISCONNECT・CONNECT しても、止める電文は送らない', async (page) => {
            const from = await pageNow(page);
            await press(page, 'DISCONNECT');
            await page.waitForTimeout(1000);
            await press(page, 'CONNECT');
            const c = await connected(page);
            if (c !== true) return c;
            await page.waitForTimeout(2000);
            const off = await stopsSince(page, from);
            return off === 0 ? true : `止める電文 ${off} 通`;
        }),
        { shot: 's03-connected-again' },

        // ---- 別の変速機につながった時
        pumpOn('IDENT の違う相手'),
        pulled('IDENT の違う相手'),
        check('IDENT の違う相手：DISCONNECT のあと、身元の違う SMG II につなぐと、止める電文を送らず、確かめられていないままにする', async (page) => {
            await press(page, 'DISCONNECT');
            const d = await until(page, async () => ((await tool(page, 'monitoring_status')).link === 'disconnected' ? true : '切断されない'));
            if (d !== true) return d;
            const from = await pageNow(page);
            const { idents } = await getCar(page);
            const other = { ...idents, 0x32: { hw: '2F', diag: '01' } };
            await setCar(page, { lineDown: false, idents: other });
            await press(page, 'CONNECT');
            const c = await connected(page);
            if (c !== true) return c;
            await page.waitForTimeout(2500);
            const off = await stopsSince(page, from);
            const r = off === 0 ? await notClaimed(page) : `止める電文 ${off} 通`;
            await setCar(page, { idents });
            return r;
        }),
        check('IDENT の違う相手：元の車につなぎ直すと、そこで一度送って止める', async (page) => {
            const from = await pageNow(page);
            await press(page, 'DISCONNECT');
            await page.waitForTimeout(1000);
            await press(page, 'CONNECT');
            const said = await until(page, async () => (/接続が戻りました。油圧ポンプを止めました/.test(await screenText(page)) ? true : '止めたと言わない'));
            const off = await stopsSince(page, from);
            return said === true && off !== 1 ? `止める電文 ${off} 通` : said;
        }),

        // ---- キーがまだ切れていて、つないでも答えない時
        pumpOn('まだ答えない'),
        pulled('まだ答えない'),
        check('まだ答えない：DISCONNECT のあと、答えない車に CONNECT すると、止める電文を送らず、止めたと言わない', async (page, st) => {
            await press(page, 'DISCONNECT');
            const d = await until(page, async () => ((await tool(page, 'monitoring_status')).link === 'disconnected' ? true : '切断されない'));
            if (d !== true) return d;
            st.silent = await pageNow(page);
            await press(page, 'CONNECT');
            const c = await connected(page);
            if (c !== true) return c;
            const lost = await until(page, async () => (/接続が切れました/.test(await screenText(page)) ? true : '答えが無いと言わない'));
            if (lost !== true) return lost;
            await page.waitForTimeout(3000);
            const off = await stopsSince(page, st.silent);
            return off === 0 ? notClaimed(page) : `止める電文 ${off} 通`;
        }),
        check('まだ答えない：同じ接続のまま答えるようになると、一度だけ送り、答えを見てから「止めました」と言う', async (page, st) => {
            await setCar(page, { lineDown: false });
            const said = await until(page, async () => (/接続が戻りました。油圧ポンプを止めました/.test(await screenText(page)) ? true : '止めたと言わない'));
            if (said !== true) return said;
            await page.waitForTimeout(3000);
            const off = await stopsSince(page, st.silent);
            if (off !== 1) return `止める電文 ${off} 通`;
            return /接続が切れました/.test(await screenText(page)) ? '切れたと言ったまま' : true;
        }),

        // ---- 抜けたあと STOP。その前に一度ふつうに止め、前の「止めた」が今の停止の顔で残らないことも見る
        pumpOn('ふつうの STOP'),
        check('ふつうの STOP：答えがあれば「止めました」と言う', async (page) => {
            await page.locator(PUMP_ROW).first().locator('[data-test="tj-stop"]').click();
            return until(page, async () => (/油圧ポンプを止めました/.test(await screenText(page)) ? true : '止めたと言わない'));
        }),
        pumpOn('抜けて STOP'),
        check('抜けて STOP：抜けた直後に STOP を押しても、止めたとは言わない', async (page, st) => {
            st.down = await pageNow(page);
            await setCar(page, { lineDown: true });
            await page.locator(PUMP_ROW).first().locator('[data-test="tj-stop"]').click();
            const t0 = Date.now();
            while (Date.now() - t0 < 14000) {
                const claim = (await screenText(page)).split('\n').find((l) => /油圧ポンプ/.test(l) && CLAIMS.test(l));
                if (claim) return `止まったと言う：${claim}`;
                await page.waitForTimeout(300);
            }
            return true;
        }),
        check('抜けて STOP：AI の状態も、答えが無かったと言う', async (page) => {
            const l = (await tool(page, 'monitoring_status')).lastStop;
            return l && l.answered === false ? true : JSON.stringify(l);
        }),
        check('線が本当に戻ると、止める電文が車に届き、「接続が戻りました。…止めました」と言う', async (page) => {
            const up = await pageNow(page);
            await setCar(page, { lineDown: false });
            const r = await until(page, async () => (/接続が戻りました。油圧ポンプを止めました/.test(await screenText(page)) ? true : '戻って止めたと言わない'));
            if (r !== true) return r;
            return (await wireSince(page, up)).some((f) => f.hex === PUMP_OFF) ? true : '止める電文が無いのに止めたと言う';
        }),
        { shot: 's04-line-back' },

        // ---- STOP の聞き直しが終わった直後、切れたと数える前に線が戻る
        pumpOn('すぐ戻る'),
        check('すぐ戻る：抜けて STOP を押し、聞き直しが終わった直後に線が戻ると、送り直し、答えを見てから止めたと言う', async (page) => {
            await setCar(page, { lineDown: true });
            await page.locator(PUMP_ROW).first().locator('[data-test="tj-stop"]').click();
            await until(page, async () => (/BUSY/.test(await screenText(page)) ? true : 'まだ'), 3000);
            const over = await until(page, async () => (/BUSY/.test(await screenText(page)) ? '聞き直しが終わらない' : true), 20000);
            if (over !== true) return over;
            const up = await pageNow(page);
            await setCar(page, { lineDown: false });
            const r = await until(page, async () => (/接続が戻りました。油圧ポンプを止めました/.test(await screenText(page)) ? true : '戻って止めたと言わない'), 8000);
            if (r !== true) return r;
            // The link sends it, and once more behind the marker (its answer is the one that counts); then no more.
            const sent = async (h) => (await wireSince(page, up)).filter((f) => f.hex === h).length;
            const off = await sent(PUMP_OFF);
            await page.waitForTimeout(5000);
            const [later, on] = [await sent(PUMP_OFF), await sent(PUMP_ON)];
            return off >= 1 && off <= 2 && later === off && on === 0 ? true : `止める電文 ${off} 通、その後 ${later} 通、動かす電文 ${on} 通`;
        }),

        // ---- AI の道具で止める
        pumpOn('AI の停止'),
        check('AI の停止：抜けた後に monitoring_stop_outputs で止めても、止めたものに数えない', async (page) => {
            await setCar(page, { lineDown: true });
            const r = await tool(page, 'monitoring_stop_outputs');
            await setCar(page, { lineDown: false });
            const ok = Array.isArray(r?.stopped) && r.stopped.length === 0 && r.unconfirmed?.length === 1 && /do not say/i.test(r.note ?? '');
            return ok ? true : JSON.stringify(r);
        }),

        // ---- 動いたまま画面を開き直す
        pumpOn('開き直し'),
        check('開き直し：前回のことを、止めたとは言わずに伝える', async (page) => {
            page.once('dialog', (d) => void d.accept());
            await page.reload();
            await page.waitForFunction(() => !!window.__monitoringE2E, null, { timeout: 15000 });
            await page.waitForTimeout(1500);
            const r = await notClaimed(page);
            if (r !== true) return r;
            const p = (await tool(page, 'monitoring_status')).previousPage;
            return /Not confirmed stopped/.test(p?.[0]?.note ?? '') ? true : `AI には：${JSON.stringify(p)}`;
        }),
        { shot: 's05-reopened' },

        // ---- SERVICE の手順（0x08）
        { ui: 'module', value: 'smg2', means: 'SMG II を選ぶ' },
        connectPractice[0],
        connectPractice[1],
        { car: { engineRunning: false }, means: 'エンジンを止める' },
        startProcedure('手順の途中で抜ける'),
        check('手順の途中で抜ける：止まったとは言わず、確かめられていないと言う', async (page) => {
            await setCar(page, { lineDown: true });
            const r = await until(page, async () => (/手順が止まったか確かめられていません/.test(await dialogText(page)) ? true : (await dialogText(page)).slice(0, 300)), 40000);
            if (r !== true) return r;
            const claim = /止まりました|止めました|中止しました|送信済み/.exec(await dialogText(page));
            if (claim) return `止まったと言う：${claim[0]}`;
            const p = (await tool(page, 'monitoring_status')).lastProcedure;
            return /not confirmed/.test(p?.reason ?? '') ? true : `AI には：${JSON.stringify(p)}`;
        }),
        { shot: 's06-procedure-pulled' },
        check('線を戻し、手順の画面を閉じる', async (page) => {
            await setCar(page, { lineDown: false });
            await page.locator('[role=dialog] button:has-text("Close"), [role=dialog] button:has-text("閉じる")').last().click();
            return until(page, async () => ((await page.locator('[role=dialog]').count()) === 0 ? true : '閉じない'));
        }),
        startProcedure('抜けて ABORT'),
        check('抜けて ABORT：答えが無ければ「中止しました」と言わない', async (page) => {
            await setCar(page, { lineDown: true });
            await page.locator('[role=dialog] button:has-text("ABORT")').first().click();
            const t0 = Date.now();
            let known = false;
            while (Date.now() - t0 < 25000 && !known) {
                const t = await dialogText(page);
                if (/中止しました|止まりました|止めました|送信済み/.test(t)) return `止まったと言う：${t.slice(0, 200)}`;
                known = /手順が止まったか確かめられていません/.test(t);
                await page.waitForTimeout(300);
            }
            await setCar(page, { lineDown: false });
            return known ? true : '確かめられていないと言わない';
        }),
        { shot: 's07-procedure-aborted' },
    ]),
};

export default scenario;
