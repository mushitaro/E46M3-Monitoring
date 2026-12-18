import { describe, expect, it } from 'vitest';
import { accountSessions } from './SessionsView';

// MEMORY's 「アカウント」 line (round 1, 2026-12-17: MEMORY said only 「この端末 0」 while the account held 17).
const local = [{ id: 'a' }, { id: 'b' }] as never;

describe('accountSessions', () => {
    it('counts the account and what is not on this device, for a signed-in person', () => {
        expect(accountSessions({ cloudEnabled: true, gate: { state: 'active' }, cloud: [{ id: 'a' }, { id: 'c' }, { id: 'd' }], local })).toEqual({ total: 3, notHere: 2 });
        expect(accountSessions({ cloudEnabled: true, gate: { state: 'active' }, cloud: [], local: null })).toEqual({ total: 0, notHere: 0 });
    });
    it('shows nothing of an account to someone not signed in, or before the account answered', () => {
        expect(accountSessions({ cloudEnabled: true, gate: { state: 'expired' }, cloud: [{ id: 'a' }], local })).toBeNull();
        expect(accountSessions({ cloudEnabled: true, gate: null, cloud: null, local })).toBeNull();
        expect(accountSessions({ cloudEnabled: true, gate: { state: 'active' }, cloud: null, local })).toBeNull();
        expect(accountSessions({ cloudEnabled: false, gate: { state: 'active' }, cloud: [{ id: 'a' }], local })).toBeNull();
    });
});
