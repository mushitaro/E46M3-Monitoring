'use client';

import { useEffect, useState } from 'react';
import { bestTelegram, type EcuProfile, type TelegramTable } from '@tsunagi/monitoring-engine';
import { loadChoices } from '../lib/agreedChoices';
import { itemsOf, type ActuatorItem } from '../lib/actuatorItems';
import { partTable } from '../lib/partName';
import { placeOf } from '../lib/surface';
import type { Smg2Workflows } from '../lib/smg2Workflows';

/**
 * The items of this module's ACTUATOR jobs that split into them (lib/actuatorItems), by job: loaded once
 * the module's agreed sets are, and handed to `rowsOf`, so the screen and the assistant's status list the
 * same items. Keyed by the module, so another module's items never stand for this one's.
 */
export function useActuatorItems(profile: EcuProfile | null, telegrams: TelegramTable | null, workflows: Smg2Workflows | null): ReadonlyMap<string, readonly ActuatorItem[]> {
    const [items, setItems] = useState<{ module: string; map: ReadonlyMap<string, readonly ActuatorItem[]> } | null>(null);
    useEffect(() => {
        if (!profile) return;
        let live = true;
        const parts = partTable(profile.id, workflows);
        const jobs = profile.jobs.filter(
            (j) => j.args.length > 0 && placeOf(profile.id, j, { group: profile.group, telegram: bestTelegram(telegrams, j.id) }).tab === 'actuator',
        );
        void Promise.all(
            jobs.map(async (j) => {
                const choices = await loadChoices(profile.id, profile.address, j, profile.jobs).catch(() => []);
                const list = itemsOf(profile.id, j, choices, parts);
                return list?.length ? ([j.id, list] as const) : null;
            }),
        ).then((xs) => {
            if (live) setItems({ module: profile.id, map: new Map(xs.filter((x): x is readonly [string, ActuatorItem[]] => x !== null)) });
        });
        return () => {
            live = false;
        };
    }, [profile, telegrams, workflows]);
    return items && items.module === profile?.id ? items.map : EMPTY;
}

const EMPTY: ReadonlyMap<string, readonly ActuatorItem[]> = new Map();
