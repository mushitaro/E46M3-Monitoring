import { HEADER, HEX_RUN, MAIN, always, check, connectPractice, scanAndWait, textOf } from './_design.mjs';

/**
 * 合格基準「16 進：主の画面に 0 か所。畳みと記録には残る」：全モジュールを読んだあと、MSS54 と SMG II の全部のタブの
 * 一覧（MAIN）とヘッダに、4 バイト以上の 16 進の並びが無い。
 */
const TABS = ['diagnosis', 'datalog', 'adaptation', 'service', 'actuator', 'memory'];

const tabChecks = (module) =>
    TABS.flatMap((tab) => [
        { ai: 'monitoring_display', args: { show: tab, pane: 'list' } },
        { wait: 700 },
        check(`${module} の ${tab}：一覧とヘッダに 16 進の並びが無い`, async (page) => {
            for (const sel of [MAIN, HEADER]) {
                const m = HEX_RUN.exec(await textOf(page, sel));
                if (m) return `${sel === MAIN ? '一覧' : 'ヘッダ'}に「${m[0]}」`;
            }
            return true;
        }),
    ]);

export default {
    id: 'D09',
    title: '合格基準：主の画面に 16 進が 0 か所（MSS54・SMG II の全部のタブとヘッダ）',
    story: '練習の車で全モジュールを読み、MSS54 と SMG II のタブを一つずつ開いて、一覧とヘッダの文字に 16 進の並びが無いかを見る。',
    steps: always([
        ...connectPractice,
        ...scanAndWait,
        { ai: 'monitoring_module', args: { module: 'mss54' } },
        { wait: 2500 },
        { ai: 'monitoring_faults', args: { module: 'mss54', refresh: true }, means: '読んで、ヘッダに IDENT が入る' },
        ...tabChecks('MSS54'),
        { ai: 'monitoring_module', args: { module: 'smg2' } },
        { wait: 2500 },
        { ai: 'monitoring_faults', args: { module: 'smg2', refresh: true } },
        ...tabChecks('SMG II'),
    ]),
};
