import { connectPractice, plan, startProbe, tool } from './_lib.mjs';

/**
 * The pace of a PROBE run on the DME and SMG II, as on the owner's drive of 2026-12-30 (tsunagi-m #40):
 * 2.8 s a sample, and 56 s in which the page did nothing right after the fault read. On a page four times
 * slower than the desk's, with a practice car that does not hear a request straight behind another
 * module's answer (practiceCar `quietBetweenMs`).
 */
const WORDS = 'SMG2 の状態を取りながら走る';
const overview = (page) => tool(page, 'monitoring_run_overview');

const scenario = {
    id: 'S49',
    title: 'データログの速さ：故障と学習値を読んでから SMG II の値を取り続ける（遅いナビで。2026-12-30 の走行、tsunagi-m #40）',
    story:
        '40 km/h で走りながら、SMG II の故障・学習値を読み、入出力の値を取り続ける。端末は机の 4 分の 1 の速さ。' +
        '別のモジュールへの要求が答えの直後に出ると聞き落とす模擬実車で、聞き落としが無く、値がそろった間隔で並び、' +
        '画面が固まらず、時間が何にかかったかが monitoring_run_overview で読める。',
    car: { dmeFaults: [], speedKmh: 40 },
    steps: [
        { say: WORDS },
        ...connectPractice,
        {
            ai: 'monitoring_investigate',
            args: { words: WORDS, modules: ['smg2'], days: 7, mode: 'predictive' },
            means: 'SMG II の調査として任される',
            expect: (r) => (r && r.record && r.mandate ? true : JSON.stringify(r)),
            keep: (r, st) => Object.assign(st, { record: r.record, mandate: r.mandate }),
        },
        plan({
            purpose: 'SMG II を走りながら見る',
            steps: [
                { n: 1, do: 'SMG II の故障メモリ', kind: 'faults', module: 'smg2', when: 'any' },
                { n: 2, do: 'SMG II の学習値', kind: 'adapt', module: 'smg2', when: 'any' },
                { n: 3, do: '入出力の値', kind: 'sample', channels: ['smg2:STATUS_IO_LESEN:STAT_HYDRAULIKTEMPERATUR_WERT', 'smg2:STATUS_IO_LESEN:STAT_MOTORDREHZAHL_WERT'] },
            ],
        }),
        {
            check: {
                desc: '端末を遅くし（4 分の 1）、一番長い処理を測り始める',
                run: async (page) => {
                    await page.evaluate(() => {
                        window.__longest = 0;
                        new PerformanceObserver((l) => {
                            for (const e of l.getEntries()) window.__longest = Math.max(window.__longest, e.duration);
                        }).observe({ type: 'longtask' });
                    });
                    const cdp = await page.context().newCDPSession(page);
                    await cdp.send('Emulation.setCPUThrottlingRate', { rate: 4 });
                    return true;
                },
            },
        },
        startProbe,
        { wait: 15000 },
        {
            check: {
                desc: '故障と学習値が済み、値が毎秒 1.5 回より速く並び、2 秒を超える間が無い',
                run: async (page) => {
                    const o = await overview(page);
                    const [faults, adapt] = o.steps ?? [];
                    const c = o.timing?.cycle;
                    return faults?.state === 'done' && adapt?.state === 'done' && c && c.medianMs < 660 && c.maxMs < 2000 ? true : JSON.stringify({ steps: o.steps, rateHz: o.rateHz, samples: o.samples, timing: o.timing }).slice(0, 900);
                },
            },
        },
        {
            check: {
                desc: '時間の内訳が読める：DME と SMG II の往復、値の計算、画面。聞き落としは 0',
                run: async (page) => {
                    const { timing } = await overview(page);
                    const parts = Object.keys(timing?.parts ?? {});
                    const has = ['mss54 LIVE_19', 'smg2 STATUS_IO_LESEN', 'decode', 'page'].every((k) => parts.includes(k));
                    return has && Object.keys(timing.line.unheard).length === 0 ? true : JSON.stringify(timing).slice(0, 600);
                },
            },
        },
        {
            check: {
                desc: '画面が 1.5 秒より長く固まらない（直す前は、故障を読んだ後に故障読取のコードを丸ごと走らせて固まった）',
                run: async (page) => {
                    const ms = Math.round(await page.evaluate(() => window.__longest));
                    return ms < 1500 ? true : `一番長い処理 ${ms} ms`;
                },
            },
        },
        { ai: 'monitoring_stop_log', args: { confirmed: true }, means: '止める（復唱のあと）', expect: (r) => (JSON.stringify(r).includes('probe') ? true : JSON.stringify(r)) },
        { wait: 1500 },
        {
            check: {
                desc: '終わったランにも内訳が残る',
                run: async (page) => {
                    const o = await overview(page);
                    return o.running === false && o.timing?.cycle?.n > 10 ? true : JSON.stringify(o).slice(0, 400);
                },
            },
        },
    ],
};

export default scenario;
