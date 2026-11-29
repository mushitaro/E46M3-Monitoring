import { readFileSync } from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { APP_VERSION, VERSION_LABEL } from './version';

/** The version as TUNER keeps and writes it (owner, 2026-11-29): one semver, package.json's too, shown as 「V… β」. */
describe('the version', () => {
    const pkg = JSON.parse(readFileSync(path.resolve(import.meta.dirname, '..', '..', 'package.json'), 'utf-8')) as { version: string };

    it('is package.json’s, a semver', () => {
        expect(APP_VERSION).toBe(pkg.version);
        expect(APP_VERSION).toMatch(/^\d+\.\d+\.\d+$/);
    });

    it('reads as TUNER writes its own', () => {
        expect(VERSION_LABEL).toBe(`V${APP_VERSION} β`);
    });
});
