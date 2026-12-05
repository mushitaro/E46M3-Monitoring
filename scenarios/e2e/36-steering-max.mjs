import { connectPractice, tool } from './_lib.mjs';

/**
 * The steering's maximum left and right (the DSC MK60's STATUS_LWS_LI_RE_MAX) recorded in DATALOG
 * (operator, 2026-12-05: J1-5 「作る」). Its own code asks the steering angle (`22 01 F5`) again and again
 * until the wheel has been turned both ways and back: one answer cannot give it, so a recording runs the
 * job across the samples, a send each, and the values come when the job's own run ends.
 */
const LI = 'dsc_mk60:STATUS_LWS_LI_RE_MAX:STAT_LENKWINKEL_WERT_LI_MAX';
const RE = 'dsc_mk60:STATUS_LWS_LI_RE_MAX:STAT_LENKWINKEL_WERT_RE_MAX';
const stat = (r, c) => (r?.stats ?? []).find((x) => x.channel === c);

const turn = (deg) => [{ car: { steeringDeg: deg }, means: `ハンドルを ${deg > 0 ? '左' : deg < 0 ? '右' : 'まっすぐ'}${deg ? `に ${Math.abs(deg)}°` : ''}` }, { wait: 1500 }];

const scenario = {
    id: 'S36',
    title: 'DATALOG：舵角の左右の最大を記録する（ハンドルを左右に切り終えると、ジョブ自身のコードが最大を出す）',
    story:
        '停車中、オーナーが「ハンドルの左右の最大を記録して」と頼む。AI は DSC MK60 の舵角の左右の最大を DATALOG に選んで記録を始める。' +
        'オーナーがハンドルを左に 450°、右に 460° 切って戻すと、ジョブ自身のコードが終わり、左の最大と右の最大が記録に入る。',
    car: { dmeFaults: [], speedKmh: 0 },
    steps: [
        { say: 'ハンドルの左右の最大を記録して' },
        ...connectPractice,
        {
            ai: 'monitoring_log_channels',
            args: { query: 'LWS_LI_RE_MAX' },
            means: '舵角の左右の最大が DATALOG のチャンネルにある',
            expect: (r) => ((r?.found ?? []).some((c) => c.channel === LI) && (r?.found ?? []).some((c) => c.channel === RE) ? true : JSON.stringify(r).slice(0, 400)),
        },
        {
            ai: 'monitoring_log_channels',
            args: { channels: [LI, RE] },
            means: '左と右の最大を選ぶ',
            expect: (r) => (r && r.changed && (r.otherModules?.channels ?? []).length === 2 ? true : JSON.stringify(r).slice(0, 400)),
        },
        { ai: 'monitoring_start_log', means: '記録を始める', expect: (r) => (r && r.started ? true : JSON.stringify(r).slice(0, 300)) },
        { wait: 1500 },
        ...turn(200),
        ...turn(450),
        ...turn(100),
        ...turn(-200),
        ...turn(-460),
        ...turn(-100),
        ...turn(0),
        {
            check: {
                desc: '左右に切り終えると、左の最大（約 450°）と右の最大（約 −460°）が記録に入る。単位は度',
                run: async (page) => {
                    let r = null;
                    for (let i = 0; i < 40; i++) {
                        r = await tool(page, 'monitoring_datalog', { max: 5 });
                        const li = stat(r, LI);
                        const re = stat(r, RE);
                        if (li?.n > 0 && re?.n > 0) {
                            const near = (v, want) => typeof v === 'number' && Math.abs(v - want) < 2;
                            return near(li.max, 450) && near(re.min, -460) && /Grad|°/.test(li.unit ?? '') ? true : JSON.stringify({ li, re }).slice(0, 500);
                        }
                        await page.waitForTimeout(500);
                    }
                    return JSON.stringify(r).slice(0, 600);
                },
            },
        },
        { ai: 'monitoring_stop_log', args: { confirmed: true }, means: '復唱のあと止める', expect: (r) => (r && r.stopped === 'recording' ? true : JSON.stringify(r)) },
        { wait: 1000 },
    ],
};

export default scenario;
