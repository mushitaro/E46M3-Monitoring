'use client';

import { memo, useRef, useState } from 'react';
import { Fold, MultiTitle } from '../../components/ui';
import { ListChecks } from 'lucide-react';
import { DataList, DataRow, Pane, Section, humanName } from '../../components/ui';
import type { AdaptationRead, JobRunResult, ReadValue } from '@tsunagi/monitoring-engine';
import { jobIndex, label, natureOf, otherAddressFor, type EcuProfile } from '@tsunagi/monitoring-engine';
import type { JobRow } from '../../lib/rows';
import { useLang } from '../../lib/i18n';
import { Awaiting } from '../shared/Awaiting';
import { CountReadout } from '../shared/CountReadout';
import { JobRows, type JobRowsProps } from '../../components/JobRows';
import { adaptationTable, adaptationValue } from '../../lib/adaptationTable';

/**
 * The ECU's learned values, and the ECU's own way of throwing them away.
 *
 * Two halves that have to be on one screen. The read is what an owner wants
 * after a repair — lambda adaptation, knock adaptation, throttle adaptation,
 * lifetime misfire counters. The reset is the thing they will reach for next,
 * and it is a WRITE this app does not send. Putting the read behind a
 * sub-action button and leaving the reset to be found among 223 rows in SERVICE
 * meant the refusal was never stated where the question gets asked.
 *
 * Both reset jobs go through `mayRun` — the same gate the SERVICE tab uses, with
 * the same telegram table and the same ledger. Not a second opinion rendered
 * next to the first: a second derivation is a second chance to disagree, and
 * this one would be disagreeing about whether to write to an engine controller.
 */
interface NativeLearnedReader {
    ready: boolean;
    read(job: string): Promise<JobRunResult | null>;
    retained?: Record<string, readonly ReadValue[]>;
    retainedRaw?: Record<string, readonly { name: string; hex: string }[]>;
}

export const AdaptationView = memo(function AdaptationView({
    blocks,
    catalog,
    ecuId,
    native,
    jobRows,
}: {
    /** The module's adjustments, zero points, learnt-value reads and their clears as rows (lib/rows). */
    jobRows?: JobRowsProps | null;
    /** What the ECU answered, or null before anyone asked. */
    blocks: AdaptationRead[] | null;
    native?: NativeLearnedReader & { scope: string };
    catalog: EcuProfile | null;
    ecuId: string;
}) {
    const { lang, t } = useLang();

    const definition = catalog?.id === ecuId ? catalog.learnedValues : undefined;
    // A module whose learnt values this app does not read: the tab is its adjustments only, under its name
    // (canvas G: 「DSC MK60 · 合わせる・学習 5」), not a section that says it cannot read.
    const readsLearnt = !!definition?.read.length || hasDecoder(ecuId);
    const name = catalog ? (lang === 'ja' ? catalog.name || catalog.name_en : catalog.name_en || catalog.name).split(/\s*[（(]/)[0] : '';

    return (
        <Pane>
            {/* 「適応値（学習値） · 出所 MSS54 の SGBD · 読取 03:10」 on one line (canvas M5). */}
            {readsLearnt && (
            <Section
                title={t.adaptations}
                actions={
                    hasDecoder(ecuId) && !definition?.read.length && blocks ? (
                        <span className="text-[11px] normal-case text-slate-500" data-adapt-head>
                            {t.adapt_source(clock(adaptationTable(blocks, catalog)?.at ?? null))}
                        </span>
                    ) : undefined
                }
                info={definition?.read.length ? undefined : hasDecoder(ecuId) ? t.adaptations_info : t.adaptations_noDecoderInfo}
            >
                {definition?.read.length && catalog && native ? (
                    <NativeReadings key={ecuId + '/' + native.scope} profile={catalog} native={native} />
                ) : !hasDecoder(ecuId) ? (
                    <p className="py-2 text-xs text-slate-500">{t.adaptations_noDecoder}</p>
                ) : blocks === null ? (
                    <p className="py-2 font-mono text-xs uppercase text-slate-600">{t.awaiting_read}</p>
                ) : (
                    <LearntTable blocks={blocks} profile={catalog} />
                )}
            </Section>
            )}

            {/* The resets, the adjustments and the zero points, and the reads of what was learnt: one row a
                job, run from the row (lib/surface, PR 4). Before the rows existed this tab listed the
                resets and the adjustments with a pointer to SERVICE, where they were run. */}
            {jobRows && catalog && <AdaptationRows jobRows={jobRows} profile={catalog} title={readsLearnt ? undefined : `${name} · ${t.rows_title.adaptation}`} />}
        </Pane>
    );
});

/**
 * The tab's job rows (canvas M5, G): the resets first, under 「学習値のリセット」 with how they go, then the
 * adjustments, zero points and reads of what was learnt, in the board's order.
 */
function AdaptationRows({ jobRows, profile, title }: { jobRows: JobRowsProps; profile: EcuProfile; title?: string }) {
    const { lang, t } = useLang();
    const byId = new Map(profile.jobs.map((j) => [j.id, j]));
    const isReset = (job: string) => {
        const j = byId.get(job);
        // A clear of what was learnt: by its nature, or by its name (「…_LOESCHEN」, ADAPT_LOESCHEN).
        return !!j && (natureOf(profile.id, j) === 'c_clear' || /LOESCHEN/.test(j.id));
    };
    const resets = jobRows.rows.filter((r) => isReset(r.job));
    // The board's order (canvas G): a job that also goes to another module first, the rest as they come.
    const first = FIRST[profile.id] ?? {};
    const others = jobRows.rows
        .filter((r) => !isReset(r.job))
        .map((r, i) => ({ r, i, k: r.job in first ? 0 : 1 }))
        .sort((a, b) => a.k - b.k || a.i - b.i)
        .map((x) => x.r);
    // Where a chosen row's job sends to another module too, it says so (canvas G; the frames' rule is
    // engine otherAddress, and the read-back says it again).
    const below = (r: JobRow) => {
        const to = first[r.job];
        const o = to === undefined ? null : otherAddressFor(profile.id, to);
        return o ? <span className="block text-[11px] text-slate-500" data-other-address>{t.adapt_alsoTo(lang === 'ja' ? o.part.ja : o.part.en, o.address)}</span> : null;
    };
    return (
        <>
            {resets.length > 0 && (
                <div data-adapt-resets>
                    <JobRows tab="adaptation" {...jobRows} rows={resets} total={resets.length} title={t.adapt_resets} />
                    <p className="px-2 pt-1 text-[11px] text-slate-500">{t.adapt_resetNote}</p>
                </div>
            )}
            {others.length > 0 && <JobRows tab="adaptation" {...jobRows} rows={others} total={others.length} title={title} below={below} />}
        </>
    );
}

/**
 * The adjustments that also send to another module, by the address they send to: drawn first, and said under
 * the chosen row (canvas G). The DSC's steering-angle calibration goes to the steering angle sensor (0x57).
 */
const FIRST: Readonly<Record<string, Readonly<Record<string, number>>>> = {
    dsc_mk60: { LENKWINKEL_DSC_ABGLEICHEN: 0x57 },
};

/** How many learnt values the table shows before the rest are folded (canvas M5: 8 rows, 「▸ ほか 94」). */
const LEARNT_ROWS = 8;

/** A name's unit in parentheses at its end, said once in the unit column instead (canvas M5). */
const withoutUnit = (name: string, unit: string | null | undefined) =>
    unit ? name.replace(/\s*[(（][^()（）]*[)）]\s*$/, '') : name;

/** A name with no Japanese in it has no Japanese name yet: 未訳, and the SGBD's own name (J4). */
const hasJapanese = (s: string) => /[\u3040-\u30ff\u3400-\u9fff]/.test(s);

/** HH:MM, as the table's head says when it was read. */
const clock = (at: number | null) => (at === null ? null : new Date(at).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }));

/**
 * The learnt values as one table (canvas M5): each by its name in the reader's language, its symbol, its
 * value and unit. A block the module refused, or answered short, is said under it; its values are not
 * guessed.
 */
function LearntTable({ blocks, profile }: { blocks: AdaptationRead[]; profile: EcuProfile | null }) {
    const { lang, t } = useLang();
    const table = adaptationTable(blocks, profile);
    if (!table) return null;
    const row = (e: (typeof table.entries)[number]) => {
        const named = lang === 'en' ? e.name.en : e.name.ja;
        const translated = lang === 'en' || hasJapanese(named);
        return (
            <DataRow
                key={`${e.block}:${e.symbol}`}
                data={e.value === null ? { 'data-adapt': e.symbol } : { 'data-adapt': e.symbol, 'data-adapt-value': e.symbol }}
                name={humanName(translated ? withoutUnit(named, e.unit) : t.name_tag.none)}
                ident={e.symbol}
                trailing={
                    <span className="flex shrink-0 items-baseline gap-2 font-mono text-xs tabular-nums">
                        <span className="text-slate-200">{adaptationValue(e.value)}</span>
                        <span className="w-12 text-slate-500">{e.unit}</span>
                    </span>
                }
            />
        );
    };
    return (
        <div className="space-y-1.5">
            {table.entries.length > 0 && (
                <div className="border-l-2 border-indigo-400/70 pl-1">
                    <DataList>{table.entries.slice(0, LEARNT_ROWS).map(row)}</DataList>
                    {table.entries.length > LEARNT_ROWS && (
                        <Fold label={t.adapt_more(table.entries.length - LEARNT_ROWS)}>
                            <DataList>{table.entries.slice(LEARNT_ROWS).map(row)}</DataList>
                        </Fold>
                    )}
                </div>
            )}
            {table.failed.map((f) => (
                <p key={f.block} className="text-[11px] text-red-400">
                    {t.adapt_blockFailed(f.block, f.error)}
                </p>
            ))}
            {table.short.length > 0 && <p className="text-[11px] text-amber-400">{t.adapt_blocksShort(table.short.join('・'))}</p>}
        </div>
    );
}

function NativeReadings({ profile, native }: {
    profile: EcuProfile;
    native: NativeLearnedReader;
}) {
    const { lang, t } = useLang();
    const waiting = useRef(false);
    const [pending, setPending] = useState<string | null>(null);
    const [answers, setAnswers] = useState<Record<string, JobRunResult | null>>({});
    const index = jobIndex(profile);
    async function read(id: string) {
        if (!native.ready || waiting.current) return;
        waiting.current = true;
        setPending(id);
        const answer = await native.read(id).catch(() => null);
        setAnswers(prev => ({ ...prev, [id]: answer }));
        waiting.current = false;
        setPending(null);
    }
    return <DataList>{profile.learnedValues!.read.map(id => {
        const job = index.get(id);
        if (!job || job.catalogOnly || job.class !== 'read' || job.args.length) return null;
        const answer = answers[id];
        const decoded = answer?.decoded;
        const complete = decoded && !decoded.stopped && decoded.status === 'OKAY';
        const values = answer === undefined ? native.retained?.[id] : complete ? decoded.values : undefined;
        const raw = answer === undefined ? native.retainedRaw?.[id] : complete ? decoded.rawValues : undefined;
        return <DataRow key={id} ident={id} name={label(job, lang)}
            onSelect={native.ready && !pending ? () => void read(id) : undefined}
            detail={pending === id ? <p role="status">{t.awaiting_read}</p> : answer === undefined && !values?.length && !raw?.length ? undefined :
                <div role="status" className="text-xs text-slate-300">
                    {values?.length ? values.map(v => <p key={v.name} className="font-mono">{v.name} · {v.value} {v.unit}</p>)
                        : raw?.length ? raw.map(r => <p key={r.name} className="font-mono">{r.name} ({t.adapt_rawBytes}) · {r.hex}</p>)
                        : <p>{t.adapt_noReading}</p>}
                    {answer && <p className="font-mono text-slate-500">{answer.response}</p>}
                </div>} />;
    })}</DataList>;
}

/**
 * How many of the ECU's answers actually decoded.
 *
 * A block that came back SHORT counts as read and NOT as a value. The pane says
 * which block and by how many bytes; this number must not quietly round that up
 * into "everything is fine", so the denominator stays visible and the colour
 * changes the moment the two disagree.
 */
export function AdaptationViz({ blocks }: { blocks: AdaptationRead[] | null }) {
    const { t } = useLang();
    if (blocks === null) return <Awaiting icon={ListChecks} label={t.awaiting_read} />;
    const ok = blocks.filter((b) => !b.error && !b.short).length;
    const values = blocks.flatMap((b) => (b.error ? [] : b.values)).filter((v) => v.value !== null).length;
    // The count only (canvas M5: 学習値 · 「8」「項目を読取」). A block that failed or came back short is
    // never rounded up: the count turns amber, and MAIN says which block.
    return (
        <div className="p-4">
            <MultiTitle>{t.adapt_title}</MultiTitle>
            <div className="flex flex-col items-center gap-2 py-5">
                <CountReadout value={values} tone={ok === blocks.length ? 'text-slate-200' : 'text-amber-400'} caption={t.adapt_valuesRead} />
            </div>
        </div>
    );
}

/**
 * Whether a ported decoder exists for this module's adaptation blocks.
 *
 * The block table is MSS54's. The other 50 modules have adaptation data in the
 * ECU and no ported decoder for it here, which is a DIFFERENT statement from
 * "this module has none" — so the app says that, rather than showing an empty
 * list that reads as a car with nothing learned.
 *
 * Exported because the hub asks the same question (`lib/viewHub`) and two copies
 * of it would be two answers.
 */
export function hasDecoder(ecuId: string): boolean {
    return ecuId === 'mss54';
}
