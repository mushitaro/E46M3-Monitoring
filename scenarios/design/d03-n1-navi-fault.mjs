import { HEADER, HUB, MAIN, MULTI, NAVI, always, behindInfo, check, connectPractice, has, shown } from './_design.mjs';
import { B2_CAR, FAULT_ROW } from './_smg2.mjs';

/**
 * 設計 N1（ナビの幅・DIAGNOSIS）：
 * - 一覧の行は一行。今か過去か・回数は「詳細」に寄せる
 * - 「詳細」を押すと左が VISU に替わり、詳細が見える
 * - 戻るのは下の帯の LIST 一つ。一覧の位置と光った行はそのまま
 */
export default {
    id: 'D03',
    title: '設計 N1：ナビの幅で、故障は一行、「詳細」で VISU、LIST で戻る',
    story: 'ナビの幅（683×400）で SMG II の 0xB2 を読み、一覧・詳細・戻りを設計 N1 の盤と比べる。',
    viewport: NAVI,
    car: B2_CAR,
    steps: always([
        { design: 'N1' },
        ...connectPractice,
        { ai: 'monitoring_module', args: { module: 'smg2' } },
        { wait: 2500 },
        { ai: 'monitoring_faults', args: { module: 'smg2', refresh: true } },
        { ai: 'monitoring_display', args: { show: 'diagnosis', pane: 'list' } },
        { wait: 1000 },
        { shot: 'list' },
        check('0xB2 が一行（高さ 40 px 以下）', async (page) => {
            const row = page.locator(FAULT_ROW).first();
            if ((await row.count()) === 0) return '0xB2 の行（data-fault）が無い';
            const box = await row.boundingBox();
            return box && box.height <= 40 ? true : `行の高さ ${Math.round(box?.height ?? 0)} px`;
        }),
        check('一覧に詳細を展開しない', (page) => has(page, MAIN, ['0xB2'], ['173,480 km'])),
        check('N1-1 ヘッダは「E46M3 /// MONITORING · PRACTICE · AI」', (page) => has(page, HEADER, ['MONITORING', 'PRACTICE', 'AI'])),
        check('N1-2 一覧の頭は一行「SMG II · 故障 n 件 時刻」', (page) => has(page, MAIN, [/SMG II · 故障 \d+ 件 · \d{2}:\d{2} に読取/])),
        check('N1-3 行に警告灯の札（分からないときも）', (page) => has(page, MAIN, [/0xB2 安全コンセプト レベル3 警告灯/])),
        check('N1-4 「今か過去か・回数は「詳細」に。」は故障の ⓘ の中（意匠：主画面に説明を置かない。盤は行の下）', (page) => behindInfo(page, MAIN, '今か過去か・回数は「詳細」に。')),
        check('N1-5 出所の行が無い', (page) => has(page, MAIN, [], ['出所'])),
        check('N1-6 畳みは「ジョブ（識別・故障の読み出し・消去ほか）n」と「故障コード一覧（n）」', (page) =>
            has(page, MAIN, [/ジョブ（識別・故障の読み出し・消去ほか） \d+/, /故障コード一覧（\d+）/])),
        check('N1-7 HUB はモジュールの欄 · READ · CLEAR FAULTS · PRACTICE · CONNECTED · DISCONNECT', (page) =>
            has(page, HUB, ['SMG II (E46 M3) ▾', /READ CLEAR FAULTS/, 'PRACTICE', 'CONNECTED', 'DISCONNECT'])),
        check('N1-8 下の帯に LIST · VISU · ///', async (page) => {
            const list = await page.getByRole('button', { name: 'LIST', exact: true }).first().isVisible();
            const visu = await page.getByRole('button', { name: 'VISU', exact: true }).first().isVisible();
            const menu = await page.locator('button[aria-label="Menu"], button[aria-label="メニュー"]').first().isVisible();
            return list && visu && menu ? true : `LIST ${list}、VISU ${visu}、/// ${menu}`;
        }),
        check('N1-11 /// の中は PRIVACY · GITHUB · CREDITS · RELOAD、VEHICLE、SESSION、VIEW', async (page) => {
            await page.locator('button[aria-label="Menu"], button[aria-label="メニュー"]').first().click();
            await page.waitForTimeout(500);
            const want = ['Privacy', 'GitHub', 'Credits', 'Reload'];
            const labels = await page.locator('[aria-label]:visible').evaluateAll((els) => els.map((e) => e.getAttribute('aria-label')));
            const missing = want.filter((w) => !labels.some((l) => (l ?? '').toLowerCase() === w.toLowerCase() || (l ?? '').includes(w)));
            const bands = await has(page, 'body', ['VEHICLE', 'SESSION', 'VIEW']);
            await page.keyboard.press('Escape');
            const close = page.locator('button[aria-label="Close"], button[aria-label="閉じる"]').first();
            if (await close.isVisible().catch(() => false)) await close.click();
            await page.waitForTimeout(300);
            return !missing.length && bands === true ? true : `無いアイコン：${missing.join('、') || 'なし'}／${bands === true ? '' : bands}`;
        }),
        check('「詳細」で VISU に替わり、詳細が見える', async (page) => {
            const row = page.locator(FAULT_ROW).first();
            if ((await row.count()) === 0) return '0xB2 の行が無い';
            await row.getByText('詳細', { exact: true }).first().click();
            await page.waitForTimeout(600);
            if (!(await shown(page, MULTI))) return 'VISU に替わらない';
            return has(page, MULTI, ['0xB2', '173,480 km']);
        }),
        { shot: 'visu' },
        check('N1-9 詳細で VISU が光る', async (page) => ((await page.locator('button[aria-pressed="true"]:has-text("VISU")').count()) > 0 ? true : 'VISU が光らない')),
        check('N1-10 VISU の詳細は短い形（条件は単位のある値の一行、独語の原文が無い）', async (page) => {
            const line = page.locator(`${MULTI} [data-conditions-line]`).first();
            if ((await line.count()) === 0) return '条件の一行が無い';
            const t = await line.innerText();
            return /°C/.test(t) && !/[a-zäöüß]{5,}/.test(t) ? true : `条件：${t}`;
        }),
        check('LIST で戻ると、同じ行がある', async (page) => {
            await page.getByRole('button', { name: 'LIST', exact: true }).first().click();
            await page.waitForTimeout(500);
            if (!(await shown(page, MAIN))) return 'LIST に戻らない';
            return (await page.locator(FAULT_ROW).first().isVisible()) ? true : '0xB2 の行が見えない';
        }),
    ]),
};
