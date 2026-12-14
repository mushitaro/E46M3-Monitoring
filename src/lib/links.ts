/**
 * Where this app links out to, declared once.
 *
 * Three destinations: the repository (GITHUB), MESH, from the CREDITS colophon, and the privacy policy's preview section, which says what the preview
 * build stores and sends (its SYNC and its error records) and for how long. The header's PRIVACY
 * and the preview's first-run notice (DisclaimerDialog) both open it. Production has no such link
 * because it sends nothing — its promise is in THIRD-PARTY-NOTICES.md §1 and public/_headers.
 *
 * Every external link opens in a new tab with `noopener noreferrer`: a same-tab navigation away
 * from this page would drop the cable link and whatever has not been saved.
 */
/**
 * MESH — where the work continues and who carries it. Linked from the CREDITS colophon
 * (tsunagi-m-chrome §4), and, in the ACW build, from the line that says what a sign-in adds
 * (components/AcwSignIn: the tables, the assistant). A plain <a>, opened in a new tab; nothing is
 * prefetched, so the app still makes no request of its own.
 */
export const MESH = {
    ja: 'https://m3.tsunagi.app/mesh',
    en: 'https://m3.tsunagi.app/en/mesh',
} as const;

/**
 * The repository — GITHUB in the header's group and the menu sheet's strip (tsunagi-m-chrome §1).
 * Public: the code is, and the BMW-derived data it reads is not in it (THIRD-PARTY-NOTICES.md §3).
 */
export const REPOSITORY = 'https://github.com/mushitaro/E46M3-Monitoring';

export const PRIVACY_PREVIEW = {
    ja: 'https://m3.tsunagi.app/privacy-policy#preview',
    en: 'https://m3.tsunagi.app/en/privacy-policy#preview',
} as const;

/**
 * TUNER ACW, the MAPPING tool's ACW build, which the assistant can move this tab to on the
 * owner's word (monitoring_open_tuner). The same tab, not a new one: on the head unit both builds
 * open full-screen from the launcher, and its asset statements name both origins, so the move stays
 * full-screen. Kept in step with tsunagi-m3 lib/apps.ts (`previewUrl`).
 */
export const TUNER_WORKS = 'https://mss54hp-csl-convert-tuner-preview.pages.dev/';
