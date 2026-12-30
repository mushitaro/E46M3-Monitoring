import { connectPractice, tool } from './_lib.mjs';

const OIL = 'kombi46r:STATUS_IO_LESEN:STAT_OELDRUCK_EIN';
const BRAKE = 'kombi46r:STATUS_IO_LESEN:STAT_HANDBREMSE_EIN';

/** A read that sends seven frames (the cluster's STATUS_IO_LESEN), recorded as one value a sample (engine sgbd/sequenceRead). */
const scenario = {
    id: 'S42',
    title: '「油圧の灯の側も記録して」：何通かに分けて送るメーターの読み取り（油圧スイッチ）を、回転と並べて記録する',
    story: '冷えた始動でつく灯が、油圧の側かどうかを見たい。油圧スイッチはメーターの 7 通の読み取りの途中の答えにある。',
    car: { dmeFaults: [] },
    steps: [
        ...connectPractice,
        {
            check: {
                desc: '手順書の言葉（STAT_OELDRUCK_EIN）で油圧スイッチが見つかり、値の向きを決めつけない注意が付く',
                run: async (page) => {
                    let r = null;
                    for (let i = 0; i < 40; i++) {
                        r = await tool(page, 'monitoring_log_channels', { query: 'STAT_OELDRUCK_EIN' });
                        if ((r?.found ?? []).find((x) => x.channel === OIL)?.note?.includes('確かめていない')) return true;
                        await page.waitForTimeout(500);
                    }
                    return JSON.stringify(r).slice(0, 400);
                },
            },
        },
        {
            ai: 'monitoring_log_channels',
            args: { channels: ['3:n', OIL, BRAKE] },
            means: '回転と、メーターの油圧スイッチと、最後のほうの答えにある値を並べて選ぶ',
            expect: (r) => (r?.changed ? true : JSON.stringify(r).slice(0, 300)),
        },
        { ai: 'monitoring_start_log', means: '記録を始める', expect: (r) => (r?.started ? true : JSON.stringify(r).slice(0, 300)) },
        {
            check: {
                desc: '回転と一緒に、メーターの二つの値が 0 か 1 で続けて取れる',
                run: async (page) => {
                    let r = null;
                    for (let i = 0; i < 20; i++) {
                        r = await tool(page, 'monitoring_datalog', { max: 2 });
                        const of = (c) => (r?.stats ?? r?.channels ?? []).find?.((x) => x.channel === c);
                        if (of('3:n')?.max > 0 && [OIL, BRAKE].every((c) => [0, 1].includes(of(c)?.max))) return true;
                        await page.waitForTimeout(500);
                    }
                    return JSON.stringify(r).slice(0, 500);
                },
            },
        },
        { ai: 'monitoring_stop_log', args: { confirmed: true }, means: '復唱のあと止める', expect: (r) => (r?.stopped === 'recording' ? true : JSON.stringify(r)) },
    ],
};

export default scenario;
