'use client';

import { useEffect, useState } from 'react';
import { Fold } from '../../components/ui';
import { useLang } from '../../lib/i18n';
import { decodeRead, loadSgbdResults } from '@tsunagi/monitoring-engine';

type Key = 'part' | 'hw' | 'sw' | 'coding' | 'diag' | 'made' | 'supplier';

/** The identity's results by the names the modules' own IDENT jobs give them, first that answers. */
const NAMES: Record<Exclude<Key, 'made' | 'sw'>, readonly string[]> = {
    part: ['ID_BMW_NR'],
    hw: ['ID_HW_NR'],
    coding: ['ID_COD_INDEX'],
    diag: ['ID_DIAG_INDEX'],
    supplier: ['ID_LIEF_TEXT', 'ID_LIEF_NR'],
};

/**
 * One module's identity on MULTI (canvas M2: 「SMG II の識別」, J2): its part number, hardware, software,
 * coding, the week and year it was made and its supplier, read from the identity's answer by the module's own
 * IDENT job (sgbd/results `decodeRead`; not yet confirmed on a car). What the job does not give is said as
 * unknown, never filled in; the diagnostic index is shown where the job gives one. The bytes are folded.
 */
export function ModuleIdentity({
    moduleId,
    ident,
}: {
    moduleId: string | null;
    ident: { hex: string; length: number; request?: string; answer?: string } | null;
}) {
    const { t } = useLang();
    const values = useIdentityValues(moduleId, ident);
    const unknown = <span className="text-slate-600">{t.fault_unknown}</span>;
    const rows: Key[] = ['part', 'hw', 'sw', 'coding', ...(values?.diag ? (['diag'] as const) : []), 'made', 'supplier'];
    return (
        <div>
            <table className="w-full border-collapse text-left text-xs">
                <tbody>
                    {rows.map((k) => (
                        <tr key={k} className="border-b border-slate-800/60">
                            <td className="w-32 px-1 py-1.5 text-slate-500">{t.ident_rows[k]}</td>
                            <td className="px-1 py-1.5 font-mono tabular-nums text-slate-200">{values?.[k] ?? unknown}</td>
                        </tr>
                    ))}
                </tbody>
            </table>
            {ident && (
                <div className="mt-2">
                    <Fold label={t.fault_bytes} note={ident.length}>
                        <p className="break-all font-mono text-[11px] text-slate-400">
                            {ident.request && ident.answer ? `${ident.request} → ${ident.answer}` : ident.hex}
                        </p>
                    </Fold>
                </div>
            )}
        </div>
    );
}

/** The identity's values by its module's own IDENT job, or null until read (or where nothing reads it). */
function useIdentityValues(moduleId: string | null, ident: { request?: string; answer?: string } | null) {
    // Keyed by what was read, so a new answer never shows the last one's values.
    const [read, setRead] = useState<{ key: string; values: Partial<Record<Key, string>> } | null>(null);
    const request = ident?.request;
    const answer = ident?.answer;
    const key = `${moduleId}|${request}|${answer}`;
    useEffect(() => {
        if (!moduleId || !request || !answer) return;
        let live = true;
        void loadSgbdResults(moduleId)
            .catch(() => null)
            .then((table) => {
                const bytes = Uint8Array.from(answer.split(/\s+/).filter(Boolean).map((x) => parseInt(x, 16)));
                const decoded = table ? decodeRead(table, 'IDENT', request, bytes) : null;
                if (!live || !decoded || decoded.stopped || (decoded.status !== null && decoded.status !== 'OKAY')) return;
                const v = (name: string) => {
                    const hit = decoded.values.find((y) => y.name === name);
                    // A value that is not printable text is not a reading a person can use: said as unknown.
                    const text = hit ? String(hit.value).trim() : '';
                    return text !== '' && /^[\x20-\x7e]+$/.test(text) ? text : null;
                };
                const first = (names: readonly string[]) => names.map(v).find((x) => x !== null) ?? undefined;
                const week = v('ID_DATUM_KW');
                const year = v('ID_DATUM_JAHR');
                const sw = v('ID_SW_NR') ?? ([v('ID_SW_NR_FSV'), v('ID_SW_NR_OSV'), v('ID_SW_NR_MCV')].filter(Boolean).join(' · ') || null);
                setRead({ key, values: {
                    part: first(NAMES.part),
                    hw: first(NAMES.hw),
                    sw: sw ?? undefined,
                    coding: first(NAMES.coding),
                    diag: first(NAMES.diag),
                    made: week && year ? `${week}/${year}` : (year ?? v('ID_DATUM') ?? undefined),
                    supplier: first(NAMES.supplier),
                } });
            });
        return () => {
            live = false;
        };
    }, [key, moduleId, request, answer]);
    return read?.key === key ? read.values : null;
}
