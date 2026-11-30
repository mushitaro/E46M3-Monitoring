import { connectPractice, tool } from './_lib.mjs';
import { check, screenText } from './_ij.mjs';

/**
 * T12 落ちた記録（オーナーの頼み #17、監査 M5・K5）。READ の最中にページが落ちる（タブが殺される、ナビの
 * ブラウザが落ちる、メモリが足りない）。閉じる処理は何も走らない。開き直すと、それが一度だけ知らせの行に出て、
 * `>_` の一行目と MEMORY の「落ちた記録」と AI の状態に残る。ふつうに閉じて開き直したときは、落ちた記録は増えず、
 * 知らせも二度目は出ない。
 */
// Design v20 N5-1 (owner OK, 2026-11-29): 「前回は [時刻] に閉じずに終わりました。>_ と MEMORY に残っています。」.
// What was running is said in >_ and on MEMORY (N5-3, N5-5), checked below.
const CRASH_NOTICE = '閉じずに終わりました';
const BYTES = /\b[0-9a-f]{2}(?:\s[0-9a-f]{2}){2,}\b/i;
const VIN = /[A-HJ-NPR-Z0-9]{17}|JR12345/;

/** This page's footprint as the device holds it (lib/crashRecord). */
const footprints = (page) =>
    page.evaluate(() =>
        Object.keys(localStorage)
            .filter((k) => k.startsWith('monitoring.footprint.'))
            .map((k) => ({ key: k, value: localStorage.getItem(k) })),
    );

const scenario = {
    id: 'T12',
    title: '落ちた記録：READ の最中にページが落ち、開き直すと残っている',
    story:
        'オーナーがナビで PRACTICE につなぎ、全モジュールの READ を始める。その最中にページが落ちる（ブラウザのタブが死ぬ。閉じる処理は走らない）。' +
        '開き直すと、知らせの行が一度だけ「前回ページが落ちました」と言い、通信ログ `>_` の一行目、MEMORY の「落ちた記録」、AI の monitoring_status に同じ記録がある。' +
        'ふつうに読み込み直すと、知らせは二度と出ず、記録も増えない。記録にバイトも VIN も無い。',
    steps: [
        ...connectPractice,
        { ui: 'click', text: 'READ', settle: 1200, means: 'ALL MODULES の READ：全モジュールの故障を順に読み始める' },
        check('READ（全モジュール）が走っている', async (page) => {
            const s = await tool(page, 'monitoring_status');
            return s.scan?.running === true ? true : `scan ${JSON.stringify(s.scan)}`;
        }),
        check('足跡が端末にあり、READ（全モジュール）を走らせていると書いてある。閉じた印は無い', async (page, st) => {
            for (let i = 0; i < 20; i++) {
                const f = (await footprints(page)).map((x) => JSON.parse(x.value));
                const mine = f.find((x) => x.activity?.kind === 'scan');
                if (mine) {
                    st.page = mine.page;
                    return mine.closed === null ? true : `closed: ${mine.closed}`;
                }
                await page.waitForTimeout(250);
            }
            return `足跡が無い: ${JSON.stringify(await footprints(page)).slice(0, 300)}`;
        }),
        check('足跡にバイトも VIN も無い', async (page) => {
            const all = JSON.stringify(await footprints(page));
            return BYTES.test(all) || VIN.test(all) ? `足跡に ${all.match(BYTES)?.[0] ?? all.match(VIN)?.[0]}` : true;
        }),
        { crash: true, means: 'READ の最中にナビのブラウザが落ち（閉じる処理は走らない）、オーナーが MONITORING を開き直す' },
        { shot: 'reopened' },
        check('知らせの行が、落ちたことを一度だけ言い、>_ と MEMORY を指す（設計 N5-1）', async (page) => {
            const text = await screenText(page);
            const n = text.split(CRASH_NOTICE).length - 1;
            if (n !== 1) return `「${CRASH_NOTICE}」が ${n} 回`;
            return /前回は .+? に閉じずに終わりました。>_ と MEMORY に残っています。/.test(text) ? true : '>_ と MEMORY を指さない';
        }),
        check('AI の状態にも落ちた記録がある：1 件、READ（全モジュール）、バイトと VIN なし', async (page, st) => {
            const s = await tool(page, 'monitoring_status');
            const c = s.crashes;
            st.crashes = c;
            if (!c) return 'status に crashes が無い';
            const raw = JSON.stringify(c);
            if (BYTES.test(raw) || VIN.test(raw)) return `バイトか VIN: ${raw.slice(0, 200)}`;
            return c.count === 1 && c.foundThisOpen === 1 && c.latest?.running === 'scan' && c.latest.screen === 'diagnosis' && c.latest.practice === true
                ? true
                : raw.slice(0, 300);
        }),
        check('重さを測っている：記録とこのページの重さ（最長の処理、JS ヒープ）が数か null', async (page, st) => {
            const ok = (w) => w && ['longestTaskMs', 'heapMB'].every((k) => w[k] === null || typeof w[k] === 'number');
            return ok(st.crashes?.latest?.weight) && ok(st.crashes?.weightNow) ? true : JSON.stringify({ latest: st.crashes?.latest?.weight, now: st.crashes?.weightNow });
        }),
        { ui: 'click', selector: 'button[title="COMMS LOG"]', settle: 500, means: '人が通信ログ `>_` を開く' },
        check('`>_` の一行目が落ちた記録', async (page) => {
            const first = await page.evaluate(() => {
                const row = document.querySelector('[data-crash-record]');
                if (!row) return null;
                return { text: row.textContent, first: row.parentElement?.firstElementChild === row };
            });
            if (!first) return '`>_` に落ちた記録の行が無い';
            // Design v20 N5-3: 「落ちた · 前回はきちんと閉じずに終わった · …」.
            return first.first && /落ちた/.test(first.text) && /閉じずに終わった/.test(first.text) && /READ（全モジュール）/.test(first.text) ? true : JSON.stringify(first);
        }),
        { shot: 'log' },
        check('`>_` を閉じる', async (page) => {
            await page.keyboard.press('Escape');
            await page.waitForTimeout(300);
            return true;
        }),
        { ui: 'tab', name: 'MEMORY' },
        // Design v20 N5-5・N5-7 (owner OK, 2026-11-29): MEMORY says the crash in one line with 「開く」; what it weighed
        // is on MULTI once it is opened.
        { screen: { desc: 'MEMORY の「落ちた記録」に 1 件、何をしていたか', has: ['落ちた記録', 'READ（全モジュール）'] } },
        { ui: 'click', selector: '[data-crash-row] button', settle: 800, means: '人が落ちた記録の「開く」を押す' },
        { screen: { desc: '開くと右の窓に重さ（JS ヒープ・最後の足跡の間隔）', has: ['JS ヒープ', '最後の足跡の間隔'] } },
        { shot: 'memory' },
        { reload: true, means: 'ふつうに読み込み直す（pagehide が閉じた印を書く）' },
        check('ふつうに閉じたあとは、知らせは二度と出ない', async (page) => {
            const text = await screenText(page);
            return text.includes(CRASH_NOTICE) ? '知らせがもう一度出た' : true;
        }),
        check('ふつうに閉じても落ちた記録は増えない（1 件のまま、この開きで見つけたものは 0）', async (page) => {
            const s = await tool(page, 'monitoring_status');
            return s.crashes?.count === 1 && s.crashes.foundThisOpen === 0 ? true : JSON.stringify(s.crashes).slice(0, 300);
        }),
        { ui: 'tab', name: 'MEMORY' },
        { screen: { desc: 'MEMORY の「落ちた記録」はそのまま残る', has: ['落ちた記録', 'READ（全モジュール）'] } },
    ],
};

export default scenario;
