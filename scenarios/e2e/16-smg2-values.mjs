import { connectPractice, plan, startProbe, tool } from './_lib.mjs';

/**
 * SMG II's values (operator's ask, 2026-11-12: 「SMG2 の状態、健全度を診断して」「データログを取って」).
 * The first PROBE run on SMG II sat at 0/3 for two minutes with nothing to say why: its reads go
 * only with the car measured stationary, and the car was moving. Now each held step says why, a
 * fault read behind it still goes, and when the car stops the reads go and come back as values —
 * read by SMG II's own SGBD code (lib/sgbd), named, with units.
 */
const WORDS = 'SMG2 の状態、健全度を診断して。データログも取って';

/** One made-up entry (location 0x13 in SMG II's own table, one set of conditions), not a car's. */
const SMG2_ENTRY = [0x01, 0x13, 0x81, 0x00, 0x3f, 0x10, 0x00, 0x40, 0x01, 0x80, ...new Array(56).fill(0)];

const overview = (page) => tool(page, 'monitoring_run_overview');

const scenario = {
    id: 'S16',
    title: 'SMG II の値：走行中も入出力・故障・学習値を読む（運営者 2026-11-15・11-27）→ 計画が停車中と言う段は止まってから → 値と単位で返る',
    story:
        '40 km/h で走りながら、SMG II の入出力の値・故障メモリ・油温の記録・学習値の計画を回す。状態の値は走行中も読むと運営者が決めた' +
        '（2026-11-15）ので、入出力の読み取りと故障読取は走行中に済み、油温も記録される。学習値の読取も状態の値として表に通る' +
        '（運営者 2026-11-27「推奨で直してください」、ASSISTANT-LAYERS.md Q5）ので走行中に済む。計画が「停車中」と書いた段だけが' +
        '止まるのを待ち、止まると読まれる。エンジン回転数などは名前と単位つきで返る。',
    car: { dmeFaults: [], speedKmh: 40, moduleFaults: { 0x32: SMG2_ENTRY } },
    steps: [
        { say: WORDS },
        ...connectPractice,
        {
            ai: 'monitoring_investigate',
            args: { words: WORDS, modules: ['smg2'], days: 7, mode: 'predictive' },
            means: 'SMG II の予兆保全として任される',
            expect: (r) => (r && r.record && r.mandate ? true : JSON.stringify(r)),
            keep: (r, st) => Object.assign(st, { record: r.record, mandate: r.mandate }),
        },
        plan({
            purpose: 'SMG II の健全度の最初の定点',
            steps: [
                { n: 1, do: 'SMG II の入出力の値', kind: 'read', module: 'smg2', job: 'STATUS_IO_LESEN', when: 'any' },
                { n: 2, do: 'SMG II の故障メモリ', kind: 'faults', module: 'smg2', when: 'any' },
                { n: 3, do: '油圧ユニットの温度を記録', kind: 'sample', channels: ['smg2:STATUS_IO_LESEN:STAT_HYDRAULIKTEMPERATUR_WERT'] },
                { n: 4, do: 'SMG II の学習値', kind: 'adapt', module: 'smg2', when: 'any' },
                { n: 5, do: 'SMG II の学習値（止まってから、もう一度）', kind: 'adapt', module: 'smg2', when: 'parked' },
            ],
        }),
        startProbe,
        { wait: 3000 },
        {
            check: {
                desc: '走行中：入出力・故障読取・学習値は済み、計画が「停車中」と書いた段だけが止まるのを待つ',
                run: async (page) => {
                    const o = await overview(page);
                    const [read, faults, , adapt, adaptParked] = o.steps ?? [];
                    const ok =
                        o.running &&
                        read?.state === 'done' &&
                        faults?.state === 'done' &&
                        adapt?.state === 'done' &&
                        adaptParked?.state === 'pending' && adaptParked.sent === 0;
                    return ok ? true : JSON.stringify(o).slice(0, 600);
                },
            },
        },
        {
            check: {
                desc: '走行中の故障の段が、件数だけでなく故障の中身（SGBD の文と走行距離）を返す',
                run: async (page) => {
                    const o = await overview(page);
                    const x = (o.recent ?? []).find((e) => e.step === 2 && e.faults);
                    const f = x?.faults?.[0];
                    return x?.faults.length === 1 && f.text === 'Ansteuerung Shift Lock' && f.when?.[0]?.unit === 'km' ? true : JSON.stringify(x ?? o.recent).slice(0, 600);
                },
            },
        },
        { car: { speedKmh: 0 }, means: '車が止まる' },
        {
            check: {
                desc: '止まると：入出力が読まれ、エンジン回転数が 1/min つきで返る。停車中の段の学習値も読まれる',
                run: async (page) => {
                    for (let i = 0; i < 40; i++) {
                        const o = await overview(page);
                        const [read, , , , adapt] = o.steps ?? [];
                        const x = (o.recent ?? []).find((e) => e.what === 'STATUS_IO_LESEN' && e.outcome === 'ok' && e.values);
                        const rpm = x?.values.find((v) => v.name === 'STAT_MOTORDREHZAHL_WERT');
                        if (read?.state === 'done' && adapt?.state === 'done' && rpm?.unit === '1/min') return true;
                        await page.waitForTimeout(500);
                    }
                    return JSON.stringify(await overview(page)).slice(0, 800);
                },
            },
        },
        {
            check: {
                desc: '止まってからのサンプルに油温が入っている（PRACTICE の答えは 0 の並び：その値の目盛りの 0）',
                run: async (page) => {
                    const r = await tool(page, 'monitoring_moment', { seconds_ago: 0, window_s: 6 });
                    const vals = (r.samples ?? []).map((s) => s.values?.['smg2:STATUS_IO_LESEN:STAT_HYDRAULIKTEMPERATUR_WERT']);
                    return vals.some((v) => typeof v === 'number') ? true : JSON.stringify(r).slice(0, 500);
                },
            },
        },
        { shot: 'smg2-values' },
        { ai: 'monitoring_stop_log', args: { confirmed: true }, means: '止める（復唱のあと）', expect: (r) => (JSON.stringify(r).includes('probe') ? true : JSON.stringify(r)) },
        { wait: 1500 },
    ],
};

export default scenario;
