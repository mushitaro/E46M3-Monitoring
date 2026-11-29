import { connectPractice, tool } from './_lib.mjs';

/**
 * T3 読むジョブ（運営者の計画 2026-11-29、PR 2）。読むジョブも、そのモジュール自身の SGBD のコードが組み、
 * EdiabasLib が同じものを組む電文だけを送る。DSC MK60 のような KWP の形のモジュールでも、走行中に読む性質の
 * ものは走行中に送られ、答えはジョブ自身が読む。何も送らないジョブ（INFO）はアプリが手元で答え、車には何も
 * 行かない。VIN を返す結果は AI に渡らない。
 */
const VIN = /[A-HJ-NPR-Z0-9]{17}/;

const scenario = {
    id: 'T3',
    title: '読むジョブ：走行中に DSC MK60 の車輪の速さを読む、INFO はアプリが答える、VIN は渡らない',
    story:
        'オーナーが走りながら「DSC の車輪の速さを読んで」と頼む。AI は画面のモジュールを DSC MK60 に切り替え、monitoring_read で ' +
        'STATUS_RADGESCHWINDIGKEIT を読む。KWP の形の電文（b8 29 f1 …）がジョブ自身のコードで組まれ、走行中でも送られ、答えはジョブ自身が読む。' +
        'INFO はアプリが SGBD の表から答え、何も送らない。C_FG_LESEN の答えのうち VIN を持つ結果は AI に渡らない。',
    steps: [
        { say: 'DSC の車輪の速さを読んで' },
        ...connectPractice,
        {
            ai: 'monitoring_module',
            args: { module: 'dsc_mk60' },
            means: '画面のモジュールを DSC MK60 に',
            expect: (r) => (JSON.stringify(r).includes('dsc_mk60') ? true : JSON.stringify(r)),
        },
        { wait: 2500 },
        { car: { speedKmh: 40 }, means: '走っている' },
        {
            ai: 'monitoring_read',
            args: { module: 'dsc_mk60', job: 'STATUS_RADGESCHWINDIGKEIT' },
            means: '走行中に読む：ジョブ自身のコードが組んだ KWP の形の電文が送られ、答えをジョブが読む',
            expect: (r) => (r?.read === true && r.mode === 'practice' && r.provenance === 'sgbd-job' && Array.isArray(r.results) && r.results.length > 0 ? true : JSON.stringify(r).slice(0, 400)),
        },
        { ui: 'click', selector: 'button[title="COMMS LOG"]', settle: 500, means: '人が通信ログ `>_` を開く' },
        {
            check: {
                desc: '通信ログに、送った電文が b8 29 f1 で始まる KWP の形で残る',
                run: async (page) => {
                    const text = await page.evaluate(() => document.body.innerText);
                    return /STATUS_RADGESCHWINDIGKEIT[^\n]*b8 29 f1/.test(text) ? true : text.split('\n').filter((l) => /RADGESCHW|b8 29/.test(l)).slice(0, 6).join(' / ') || 'ログに無い';
                },
            },
        },
        {
            check: {
                desc: '`>_` を閉じる',
                run: async (page) => {
                    await page.keyboard.press('Escape');
                    await page.waitForTimeout(300);
                    return true;
                },
            },
        },
        {
            ai: 'monitoring_read',
            args: { module: 'dsc_mk60', job: 'INFO' },
            means: 'INFO：何も送らず、ジョブ自身のコードが SGBD の表から答える（走行中でも）',
            expect: (r) => (r?.read === true && r.sent === false && r.results?.some((x) => x.name === 'ORIGIN') ? true : JSON.stringify(r).slice(0, 400)),
        },
        { car: { speedKmh: 0 }, means: '止まる' },
        {
            ai: 'monitoring_read',
            args: { module: 'dsc_mk60', job: 'C_FG_LESEN' },
            means: 'VIN を持つ結果は AI に渡らず、名前だけが withheld に出る',
            expect: (r) => {
                const s = JSON.stringify(r);
                if (VIN.test(s)) return `VIN の形が答えにある: ${s.slice(0, 300)}`;
                if (r?.refused) return true; // 一致する電文が無ければ S4 で断る。それも VIN は出さない。
                return r?.read === true && !r.results?.some((x) => /FG_?NR|VIN/i.test(x.name)) ? true : s.slice(0, 400);
            },
        },
        { shot: 'read-moving' },
    ],
};

export default scenario;
