/**
 * The single source of the app version.
 *
 * The old app had three of these that had drifted apart (a service-worker
 * cache key, the host's `/api/version`, and the disclaimer's own constant) and
 * displayed none of them, so a user reporting a bug could not say which build
 * they were on. Every surface that states a version — the header, the credits,
 * the feedback payload — reads this.
 *
 * As TUNER does it (owner, 2026-11-29: 「バージョンの出し方や上げ方、記述はTUNERとあわせて」): a semver
 * that `package.json` carries too (versionLabel.test.ts holds the two together), raised with every
 * release that changes the app — the minor for something new, the patch for a fix — and the release's
 * title starts with it (「0.2.0 — …」). It stayed 0.1.0 through every release until then, so a new
 * build looked like no new build. The build id (`scripts/build-id.mjs`) is not a version: it stays in
 * the document's `build-id` meta, where the update check and the diagnostics read it.
 */
export const APP_VERSION = '0.10.14';

/** How the version is written on the screen, as TUNER writes its own (「V2.2.1 β」). */
export const VERSION_LABEL = `V${APP_VERSION} β`;
