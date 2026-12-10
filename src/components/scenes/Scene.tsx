'use client';

import { useEffect, useMemo, useRef } from 'react';
import { SCENE_ART, type DrawnScene } from './art.generated';
import { SPOT_NAMES } from '../../lib/scenes';

/**
 * One scene, its places painted by state (canvas V1, V2; the design 「動く絵の部品」).
 *
 * The drawing is the design's own SVG (art.generated.ts), so it is mounted as markup and its places are
 * found by `data-spot`: a lit place gets `.ex`, and the scene's `data-state` says how lit places are
 * painted — blue when chosen, a violet pulse while driven, red for a fault (scene.css). Faces, never
 * outlines: a place is filled, nothing is drawn round it (ui.tsx's rule of rules between regions).
 *
 * A press on a place (when `onSpot` is given) hands its name up; the view says which items include it.
 * Motion runs only while the scene is driven, and not at all under reduced motion (scene.css).
 */
export type SceneState = 'sel' | 'run' | 'fault';

// The drawing's few words, for the English screen. Everything else in it is shape.
const EN: Readonly<Record<string, string>> = {
    エンジン: 'Engine',
    '前 →': 'Front →',
    '左前 ': 'Front left',
    '右前 ': 'Front right',
    '左後 ': 'Rear left',
    '右後 ': 'Rear right',
    マスターシリンダ: 'Master cylinder',
    ペダルと倍力: 'Pedal and servo',
    切替弁: 'Switch valve',
    吸入弁: 'Intake valve',
    '左前 入口': 'FL inlet',
    '右前 入口': 'FR inlet',
    '左後 入口': 'RL inlet',
    '右後 入口': 'RR inlet',
    '左前 出口': 'FL outlet',
    '右前 出口': 'FR outlet',
    '左後 出口': 'RL outlet',
    '右後 出口': 'RR outlet',
    左前: 'FL',
    右前: 'FR',
    左後: 'RL',
    右後: 'RR',
    低圧の溜め: 'Low-pressure store',
    ポンプのモーター: 'Pump motor',
    '回路 1（前）': 'Circuit 1 (front)',
    '回路 2（後）': 'Circuit 2 (rear)',
};

export function sceneMarkup(scene: DrawnScene, lang: 'ja' | 'en'): string {
    const svg = SCENE_ART[scene];
    if (lang === 'ja') return svg;
    return svg.replace(/(<text[^>]*>)([^<]*)(<\/text>)/g, (all, open: string, words: string, close: string) =>
        EN[words] !== undefined ? open + EN[words] + close : all,
    );
}

export function Scene({
    scene,
    lit,
    state,
    lang,
    onSpot,
}: {
    scene: DrawnScene;
    lit: readonly string[];
    state: SceneState;
    lang: 'ja' | 'en';
    onSpot?: (spot: string) => void;
}) {
    const host = useRef<HTMLDivElement>(null);
    const markup = useMemo(() => ({ __html: sceneMarkup(scene, lang) }), [scene, lang]);
    const litKey = lit.join(' ');

    useEffect(() => {
        const el = host.current;
        if (!el) return;
        const on = new Set(litKey.split(' '));
        for (const s of el.querySelectorAll<SVGElement>('[data-spot]')) {
            const spot = s.dataset.spot ?? '';
            s.classList.toggle('ex', on.has(spot));
            if (onSpot) {
                s.setAttribute('tabindex', '0');
                s.setAttribute('role', 'button');
                const n = SPOT_NAMES[spot];
                if (n) s.setAttribute('aria-label', n[lang]);
            } else {
                s.removeAttribute('tabindex');
                s.removeAttribute('role');
            }
        }
    }, [markup, litKey, onSpot, lang]);

    const pick = (target: EventTarget | null) => {
        const s = (target as Element | null)?.closest?.('[data-spot]') as SVGElement | null;
        const spot = s?.dataset.spot;
        if (spot && onSpot) onSpot(spot);
    };

    return (
        <div
            ref={host}
            className="m-scene"
            data-state={state}
            data-scene={scene}
            data-lit={litKey}
            onClick={onSpot ? (e) => pick(e.target) : undefined}
            onKeyDown={
                onSpot
                    ? (e) => {
                          if (e.key === 'Enter' || e.key === ' ') {
                              e.preventDefault();
                              pick(e.target);
                          }
                      }
                    : undefined
            }
            dangerouslySetInnerHTML={markup}
        />
    );
}
