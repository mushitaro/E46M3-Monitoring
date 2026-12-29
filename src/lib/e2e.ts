'use client';

import { useEffect, useRef } from 'react';
import { bridgeHandlers, type TabFacade } from './bridge/handlers';
import { advanceClock, appNow, learnServerTime, resetClock } from '@tsunagi/monitoring-engine';
import { practiceCar, practicePort, resetPracticeCar, type PracticeCar } from '@tsunagi/monitoring-engine';

/**
 * The end-to-end test build's door (tools/e2e): only a build made with
 * `NEXT_PUBLIC_MONITORING_E2E=1` carries it, and `npm run deploy` never makes one —
 * verify-export fails a deploy build that does.
 *
 * It lets the scenario runner do two things a person and an assistant do, from the page itself:
 *   - call the assistant's tools, through the same handlers the relay calls (lib/bridge/handlers),
 *     so a scenario is the assistant operating the real screen;
 *   - set the practice car (lib/practiceCar) — a fault in a module, a drive at some speed — before
 *     or during a scenario, behind the real transport and link.
 *
 * `car.port` is the practice car as a serial port, for a scenario about the cable itself: the runner
 * stands it in place of the browser's Web Serial or WebUSB (scenarios/e2e/_cable.mjs), and CONNECT then
 * goes the way it goes on a car. A test build is run only there, in a browser with no cable of its own.
 */
export const E2E = process.env.NEXT_PUBLIC_MONITORING_E2E === '1';

export interface E2EDoor {
    tool(name: string, args?: Record<string, unknown>): Promise<unknown>;
    car: {
        get(): PracticeCar;
        set(patch: Partial<PracticeCar>): PracticeCar;
        reset(): void;
        /** The frames the car heard since `since` (Date.now()), oldest first; and forgetting them. */
        wire(since?: number): { at: number; to: number; hex: string }[];
        clearWire(): void;
        /** The practice car's end of a cable; the module at `address` answers beside the ones it carries. */
        port(address?: number): ReturnType<typeof practicePort>;
    };
    /** The page's clock (lib/clock): as if it had not heard the server yet, then as if it just had. */
    clock: {
        forget(): void;
        /** Hear the server say it is `iso`; returns the step taken. */
        hear(iso: string): number;
        now(): number;
        /** As if `ms` had passed: the page's clocks move on (a recording's ten-minute cut, without the wait). */
        advance(ms: number): number;
    };
}

declare global {
    interface Window {
        __monitoringE2E?: E2EDoor;
    }
}

/** Installs the door on a test build; does nothing on any other. The facade is read when a call arrives. */
export function useE2EDoor(facade: TabFacade): void {
    const latest = useRef(facade);
    useEffect(() => {
        latest.current = facade;
    });
    useEffect(() => {
        if (!E2E) return;
        // The practice car outlives a reload, as a car does: what it heard before the page went (the
        // stop written as it went included) is still there when the next page asks (IJ13). Saved after
        // the page's own pagehide work (that listens in the capture phase), restored once here.
        const WIRE_KEY = 'monitoring.e2e.practiceWire';
        try {
            const saved = sessionStorage.getItem(WIRE_KEY);
            if (saved) {
                sessionStorage.removeItem(WIRE_KEY);
                practiceCar.wire.unshift(...(JSON.parse(saved) as PracticeCar['wire']));
            }
        } catch {
            /* nothing kept */
        }
        const keepWire = () => {
            try {
                sessionStorage.setItem(WIRE_KEY, JSON.stringify(practiceCar.wire.slice(-2000)));
            } catch {
                /* too much to keep */
            }
        };
        window.addEventListener('pagehide', keepWire);
        window.__monitoringE2E = {
            tool: async (name, args = {}) => {
                const handler = (bridgeHandlers(latest.current) as Record<string, (a: Record<string, unknown>) => Promise<unknown>>)[name];
                if (!handler) throw new Error(`No tool named ${name}.`);
                return handler(args);
            },
            car: {
                get: () => structuredClone(practiceCar),
                set: (patch) => structuredClone(Object.assign(practiceCar, patch)),
                reset: resetPracticeCar,
                wire: (since = 0) => practiceCar.wire.filter((f) => f.at >= since),
                clearWire: () => void practiceCar.wire.splice(0),
                port: (address = 0x12) => practicePort(address),
            },
            clock: {
                forget: resetClock,
                hear: (iso) => {
                    const now = appNow();
                    return learnServerTime(new Date(iso).toUTCString(), now, now);
                },
                now: appNow,
                advance: (ms) => {
                    advanceClock(ms);
                    return appNow();
                },
            },
        };
        return () => {
            window.removeEventListener('pagehide', keepWire);
            delete window.__monitoringE2E;
        };
    }, []);
}
