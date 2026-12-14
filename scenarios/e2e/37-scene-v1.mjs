import { connectPractice, tool } from './_lib.mjs';

/**
 * Canvas V1 (「絵で選ぶ・絵で見る」, the DSC MK60's brake bleed) and the design 「動く絵の部品」 (2026-11-29):
 * an item chosen on ACTUATOR is drawn where it happens. MULTI's title is the item's name, the car from above
 * lights the places it touches (an axle job both wheels of the axle, a side job both wheels of the side), the
 * line under it says them in words, and a press on a wheel lists the items that include it. The assistant reads
 * the same picture in monitoring_status's scene.
 */
const FRONT = 'R50_ASC_DSC_BLEEDMASTER_FA';
const LEFT = 'NA_ENTLUEFTUNG_LI';

const sceneOnScreen = (page) =>
    page.evaluate(() => {
        const el = document.querySelector('[data-scene-viz] .m-scene');
        return el ? { scene: el.getAttribute('data-scene'), lit: el.getAttribute('data-lit'), state: el.getAttribute('data-state'), line: document.querySelector('[data-scene-places]')?.textContent ?? '' } : null;
    });

const stage = (job, place, spots) => [
    {
        ai: 'monitoring_stage',
        args: { module: 'dsc_mk60', job },
        means: `${place}のエア抜きを ACTUATOR に置く（送らない）`,
        expect: (r) => (r && !r.error ? true : JSON.stringify(r).slice(0, 300)),
    },
    { wait: 1200 },
    {
        check: {
            desc: `MULTI に車の上面が出て、${place}が選んだ色（青）で光り、下の一行が「${place}」と言う`,
            run: async (page) => {
                const s = await sceneOnScreen(page);
                if (!s) return 'MULTI に場面が無い';
                const lit = new Set((s.lit ?? '').split(' '));
                return s.scene === 'car' && s.state === 'sel' && spots.every((x) => lit.has(x)) && lit.size === spots.length && s.line.includes(place) ? true : JSON.stringify(s);
            },
        },
    },
    {
        ai: 'monitoring_status',
        means: 'AI が読む画面にも、同じ場面と光っている所',
        expect: (r) => (r?.scene?.job === job && r.scene.state === 'chosen' && (r.scene.litJa ?? []).includes(place) ? true : JSON.stringify(r?.scene ?? null)),
    },
];

const scenario = {
    id: 'S37',
    title: 'ACTUATOR：選んだ項目を車の上面で見る（V1、動く絵）',
    story:
        '停車中、オーナーが「ブレーキのエア抜きをしたい」と言う。AI は DSC MK60 に切り替え、前の軸のエア抜きを ACTUATOR に置く。' +
        'MULTI に車の上面が出て、前の軸の二つの輪が光る。左側のエア抜きに替えると、左の二つの輪が光る。左前の輪を押すと、左前を含む項目が並ぶ。',
    car: { dmeFaults: [], speedKmh: 0 },
    steps: [
        { say: 'ブレーキのエア抜きをしたい' },
        ...connectPractice,
        {
            ai: 'monitoring_module',
            args: { module: 'dsc_mk60' },
            means: '画面のモジュールを DSC MK60 に',
            expect: (r) => (JSON.stringify(r).includes('dsc_mk60') ? true : JSON.stringify(r)),
        },
        { wait: 2500 },
        ...stage(FRONT, '前の軸', ['tire-VL', 'tire-VR', 'cal-VL', 'cal-VR']),
        ...stage(LEFT, '左側', ['tire-VL', 'tire-HL']),
        {
            check: {
                desc: '左前の輪を押すと、左前を含む項目（前の軸・左側ほか）が並び、押すとその項目が選ばれる',
                run: async (page) => {
                    await page.click('[data-scene-viz] [data-spot="tire-VL"]');
                    await page.waitForTimeout(400);
                    const items = await page.$$eval('[data-scene-item]', (els) => els.map((e) => e.getAttribute('data-scene-item')));
                    if (!items.includes(FRONT) || !items.includes(LEFT)) return JSON.stringify(items);
                    await page.click(`[data-scene-item="${FRONT}"]`);
                    await page.waitForTimeout(800);
                    const r = await tool(page, 'monitoring_status');
                    return r?.scene?.job === FRONT ? true : JSON.stringify(r?.scene ?? null);
                },
            },
        },
    ],
};

export default scenario;
