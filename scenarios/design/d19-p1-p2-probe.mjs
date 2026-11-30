import { HUB, MAIN, MULTI, always, check, connectPractice, has, tool } from './_design.mjs';

/** 設計 P1・P2（PROBE）。部品ごとの表（element-table-v20 の P1・P2）のうち、画面の見出しを確かめる。 */
export default {
    id: 'D19',
    title: '設計 P1・P2：STARTUP の右は「セッションの系列」、PROBE のボードの右は見出しつき',
    story: '練習の車で新しいセッションを開き、STARTUP と PROBE を設計 P1・P2 の盤と比べる。',
    car: { speedKmh: 0 },
    steps: always([
        { design: 'P1' },
        { design: 'P2' },
        ...connectPractice,
        { ai: 'monitoring_session', args: { action: 'new', confirmed: true } },
        { wait: 1200 },
        { shot: 'empty' },
        check('P1-1 タブは STARTUP · PROBE', (page) => has(page, MAIN, [/^STARTUP PROBE/])),
        check('P1-10 空のときの文「まだ始まっていません。AI にあなたの言葉で頼むと始まります。」', (page) =>
            has(page, MAIN, ['まだ始まっていません。AI にあなたの言葉で頼むと始まります。'])),
        // オーナーが AI に調べを任せ、AI が計画を二つの版で書き、オーナーの言葉を CO-WORK に残し、PROBE を始めて一段に印を置く。
        check('調べを任せ、計画（第 2 版）・CO-WORK・段の印を作る', async (page, st) => {
            const inv = await tool(page, 'monitoring_investigate', {
                words: '遅いコーナーで DSC が早く入る理由を調べて',
                modules: ['dsc_mk60', 'mss54'],
                days: 7,
                mode: 'symptom',
            });
            if (!inv?.record || !inv?.mandate) return `任せられない：${JSON.stringify(inv).slice(0, 200)}`;
            st.record = inv.record;
            // 盤の段は値を読み続ける段（記録の値が自動で出る P2-4）：一度きりの読み取りではなく、記録の段。
            const wheels = ['VL', 'VR', 'HL', 'HR'].map((w) => `dsc_mk60:STATUS_RADGESCHWINDIGKEIT:STAT_RAD_GESCHW_${w}_WERT`);
            const steps = [
                { n: 1, do: '舵角センサの 0 点のずれを読む', kind: 'sample', channels: ['dsc_mk60:STATUS_SENSOREN_OFFSET:STAT_OFFSET_LENKWINKEL_WERT'] },
                { n: 2, do: '車輪の速さを読む', kind: 'sample', channels: wheels },
            ];
            const p1 = await tool(page, 'monitoring_plan', { record: inv.record, mandate: inv.mandate, on: 0, purpose: 'DSC が早く入る理由を絞る', steps });
            if (p1?.error) return `第 1 版：${JSON.stringify(p1).slice(0, 200)}`;
            const p2 = await tool(page, 'monitoring_plan', { record: inv.record, mandate: inv.mandate, on: 1, purpose: '舵角のずれと車輪の速さを比べる', steps });
            if (p2?.error) return `第 2 版：${JSON.stringify(p2).slice(0, 200)}`;
            const note = await tool(page, 'monitoring_note', { record: inv.record, text: '今のところ、左の遅いコーナーで入る' });
            if (note?.error) return `CO-WORK：${JSON.stringify(note).slice(0, 200)}`;
            const run = await tool(page, 'monitoring_probe', { record: inv.record });
            if (run?.error || run?.started !== true) return `PROBE：${JSON.stringify(run).slice(0, 300)}`;
            await page.waitForTimeout(1500);
            const mark = await tool(page, 'monitoring_mark', { record: inv.record, n: 1 });
            return mark?.error ? `印：${JSON.stringify(mark).slice(0, 200)}` : true;
        }),
        { ui: 'tab', name: 'PROBE' },
        { wait: 2000 },
        { shot: 'board' },
        check('P2-1 計画の頭は「計画 第 2 版 · n / 2 段」', (page) => has(page, MAIN, [/計画 第 2 版[^]*?\d+ \/ 2 段/])),
        check('P2-2 段の行「1 … · 済み（AI が印）」「2 … · いま」', (page) => has(page, MAIN, [/舵角センサの 0 点のずれを読む[^]*?済み（AI が印）/, /車輪の速さを読む[^]*?いま/])),
        check('P2-3 ボードの頭は「ボード」', (page) => has(page, MAIN, [/ボード/])),
        check('P2-4 部品が無いときは計画が読む値を自動で出し「自動で表示中・AI も読んでいます」と言う', (page) => has(page, MAIN, ['自動で表示中'])),
        check('P2-6 右の窓に見出し（ボード／自動のグラフ）と MULTI', (page) => has(page, MULTI, [/ボード|自動のグラフ/, 'MULTI'])),
        check('P2-7 HUB の丸は PROBE', (page) => has(page, HUB, ['PROBE'])),
        check('P2-8 HUB の下に STOP', (page) => has(page, HUB, ['STOP'])),
        { ui: 'tab', name: 'STARTUP' },
        { wait: 1200 },
        { shot: 'startup' },
        check('P1-2 セッションの頭は「PROBE のセッション · 数」', (page) => has(page, MAIN, [/PROBE のセッション \d+/])),
        check('P1-3 セッションの行は調べの名前と任された期限', (page) => has(page, MAIN, ['遅いコーナーで DSC が早く入る理由を調べて', /任された期限：/])),
        check('P1-4 計画の段は「計画 · 第 2 版 いまの計画」と ▸ 前の版', (page) => has(page, MAIN, [/計画/, /第 2 版/, 'いまの計画', '前の版'])),
        check('P1-6 CO-WORK は「時刻 オーナー「言葉」」', (page) => has(page, MAIN, ['CO-WORK', /\d{2}:\d{2} オーナー「今のところ、左の遅いコーナーで入る」/])),
        check('P1-7 右の窓の見出しは「セッションの系列」と MULTI（SERIES ではない）', (page) => has(page, MULTI, ['セッションの系列', 'MULTI'], ['SERIES'])),
        check('P1-8 HUB の丸は LINKED、P1-9 下に NEW SESSION · NEXT', (page) => has(page, HUB, [/NEW SESSION/, /NEXT/])),
        { ai: 'monitoring_stop_log', args: { confirmed: true } },
    ]),
};
