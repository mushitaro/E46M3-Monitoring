import { connectPractice, tool } from './_lib.mjs';

/**
 * 「ログ取って」 with nothing named (guide drive 2 and 4; example log-start): the recording starts at
 * once with the values already selected, and a value is added without stopping it. The guide said the
 * channels could be chosen only before a recording, so the assistant could not say this.
 */
const scenario = {
    id: 'S39',
    title: '走行中「ログ取って」だけで記録が始まり、「油温も足して」で止めずに値が増える',
    story:
        '時速 40 キロで走りながら、何を見たいかは言わずに「ログ取って」。AI は聞き直さず、選ばれている値のまま始める。' +
        '続けて「油温も足して」。AI は今の値と油温を一緒に渡し、記録は止まらず、区切りが一つ入る。',
    car: { dmeFaults: [] },
    steps: [
        ...connectPractice,
        { car: { speedKmh: 40 }, means: '走っている' },
        { say: 'ログ取って' },
        {
            ai: 'monitoring_start_log',
            means: '選び直さずに始まり、記録する値を言う',
            expect: (r) => (r?.started && r.running && (r.selected ?? []).length > 0 ? true : JSON.stringify(r).slice(0, 300)),
            keep: (r, st) => Object.assign(st, { selected: r.selected }),
        },
        { wait: 2500 },
        { say: '油温も足して' },
        {
            check: {
                desc: '今の値に油温を足す：記録は止まらない',
                run: async (page, st) => {
                    const r = await tool(page, 'monitoring_log_channels', { channels: [...st.selected, '3:toel'] });
                    return r?.changed === true && r.recording === true ? true : JSON.stringify(r).slice(0, 300);
                },
            },
        },
        { wait: 2500 },
        {
            check: {
                desc: '一つの記録のまま、区切りが入り、前の値も油温も読める',
                run: async (page, st) => {
                    const r = await tool(page, 'monitoring_datalog', { max: 5 });
                    const read = (id) => ((r?.stats ?? []).find((x) => x.channel === id)?.n ?? 0) > 0;
                    const ok = r?.running && (r.segments ?? []).length === 2 && [...st.selected, '3:toel'].every(read);
                    return ok ? true : JSON.stringify(r).slice(0, 400);
                },
            },
        },
        { ai: 'monitoring_stop_log', args: { confirmed: true }, means: '復唱のあと止める', expect: (r) => (r?.stopped === 'recording' ? true : JSON.stringify(r)) },
    ],
};

export default scenario;
