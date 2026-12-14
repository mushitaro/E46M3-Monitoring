import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { SCENE_ART } from '../components/scenes/art.generated';
import { sceneMarkup } from '../components/scenes/Scene';
import { SPOT_NAMES, isModulePlace, jobsAt, placesInWords, sceneOf, type SceneTable } from './scenes';

const FILE = path.resolve(import.meta.dirname, '..', '..', 'public', 'ecu-data', 'scenes.json');
const shipped: SceneTable | null = existsSync(FILE) ? (JSON.parse(readFileSync(FILE, 'utf-8')) as SceneTable) : null;

// A table shaped like the shipped one, so these run without the private data.
const table: SceneTable = {
    schema: 1,
    source: 'test',
    how: 'test',
    jobs: {
        dsc_mk60: {
            BLEED_FRONT: { car: ['tire-VL', 'tire-VR', 'cal-VL', 'cal-VR'], brake: ['motor', 'ev-VL'] },
            BLEED_LEFT: { car: ['tire-VL', 'tire-HL'] },
            PUMP: { brake: ['motor', 'pump1'] },
            IDENT: { car: ['mod-dsc'] },
        },
    },
};

const spotsOf = (svg: string) => new Set([...svg.matchAll(/data-spot="([^"]+)"/g)].map((m) => m[1]));

describe('scenes (canvas V1, V2)', () => {
    it('lights the car first, then the hydraulics, and never a module seat', () => {
        expect(sceneOf(table, 'dsc_mk60', 'BLEED_FRONT')).toEqual({ scene: 'car', spots: ['tire-VL', 'tire-VR', 'cal-VL', 'cal-VR'] });
        expect(sceneOf(table, 'dsc_mk60', 'PUMP')).toEqual({ scene: 'brake', spots: ['motor', 'pump1'] });
        expect(sceneOf(table, 'dsc_mk60', 'IDENT')).toBeNull();
        expect(sceneOf(table, 'dsc_mk60', 'NOT_IN_THE_TABLE')).toBeNull();
        expect(sceneOf(null, 'dsc_mk60', 'BLEED_FRONT')).toBeNull();
    });

    it('says an axle, a side and all four as the design does', () => {
        expect(placesInWords(['tire-VL', 'tire-VR', 'cal-VL', 'cal-VR'], 'ja')).toEqual(['前の軸']);
        expect(placesInWords(['tire-VL', 'tire-HL'], 'ja')).toEqual(['左側']);
        expect(placesInWords(['tire-VL', 'tire-VR', 'tire-HL', 'tire-HR'], 'en')).toEqual(['all four wheels']);
        expect(placesInWords(['tire-HR', 'motor'], 'ja')).toEqual(['右後の輪', 'ポンプのモーター']);
    });

    it('lists the items a press on a place includes, and nothing for a place no item names', () => {
        expect(jobsAt(table, 'dsc_mk60', 'car', 'tire-VL').sort()).toEqual(['BLEED_FRONT', 'BLEED_LEFT']);
        expect(jobsAt(table, 'dsc_mk60', 'car', 'tire-HR')).toEqual([]);
    });

    it('draws no internal word: no SGBD abbreviation, no placeholder value', () => {
        for (const [scene, svg] of Object.entries(SCENE_ART)) {
            const words = [...svg.matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
            for (const w of words) {
                expect(w, `${scene}: ${w}`).not.toMatch(/\[値\]/);
                expect(w.replace(/\b(DSC|DME|SMG|M|P)\b/g, ''), `${scene}: ${w}`).not.toMatch(/\b[A-Z]{2,}[A-Z0-9_]*\b/);
            }
            expect(svg).not.toMatch(/class="[^"]*\bex\b/);
        }
    });

    it('names every place it draws, in both languages', () => {
        for (const svg of Object.values(SCENE_ART)) {
            for (const s of spotsOf(svg)) {
                if (isModulePlace(s)) continue;
                expect(SPOT_NAMES[s], s).toBeDefined();
            }
        }
        // The English drawing has no Japanese word left in it.
        for (const scene of Object.keys(SCENE_ART) as (keyof typeof SCENE_ART)[]) {
            const words = [...sceneMarkup(scene, 'en').matchAll(/<text[^>]*>([^<]*)<\/text>/g)].map((m) => m[1]);
            for (const w of words) expect(w, `${scene}: ${w}`).not.toMatch(/[぀-ヿ一-鿿]/);
        }
    });

    it.skipIf(!shipped)('every place the shipped table lights on a drawn scene is in its drawing', () => {
        const drawn = Object.fromEntries(Object.entries(SCENE_ART).map(([k, v]) => [k, spotsOf(v)]));
        const missing: string[] = [];
        for (const [module, jobs] of Object.entries(shipped!.jobs)) {
            for (const [job, at] of Object.entries(jobs)) {
                for (const [scene, spots] of Object.entries(at)) {
                    if (!drawn[scene]) continue;
                    for (const s of spots) if (!drawn[scene].has(s)) missing.push(`${module}:${job} ${scene}/${s}`);
                }
            }
        }
        expect(missing).toEqual([]);
    });

    it.skipIf(!shipped)('lights the DSC MK60 bleeds where the design does (V1)', () => {
        expect(placesInWords(sceneOf(shipped, 'dsc_mk60', 'R50_ASC_DSC_BLEEDMASTER_FA')!.spots, 'ja')).toEqual(['前の軸']);
        expect(placesInWords(sceneOf(shipped, 'dsc_mk60', 'NA_ENTLUEFTUNG_LI')!.spots, 'ja')).toEqual(['左側']);
    });
});
