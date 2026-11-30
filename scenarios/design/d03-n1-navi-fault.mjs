import { MAIN, MULTI, NAVI, always, check, connectPractice, has, shown } from './_design.mjs';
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
        check('「詳細」で VISU に替わり、詳細が見える', async (page) => {
            const row = page.locator(FAULT_ROW).first();
            if ((await row.count()) === 0) return '0xB2 の行が無い';
            await row.getByText('詳細', { exact: true }).first().click();
            await page.waitForTimeout(600);
            if (!(await shown(page, MULTI))) return 'VISU に替わらない';
            return has(page, MULTI, ['0xB2', '173,480 km']);
        }),
        { shot: 'visu' },
        check('LIST で戻ると、同じ行がある', async (page) => {
            await page.getByRole('button', { name: 'LIST', exact: true }).first().click();
            await page.waitForTimeout(500);
            if (!(await shown(page, MAIN))) return 'LIST に戻らない';
            return (await page.locator(FAULT_ROW).first().isVisible()) ? true : '0xB2 の行が見えない';
        }),
    ]),
};
