'use client';

import { useState } from 'react';
import { DataList, DataRow, MultiTitle, PLAIN_LABEL, humanName } from '../../components/ui';
import { Scene, type SceneState } from '../../components/scenes/Scene';
import type { DrawnScene } from '../../components/scenes/art.generated';
import { SPOT_NAMES, placesInWords } from '../../lib/scenes';
import { useLang } from '../../lib/i18n';

/**
 * The chosen item where it happens (canvas V1: 「絵で選ぶ・絵で見る」).
 *
 * MULTI's title is the item's name; the scene lights the places it touches — blue while it is only
 * chosen, a violet pulse while it is on — and the line under it says those places in words (「前の軸」)
 * with the seconds left. A press on a place lists the items of this tab that include it; a press on one
 * of those chooses it in MAIN. A place with nothing on it lists nothing: the table is not stretched to
 * fill a press (V1: 「表に無い場所を言わない」).
 */
export interface SceneShown {
    scene: DrawnScene;
    spots: readonly string[];
    state: SceneState;
    /** The item's name, MULTI's title. */
    title: string;
    /** Seconds left on it, while it is on. */
    left: number | null;
}

export function SceneViz({
    shown,
    itemsAt,
    onChoose,
}: {
    shown: SceneShown;
    /** The items of this tab that light a place: job id and name. */
    itemsAt: (scene: DrawnScene, spot: string) => readonly { job: string; name: string }[];
    onChoose: (job: string) => void;
}) {
    const { lang, t } = useLang();
    const [pressed, setPressed] = useState<{ scene: DrawnScene; spot: string } | null>(null);
    const spot = pressed && pressed.scene === shown.scene ? pressed.spot : null;
    const items = spot ? itemsAt(shown.scene, spot) : [];
    const places = placesInWords(shown.spots, lang).join(' · ');

    return (
        <div className="flex h-full min-h-0 flex-col" data-scene-viz={shown.scene}>
            <div className="px-4 pt-4">
                <MultiTitle>{shown.title}</MultiTitle>
            </div>
            <div className="min-h-[160px] flex-[3] px-4">
                <Scene scene={shown.scene} lit={shown.spots} state={shown.state} lang={lang} onSpot={(s) => setPressed({ scene: shown.scene, spot: s })} />
            </div>
            {/* Reserved: the line keeps its height whether or not the item is on. */}
            <p className="min-h-[2.5rem] px-4 py-2 text-[11px] text-slate-300" data-scene-places>
                {places}
                {shown.left !== null && <span className="tabular-nums text-indigo-300"> · {t.actuator_left(shown.left)}</span>}
                <span className={`block ${PLAIN_LABEL} text-slate-500`}>{t.scene_hint}</span>
            </p>
            {spot && (
                <div className="min-h-0 flex-[2] overflow-y-auto border-t border-slate-800 px-4 pb-2" data-scene-items={spot}>
                    <p className={`py-2 ${PLAIN_LABEL} text-slate-400`}>{t.scene_items(SPOT_NAMES[spot]?.[lang] ?? '', items.length)}</p>
                    <DataList>
                        {items.map((it) => (
                            <DataRow key={it.job} name={humanName(it.name)} onSelect={() => onChoose(it.job)} data={{ 'data-scene-item': it.job }} />
                        ))}
                    </DataList>
                </div>
            )}
        </div>
    );
}
