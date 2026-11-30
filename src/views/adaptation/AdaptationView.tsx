'use client';

import { memo, useRef, useState } from 'react';
import { ListChecks } from 'lucide-react';
import { DataList, DataRow, Pane, Section, humanName } from '../../components/ui';
import type { AdaptationRead, JobRunResult, ReadValue } from '@tsunagi/monitoring-engine';
import { jobIndex, label, type EcuProfile } from '@tsunagi/monitoring-engine';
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
    const { t } = useLang();

    const definition = catalog?.id === ecuId ? catalog.learnedValues : undefined;

    return (
        <Pane>
            <Section
                title={t.adaptations}
                note={hasDecoder(ecuId) && !definition?.read.length && blocks ? t.adapt_source(clock(adaptationTable(blocks, catalog)?.at ?? null)) : undefined}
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

            {/* The resets, the adjustments and the zero points, and the reads of what was learnt: one row a
                job, run from the row (lib/surface, PR 4). Before the rows existed this tab listed the
                resets and the adjustments with a pointer to SERVICE, where they were run. */}
            {jobRows && <JobRows tab="adaptation" {...jobRows} />}
        </Pane>
    );
});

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
    return (
        <div className="space-y-1.5">
            {table.entries.length > 0 && (
                <div className="border-l-2 border-indigo-400/70 pl-1">
                    <DataList>
                        {table.entries.map((e) => (
                            <DataRow
                                key={`${e.block}:${e.symbol}`}
                                data={e.value === null ? { 'data-adapt': e.symbol } : { 'data-adapt': e.symbol, 'data-adapt-value': e.symbol }}
                                name={humanName(lang === 'en' ? e.name.en : e.name.ja)}
                                ident={e.symbol}
                                trailing={
                                    <span className="flex shrink-0 items-baseline gap-2 font-mono text-xs tabular-nums">
                                        <span className="text-slate-200">{adaptationValue(e.value)}</span>
                                        <span className="w-12 text-slate-500">{e.unit}</span>
                                    </span>
                                }
                            />
                        ))}
                    </DataList>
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
    return (
        <Section title={t.adapt_title}>
            <div className="flex flex-col items-center gap-2 py-5">
                <CountReadout value={values} tone={ok === blocks.length ? 'text-slate-200' : 'text-amber-400'} caption={t.adapt_valuesRead} />
                {/* A block that failed or came back short is never rounded up into 「全部読めた」. */}
                <p className={`font-mono text-[11px] tabular-nums ${ok === blocks.length ? 'text-slate-500' : 'text-amber-400'}`}>
                    {ok}/{blocks.length} {t.viz_adaptationBlocks}
                </p>
            </div>
        </Section>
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
