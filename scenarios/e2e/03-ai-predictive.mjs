import { connectPractice, plan, scanAndWait, startProbe, tool } from './_lib.mjs';

/** 予兆保全 (operator, 2026-11-01): no fault, check everything against criteria, then again, and compare. */
const WORDS = '健康診断して。前回と比べて';

const scenario = {
    id: 'S03',
    title: 'AI 予兆保全：故障なし → 全部を見る → 2 回測って比べる',
    story:
        '故障の無い車で、オーナーが健康診断を頼む。AI は全モジュールを読み、故障が無いことを言い、予兆保全の調査として停車中のライブ値と学習値を判定つきで取る。' +
        '同じ記録でもう一度測り、1 回目と比べる。',
    car: { dmeFaults: [] },
    steps: [
        { say: WORDS },
        ...connectPractice,
        ...scanAndWait,
        {
            ai: 'monitoring_faults',
            means: 'どのモジュールにも DME の解読できる故障は無い',
            expect: (r) => (/0x2A/i.test(JSON.stringify(r)) ? 'DME に 0x2A がある' : true),
        },
        { screen: { desc: 'DME は「故障なし」', has: ['全モジュール', '故障なし'] } },
        {
            ai: 'monitoring_investigate',
            args: { words: WORDS, modules: [], days: 30, mode: 'predictive' },
            means: '予兆保全の調査として任される',
            expect: (r) => (r && r.record && r.mandate ? true : JSON.stringify(r)),
            keep: (r, st) => Object.assign(st, { record: r.record, mandate: r.mandate }),
        },
        plan({
            purpose: '停車・アイドルの健康診断',
            criteria: '電源電圧とセンサの電源が、DME が故障と判断する範囲の外に出ない。点火角の揺れは基準なし（値だけ見る）',
            judge: [
                { id: 'J1', channel: '3:ub', stat: 'min', op: '>', value: 8.9, unit: 'V', provenance: 'program', note: 'DME が電源電圧の故障と判断する境目（K_UB_ML_MIN）' },
                { id: 'J2', channel: '19:tz1', stat: 'spread', op: '<=', value: 5, provenance: 'authored', note: '点火角の揺れ' },
            ],
            steps: [
                { n: 1, do: 'ライブ値をブロックごと', kind: 'sample', channels: ['19:*', '3:ub'] },
                { n: 2, do: '学習値', kind: 'adapt', when: 'parked' },
            ],
        }),
        startProbe,
        { wait: 4000 },
        { ai: 'monitoring_stop_log', args: { confirmed: true }, means: '1 回目を止める', expect: (r) => (JSON.stringify(r).includes('probe') ? true : JSON.stringify(r)) },
        { wait: 1500 },
        {
            ai: 'monitoring_run_overview',
            means: '出所のある J1 は合格、出所の無い J2 は値だけで合否が付かない',
            expect: (r) => {
                const j = r?.judges ?? [];
                return j.length === 2 && j[0].pass === true && j[1].pass === null && typeof j[1].value === 'number' ? true : JSON.stringify(j);
            },
        },
        startProbe,
        { wait: 4000 },
        { ai: 'monitoring_stop_log', args: { confirmed: true }, means: '2 回目を止める', expect: (r) => (JSON.stringify(r).includes('probe') ? true : JSON.stringify(r)) },
        { wait: 1500 },
        {
            check: {
                desc: 'AI が 2 回目を 1 回目と比べる：値ごとの変化が返る',
                run: async (page, st) => {
                    const r = await tool(page, 'monitoring_compare', { record: st.record });
                    st.compare = r;
                    const s = JSON.stringify(r);
                    return r && !r.error && /19:/.test(s) ? true : s.slice(0, 300);
                },
            },
        },
        { shot: 'compared' },
    ],
};

export default scenario;
