import { connectPractice, tool } from './_lib.mjs';

const J = 'kombi46r:STATUS_CAN_EINSPRITZMENGE_LESEN:CAN545_OIL_';
const LEVEL = `${J}LEVEL_RAW`;
const LAMP = `${J}LEVEL_LAMP`;
const TEMP = `${J}TEMPERATURE`;

const until = async (page, args, ok) => {
    let r = null;
    for (let i = 0; i < 20; i++) {
        r = await tool(page, 'monitoring_datalog', { max: 2, ...args });
        if (ok(r)) return true;
        await page.waitForTimeout(500);
    }
    return JSON.stringify(r).slice(0, 500);
};
const stat = (r, c) => (r?.stats ?? r?.channels ?? []).find?.((x) => x.channel === c);

/** The oil level the DME sends for display, read from the cluster's received CAN 0x545 (engine sgbd/canMessage). */
const scenario = {
    id: 'S41',
    title: '「メーターに出てるオイル量の値も見せて」：メーターが受けた CAN 0x545 のオイル量と灯の指示を DME の油量と並べて記録する',
    story: 'DME の計測値と、メーターへ送っている表示値を分けて見たい。AI は「545」で探して選び、油温が DME と合うことも確かめられる。',
    car: { dmeFaults: [] },
    steps: [
        ...connectPractice,
        { say: 'メーターに送ってるオイル量も出して' },
        {
            check: {
                desc: '「545」で三つの値が見つかり、推定と名前に出て、表示値と灯には読み方の注意が付く',
                run: async (page) => {
                    for (let i = 0; i < 40; i++) {
                        const r = await tool(page, 'monitoring_log_channels', { query: '545' });
                        const f = r?.found ?? [];
                        if ([LEVEL, LAMP, TEMP].every((c) => f.find((x) => x.channel === c)?.ja.includes('推定')) && [LEVEL, LAMP].every((c) => f.find((x) => x.channel === c)?.note?.includes('3:toel'))) return true;
                        await page.waitForTimeout(500);
                    }
                    return JSON.stringify(await tool(page, 'monitoring_log_channels', { query: '545' })).slice(0, 400);
                },
            },
        },
        {
            ai: 'monitoring_log_channels',
            args: { channels: ['3:tog_level_k', '3:toel', LEVEL, LAMP, TEMP] },
            means: 'DME の値と、メーターへ送っている値を並べて選ぶ',
            expect: (r) => (r?.changed ? true : JSON.stringify(r).slice(0, 300)),
        },
        { ai: 'monitoring_start_log', means: '記録を始める', expect: (r) => (r?.started ? true : JSON.stringify(r).slice(0, 300)) },
        {
            check: {
                desc: '表示値は DME の油量と同じ 90、灯の指示は 0、油温は DME と 1 °C 以内で合う',
                run: (page) => until(page, {}, (r) => stat(r, LEVEL)?.max === 90 && stat(r, LAMP)?.max === 0 && Math.abs(stat(r, TEMP)?.mean - stat(r, '3:toel')?.mean) <= 1),
            },
        },
        { car: { oilLevelMm: 70 }, means: 'オイルが少ない' },
        { wait: 3000 },
        { check: { desc: '表示値が下がり、灯の指示が 1 になる', run: (page) => until(page, { seconds: 1 }, (r) => stat(r, LEVEL)?.max === 70 && stat(r, LAMP)?.min === 1) } },
        { ai: 'monitoring_stop_log', args: { confirmed: true }, means: '復唱のあと止める', expect: (r) => (r?.stopped === 'recording' ? true : JSON.stringify(r)) },
    ],
};

export default scenario;
