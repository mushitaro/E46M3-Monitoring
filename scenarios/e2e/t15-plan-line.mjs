import { connectPractice, plan, startProbe, tool } from './_lib.mjs';

/**
 * #15 and #16 (owner, 2026-11-28; the plan's T15 and T16).
 *
 * #15 — a session's plans are one line of versions. The assistant writes on the version it read; a
 * plan written on an older one (the desk or the screen wrote the next version first) is refused with
 * what the plan is now, and the assistant reads again and writes on it. CO-WORK written before the
 * page heard the server's time (the head unit's clock) is put right when it does, so the mandate
 * given then still stands and PROBE runs its plan.
 *
 * #16 — with nothing placed on the board, a PROBE run draws its own graph and value cards in the
 * second window; monitoring_status says so, with the numbers the screen draws.
 */
const WORDS = '油温と水温の上がり方を見て';
const YEARS_20 = 20 * 365 * 86_400_000;

const scenario = {
    id: 'T15',
    title: '計画はいつも一本（古い版から書くと断られて読み直す）・時計が合う前の委任も生きる・ボードが自分で出す値が AI にも届く',
    story:
        'ページがサーバーの時刻を聞く前に、オーナーの言葉で調査を任され、AI が計画の 1 版を書く。時刻を聞くと 20 年進むが、委任は生きたままで PROBE が走る。' +
        '何も置かずに走らせると二枚目の窓にグラフと値のカードが出て、AI の status にも同じ値が入る。止めたあと、AI が 1 版の上に 2 版を書く。もう一度 1 版の上に書こうとすると断られ、今は 2 版だと言われる。',
    car: { dmeFaults: [], speedKmh: 0 },
    steps: [
        { say: WORDS },
        {
            check: {
                desc: 'ページはまだサーバーの時刻を聞いていない（ナビの時計のまま）',
                run: async (page) => {
                    await page.evaluate(() => window.__monitoringE2E.clock.forget());
                    return true;
                },
            },
        },
        ...connectPractice,
        {
            ai: 'monitoring_investigate',
            args: { words: WORDS, modules: ['mss54'], days: 7, mode: 'symptom' },
            means: '時計が合う前に、症状の調査として任される',
            expect: (r) => (r && r.record && r.mandate ? true : JSON.stringify(r)),
            keep: (r, st) => Object.assign(st, { record: r.record, mandate: r.mandate }),
        },
        plan({ purpose: '暖まり方', steps: [{ n: 1, do: '油温・水温と回転', kind: 'sample', channels: ['3:n', '3:tmot', '3:toel', '3:wdk1'] }] }),
        {
            check: {
                desc: 'サーバーの時刻を聞く：20 年進む。任せた言葉は生きたまま',
                run: async (page, st) => {
                    const now = await page.evaluate(() => window.__monitoringE2E.clock.now());
                    const step = await page.evaluate((iso) => window.__monitoringE2E.clock.hear(iso), new Date(now + YEARS_20).toISOString());
                    if (Math.abs(step - YEARS_20) > 120_000) return `step ${step}`;
                    for (let i = 0; i < 20; i++) {
                        const c = await tool(page, 'monitoring_cowork', { record: st.record });
                        if (c?.mandate?.standing === true) return true;
                        await page.waitForTimeout(250);
                    }
                    return `委任が切れたまま：${JSON.stringify((await tool(page, 'monitoring_cowork', { record: st.record }))?.mandate)}`;
                },
            },
        },
        startProbe,
        { wait: 3000 },
        {
            check: {
                desc: '何も置かずに走らせる：status の shown に、画面が自分で出すグラフと値のカード（T16）',
                run: async (page, st) => {
                    const s = await tool(page, 'monitoring_status');
                    const shown = s?.shown;
                    if (!shown || shown.kind !== 'auto' || shown.record !== st.record) return `shown: ${JSON.stringify(shown).slice(0, 300)}`;
                    if (shown.graph?.channel !== '3:n' || typeof shown.graph?.value !== 'number' || !(shown.graph.n > 0)) return `graph: ${JSON.stringify(shown.graph)}`;
                    const cards = (shown.cards ?? []).map((c) => c.channel);
                    return ['3:tmot', '3:toel', '3:wdk1'].every((c) => cards.includes(c)) && (s.board ?? []).length === 0 ? true : `cards: ${cards.join(',')}`;
                },
            },
        },
        { ai: 'monitoring_display', args: { pane: 'visu' }, means: '二枚目の窓を出す', expect: () => true },
        { wait: 800 },
        { screen: { desc: '二枚目の窓に、回転のグラフと油温・水温のカード', has: ['エンジン回転数', 'LIVE'] } },
        { shot: 'auto-picture' },
        { ai: 'monitoring_stop_log', args: { confirmed: true }, means: '止める（復唱のあと）', expect: (r) => (JSON.stringify(r).includes('probe') ? true : JSON.stringify(r)) },
        { wait: 1500 },
        {
            check: {
                desc: '読んだ版を言わずに書くと、今の版を言われる（T15）',
                run: async (page, st) => {
                    const r = await tool(page, 'monitoring_plan', { record: st.record, mandate: st.mandate, purpose: '版を言わない', steps: [{ n: 1, do: '回転', kind: 'sample', channels: ['3:n'] }] });
                    return /plan is v1 .*on: 1/.test(r?.error ?? '') ? true : JSON.stringify(r).slice(0, 300);
                },
            },
        },
        {
            check: {
                desc: '1 版の上に 2 版を書く。CO-WORK の次は 2 版の上の 3 版',
                run: async (page, st) => {
                    const r = await tool(page, 'monitoring_plan', { record: st.record, mandate: st.mandate, on: 1, purpose: '暖まり方 + 吸気温', steps: [{ n: 1, do: '油温・水温・吸気温', kind: 'sample', channels: ['3:n', '3:tmot', '3:toel', '3:tan'] }] });
                    if (r?.v !== 2) return JSON.stringify(r).slice(0, 300);
                    const c = await tool(page, 'monitoring_cowork', { record: st.record });
                    return c?.plan?.v === 2 && c?.nextPlan?.on === 2 && c?.nextPlan?.v === 3 && c?.line === 'PLAN v2' ? true : JSON.stringify(c).slice(0, 300);
                },
            },
        },
        {
            check: {
                desc: 'もう一度 1 版の上に書くと断られ、今は 2 版だと言われる。計画は二つに分かれない',
                run: async (page, st) => {
                    const r = await tool(page, 'monitoring_plan', { record: st.record, mandate: st.mandate, on: 1, purpose: '古い版から', steps: [{ n: 1, do: '回転', kind: 'sample', channels: ['3:n'] }] });
                    if (!/stale plan: the plan is now v2 \(.*\); read it again and write on it: re .*, v 3/.test(r?.error ?? '')) return JSON.stringify(r).slice(0, 300);
                    const c = await tool(page, 'monitoring_cowork', { record: st.record });
                    const plans = (c?.list ?? []).filter((e) => e.kind === 'plan').map((e) => e.v);
                    return plans.join(',') === '1,2' ? true : `plans ${plans.join(',')}`;
                },
            },
        },
    ],
};

export default scenario;
