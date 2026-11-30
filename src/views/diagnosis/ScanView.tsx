'use client';

import { memo, useEffect, useMemo, useState } from 'react';
import { ScanLine } from 'lucide-react';
import type { ErrorMemoryEntry } from '@tsunagi/ds2-mss54';
import { DataList, DataRow, Fold, LABEL, PLAIN_LABEL, MultiTitle, Section, humanName } from '../../components/ui';
import { useLang } from '../../lib/i18n';
import { decodeRead, faultEntries, faultSourceOfScan, isCommonIdent, loadEcuCatalog, loadSgbdResults, readCutShort, scanSummary, telegramBytes, type EcuIndex, type EcuProfile } from '@tsunagi/monitoring-engine';
import type { ScanResult, ScanRun } from '@tsunagi/monitoring-engine';
import type { SgbdFault } from '@tsunagi/monitoring-engine';
import type { RunBlockKey } from '@tsunagi/monitoring-engine';
import { Awaiting } from '../shared/Awaiting';
import { CountReadout } from '../shared/CountReadout';
import { FaultDetailPanel, FaultEntries } from '../shared/FaultEntries';
import { useFaultDetail } from '../shared/FaultDetail';

/** What DIAGNOSIS shows with ALL MODULES chosen: the last scan, and how far one in progress has got. */
export interface ScanShown {
    run: ScanRun | null;
    progress: { done: number; total: number } | null;
    index: EcuIndex | null;
    /** The MSS54's own catalogue, for the text of the one module that is decoded. */
    mss54: EcuProfile | null;
    /** The address OPEN under the hub puts on the screen: the row opened last. */
    selected: string | null;
    onSelect: (address: string | null) => void;
    /** What to do first, said where the list will be while nothing is connected (SC01 step 1). */
    idleHint?: string;
    /** The module the owner said answers at an address no IDENT rule decides (0x56 ASC or DSC; lib/variantChoice). */
    ownerChose?: (address: number) => string | null;
    /** The one module the link opens on (and single-module tools act on), said beside the title. */
    linkModule?: string;
}

/**
 * Where a row stands, in one or two words and a colour, and how far up the list it goes.
 *
 * Faults first, then what answered, then what was refused, then silence: the order of what the
 * owner has to do something about. A module with no decoder that answered is "undecoded", not
 * "no faults" — its bytes may hold one, and a green word over them would be a reading of fiction.
 * A read that stopped part of the way says so, with what it had read by then (IJ16).
 */
export function standing(
    r: ScanResult,
    t: ReturnType<typeof useLang>['t'],
): { word: string; tone: string; rank: number; entries: ErrorMemoryEntry[] | null; sgbd: SgbdFault[] | null } {
    const entries = Array.isArray(r.decoded) ? (r.decoded as ErrorMemoryEntry[]) : null;
    const sgbd = sgbdFaultsOf(r);
    const none = { entries: null, sgbd: null };
    switch (r.outcome) {
        case 'answered': {
            if (readCutShort(r)) {
                const n = entries?.length ?? sgbd?.length ?? r.faults?.length ?? 0;
                return { word: t.scan_outcome.partial(n), tone: n > 0 ? 'text-red-400' : 'text-amber-400', rank: n > 0 ? 0 : 2, entries, sgbd };
            }
            const n = entries?.length ?? sgbd?.length;
            if (n !== undefined) {
                return n > 0
                    ? { word: t.scan_outcome.faults(n), tone: 'text-red-400', rank: 0, entries, sgbd }
                    : { word: t.scan_outcome.clean, tone: 'text-emerald-400', rank: 1, entries, sgbd };
            }
            // Read where the module's own SGBD reads it (engine faultLayouts): said, and said unconfirmed.
            if (r.faults) {
                return r.faults.length > 0
                    ? { word: t.scan_outcome.faultsUnverified(r.faults.length), tone: 'text-red-400', rank: 0, ...none }
                    : { word: t.scan_outcome.cleanUnverified, tone: 'text-slate-400', rank: 2, ...none };
            }
            return { word: t.scan_outcome.undecoded, tone: 'text-slate-400', rank: 2, ...none };
        }
        case 'identified':
            return { word: t.scan_outcome.identified, tone: 'text-slate-400', rank: 2, ...none };
        case 'rejected':
            return { word: t.scan_outcome.rejected, tone: 'text-amber-400', rank: 3, ...none };
        case 'refused':
            // Its own SGBD has no fault read the app could send: said on the row, not a bare "not sent" (MM01).
            if (/carries no short fault-read frame/.test(r.reason ?? '')) return { word: t.scan_outcome.noFaultRead, tone: 'text-slate-500', rank: 4, ...none };
            return { word: t.scan_outcome.refused, tone: 'text-slate-500', rank: 4, ...none };
        case 'skipped':
            return { word: t.scan_outcome.skipped, tone: 'text-slate-600', rank: 5, ...none };
        case 'silent':
            return { word: t.scan_outcome.silent, tone: 'text-slate-600', rank: 6, ...none };
    }
}

/**
 * The entries a module's own SGBD read out of its answer: all of them when its job ran to its end and
 * said OKAY, and those it had read when it stopped part of the way (the row says the list may be
 * short). A job that ended with another verdict is not a list: the row stays "undecoded", with its bytes.
 */
export function sgbdFaultsOf(r: ScanResult): SgbdFault[] | null {
    const s = r.sgbdFaults;
    if (!s) return null;
    if (s.stopped !== null) return s.faults;
    return s.status === 'OKAY' ? s.faults : null;
}

/**
 * Which module a row is (F03, IJ15): the one its IDENT chose, or the one SGBD at the address. Where
 * several stay possible, a `?` with the candidates — never the candidates listed as if all were fitted.
 */
function rowName(r: ScanResult, nameOf: (id: string) => string, t: ReturnType<typeof useLang>['t'], ownerChose?: (address: number) => string | null): string {
    const owner = ownerChose?.(typeof r.address === 'number' ? r.address : parseInt(String(r.address), 16));
    if (owner && r.modules.includes(owner)) return nameOf(owner);
    const chosen = r.variant?.moduleId;
    if (chosen && r.modules.includes(chosen) && r.variant?.basis !== 'm3-fitment') return nameOf(chosen);
    if (r.modules.length === 1) return nameOf(r.modules[0]);
    // 0x56: the early cars' ASC MK20 and the late cars' DSC share it, and no group file chooses (CLAUDE.md).
    const byYear = r.modules.includes('ascmk20') && r.modules.includes('dsc_e46');
    return t.scan_undecided(r.modules.map(nameOf), byYear);
}

/** The catalogue of each module whose entries a row names, loaded as the rows need them. */
function useProfiles(run: ScanRun | null, mss54: EcuProfile | null): ReadonlyMap<string, EcuProfile> {
    const [loaded, setLoaded] = useState<ReadonlyMap<string, EcuProfile>>(new Map());
    const ids = useMemo(() => {
        const out = new Set<string>();
        for (const r of run?.results ?? []) {
            const id = r.decoded && (r.variant?.moduleId === 'mss54' || r.modules.length === 1 && r.modules[0] === 'mss54') ? 'mss54' : r.sgbdFaults?.module ?? (r.faults || r.kwpDtcs ? (r.variant?.moduleId ?? r.modules[0] ?? null) : null);
            if (id) out.add(id);
        }
        return [...out].sort().join(',');
    }, [run]);
    useEffect(() => {
        if (!ids) return;
        let live = true;
        void Promise.all(ids.split(',').map((id) => loadEcuCatalog(id).then((p) => [id, p] as const, () => null))).then((xs) => {
            if (live) setLoaded(new Map(xs.filter((x): x is readonly [string, EcuProfile] => x !== null)));
        });
        return () => {
            live = false;
        };
    }, [ids]);
    return useMemo(() => {
        const m = new Map(loaded);
        if (mss54) m.set('mss54', mss54);
        return m;
    }, [loaded, mss54]);
}

const hhmm = (ms: number) => new Date(ms).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' });

/**
 * ALL MODULES on the screen, and the link opens on one module: which one, beside the title.
 *
 * The scan reaches every address on that one link, so opening on 0x12 is right; what was wrong was
 * that nothing said so — CONNECT under ALL MODULES went to MSS54 and the screen still read ALL
 * MODULES (owner, 2026-11-28). Shown connected and not, since it is where CONNECT goes too. Here
 * and not on the module row, which has no room beside the select on a head unit once connected.
 * The name before its parenthesis; the whole name and what it means are the title.
 */
function LinkTarget({ index, module, named }: { index: EcuIndex | null; module: string; named: (address: number) => string | null }) {
    const { lang, t } = useLang();
    const entry = index?.modules.find((e) => e.id === module);
    // Once the scan has asked the address, the name its IDENT chose (on an E46 that is not an M3,
    // 0x12 is the MS43, not the MSS54); before it, the catalogue's.
    const full = (entry && named(entry.address)) || (entry ? (lang === 'ja' ? entry.name || entry.name_en : entry.name_en || entry.name) : module);
    return (
        // One line of text, not three boxes: the list's own rows are address, name, tag on lines of
        // their own, and a readout laid out the same way would read as a fourth row for 0x12.
        <span className="min-w-0 truncate font-mono text-[10px] text-slate-500" title={t.module_linkTitle(full)} data-testid="link-target">
            {[t.module_link, entry?.addressHex, full.split(' (')[0]].filter(Boolean).join(' ')}
        </span>
    );
}

/**
 * DIAGNOSIS with ALL MODULES: one row per address the scan asked, the address in the code column
 * and the module's name where a name goes. Pressing a row opens what it said — the codes with their
 * names, whether each is there now, and the conditions recorded with it; another module's bytes as
 * they came back where nothing reads them; or why it was not asked — and OPEN under the hub puts the
 * module of the row opened last on the screen. Rows open and close on their own, so two modules'
 * faults can be read side by side (SC02 step 2).
 */
export const ScanList = memo(function ScanList({ run, progress, index, mss54, selected, onSelect, idleHint, ownerChose, linkModule }: ScanShown) {
    const { lang, t } = useLang();
    const nameOf = (id: string) => {
        const m = index?.modules.find((x) => x.id === id);
        return m ? (lang === 'ja' ? m.name : m.name_en) || m.name_en : id;
    };
    const profiles = useProfiles(run, mss54);
    const [opened, setOpen] = useState<ReadonlySet<string>>(new Set());
    // A row chosen from elsewhere (MULTI's identity table) is open in the list too.
    const open = selected && !opened.has(selected) ? new Set(opened).add(selected) : opened;
    const rows = useMemo(() => {
        if (!run) return [];
        return run.results
            .map((r) => ({ r, s: standing(r, t) }))
            .sort((a, b) => a.s.rank - b.s.rank || a.r.address.localeCompare(b.r.address));
    }, [run, t]);
    const summary = run ? scanSummary(run.results) : null;
    const toggle = (address: string) => {
        const next = new Set(open);
        if (next.has(address)) {
            next.delete(address);
            if (selected === address) onSelect(null);
        } else {
            next.add(address);
            onSelect(address);
        }
        setOpen(next);
    };

    return (
        <Section
            // Before a link (canvas N6): 「DIAGNOSIS · つながっていない」, and no module named as the link's.
            title={idleHint && !run ? t.scan_disconnected : t.scan_title}
            count={run?.results.length}
            note={run && summary ? `${t.scan_summary(summary.modules, summary.faults)} · ${t.scan_note(hhmm(run.endedAt))}` : undefined}
            info={t.scan_info}
            actions={linkModule && !(idleHint && !run) ? <LinkTarget index={index} module={linkModule} named={(address) => {
                const r = run?.results.find((x) => parseInt(String(x.address), 16) === address);
                return r ? rowName(r, nameOf, t, ownerChose) : null;
            }} /> : undefined}
        >
            {!run ? (
                <>
                    <p className="py-2 font-mono text-xs text-slate-600">
                        {progress ? t.scan_progress(progress.done, progress.total) : (idleHint ?? t.awaiting_scan)}
                    </p>
                    {/* What to press, in one line (owner 2026-11-02, SC01): the canvas N6 sentence says what will be
                        here; this one says how to get there. */}
                    {!progress && idleHint && <p className="text-xs text-slate-500" data-start-do>{t.start_do}</p>}
                </>
            ) : (
                <>
                <DataList>
                    {rows.filter(({ r }) => r.outcome !== 'silent').map(({ r, s }) => {
                        const isOpen = open.has(r.address);
                        return (
                            <DataRow
                                key={r.address}
                                code={r.address}
                                codeTone={s.rank === 0 ? 'danger' : 'neutral'}
                                name={humanName(rowName(r, nameOf, t, ownerChose))}
                                selected={isOpen}
                                onSelect={() => toggle(r.address)}
                                trailing={<span className={`shrink-0 ${LABEL} ${s.tone}`}>{s.word}</span>}
                                below={isOpen ? <Opened r={r} profiles={profiles} lang={lang} /> : undefined}
                            />
                        );
                    })}
                </DataList>
                {/* The addresses that did not answer, folded into one line at the foot (canvas M1 lists only
                    what answered). */}
                {rows.some(({ r }) => r.outcome === 'silent') && (
                    <Fold label={t.scan_outcome.silent} note={rows.filter(({ r }) => r.outcome === 'silent').length}>
                        <DataList>
                            {rows.filter(({ r }) => r.outcome === 'silent').map(({ r, s }) => (
                                <DataRow
                                    key={r.address}
                                    code={r.address}
                                    codeTone="neutral"
                                    name={humanName(rowName(r, nameOf, t, ownerChose))}
                                    trailing={<span className={`shrink-0 ${LABEL} ${s.tone}`}>{s.word}</span>}
                                />
                            ))}
                        </DataList>
                    </Fold>
                )}
                </>
            )}
        </Section>
    );
});

/**
 * What one address said, opened under its row: its faults in the one part every screen draws
 * (views/shared/FaultEntries — the six questions under each, the bytes folded at the foot), or why it was
 * not read.
 */
function Opened({ r, profiles, lang }: { r: ScanResult; profiles: ReadonlyMap<string, EcuProfile>; lang: 'ja' | 'en' }) {
    const { t } = useLang();
    const source = faultSourceOfScan(r);
    const profileId = source?.via === 'mss54-decoder' ? 'mss54' : (r.sgbdFaults?.module ?? r.variant?.moduleId ?? r.modules[0]);
    const entries = source ? faultEntries(source, profiles.get(profileId) ?? null) : null;
    // The fault read's bytes, not the common IDENT the module was chosen by.
    const bytes = r.exchanges.filter((x) => !isCommonIdent(telegramBytes(x.request) ?? new Uint8Array(0)));
    const reason = reasonText(r, t, lang);
    const cutShort = readCutShort(r);
    const moduleName = profiles.get(profileId)?.[lang === 'ja' ? 'name' : 'name_en']?.split(/\s*[（(]/)[0] ?? profileId;
    return (
        <div className="space-y-1 pl-[52px]">
            {entries ? (
                <FaultEntries
                    entries={entries}
                    bytes={bytes}
                    where={r.address}
                    columns={false}
                    more
                    module={moduleName}
                    unverified={source?.via === 'fault-layout' ? t.faults_layout_unverified : source?.via === 'kwp-iso14230' ? t.faults_kwp_estimated : undefined}
                />
            ) : (
                bytes.some((x) => x.response !== null) && <FaultEntries entries={[]} bytes={bytes} />
            )}
            {cutShort && <p className="text-[11px] text-amber-400">{t.scan_partial}</p>}
            {/* Where it was read from is the detail's chip; which SGBD the IDENT chose is not a word for the
                screen (canvas M1). Both stay in the record and the assistant's answer. Where the IDENT chose
                none the app carries, the row says that nothing but the IDENT was sent (IJ15). */}
            {r.variant && r.variant.basis !== 'm3-fitment' && r.variant.moduleId === null && (
                <p className="text-[11px] text-slate-400">{t.scan_identOnly(r.variant.sgbd)}</p>
            )}
            {reason && <p className="text-[11px] text-slate-500">{reason}</p>}
            {r.modules.length > 1 && !(r.variant?.moduleId && r.variant.basis !== 'm3-fitment') && <p className="text-[11px] text-slate-500">{t.scan_shared}</p>}
        </div>
    );
}

/**
 * Why a row went as it did, in the reader's language: the gate's own sentence where it held the read
 * back (runBlock), the scan's reasons the catalogue words, and nothing else — the engine's English
 * is not put in front of a Japanese reader (IJ15, U5). The variant line and the shared line above
 * already say what the untranslated reasons would.
 */
function reasonText(r: ScanResult, t: ReturnType<typeof useLang>['t'], lang: 'ja' | 'en'): string | null {
    if (!r.reason || r.outcome === 'silent') return null;
    const key = t.runBlock[r.reason as RunBlockKey];
    if (key) return key;
    const known = t.scan_reason(r.reason);
    if (known !== undefined) return known;
    return lang === 'en' ? r.reason : null;
}

/**
 * MULTI beside ALL MODULES (canvas M1). A fault chosen in an opened row: its six questions
 * (views/shared/FaultDetail). Otherwise, once the scan has read: each module's identity, read from the
 * answer to the common IDENT it was chosen by, by that module's own SGBD's IDENT job (sgbd/results
 * `decodeRead`; not yet confirmed on a car): part number, software, the week and year it was made. A
 * value the job does not give is said as unknown, never filled in. A row opens that module in the list.
 * While a scan runs, how far it has got.
 */
export function ScanViz({ run, progress, index, ownerChose, onSelect }: Pick<ScanShown, 'run' | 'progress' | 'index' | 'ownerChose' | 'onSelect'>) {
    const { lang, t } = useLang();
    const { shown } = useFaultDetail();
    const nameOf = (id: string) => {
        const m = index?.modules.find((x) => x.id === id);
        return m ? (lang === 'ja' ? m.name : m.name_en) || m.name_en : id;
    };
    const ids = useIdentities(run);
    if (shown) return <FaultDetailPanel shown={shown} />;
    if (progress) return <CountReadout value={progress.done} suffix={`/${progress.total}`} tone="text-slate-400" caption={t.scan_title} />;
    if (!run) return <Awaiting icon={ScanLine} label={t.awaiting_scan} />;
    const answered = run.results.filter((r) => r.outcome === 'answered' || r.outcome === 'identified');
    // Those whose identity was read first, six of them; the rest are said in one line (canvas M1).
    const read = (r: ScanResult) => { const id = ids.get(r.address); return !!id && (!!id.part || !!id.sw || !!id.made); };
    const rows = [...answered.filter(read), ...answered.filter((r) => !read(r))].slice(0, IDENT_ROWS);
    const rest = answered.length - rows.length;
    const unknown = <span className="text-slate-600">{t.fault_unknown}</span>;
    const cell = 'px-1 py-1 font-mono text-[11px] tabular-nums text-slate-300';
    return (
        <div className="space-y-2 p-4" data-ident-table>
            <MultiTitle>{t.ident_title}</MultiTitle>
            <Section title={t.ident_count(answered.length)}>
                <table className="w-full table-fixed border-collapse text-left">
                    <thead>
                        <tr className={`${LABEL} text-slate-500`}>
                            <th className="w-12 px-1 py-1 font-normal" />
                            <th className="px-1 py-1 font-normal">{t.col_module}</th>
                            <th className="w-24 px-1 py-1 font-normal">{t.col_part}</th>
                            <th className="w-20 px-1 py-1 font-normal">{t.col_sw}</th>
                            <th className="w-20 px-1 py-1 font-normal">{t.col_made}</th>
                        </tr>
                    </thead>
                    <tbody>
                        {rows.map((r) => {
                            const id = ids.get(r.address);
                            return (
                                <tr key={r.address} className="cursor-pointer border-b border-slate-800/60 hover:bg-slate-800/40" onClick={() => onSelect(r.address)}>
                                    <td className="px-1 py-1 font-mono text-[11px] text-slate-500">{r.address}</td>
                                    <td className="truncate px-1 py-1 text-xs text-slate-200">{rowName(r, nameOf, t, ownerChose).split(/[（(]/)[0].trim()}</td>
                                    <td className={cell}>{id?.part ?? unknown}</td>
                                    <td className={cell}>{id?.sw ?? unknown}</td>
                                    <td className={cell}>{id?.made ?? unknown}</td>
                                </tr>
                            );
                        })}
                    </tbody>
                </table>
                {rest > 0 && <p className="mt-2 text-[11px] text-slate-500" data-ident-more>{t.ident_more(rest)}</p>}
            </Section>
        </div>
    );
}

/** How many modules MULTI's identity table lists before 「… ほか n」 (canvas M1). */
const IDENT_ROWS = 6;

interface Identity {
    part: string | null;
    sw: string | null;
    made: string | null;
}

/** Each answered address's identity, read by its module's own IDENT job from the bytes the scan kept. */
function useIdentities(run: ScanRun | null): ReadonlyMap<string, Identity> {
    const [ids, setIds] = useState<ReadonlyMap<string, Identity>>(new Map());
    useEffect(() => {
        if (!run) return;
        let live = true;
        void Promise.all(
            run.results.map(async (r) => {
                const id = r.variant?.moduleId ?? (r.modules.length === 1 ? r.modules[0] : null);
                const x = r.exchanges.find((e) => e.response && isCommonIdent(telegramBytes(e.request) ?? new Uint8Array(0)));
                const answer = x?.response ? telegramBytes(x.response) : null;
                if (!id || !x || !answer) return null;
                const table = await loadSgbdResults(id).catch(() => null);
                const read = table ? decodeRead(table, 'IDENT', x.request, answer) : null;
                if (!read || read.stopped || (read.status !== null && read.status !== 'OKAY')) return null;
                const v = (name: string) => {
                    const hit = read.values.find((y) => y.name === name);
                    // A value that is not printable text is not a reading a person can use: said as unknown.
                    const text = hit ? String(hit.value).trim() : '';
                    // Question marks are the module saying it does not know: unknown too.
                    return text !== '' && /^[\x20-\x7e]+$/.test(text) && !/^[?/\s]+$/.test(text) ? text : null;
                };
                const week = v('ID_DATUM_KW');
                const year = v('ID_DATUM_JAHR');
                // A date of nothing but question marks is unknown, not 「??/??」.
                return [r.address, { part: v('ID_BMW_NR'), sw: v('ID_SW_NR'), made: week && year ? `${week}/${year}` : (year ?? v('ID_DATUM')) }] as const;
            }),
        ).then((xs) => {
            if (live) setIds(new Map(xs.filter((x): x is readonly [string, Identity] => x !== null)));
        });
        return () => {
            live = false;
        };
    }, [run]);
    return ids;
}
