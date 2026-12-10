import { readEcuData } from '@tsunagi/monitoring-engine';
import { SCENE_ART, type DrawnScene } from '../components/scenes/art.generated';

/**
 * Where a job happens, as a picture (canvas V1, V2; the design 「動く絵の部品」, 2026-11-29).
 *
 * No job gets a drawing of its own. A handful of scenes (the car from above, the brake hydraulics, …)
 * are drawn once, and a table says, for each job, which PLACES of which scenes it touches: an axle job
 * lights both wheels of the axle, a side job both wheels of the side, a job whose name names no corner
 * lights the whole circuit. The table is data (`ecu-data/scenes.json`, SGBD job names, so it lives with
 * the rest of the catalogue), written by `tools/scenes/gen_scenes.py`; where a place came from the job's
 * name rather than its telegram, the design says so and so does the screen (「名前から」).
 *
 * A job the table does not name keeps the screen it had: rows only. Nothing is guessed here.
 */

/** scene → the places of it the job touches. */
export type SceneSpots = Readonly<Record<string, readonly string[]>>;

export interface SceneTable {
    schema: 1;
    source: string;
    how: string;
    /** module id → job id → scene → places. */
    jobs: Readonly<Record<string, Readonly<Record<string, SceneSpots>>>>;
}

let table: Promise<SceneTable | null> | null = null;

/** The table, once a page. Null — not a throw — when the data has none (an older ecu-data). */
export function loadScenes(): Promise<SceneTable | null> {
    table ??= readEcuData('scenes.json')
        .then((r) => (r.ok ? (r.json() as Promise<SceneTable>) : null))
        .catch(() => null);
    return table;
}

/** Places of the module itself (where it sits in the car), as against the parts it drives. */
export const isModulePlace = (spot: string) => spot.startsWith('mod-');

export interface ShownScene {
    scene: DrawnScene;
    /** The places it lights: the parts it touches, never the module's own seat when a part is named. */
    spots: readonly string[];
}

/**
 * The scene MULTI draws for a job, or null.
 *
 * Only scenes the app draws count, and only places that are parts: a job that only names its module's
 * seat (an IDENT, a fault read) has nothing to show on ACTUATOR. The car comes first (V1: the wheels and
 * axles of a bleed), then the hydraulics.
 */
export function sceneOf(t: SceneTable | null, moduleId: string, jobId: string | null | undefined): ShownScene | null {
    if (!t || !jobId) return null;
    const at = t.jobs[moduleId]?.[jobId];
    if (!at) return null;
    for (const scene of Object.keys(SCENE_ART) as DrawnScene[]) {
        const spots = (at[scene] ?? []).filter((s) => !isModulePlace(s));
        if (spots.length) return { scene, spots };
    }
    return null;
}

/** The jobs of a module that light a place of a scene: the rows a press on that place offers (V1). */
export function jobsAt(t: SceneTable | null, moduleId: string, scene: DrawnScene, spot: string): string[] {
    const byJob = t?.jobs[moduleId];
    if (!byJob) return [];
    return Object.entries(byJob)
        .filter(([, at]) => at[scene]?.includes(spot))
        .map(([job]) => job);
}

/** The places' names, for the title line, the AI and the list a press opens. */
export const SPOT_NAMES: Readonly<Record<string, { ja: string; en: string }>> = {
    'tire-VL': { ja: '左前の輪', en: 'front left wheel' },
    'tire-VR': { ja: '右前の輪', en: 'front right wheel' },
    'tire-HL': { ja: '左後の輪', en: 'rear left wheel' },
    'tire-HR': { ja: '右後の輪', en: 'rear right wheel' },
    'cal-VL': { ja: '左前のブレーキ', en: 'front left brake' },
    'cal-VR': { ja: '右前のブレーキ', en: 'front right brake' },
    'cal-HL': { ja: '左後のブレーキ', en: 'rear left brake' },
    'cal-HR': { ja: '右後のブレーキ', en: 'rear right brake' },
    unit: { ja: 'DSC・ABS のユニット', en: 'DSC/ABS unit' },
    yaw: { ja: 'ヨーレートのセンサ', en: 'yaw-rate sensor' },
    servo: { ja: 'ハンドルの舵角', en: 'steering' },
    bls: { ja: 'ブレーキランプのスイッチ', en: 'brake-light switch' },
    head: { ja: 'ヘッドライト', en: 'headlights' },
    tail: { ja: 'テールランプ', en: 'tail lights' },
    fog: { ja: 'フォグランプ', en: 'fog lights' },
    blink: { ja: 'ウインカー', en: 'indicators' },
    'mirror-l': { ja: '左のミラー', en: 'left mirror' },
    'mirror-r': { ja: '右のミラー', en: 'right mirror' },
    'seat-d': { ja: '運転席', en: "driver's seat" },
    'seat-p': { ja: '助手席', en: 'passenger seat' },
    'seat-r': { ja: '後席', en: 'rear seats' },
    'line-VL': { ja: '左前のブレーキの配管', en: 'front left brake line' },
    'line-VR': { ja: '右前のブレーキの配管', en: 'front right brake line' },
    'line-HL': { ja: '左後のブレーキの配管', en: 'rear left brake line' },
    'line-HR': { ja: '右後のブレーキの配管', en: 'rear right brake line' },
    lpa1: { ja: '低圧の溜め（前）', en: 'low-pressure store (front)' },
    lpa2: { ja: '低圧の溜め（後）', en: 'low-pressure store (rear)' },
    'lock-d': { ja: '運転席のドアの鍵', en: "driver's door lock" },
    'lock-p': { ja: '助手席のドアの鍵', en: 'passenger door lock' },
    bonnet: { ja: 'ボンネット', en: 'bonnet' },
    boot: { ja: 'トランク', en: 'boot' },
    screen: { ja: 'フロントガラス', en: 'windscreen' },
    rearscreen: { ja: 'リアガラス', en: 'rear window' },
    sunroof: { ja: 'サンルーフ', en: 'sunroof' },
    interior: { ja: '室内灯', en: 'interior lights' },
    pdc: { ja: '距離センサ', en: 'parking sensors' },
    spk: { ja: 'スピーカー', en: 'speakers' },
    siren: { ja: 'サイレン', en: 'siren' },
    ant: { ja: 'アンテナ', en: 'aerial' },
    gps: { ja: 'GPS のアンテナ', en: 'GPS aerial' },
    'sat-l': { ja: '左のサテライト', en: 'left satellite' },
    'sat-r': { ja: '右のサテライト', en: 'right satellite' },
    tamb: { ja: '外気温のセンサ', en: 'outside-temperature sensor' },
    motor: { ja: 'ポンプのモーター', en: 'pump motor' },
    pump1: { ja: 'ポンプ（前の回路）', en: 'pump (front circuit)' },
    pump2: { ja: 'ポンプ（後の回路）', en: 'pump (rear circuit)' },
    psens: { ja: '圧力センサ', en: 'pressure sensor' },
    sv1: { ja: '切替弁（前）', en: 'switch valve (front)' },
    sv2: { ja: '切替弁（後）', en: 'switch valve (rear)' },
    euv1: { ja: '吸入弁（前）', en: 'intake valve (front)' },
    euv2: { ja: '吸入弁（後）', en: 'intake valve (rear)' },
    'ev-VL': { ja: '左前の入口弁', en: 'front left inlet valve' },
    'ev-VR': { ja: '右前の入口弁', en: 'front right inlet valve' },
    'ev-HL': { ja: '左後の入口弁', en: 'rear left inlet valve' },
    'ev-HR': { ja: '右後の入口弁', en: 'rear right inlet valve' },
    'av-VL': { ja: '左前の出口弁', en: 'front left outlet valve' },
    'av-VR': { ja: '右前の出口弁', en: 'front right outlet valve' },
    'av-HL': { ja: '左後の出口弁', en: 'rear left outlet valve' },
    'av-HR': { ja: '右後の出口弁', en: 'rear right outlet valve' },
};

const WHEELS = ['VL', 'VR', 'HL', 'HR'] as const;

/**
 * The places in words, folded the way the design says them: both front wheels are 「前の軸」, both left
 * ones 「左側」, all four 「4 輪」 (V1: 「軸・側・全部に当たる項目は、その範囲全体を光らせる」).
 */
export function placesInWords(spots: readonly string[], lang: 'ja' | 'en'): string[] {
    const wheels = new Set(WHEELS.filter((w) => spots.includes(`tire-${w}`) || spots.includes(`cal-${w}`)));
    const out: string[] = [];
    const take = (ws: readonly string[], ja: string, en: string) => {
        if (ws.every((w) => wheels.has(w as (typeof WHEELS)[number]))) {
            ws.forEach((w) => wheels.delete(w as (typeof WHEELS)[number]));
            out.push(lang === 'ja' ? ja : en);
        }
    };
    take(WHEELS, '4 輪', 'all four wheels');
    take(['VL', 'VR'], '前の軸', 'front axle');
    take(['HL', 'HR'], '後の軸', 'rear axle');
    take(['VL', 'HL'], '左側', 'left side');
    take(['VR', 'HR'], '右側', 'right side');
    for (const w of wheels) out.push(SPOT_NAMES[`tire-${w}`][lang]);
    for (const s of spots) {
        if (/^(tire|cal)-/.test(s)) continue;
        const n = SPOT_NAMES[s];
        if (n && !out.includes(n[lang])) out.push(n[lang]);
    }
    return out;
}
