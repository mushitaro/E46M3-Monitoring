import { MAIN, MULTI, always, check, connectPractice, has } from './_design.mjs';

/** 設計 J2（DIAGNOSIS・英語）。部品ごとの表（element-table-v20 の J2）を一つずつ確かめる。 */
export default {
    id: 'D15',
    title: '設計 J2：英語の DIAGNOSIS は設計の語（Filter・Faults・列の頭・No lamp・Jobs・Fault codes）、右に識別',
    story: '英語の画面で DSC MK60 の故障を読み、設計 J2 の盤と部品ごとに比べる。',
    car: { speedKmh: 0 },
    locale: 'en-US',
    steps: always([
        { design: 'J2' },
        ...connectPractice,
        { ai: 'monitoring_module', args: { module: 'dsc_mk60' } },
        { wait: 2500 },
        { ai: 'monitoring_faults', args: { module: 'dsc_mk60', refresh: true } },
        { wait: 1000 },
        { shot: 'list' },
        check('J2-1 絞り込みは「⌕ Filter」と「name or SGBD name」', async (page) => {
            const label = await has(page, MAIN, ['⌕ Filter']);
            const ph = await page.locator(`${MAIN} input`).first().getAttribute('placeholder');
            return label === true && ph === 'name or SGBD name' ? true : `${label}、placeholder「${ph}」`;
        }),
        check('J2-2 頭は「Faults」と件数・時刻・出所の一行', (page) => has(page, `${MAIN} [data-faults-head]`, [/\d+ · read \d{1,2}:\d{2}|read/i])),
        check('J2-3 列の頭は Code · Name · Now or past · Count · Lamp', (page) => has(page, MAIN, ['Code', 'Name', 'Now or past', 'Count', 'Lamp'], ['NOW OR STORED', 'SGBD MARKS'])),
        check('J2-5 札は短い（No lamp）', (page) => has(page, MAIN, [/No lamp|Lamp on|Lamp unknown/], ['NO WARNING LAMP'])),
        check('J2-7 ジョブの畳みは「Jobs n」', (page) => has(page, `${MAIN} details[data-rows-fold="diagnosis"] summary`, [/^Jobs \d+/])),
        check('J2-8 故障コード一覧は「Fault codes (n)」', (page) => has(page, `${MAIN} details[data-fault-table] summary`, [/Fault codes/])),
        check('J2-11 右の窓は DSC MK60 の識別', (page) => has(page, MULTI, ['DSC MK60', 'MULTI'])),
        check('J2-12 HUB の下に CLEAR FAULTS', (page) => has(page, 'aside', ['CLEAR FAULTS'])),
    ]),
};
