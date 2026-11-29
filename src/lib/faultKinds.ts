/**
 * What kind of fault, in the reader's language: the SGBDs' own fault-kind texts (`FArtTexte`, the
 * `F_ARTn_TEXT` and `F_VORHANDEN_TEXT` a module's FS_LESEN reports) as the owner reads them (U5, F13).
 *
 * The translations live in the catalogues (`fault_kind` in lib/i18n ja.ts and en.ts, PR 7), keyed by the
 * SGBD's German. Provenance: the catalogue's translation of the SGBD's own words — the German stays beside
 * it wherever it is shown, and a text not listed is shown as the SGBD wrote it, never guessed.
 */
import { STRINGS, type Lang } from './i18n';

/** A kind text in the reader's language, or null where the catalogue does not hold it. */
export function kindIn(kind: string, lang: Lang): string | null {
    return STRINGS[lang].fault_kind[kind.trim()] ?? null;
}

/** Each kind text in the reader's language where the catalogue holds it, else as the SGBD wrote it. */
export function kindsIn(kinds: readonly string[], lang: Lang): string[] {
    return kinds.map((k) => kindIn(k, lang) ?? k);
}

/** A kind text in Japanese, or null where the catalogue does not hold it (the SGBD's own words are shown then). */
export const kindJa = (kind: string): string | null => kindIn(kind, 'ja');

/** Each kind text in Japanese where the catalogue holds it, else as the SGBD wrote it. */
export const kindsJa = (kinds: readonly string[]): string[] => kindsIn(kinds, 'ja');

/**
 * A fault location's own text that names nothing: the SGBD's placeholder for a number it has no entry
 * for. Said as such ("この場所の名前は SGBD に無い"), not shown as if it were a name.
 */
export function isUnnamedLocation(text: string | null): boolean {
    return !text || /^(reserviert|unbekannter Fehlerort|unbekannter Fehler(ort)?|-+|\?+)$/i.test(text.trim());
}
