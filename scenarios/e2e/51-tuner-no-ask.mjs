import { always, tool } from './_owner.mjs';

/**
 * S51：保存していないものがあっても、「TUNER を開いて」は一度で開く（運営者、2026-12-31）。
 * 読んだものは、その場で端末に書かれ、MEMORY に 7 日残る。前は「保存しないと消える」と言って止まり、保存か破棄かと、
 * もう一度の確認を求めていた。移ったあとに戻って、読んだものが本当に残っていることまで見る。
 */
const atTuner = async (page) => {
    for (let i = 0; i < 40 && !/tuner/i.test(page.url()); i++) await page.waitForTimeout(250);
    return /tuner/i.test(page.url()) ? true : `移らない: ${page.url()}`;
};

const scenario = {
    id: 'S51',
    title: '保存していなくても、TUNER は一度で開く。読んだものは MEMORY に残る',
    story:
        'つないで故障を読んだが、保存はしていない。「TUNER を開いて」と言うと、保存か破棄かを聞かれずに、このタブが TUNER へ移る。' +
        'MONITORING に戻ると、さっき読んだものが MEMORY に残っている。',
    car: { dmeFaults: [{ code: 0x43, type: 0x84, frequency: 2 }] },
    steps: always([
        { ui: 'practice' },
        { ui: 'click', text: 'CONNECT', settle: 2500, means: '人が画面で PRACTICE につなぐ' },
        { ai: 'monitoring_faults', args: { refresh: true }, means: '故障を読む（保存はしない）', expect: (r) => (r?.refreshed ? true : JSON.stringify(r).slice(0, 200)) },
        {
            check: {
                desc: '（テストの支度）TUNER ACW のページは外へ取りに行かず、代わりの小さなページを返す',
                run: async (page, st) => {
                    st.home = page.url();
                    await page.route(/^https:\/\/(?!localhost)/, (route) => route.fulfill({ status: 200, contentType: 'text/html', body: '<!doctype html><title>TUNER</title><p>TUNER ACW</p>' }));
                    return true;
                },
            },
        },
        { say: 'TUNER を開いて' },
        {
            ai: 'monitoring_open_tuner',
            args: { confirmed: true },
            means: '一度で開く。保存か破棄かを聞かず、読んだものは MEMORY に残ると答える',
            expect: (r) => (r?.opened === true && /MEMORY/.test(r.kept ?? '') ? true : JSON.stringify(r)),
        },
        { check: { desc: 'このタブが TUNER ACW に移る', run: atTuner } },
        {
            check: {
                desc: 'MONITORING に戻ると、保存していなかった故障の読み取りが残っている',
                run: async (page, st) => {
                    await page.goto(st.home);
                    await page.waitForFunction(() => !!window.__monitoringE2E, null, { timeout: 20000 });
                    let r;
                    for (let i = 0; i < 20; i++) {
                        r = await tool(page, 'monitoring_sessions');
                        if ((r?.notKept ?? []).length > 0) return true;
                        await page.waitForTimeout(250);
                    }
                    return `残っていない: ${JSON.stringify(r).slice(0, 300)}`;
                },
            },
        },
    ]),
};

export default scenario;
