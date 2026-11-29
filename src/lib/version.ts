/**
 * The single source of the app version.
 *
 * The old app had three of these that had drifted apart (a service-worker
 * cache key, the host's `/api/version`, and the disclaimer's own constant) and
 * displayed none of them, so a user reporting a bug could not say which build
 * they were on. Every surface that states a version — the header, the feedback
 * payload, the cache key — reads this.
 */
export const APP_VERSION = '0.1.0';

/**
 * The version with the build stamp (`scripts/build-id.mjs`: commit count and short sha), which is what
 * changes from one deploy to the next. APP_VERSION alone stayed 0.1.0 on every deploy, and the header
 * showed only that, so a new build looked like no new build (2026-11-29). A dev server is never stamped.
 */
export function buildStamp(buildId: string): string {
    return buildId ? `${APP_VERSION} · ${buildId}` : APP_VERSION;
}
