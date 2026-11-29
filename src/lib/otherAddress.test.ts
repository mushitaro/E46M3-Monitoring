import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { OTHER_ADDRESS, OTHER_ADDRESS_WITHHELD, otherAddressFor, type EcuIndex, type JobFramesOracle } from '@tsunagi/monitoring-engine';

/**
 * Every job whose own code sends to another module's address (運営者の決定 D1, 2026-11-29) is decided:
 * listed in OTHER_ADDRESS (sent there only when that address's IDENT says the module listed) or in
 * OTHER_ADDRESS_WITHHELD (not sent, with why). A new group in the data fails here until it is decided.
 *
 * A first byte of 0x80-0x8F is not an address: it is KWP2000's format byte (physical addressing with the
 * length in its low bits), and the frame's target follows it.
 */
const DATA = path.resolve(import.meta.dirname, '..', '..', 'public', 'ecu-data');
const HAVE = existsSync(path.join(DATA, 'job-frames.oracle.json'));
const read = <T,>(f: string) => JSON.parse(readFileSync(path.join(DATA, f), 'utf-8')) as T;

describe.skipIf(!HAVE)('jobs that send to another module’s address', () => {
    it('are each listed to send, or withheld with why', () => {
        const oracle = read<JobFramesOracle>('job-frames.oracle.json');
        const address = new Map(read<EcuIndex>('index.json').modules.map((m) => [m.id, m.address]));
        const groups = new Map<string, Set<string>>();
        for (const [key, entry] of Object.entries(oracle.jobs)) {
            const [moduleId, job] = key.split(':') as [string, string];
            const own = address.get(moduleId);
            if (own === undefined) continue;
            for (const c of entry.cases ?? []) {
                for (const f of c.sends ?? []) {
                    const to = parseInt(f.trim().split(/\s+/)[0] ?? '', 16);
                    if (to === own || to === 0xb8 || (to >= 0x80 && to <= 0x8f)) continue;
                    const g = `${moduleId}→0x${to.toString(16).padStart(2, '0')}`;
                    groups.set(g, (groups.get(g) ?? new Set()).add(job));
                }
            }
        }
        const undecided = [...groups.keys()].filter((g) => {
            const [moduleId, hex] = g.split('→') as [string, string];
            const to = parseInt(hex, 16);
            return !otherAddressFor(moduleId, to) && !OTHER_ADDRESS_WITHHELD.some((w) => w.address === to && w.modules.includes(moduleId));
        });
        expect(undecided).toEqual([]);
        // The listed groups are in the data: none is kept for a job that no longer sends there.
        const listed = Object.entries(OTHER_ADDRESS).flatMap(([m, list]) => list.map((o) => `${m}→0x${o.address.toString(16).padStart(2, '0')}`));
        expect(listed.filter((g) => !groups.has(g))).toEqual([]);
        // The steering-angle zeroing and the gearbox's IDENT for the DME's ECU_CONFIG, as decided.
        expect([...(groups.get('dsc_e46→0x57') ?? [])].sort()).toEqual(['ABGLEICH_DSC_SENSOREN', 'ABGLEICH_LWS_AQ_SENSOREN']);
        expect([...(groups.get('mss54→0x32') ?? [])]).toEqual(['ECU_CONFIG']);
    });
});
