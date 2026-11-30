import { HEX_RUN, MAIN, MULTI, always, check, connectPractice, has, headerNamesModule, multiTitled } from './_design.mjs';
import { B2_CAR, FAULT_ROW } from './_smg2.mjs';

/**
 * 設計 M2（DIAGNOSIS・1 モジュールの故障）と M3（故障の詳細、MULTI）。SMG II の 0xB2：
 * - 故障は一行ずつ：コード・名前・今か過去か・回数・SGBD が言う印・詳細
 * - 「詳細」で右の MULTI に六つの問い（何が・今か過去か・いつ・条件・何回・印）、見出しは「故障 0xB2 の詳細」
 * - 生の答えは「バイトを見る」に畳む
 * - 識別・消去は HUB、ジョブの行は畳む。ヘッダはモジュール名だけ
 */
export default {
    id: 'D02',
    title: '設計 M2・M3：SMG II の故障は一行ずつ、「詳細」で右に六つの問い',
    story: '練習の車の SMG II に 0xB2 を入れ、SMG II の故障を読む。一覧と詳細を設計 M2・M3 の盤と部品ごとに比べる。',
    car: B2_CAR,
    steps: always([
        { design: 'M2' },
        { design: 'M3' },
        ...connectPractice,
        { ai: 'monitoring_module', args: { module: 'smg2' } },
        { wait: 2500 },
        { ai: 'monitoring_faults', args: { module: 'smg2', refresh: true } },
        { ai: 'monitoring_display', args: { show: 'diagnosis', pane: 'list' } },
        { wait: 1000 },
        { shot: 'list' },
        headerNamesModule('SMG II'),
        check('0xB2 が一行（高さ 48 px 以下）で、名前・回数・印・「詳細」が並ぶ', async (page) => {
            const row = page.locator(FAULT_ROW).first();
            if ((await row.count()) === 0) return '0xB2 の行（data-fault）が無い';
            const box = await row.boundingBox();
            const t = (await row.innerText()).replace(/\s+/g, ' ');
            const missing = ['安全コンセプト', '回', '詳細'].filter((w) => !t.includes(w));
            if (missing.length) return `行に無い：${missing.join('、')}`;
            return box && box.height <= 48 ? true : `行の高さ ${Math.round(box?.height ?? 0)} px`;
        }),
        check('一覧には詳細（いつ・条件）を展開しない', (page) => has(page, MAIN, ['0xB2'], ['173,480 km', '11.35 V'])),
        check('ジョブの行は畳んである', (page) => has(page, MAIN, [/ジョブ/], ['IDENT_LESEN'])),
        check('「詳細」を押すと、右の窓に六つの問い', async (page) => {
            const row = page.locator(FAULT_ROW).first();
            if ((await row.count()) === 0) return '0xB2 の行が無い';
            await row.getByText('詳細', { exact: true }).first().click();
            await page.waitForTimeout(600);
            return has(page, MULTI, ['0xB2', '安全コンセプト', '何が', '今か過去か', 'いつ', '173,480 km', '条件', '11.35 V', '何回', '印']);
        }),
        multiTitled('故障 0xB2 の詳細'),
        check('生の答えは「バイトを見る」に畳んである（右の窓に 16 進の羅列が無い）', (page) => has(page, MULTI, ['バイトを見る'], [HEX_RUN])),
        { shot: 'detail' },
    ]),
};
