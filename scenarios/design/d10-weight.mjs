import { always, check, connectPractice } from './_design.mjs';

/**
 * T13（計画の試験）「重さ」：CPU を 4 分の 1 に絞って、MSS54 の ACTUATOR（いちばん行の多い一覧）を描くときと、
 * DATALOG の記録中に、一度の描きが上限を超えず、メモリが増え続けないか。
 *
 * 上限は計画で「[値] ms」のまま決まっていない。ここでは仮に 200 ms を置き、測った数を報告に残す（運営者が決める）。
 * メモリは計画の 10 分の代わりに 3 分の記録で、始めと終わりの差を見る。
 */
const LIMIT_MS = 200;
const RECORD_S = 180;

const longest = (page) => page.evaluate(() => window.__longest ?? null);

export default {
    id: 'D10',
    title: 'T13：CPU を 4 分の 1 にして、長い一覧と記録中の一度の描きとメモリを測る',
    story: 'CPU を 4 分の 1 に絞り、MSS54 の ACTUATOR を開き、DATALOG で 3 分記録する。いちばん長い一度の処理と、メモリの増え方を測る。',
    steps: always([
        ...connectPractice,
        check('CPU を 4 分の 1 に絞り、長い処理を数え始める', async (page, st) => {
            st.cdp = await page.context().newCDPSession(page);
            await st.cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
            await page.evaluate(() => {
                window.__longest = 0;
                new PerformanceObserver((l) => {
                    for (const e of l.getEntries()) window.__longest = Math.max(window.__longest, e.duration);
                }).observe({ type: 'longtask', buffered: false });
            });
            return true;
        }),
        { ai: 'monitoring_display', args: { show: 'actuator', pane: 'list' } },
        { wait: 3000 },
        check(`MSS54 の ACTUATOR を描く一度の処理が ${LIMIT_MS} ms 以下（仮の上限）`, async (page, st) => {
            const ms = Math.round((await longest(page)) ?? -1);
            st.actuatorMs = ms;
            return ms <= LIMIT_MS ? true : `いちばん長い処理 ${ms} ms`;
        }),
        { ai: 'monitoring_display', args: { show: 'datalog', pane: 'list' } },
        { wait: 800 },
        check('記録を始める', async (page, st) => {
            await page.evaluate(() => (window.__longest = 0));
            st.heap0 = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
            const r = await page.evaluate(() => window.__monitoringE2E.tool('monitoring_start_log', {}));
            return r && !r.error ? true : JSON.stringify(r).slice(0, 200);
        }),
        { wait: RECORD_S * 1000 },
        check(`記録中の一度の処理が ${LIMIT_MS} ms 以下（仮の上限）`, async (page) => {
            const ms = Math.round((await longest(page)) ?? -1);
            return ms <= LIMIT_MS ? true : `いちばん長い処理 ${ms} ms`;
        }),
        check(`${RECORD_S} 秒の記録でメモリが増え続けない（増えたのが 20 MB 以下）`, async (page, st) => {
            const heap1 = await page.evaluate(() => performance.memory?.usedJSHeapSize ?? null);
            if (st.heap0 == null || heap1 == null) return 'メモリを測れない';
            const mb = (heap1 - st.heap0) / 1048576;
            return mb <= 20 ? true : `${mb.toFixed(1)} MB 増えた（${(st.heap0 / 1048576).toFixed(1)} → ${(heap1 / 1048576).toFixed(1)} MB）`;
        }),
        { ai: 'monitoring_stop_log', args: { confirmed: true } },
    ]),
};
