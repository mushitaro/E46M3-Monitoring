'use client';

import { LogIn } from 'lucide-react';
import { TextButton } from '@/components/ui';
import { ACW_COPY } from '@/lib/acwCopy';
import { useLang } from '@/lib/i18n';
import { MESH } from '@/lib/links';

/**
 * Where something needs a sign-in and nobody has signed in on this device: an ACW visitor (operator,
 * 2026-12-02). What a sign-in adds, in one line; then the one line about MOROMI with the link to MESH
 * (MESH plan §2.1 — shown where the AI is connected, nowhere else; no banner, no popup); then SIGN IN
 * where it can be pressed without losing anything. The panes that stand on the BMW-derived tables say
 * what is missing and leave MOROMI out (`moromi={false}`, 2026-12-16): the tables are not an AI feature,
 * and the one line belongs where the AI is.
 *
 * The words are the family's (lib/acwCopy.ts, copied whole from SMG2), with this app's list of AI
 * features (`acw_features`).
 */
export function AcwSignIn({ line, onSignIn, moromi = true }: {
    /** What a sign-in adds here. Defaults to the family's "<features> need a sign-in" line. */
    line?: string;
    /** The one line about MOROMI and MESH. Only where the AI is connected. */
    moromi?: boolean;
    /** The trip through the gate (owner-sync `reauthHref`); null or absent where it would cut a link. */
    onSignIn?: (() => void) | null;
}) {
    const { lang, t } = useLang();
    const acw = ACW_COPY[lang];
    return (
        <div className="flex flex-col gap-1 text-[11px] text-slate-500">
            <p>{line ?? acw.signInToUse(t.acw_features)}</p>
            {moromi && (
                <p>
                    {acw.work(t.acw_features)}{' '}
                    <a
                        href={MESH[lang]}
                        target="_blank"
                        rel="noopener noreferrer"
                        className="text-slate-400 underline underline-offset-2 hover:text-slate-200"
                    >
                        {acw.mesh}
                    </a>
                </p>
            )}
            {onSignIn && (
                <div>
                    <TextButton onClick={onSignIn} Icon={LogIn}>
                        {t.signIn}
                    </TextButton>
                </div>
            )}
        </div>
    );
}
