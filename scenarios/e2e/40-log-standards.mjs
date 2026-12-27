import { connectPractice, tool } from './_lib.mjs';

/** Reads the recording until `ok` holds or ten seconds have passed. */
const until = async (page, args, ok) => {
    let r = null;
    for (let i = 0; i < 20; i++) {
        r = await tool(page, 'monitoring_datalog', { max: 2, ...args });
        if (ok(r)) return true;
        await page.waitForTimeout(500);
    }
    return JSON.stringify(r?.standards ?? r).slice(0, 500);
};
const PHYD = 'smg2:STATUS_IO_LESEN:STAT_PHYD_WERT';
const verdict = (r, id) => (r?.standards?.results ?? []).find((x) => x.id === id);
const line = (page) => page.evaluate(() => document.querySelector('[data-test="datalog-standards"]')?.innerText ?? '');

/**
 * A recording is judged as it is taken (engine probe/standards): the oil level, the voltage and SMG II's
 * pressure against the limits in the DME's and SMG II's own programs, and a value none was found for said
 * to have no standard.
 */
const scenario = {
    id: 'S40',
    title: '「オイルの量、大丈夫？」：記録したその場で基準と照らし、外れ・未測定・基準なしを言い分ける',
    story: 'オーナーがオイルの量、電圧、SMG の油圧を記録させる。AI は基準を先に読め、記録はその場で判定される。油量と油圧が下がると外れになり、画面にも同じことが出る。油温と大気圧は「基準なし」と返る。',
    car: { dmeFaults: [] },
    steps: [
        ...connectPractice,
        { say: 'オイルの量、大丈夫か見て' },
        {
            ai: 'monitoring_log_channels',
            args: { query: '油量' },
            means: '記録の前に、基準と出所を読む',
            expect: (r) => (r?.found?.[0]?.standard?.low === 82 && r.found[0].standard.source === 'program' ? true : JSON.stringify(r).slice(0, 300)),
        },
        {
            ai: 'monitoring_log_channels',
            args: { channels: ['3:tog_level_k', '3:ub', '3:n', '3:toel', '3:pumg', PHYD] },
            means: '油量・電圧・回転・油温・大気圧と、SMG の油圧を選ぶ',
            expect: (r) => (r?.changed && r.channels.find((c) => c.channel === PHYD)?.standard?.low === 40 ? true : JSON.stringify(r).slice(0, 600)),
        },
        { ai: 'monitoring_start_log', means: '記録を始める', expect: (r) => (r?.started ? true : JSON.stringify(r).slice(0, 300)) },
        {
            check: {
                desc: '油量・電圧・SMG の油圧は範囲内、油温と大気圧は「基準なし」と返る',
                run: (page) => until(page, {}, (r) => ['oil-level', 'battery-running', 'smg2-pressure'].every((id) => verdict(r, id)?.verdict === 'ok') && ['3:toel', '3:pumg'].every((c) => r.standards.noStandard.includes(c))),
            },
        },
        { car: { oilLevelMm: 110 }, means: 'DME がまだ測っていない値（110）' },
        { wait: 2500 },
        { car: { oilLevelMm: 10, smg2Status: { phydBar: 30 } }, means: 'オイルが少ない（記録全体の平均でも下限を割る値）。SMG の油圧は 30 bar に下がる' },
        { wait: 3000 },
        {
            check: {
                desc: '直近の油量と SMG の油圧は下限より低い、と基準と出所つきで返る',
                run: (page) => until(page, { seconds: 2 }, (r) => { const o = verdict(r, 'oil-level'); return verdict(r, 'smg2-pressure')?.verdict === 'low' && o?.verdict === 'low' && o.low === 82 && o.source === 'program' && r.standards.results[0].id === 'oil-level'; }),
            },
        },
        { ai: 'monitoring_stop_log', args: { confirmed: true }, means: '復唱のあと止める', expect: (r) => (r?.stopped === 'recording' ? true : JSON.stringify(r)) },
        {
            check: {
                desc: '止めたあと、画面は記録全体を判定して外れた値と境目を言い、AI の答えと数が合う',
                run: async (page) => {
                    await page.waitForTimeout(1000);
                    const s = (await tool(page, 'monitoring_datalog', { max: 0 }))?.standards;
                    const text = await line(page);
                    const out = s.results.filter((r) => r.verdict === 'low' || r.verdict === 'high').length;
                    return text.includes(`基準：外れ ${out} `) && text.includes(`基準なし ${s.noStandard.length}`) && text.includes('記録全体') && out > 0 && /油量（補正後） [\d.]+ mm（82\.0 より低い）/.test(text) ? true : `${text} / ${JSON.stringify(s).slice(0, 300)}`;
                },
            },
        },
    ],
};

export default scenario;
