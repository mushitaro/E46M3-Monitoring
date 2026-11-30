import { connectPractice, tool } from './_lib.mjs';
import { always, check, onModule } from './_ij.mjs';

/**
 * PR 4 of the plan to run every job (2026-11-29): the screen and monitoring_status are built from the same
 * rows (lib/rows `rowsOf`), so what the assistant reads is what the screen shows — row for row, with the
 * same count at the head of each tab (T7) and the same filter, from the box at the head of MAIN or from
 * the assistant (T8). The immobiliser's sync with the DME is never a row (D1).
 */
const TABS = [
    ['diagnosis', 'DIAGNOSIS'],
    ['datalog', 'DATALOG'],
    ['adaptation', 'ADAPTATION'],
    ['service', 'SERVICE'],
    ['actuator', 'ACTUATOR'],
];

const openTab = async (page, label) => {
    await page.locator(`[role=tab]:has-text("${label}")`).first().click();
    await page.waitForTimeout(500);
    // DIAGNOSIS folds its job rows under the faults (H6): open the fold so the rows are in the page.
    await page.evaluate(() => document.querySelectorAll('details[data-rows-fold]').forEach((d) => (d.open = true)));
    await page.waitForTimeout(200);
};

/** The rows of the tab on the screen: its own pane (the other tabs' panes stay mounted, hidden). */
const domRows = (page, tab) => page.$$eval(`#pane-${tab} li[data-row]`, (els) => els.map((e) => e.getAttribute('data-row')));
const paneText = (page, tab) => page.locator(`#pane-${tab}`).innerText();

/** Every row the status gives for a tab, page by page. */
const statusRows = async (page, args) => {
    const out = [];
    let head = null;
    for (let offset = 0, i = 0; offset !== null && i < 40; i++) {
        const s = await tool(page, 'monitoring_status', { ...args, offset });
        const r = s?.rows;
        if (!r || !Array.isArray(r.list)) return { error: JSON.stringify(s?.rows ?? s).slice(0, 240) };
        head ??= r;
        out.push(...r.list.map((x) => x.row ?? x.job));
        offset = r.next;
    }
    return { jobs: out, head };
};

const same = (a, b) => a.length === b.length && a.every((x, i) => x === b[i]);
const diff = (dom, st) => {
    const d = new Set(dom);
    const s = new Set(st);
    return `screen ${dom.length}, status ${st.length}; only on screen: ${dom.filter((x) => !s.has(x)).slice(0, 5).join(', ')}; only in status: ${st.filter((x) => !d.has(x)).slice(0, 5).join(', ')}`;
};

/** T7 for one module: each job tab's rows on the screen are the status's, and the head says the count. */
const screenIsStatus = (module) =>
    check(`T7 ${module}：各タブの画面の行と monitoring_status の行が同じで、タブの頭の件数も同じ`, async (page) => {
        const off = await onModule(page, module);
        if (off) return off;
        const bad = [];
        for (const [tab, label] of TABS) {
            await openTab(page, label);
            const dom = await domRows(page, tab);
            const st = await statusRows(page, { tab });
            if (st.error) return `${tab}: ${st.error}`;
            if (!st.head.onScreen) bad.push(`${tab}: status says not on screen`);
            if (st.head.filter) bad.push(`${tab}: a filter is on (${st.head.filter})`);
            if (!same(dom, st.jobs)) bad.push(`${tab}: ${diff(dom, st.jobs)}`);
            const { shown, total } = st.head.count;
            const want = shown === total ? `${total} 件` : `${shown} / ${total} 件`;
            if (!(await paneText(page, tab)).includes(want)) bad.push(`${tab}: head does not say ${want}`);
            if (total === 0 && tab !== 'actuator') bad.push(`${tab}: no rows at all`);
        }
        return bad.length ? bad.join(' | ') : true;
    });

const scenario = {
    id: '31',
    title: '画面と AI に同じ行：タブごとの行と件数、絞り込み（T7・T8）',
    story:
        'オーナーが MSS54・SMG II・DSC の各タブを開くと、画面の行と AI が status で読む行が一つずつ同じで、タブの頭の件数も同じ。' +
        'MAIN の頭の絞り込みに字を打つと、画面も AI の行も同じだけ絞られ、AI が絞り込みを頼んでも同じになる。イモビの同期はどのタブにも行が無い。',
    steps: always([
        { ui: 'module', value: 'mss54', means: 'MSS54 を選ぶ' },
        ...connectPractice,
        screenIsStatus('mss54'),
        check('イモビの同期（0x44）は、どのタブにも行が無く、status は伏せた数として言う', async (page) => {
            const s = await tool(page, 'monitoring_status', { tab: 'service' });
            if (!(s?.rows?.hidden?.withheld > 0)) return `hidden: ${JSON.stringify(s?.rows?.hidden)}`;
            const seen = [];
            for (const [, label] of TABS) {
                await openTab(page, label);
                seen.push(...(await domRows(page, label.toLowerCase())).filter((j) => /EWS3_SYNC|WECHSELCODE_SYNC|EWS3_INITIALISIERUNG/.test(j)));
            }
            return seen.length === 0 ? true : `rows: ${seen.join(', ')}`;
        }),
        check('T8：画面の絞り込みに「lesen」と打つと、画面の行と status の行（画面の絞り込み・頼んだ絞り込み）が同じ', async (page) => {
            await openTab(page, 'DATALOG');
            const box = page.locator('[role=search] input').first();
            if ((await box.count()) === 0) return '絞り込みの欄が無い';
            await box.fill('lesen');
            await page.waitForTimeout(600);
            const dom = await domRows(page, 'datalog');
            const onScreen = await statusRows(page, {});
            const asked = await statusRows(page, { tab: 'datalog', filter: 'lesen' });
            if (onScreen.error || asked.error) return onScreen.error ?? asked.error;
            if (onScreen.head.filter !== 'lesen') return `status の絞り込み: ${onScreen.head.filter}`;
            if (!same(dom, onScreen.jobs)) return `screen filter: ${diff(dom, onScreen.jobs)}`;
            if (!same(dom, asked.jobs)) return `asked filter: ${diff(dom, asked.jobs)}`;
            return dom.length > 0 && dom.length < onScreen.head.count.total ? true : `絞れていない: ${dom.length} / ${onScreen.head.count.total}`;
        }),
        check('T8：AI が monitoring_display で絞り込むと、画面の欄と行が変わり、status と同じ', async (page) => {
            const r = await tool(page, 'monitoring_display', { filter: 'adapt' });
            if (r?.filter !== 'adapt') return JSON.stringify(r).slice(0, 200);
            await page.waitForTimeout(600);
            const value = await page.locator('[role=search] input').first().inputValue();
            if (value !== 'adapt') return `欄の字: ${value}`;
            const dom = await domRows(page, 'datalog');
            const st = await statusRows(page, {});
            if (st.error) return st.error;
            if (!same(dom, st.jobs)) return diff(dom, st.jobs);
            await tool(page, 'monitoring_display', { filter: '' });
            await page.waitForTimeout(400);
            return (await page.locator('[role=search] input').first().inputValue()) === '' ? true : '絞り込みが消えない';
        }),
        check('同じ行を二度読むと、二度目は「変わっていない」とだけ返す（重さ）', async (page) => {
            await tool(page, 'monitoring_status');
            const s = await tool(page, 'monitoring_status');
            return s?.rows?.unchanged === true ? true : JSON.stringify(s?.rows ?? s).slice(0, 200);
        }),
        { shot: 's01-filter' },
        screenIsStatus('smg2'),
        {
            ai: 'monitoring_variant',
            args: { module: 'dsc_e46', owner_said: '後期の DSC だよ' },
            means: '0x56 は IDENT で分けられないので、オーナーの言葉で後期の DSC と残す',
            expect: (r) => (r && !r.error ? true : JSON.stringify(r).slice(0, 200)),
        },
        screenIsStatus('dsc_e46'),
        { shot: 's02-dsc' },
    ]),
};

export default scenario;
