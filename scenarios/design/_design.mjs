/**
 * What the design scenarios share. Each scenario holds the screen to one board of the design the owner approved
 * (canvas v20, 2026-11-29): it puts the board's picture in the report beside its own shots, and checks, part by part,
 * that what the board draws is where the board draws it. Every check runs (`always`), so the report lists every gap,
 * not only the first.
 */
export { connectPractice, scanAndWait, tool } from '../e2e/_lib.mjs';

export const NAVI = { width: 683, height: 400 };

export const MAIN = '#narrow-list';
export const MULTI = '#narrow-visu';
export const HEADER = 'header';
export const HUB = '[data-region="hub"]';

/** A check that runs whatever failed before it. */
export const check = (desc, run) => ({ always: true, check: { desc, run } });
export const always = (steps) => steps.map((s) => ({ ...s, always: true }));

/** A region's text as a person reads it, its spaces one space. */
export async function textOf(page, sel) {
    const loc = page.locator(sel).first();
    if ((await loc.count()) === 0) return '';
    return (await loc.innerText()).replace(/[\s ]+/g, ' ').trim();
}

/** Whether a region is on the screen at all (the narrow width shows MAIN or MULTI, not both). */
export const shown = (page, sel) => page.locator(sel).first().isVisible();

/** Four bytes or more in a row, as a dump prints them: what the boards keep off a person's screen. */
export const HEX_RUN = /\b[0-9a-fA-F]{2}(?: [0-9a-fA-F]{2}){3,}\b/;

/** The texts a region must have and must not have, as one verdict. */
export async function has(page, sel, want = [], never = []) {
    const t = await textOf(page, sel);
    const missing = want.filter((w) => !(w instanceof RegExp ? w.test(t) : t.includes(w)));
    const present = never.filter((w) => (w instanceof RegExp ? w.test(t) : t.includes(w)));
    if (!missing.length && !present.length) return true;
    return [missing.length ? `無い：${missing.map(String).join('、')}` : '', present.length ? `ある：${present.map(String).join('、')}` : ''].filter(Boolean).join('／');
}

/** The height of the first element in `sel` that holds `text`, in px; null when there is none. */
export async function heightOf(page, sel, text) {
    const loc = page.locator(sel).filter({ hasText: text }).first();
    if ((await loc.count()) === 0) return null;
    const box = await loc.boundingBox();
    return box ? Math.round(box.height) : null;
}

/** The header says the module by its name and carries no IDENT bytes or length (M1, M2: 「ヘッダは IDENT の16進をやめ、モジュール名だけ」). */
export const headerNamesModule = (name) =>
    check(`ヘッダはモジュールの名前（${name}）だけで、IDENT・LEN の読み出しが無い`, (page) => has(page, HEADER, [name], ['IDENT', 'LEN', HEX_RUN]));

/** MULTI's own heading says what it shows (「右上の窓の見出しは、いま出しているものの名前」). */
export const multiTitled = (title) => check(`右の窓（MULTI）の見出しが「${title}」`, (page) => has(page, MULTI, [title]));

/**
 * An explanation lives behind its section's ⓘ, not on the main screen (tsunagi-m-ux §17): the text is
 * not showing in `scope`, and one of the ⓘ there opens it. The ⓘ is closed again after.
 */
export async function behindInfo(page, scope, text) {
    const visible = async () => (await page.locator(scope).first().innerText()).includes(text);
    if (await visible()) return `「${text}」が主画面に出ている`;
    const toggles = page.locator(`${scope} button[aria-expanded][aria-controls]:visible`);
    const n = await toggles.count();
    for (let i = 0; i < n; i++) {
        const b = toggles.nth(i);
        if ((await b.getAttribute('aria-expanded')) === 'true') continue;
        await b.click();
        await page.waitForTimeout(150);
        const found = await visible();
        await b.click();
        if (found) return true;
    }
    return `「${text}」が ⓘ の中に無い（ⓘ ${n}）`;
}
