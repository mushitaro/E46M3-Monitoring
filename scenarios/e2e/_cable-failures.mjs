import { pressPump } from './_cable-day.mjs';
import { PUMP_ON, always, armedOnScreen, check, pageNow, setCar, wireSince } from './_ij.mjs';
import { cableIn, cableNow, goTab, until } from './_cable.mjs';

/**
 * What the owner reads when the car or the cable does not answer, over the real CONNECT: the failure on the wire,
 * through Mate and the link, to the words on the notice line — and the next press, which reads the car again.
 * The words themselves are the app's from before; this holds that each failure gets its own and that none is
 * silent, shown as "no faults", or left standing after a good read.
 */
const notice = async (page) => (await page.locator('[data-region="hub"]').innerText()).replace(/\s+/g, ' ');
const press = (page, text) => page.locator(`button:visible:has-text("${text}")`).last().click({ timeout: 5000 });
const faults = async (page) => (await page.locator('#narrow-list').innerText());

const failure = (name, inject, words) => [
    check(`${name}：READ を押すと、理由が画面に出て、前の故障を「読めた」と見せない`, async (page) => {
        await setCar(page, { inject: [{ to: 0x12, ctrl: 0x04, times: 99, ...inject }] });
        const t0 = Date.now();
        await press(page, 'READ');
        const r = await until(page, async () => (words.test(await notice(page)) ? true : `お知らせの行：${(await notice(page)).slice(-160)}`), 15000);
        if (r === true) console.log(`        ${name}: said after ${Date.now() - t0} ms`);
        return r === true && /RETRY/.test(await notice(page)) !== true ? 'RETRY が無い' : r;
    }),
    { shot: `f-${inject.kind}` },
    check(`${name}の後：車が答えると、READ で故障 0x43 が出て、理由の文は消える`, async (page) => {
        await setCar(page, { inject: [] });
        await press(page, 'READ');
        return until(page, async () => (!words.test(await notice(page)) && (await faults(page)).includes('0x43') ? true : (await notice(page)).slice(-160)));
    }),
];

export const cableFailures = (kind) => always([
    cableIn(kind),
    { ui: 'module', value: 'mss54', means: 'DME（MSS54）を選ぶ。PRACTICE は入れない' },
    { car: { dmeFaults: [{ code: 0x43, type: 0x84, frequency: 2 }] }, means: '車の故障は 0x43 の 1 件' },
    check('ケーブルを選ばずに閉じる：つながらず、CONNECT のまま、もう一度押せる', async (page) => {
        await page.evaluate(() => window.__cable.pull());
        await press(page, 'CONNECT');
        await page.waitForTimeout(1500);
        await page.evaluate(() => window.__cable.plugIn());
        const n = await notice(page);
        return (await cableNow(page)).opened === 0 && !/DISCONNECT/.test(n) && /CONNECT/.test(n) ? true : n.slice(-160);
    }),
    ...(kind === 'web-usb'
        ? [
              check('使えないチップ（FT232H）のケーブル：使えるチップの名前が画面に出る', async (page) => {
                  await page.evaluate(() => {
                      window.__cable.chip = 9;
                  });
                  await press(page, 'CONNECT');
                  return until(page, async () => (/FT232/.test(await notice(page)) ? true : (await notice(page)).slice(-160)));
              }),
              { shot: 'f-chip' },
              check('使えるケーブルに替える', async (page) => {
                  await page.evaluate(() => {
                      window.__cable.pull();
                      window.__cable.chip = 6;
                      window.__cable.plugIn();
                  });
                  return true;
              }),
          ]
        : []),
    { ui: 'click', text: 'CONNECT', settle: 2500, means: 'つなぐ' },
    { ui: 'click', text: 'READ', settle: 2500, means: '一度読む' },
    check('つながって 0x43 が出る', (page) => until(page, async () => ((await faults(page)).includes('0x43') ? true : '0x43 が無い'))),
    ...failure('車が答えない', { kind: 'silent' }, /Timed out/),
    ...failure('車が断る', { kind: 'negative' }, /rejected \(status 0xa2\)/),
    ...failure('車が忙しい', { kind: 'busy' }, /busy \(status 0xa1\)/),
    ...failure('答えが短い', { kind: 'short' }, /Invalid errorMemory/),
    // The gate before a drive, measured on the car over the same cable.
    { ui: 'click', text: 'DISCONNECT', settle: 1500 },
    { ui: 'module', value: 'smg2', means: 'SMG II を選ぶ' },
    { ui: 'click', text: 'CONNECT', settle: 2500 },
    goTab('ACTUATOR'),
    { car: { batteryV: 11.9 }, means: '電圧が 11.9 V' },
    check('門が断る：油圧ポンプの RUN → 実行で、電圧の理由が画面に出て、始める電文は車に行かない', async (page) => {
        const from = await pageNow(page);
        await pressPump(page);
        const r = await until(page, async () => (/11\.9\s*V/.test(await notice(page)) && /12\s*V\s*以上/.test(await notice(page)) ? true : (await notice(page)).slice(-160)));
        if ((await wireSince(page, from)).some((f) => f.hex === PUMP_ON)) return '始める電文が車に行った';
        return (await armedOnScreen(page)) ? '動作中になった' : r;
    }),
    { shot: 'f-gate' },
    { car: { batteryV: null, speedKmh: 40, engineRunning: true }, means: '電圧は戻り、車が走り出す' },
    check('門が断る：走っている間は行に「走行中」と出て、RUN が押せないか、押しても電文は行かない', async (page) => {
        const from = await pageNow(page);
        const row = page.locator('li[data-row="STEUERN_STELLGLIED:HYDROPUMPE/AKTIV"]').first();
        const r = await until(page, async () => (/走行中/.test(await row.innerText()) ? true : (await row.innerText()).replace(/\s+/g, ' ')), 15000);
        if (r !== true) return r;
        if (await row.locator('[data-test="tj-run"]').isEnabled()) await pressPump(page).catch(() => {});
        await page.waitForTimeout(1500);
        return (await wireSince(page, from)).some((f) => f.hex === PUMP_ON) ? '始める電文が車に行った' : true;
    }),
    { shot: 'f-moving' },
    { car: { speedKmh: 0, engineRunning: false }, means: '車が止まる' },
    { ui: 'click', text: 'DISCONNECT', settle: 1500 },
    { ui: 'module', value: 'mss54', means: 'DME に戻す' },
    { ui: 'click', text: 'CONNECT', settle: 2500 },
    goTab('DIAGNOSIS'),
    check('つないだまま何もしていない時にケーブルが抜ける：10 秒以内に切れたと言う', async (page) => {
        await page.evaluate(() => window.__cable.pull());
        return until(page, async () => (/切れました/.test(await notice(page)) ? true : (await notice(page)).slice(-160)), 10000);
    }),
    { shot: 'f-pulled' },
]);
