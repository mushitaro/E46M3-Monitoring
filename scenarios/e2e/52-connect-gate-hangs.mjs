import { always, tool } from './_owner.mjs';

/**
 * S52：サインインの確かめが返って来なくても、CONNECT は待たされない（運営者、2026-12-31「手数と待ち時間を、以前の版と比べる」）。
 * 0.7.0 から 0.10.18 は、端末に表があっても、この確かめが返るまで CONNECT が「接続中」のままだった（25 秒の遅れで 27 秒。
 * 0.5.0 は 1 秒）。
 */
const scenario = {
    id: 'S52',
    title: '回線が詰まってサインインの確かめが返らなくても、すぐつながる',
    story:
        '前にサインインした端末で、電波の悪い所にいる。サインインの確かめは返って来ない。それでも CONNECT を押すと数秒でつながり、故障を読める。',
    car: { dmeFaults: [{ code: 0x43, type: 0x84, frequency: 2 }] },
    steps: always([
        {
            check: {
                desc: 'この端末は、前にサインインしたことがある',
                run: async (page) => {
                    for (let i = 0; i < 40; i++) {
                        if (await page.evaluate(() => localStorage.getItem('owner-sync:account'))) return true;
                        await page.waitForTimeout(250);
                    }
                    return 'サインインの記録が無い';
                },
            },
        },
        {
            check: {
                desc: '（テストの支度）これから先、サインインの確かめは返らない',
                run: async (page) => {
                    await page.route('**/_gate/status*', () => {});
                    return true;
                },
            },
        },
        { reload: true, means: 'ページを開き直す' },
        { ui: 'practice' },
        {
            check: {
                desc: 'CONNECT を押すと、8 秒以内につながる',
                run: async (page) => {
                    await page.locator('button:visible:has-text("CONNECT")').last().click();
                    const t0 = Date.now();
                    let link;
                    while (Date.now() - t0 < 8000) {
                        link = (await tool(page, 'monitoring_status'))?.link;
                        if (link === 'connected') return true;
                        await page.waitForTimeout(100);
                    }
                    return `8 秒たっても ${link}`;
                },
            },
        },
        { ai: 'monitoring_faults', args: { refresh: true }, means: '続けて故障が読める', expect: (r) => (r?.refreshed ? true : JSON.stringify(r).slice(0, 200)) },
    ]),
};

export default scenario;
