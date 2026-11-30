import { MAIN, NAVI, always, check, connectPractice } from './_design.mjs';

/**
 * T10（計画の試験）の「全タブであふれない」：ナビの幅（683×400）で、MSS54 と SMG II の全部のタブの一覧が
 * 横にあふれない（どの行も窓の幅に収まる）。
 */
const TABS = ['diagnosis', 'datalog', 'adaptation', 'service', 'actuator', 'memory'];

const overflow = (page) =>
    page.locator(MAIN).evaluate((root) => {
        const right = root.getBoundingClientRect().right + 1;
        const over = [...root.querySelectorAll('li, tr, button, select, span')].filter((e) => {
            const r = e.getBoundingClientRect();
            return r.width > 0 && r.right > right && getComputedStyle(e).visibility !== 'hidden';
        });
        return { scroll: root.scrollWidth > root.clientWidth + 1, over: over.slice(0, 3).map((e) => (e.textContent ?? '').trim().slice(0, 30)) };
    });

const tabChecks = (module) =>
    TABS.flatMap((tab) => [
        { ai: 'monitoring_display', args: { show: tab, pane: 'list' } },
        { wait: 700 },
        check(`${module} の ${tab}：横にあふれない`, async (page) => {
            const o = await overflow(page);
            return !o.scroll && o.over.length === 0 ? true : `あふれる：${o.over.join(' | ') || '横に動く'}`;
        }),
    ]);

export default {
    id: 'D08',
    title: 'T10：ナビの幅で、MSS54 と SMG II の全部のタブがあふれない',
    story: 'ナビの幅で、MSS54 と SMG II のタブを一つずつ開き、どの行も窓の幅に収まるかを見る。',
    viewport: NAVI,
    steps: always([
        ...connectPractice,
        ...tabChecks('MSS54'),
        { ai: 'monitoring_module', args: { module: 'smg2' } },
        { wait: 2500 },
        ...tabChecks('SMG II'),
    ]),
};
