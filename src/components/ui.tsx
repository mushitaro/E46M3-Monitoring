'use client';

import { useId, useState } from 'react';
import { Info, type LucideIcon } from 'lucide-react';
import { useLang } from '../lib/i18n';
import { humanName, type HumanName } from '@tsunagi/monitoring-engine';

/**
 * The primitives that carry the ///M border rule.
 *
 * ## The rule
 *
 * A border is a RULE BETWEEN REGIONS, never an OUTLINE AROUND A THING.
 *
 * Allowed, and nothing else:
 *   - one-sided hairlines that separate — `border-b` under a bar, `border-r`
 *     between the two columns, `divide-y` between list rows
 *   - exactly one outline per FLOATING surface (modal, popover), because it is
 *     detached from the page and needs an edge
 *   - the tab underline (`border-b-2`), which is a position indicator
 *   - the hub ring, which is a state indicator
 *   - a dashed drop zone, because a drop target genuinely is an area
 *
 * Everything else — panels, list rows, inputs, pills, buttons — is separated by
 * SURFACE (`bg-slate-800`, `bg-<role>/15`) or by SPACE. The reference app has
 * not a single outlined button anywhere, and it reads as an instrument for
 * exactly that reason: outlines stack, and three levels of them turn a dense
 * data view into a stack of cards.
 *
 * These components exist so the rule lives in one file instead of in the
 * discipline of whoever writes the next call site. Reach for them first.
 */

/**
 * ## The type ramp, and why there are only two steps
 *
 * Micro-labels shipped at 8, 9, 10 and 11px, bold and not, in slate-400/500/600,
 * as `div`, `span`, `summary` and `p`. Four sizes cannot encode three levels of
 * importance; they encode "four people wrote this". So:
 *
 *   LABEL — 10px, bold, uppercase, tracked. Chrome: headings, buttons, pills,
 *           tabs, facet chips. Everything that names a thing.
 *   DATA  — 11px / 12px, mono where it came from a machine. The thing itself.
 *
 * There is no third size. If something needs to recede, it changes COLOUR
 * (slate-500 → slate-600), because a size step and a colour step doing the same
 * job is how you get eight of them.
 */
export const LABEL = 'text-[10px] font-bold uppercase tracking-widest';
/**
 * A label's size and weight in the words' own case (canvas v20: 「Code · Name · Now or past」, 「Jobs · 12」,
 * 「チャンネルを選ぶ」). Not `LABEL normal-case`: the two set the same properties and the later rule in the
 * sheet wins, which is `uppercase` — the column heads read CODE in English.
 */
export const PLAIN_LABEL = 'text-[10px] font-bold';

/**
 * The wordmark. **One element in the whole app** — the `<h1>` in the header.
 *
 * This is NOT a third micro-label size, and nothing else may take it. The ///M
 * type scale has always had two chrome steps — `text-sm` for the app / section
 * title and `text-[10px]` for tab and control labels — and only the second was
 * written down here. So the header title, which had no token to reach for,
 * reached for `LABEL` and shipped at 10px: the app's own name rendered at the
 * size of a facet chip, four points under the reference app's.
 *
 * Encoded rather than remembered, for the same reason as everything else in this
 * file. `tracking-widest` at 14px is 1.4px, which is what makes the mark read as
 * a title without being large — the weight and the tracking carry the hierarchy,
 * not the point size.
 *
 * The one type size here that follows the width, as the reference app's does:
 * 11px on 0.05em below 900px, 14px on 0.1em from there up. A 360px phone gives
 * the header a 312px content box, and at 14px the name alone took 189.9 of it;
 * at 11px it is 143.5, which is what leaves room for the build badge and the
 * links beside it. The desk keeps 14px — it has the width, and the wordmark is
 * the largest thing in that header on purpose.
 */
export const WORDMARK =
    'text-[11px] font-bold uppercase tracking-wider min-[900px]:text-sm min-[900px]:tracking-widest';

/**
 * The verb inside the hub ring. **One element**, like WORDMARK — the other end
 * of the same scale.
 *
 * 8px is the ///M "tiny tag" step and it is what the reference tool sets on this
 * exact control. At LABEL's 10px the verb crowded an 80px circle that also
 * carries a 20px icon; the ring is read by its shape and its colour from across
 * a garage, and the word is confirmation once you are already looking at it.
 *
 * Only legible because these verbs are short and English — CONNECT, READ, RUN,
 * RECORD. Do not put a sentence here.
 */
export const HUB_LABEL = 'text-[8px] font-bold uppercase tracking-widest';

/**
 * Text a person can read, resolved for the current language — the brand `DataRow`'s primary slot
 * takes. Defined in the engine (`@tsunagi/monitoring-engine`, `humanName.ts`), whose catalogue
 * resolvers mint it; the screen re-exports it so every row keeps taking it from here.
 */
export { humanName };
export type { HumanName };

type Tone = 'neutral' | 'primary' | 'danger' | 'destructive' | 'caution' | 'secondary' | 'ok';

const TEXT: Record<Tone, string> = {
    neutral: 'text-slate-500 hover:text-slate-300',
    primary: 'text-blue-400 hover:text-blue-300',
    // Muted until you reach for it. For incidental destructive controls
    // (disconnect, discard) that sit among ordinary ones.
    danger: 'text-slate-500 hover:text-red-400',
    // Steady red. Only for the confirm inside a gate, where being destructive is
    // the entire point of the control and hiding it would be dishonest.
    destructive: 'text-red-400 hover:text-red-300',
    caution: 'text-slate-500 hover:text-amber-400',
    secondary: 'text-indigo-400 hover:text-indigo-300',
    ok: 'text-emerald-400 hover:text-emerald-300',
};

/**
 * The default button: text, uppercase, tracked, semantic-coloured, no box.
 *
 * Destructive ones sit muted and only turn red on hover — danger should not
 * shout until you reach for it.
 */
export function TextButton({
    children,
    onClick,
    // Primary by default: a text button is a CONTROL and has to look pressable
    // at rest. At the previous slate-500 default, EXPORT CSV — the only thing
    // you can do with a finished run — was the exact colour of the inactive tab
    // labels beside it and read as a status word. `neutral` stays available for
    // genuinely secondary actions like CANCEL.
    tone = 'primary',
    Icon,
    disabled,
    title,
    className = '',
    ...rest
}: {
    children: React.ReactNode;
    onClick?: () => void;
    tone?: Tone;
    Icon?: LucideIcon;
    disabled?: boolean;
    title?: string;
    className?: string;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'title' | 'className'>) {
    return (
        <button
            type="button"
            onClick={disabled ? undefined : onClick}
            disabled={disabled}
            title={title}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap ${LABEL} transition-colors disabled:cursor-not-allowed disabled:text-slate-600 disabled:hover:text-slate-600 ${TEXT[tone]} ${className}`}
            {...rest}
        >
            {Icon && <Icon className="size-3 shrink-0" />}
            {children}
        </button>
    );
}

const FILL: Record<Tone, string> = {
    neutral: 'bg-slate-800 text-slate-400',
    primary: 'bg-blue-500/15 text-blue-400',
    danger: 'bg-red-500/15 text-red-400',
    destructive: 'bg-red-500/15 text-red-400',
    caution: 'bg-amber-500/15 text-amber-400',
    secondary: 'bg-indigo-500/15 text-indigo-400',
    ok: 'bg-emerald-500/15 text-emerald-400',
};

/** A tag. Tint fill, never an outline — outlined pills are what turn a row of
 *  metadata into a row of tiny boxes. */
export function Pill({ children, tone = 'neutral', title, plain = false }: { children: React.ReactNode; tone?: Tone; title?: string; /** In the words' own case (canvas J2: 「Stored」「No lamp」). */ plain?: boolean }) {
    return (
        <span
            title={title}
            className={`inline-block shrink-0 rounded px-1.5 py-0.5 ${plain ? PLAIN_LABEL : LABEL} ${FILL[tone]}`}
        >
            {children}
        </span>
    );
}

/**
 * A filter chip: same tint language as Pill, but pressable.
 *
 * `count` is not decoration. With 323 jobs behind a default filter, the number
 * beside a facet is the only thing that tells a reader there is more here than
 * they are being shown — and it counts the WHOLE catalogue, not the filtered
 * view, or hidden things would be hidden twice.
 */
export function Chip({
    children,
    active,
    count,
    onClick,
    title,
}: {
    children: React.ReactNode;
    active: boolean;
    count?: number;
    onClick: () => void;
    title?: string;
}) {
    return (
        <button
            type="button"
            onClick={onClick}
            aria-pressed={active}
            title={title}
            className={`shrink-0 rounded px-2 py-0.5 ${LABEL} transition-colors ${
                active ? 'bg-blue-500/15 text-blue-400' : 'text-slate-500 hover:bg-slate-800 hover:text-slate-300'
            }`}
        >
            {children}
            {count !== undefined && (
                <span className={`ml-1.5 font-mono tabular-nums ${active ? 'text-blue-400/60' : 'text-slate-600'}`}>
                    {count}
                </span>
            )}
        </button>
    );
}

/** Raised surface, focus ring instead of a border colour change — a border that
 *  only appears on focus is a 1px layout shift on every click. */
export function SearchInput({
    value,
    onChange,
    placeholder,
    className = '',
}: {
    value: string;
    onChange: (v: string) => void;
    placeholder: string;
    className?: string;
}) {
    return (
        <input
            type="search"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            className={`rounded bg-slate-800 px-2 py-1 font-mono text-xs text-slate-200 outline-none placeholder:text-slate-600 focus:ring-1 focus:ring-blue-500/60 ${className}`}
        />
    );
}

/**
 * A one-line text field: SearchInput's look, for a value the owner types and keeps (a device's
 * name). Saved as typed by the caller; `maxLength` is the field's limit, stated where it is typed.
 */
export function TextInput({
    value,
    onChange,
    placeholder,
    maxLength,
    label,
    className = '',
}: {
    value: string;
    onChange: (v: string) => void;
    placeholder: string;
    maxLength: number;
    /** The field's accessible name, when no visible label names it. */
    label: string;
    className?: string;
}) {
    return (
        <input
            type="text"
            value={value}
            onChange={(e) => onChange(e.target.value)}
            placeholder={placeholder}
            maxLength={maxLength}
            aria-label={label}
            className={`rounded bg-slate-800 px-2 py-1 font-mono text-xs text-slate-200 outline-none placeholder:text-slate-600 focus:ring-1 focus:ring-blue-500/60 ${className}`}
        />
    );
}

/** The micro-label above a block. Sits on its own line; no rule under it — the
 *  size and colour step is already the separation. */
export function MicroLabel({ children, className = '' }: { children: React.ReactNode; className?: string }) {
    return <div className={`${LABEL} text-slate-500 ${className}`}>{children}</div>;
}

/**
 * The first line of every window on the right (MULTI): the name of what it shows now, and MULTI at its right
 * (canvas v20: 「右上の窓の見出しは、いま出しているものの名前」). `count` sits beside the name when the window
 * counts something. The design checks find it by `data-multi-title`.
 */
export function MultiTitle({ children, count }: { children: React.ReactNode; count?: React.ReactNode }) {
    return (
        <div data-multi-title className="mb-3 flex items-baseline justify-between gap-3">
            <span className="flex min-w-0 items-baseline gap-2 truncate font-mono text-[11px] font-bold tracking-wider text-slate-300">
                {children}
                {count !== undefined && <span className="font-normal tabular-nums text-slate-500">{count}</span>}
            </span>
            <span className="shrink-0 font-mono text-[10px] tracking-widest text-slate-500">MULTI</span>
        </div>
    );
}

/**
 * Render `**bold**` in authored safety copy.
 *
 * One marker, one meaning, and deliberately not a markdown parser: a stray
 * asterisk turning into an italic run inside a caution is not a class of bug
 * worth accepting for the convenience.
 *
 * It lives here because three different places render authored text now — the
 * caution callout, a step's absence sentence, and the DSC stop's provenance
 * note — and a second copy would drift.
 *
 * `plain` is the disclaimer's: there the bold marks what a sentence turns on,
 * and colouring it caution would make five ordinary statements read as five
 * warnings (TUNER's disclaimer does the same, in near-white).
 */
export function emphasise(text: string, tone: 'caution' | 'plain' = 'caution'): React.ReactNode {
    const cls = tone === 'plain' ? 'font-bold text-slate-100' : 'font-bold text-amber-300';
    return text.split(/\*\*(.+?)\*\*/g).map((part, i) =>
        i % 2 === 1 ? (
            <strong key={i} className={cls}>
                {part}
            </strong>
        ) : (
            part
        ),
    );
}

/** A recessed block for machine output (raw idents, planned telegrams). Surface,
 *  not outline. */
export function Well({ children, className = '' }: { children: React.ReactNode; className?: string }) {
    return <div className={`rounded bg-slate-800/40 p-2 ${className}`}>{children}</div>;
}

/**
 * A titled block, with its count and its own actions.
 *
 * There were eight hand-built versions of this shape across two files, spaced
 * mb-3 / mb-4 / mb-6 / mt-6+pt-4 and titled four different ways. The spacing
 * belongs to the CONTAINER — a `flex flex-col gap-6` column — so this component
 * deliberately carries no outer margin: a block that spaces itself cannot be
 * rearranged without re-tuning every neighbour.
 *
 * ## Where its words go (tsunagi-m-ux §17)
 *
 * A main screen carries names, values and states — not paragraphs. Two slots,
 * and they are not the same kind of text:
 *
 *   - `note` is ONE line, always on, for a fact about the block that changes
 *     with it (`85 件中 0 件が実行可能`, `2 項目 = 1 往復`). It truncates rather
 *     than wraps; the whole of it is in `title` for a mouse.
 *   - `info` is the explanation — what this block is, why it behaves as it does.
 *     It is drawn on request, behind the ⓘ beside the title, and only then. The
 *     owner who already knows does not read it every time they open the tab; the
 *     one who does not is one tap from it, on a phone as on a desk (a `title`
 *     would not reach a phone at all — tsunagi-m-mobile §10).
 *
 * Opening the explanation moves what is below it. That is the one move this
 * system allows: the reader asked for it, and nothing moves on its own.
 */
export function Section({
    title,
    count,
    actions,
    note,
    info,
    children,
}: {
    title: React.ReactNode;
    count?: number;
    actions?: React.ReactNode;
    /** One line under the title: a fact about the whole block. Never a paragraph. */
    note?: React.ReactNode;
    /** The explanation, behind the ⓘ beside the title. */
    info?: React.ReactNode;
    children: React.ReactNode;
}) {
    const [open, setOpen] = useState(false);
    const id = useId();
    return (
        <section>
            <div className="flex min-h-[20px] items-baseline justify-between gap-3">
                <div className="flex min-w-0 items-baseline gap-1.5">
                    <MicroLabel>{title}</MicroLabel>
                    {info && <InfoToggle open={open} controls={id} onToggle={() => setOpen((v) => !v)} />}
                </div>
                <div className="flex shrink-0 items-baseline gap-3">
                    {actions}
                    {count !== undefined && (
                        <span className="font-mono text-[11px] tabular-nums text-slate-600">{count}</span>
                    )}
                </div>
            </div>
            {info && open && <Explain id={id}>{info}</Explain>}
            {note && (
                <p className="mt-1 truncate text-[11px] text-slate-500" title={typeof note === 'string' ? note : undefined}>
                    {note}
                </p>
            )}
            <div className="mt-1.5">{children}</div>
        </section>
    );
}

/**
 * The ⓘ that opens an explanation. One glyph for it everywhere, so the reader learns once where the
 * long form lives. Sunk until reached for, blue while what it opened is showing. The hit box is
 * widened by padding cancelled with margin, so the row lays out as if it were the 12px glyph alone
 * (tsunagi-m-mobile §9).
 */
export function InfoToggle({ open, controls, onToggle }: { open: boolean; controls: string; onToggle: () => void }) {
    const { t } = useLang();
    return (
        <button
            type="button"
            onClick={onToggle}
            aria-expanded={open}
            aria-controls={controls}
            aria-label={open ? t.info_hide : t.info_show}
            title={open ? t.info_hide : t.info_show}
            className={`-mx-1.5 -my-3 self-center px-1.5 py-3 transition-colors ${
                open ? 'text-blue-400' : 'text-slate-600 hover:text-slate-300'
            }`}
        >
            <Info className="size-3" />
        </button>
    );
}

/** An explanation, once asked for: under the heading it explains, set off by a rule on its left. */
export function Explain({ id, children }: { id?: string; children: React.ReactNode }) {
    return (
        <div id={id} className="mt-1.5 max-w-[70ch] border-l border-slate-700 pl-3 text-[11px] leading-relaxed text-slate-400">
            {children}
        </div>
    );
}

const DIALOG_TONE = {
    neutral: 'text-slate-400 hover:text-slate-200',
    primary: 'bg-blue-500/15 text-blue-300 hover:bg-blue-500/25',
    danger: 'bg-red-500/15 text-red-300 hover:bg-red-500/25',
    // The disclaimer's AGREE alone: the one press that lets the app open.
    solid: 'bg-blue-600 text-white hover:bg-blue-500',
} as const;

/**
 * A dialog's answer — TUNER's (MessageDialog): the way out plain, the way forward tinted.
 *
 * A fill here and nowhere else on a dialog: the footer holds at most two answers, and the one that
 * acts has to be told from the one that does not at a glance, at arm's length. `py-3` is the touch
 * height. Disabled loses the fill, so an answer that cannot be given does not look given.
 */
export function DialogButton({
    children,
    onClick,
    tone = 'primary',
    Icon,
    disabled,
    ...rest
}: {
    children: React.ReactNode;
    onClick?: () => void;
    tone?: keyof typeof DIALOG_TONE;
    Icon?: LucideIcon;
    disabled?: boolean;
} & Omit<React.ButtonHTMLAttributes<HTMLButtonElement>, 'onClick' | 'className'>) {
    return (
        <button
            type="button"
            onClick={disabled ? undefined : onClick}
            disabled={disabled}
            className={`inline-flex items-center gap-1.5 whitespace-nowrap rounded px-4 py-3 ${LABEL} transition-colors disabled:cursor-not-allowed disabled:bg-transparent disabled:text-slate-600 ${DIALOG_TONE[tone]}`}
            {...rest}
        >
            {Icon && <Icon className="size-3 shrink-0" />}
            {children}
        </button>
    );
}

/**
 * A pane: a column of Sections, one gap.
 *
 * Every left-hand pane is this. The gap lives HERE and not on the Sections, so
 * blocks can be reordered without re-tuning their neighbours — which is how the
 * app ended up with mb-3, mb-4, mb-6 and mt-6+pt-4 all meaning "next block".
 */
export function Pane({ children }: { children: React.ReactNode }) {
    return <div className="flex flex-col gap-6">{children}</div>;
}

/**
 * A named row of filter chips.
 *
 * The name is not decoration: an unlabelled row of toggles is a mystery, and
 * there are three axes in the jobs pane whose chips would otherwise run together
 * into one undifferentiated wall.
 */
export function FacetRow({ label: heading, children }: { label: string; children: React.ReactNode }) {
    return (
        <div className="flex flex-wrap items-baseline gap-x-2 gap-y-1">
            <span className={`w-[4.5rem] shrink-0 ${LABEL} text-slate-600`}>{heading}</span>
            {children}
        </div>
    );
}

/**
 * The controls above a list: a capped search field, the facet rows, the
 * shown/total counter, and the line that says what is hidden.
 *
 * One component because a list with a search and a list without one were drifting
 * into two different layouts — and the datalog pane, which has 213 rows, had no
 * search at all while the jobs pane next to it did.
 */
export function ListControls({
    query,
    onQuery,
    placeholder,
    shown,
    total,
    hiddenNote,
    children,
}: {
    query: string;
    /** Absent: the list is filtered by MAIN's filter at the tab's head (components/JobRows RowFilter). */
    onQuery?: (v: string) => void;
    placeholder: string;
    shown: number;
    total: number;
    /** Stated, never implied. A filtered list that does not say so is how rows go missing. */
    hiddenNote?: string;
    /** Facet rows. */
    children?: React.ReactNode;
}) {
    return (
        <div className="flex flex-col gap-2">
            <div className="flex flex-wrap items-center gap-x-4 gap-y-2">
                {/* Capped, not stretched. Given a 900px column, flex-1 made the
                    field the single largest object on screen — a grey slab that
                    says nothing — while the filters it belongs with were pushed
                    half a metre from the text they filter. */}
                {onQuery && <SearchInput value={query} onChange={onQuery} placeholder={placeholder} className="w-full max-w-[340px]" />}
                <span className="ml-auto shrink-0 font-mono text-[11px] tabular-nums text-slate-600">
                    {shown} / {total}
                </span>
            </div>
            {children}
            {hiddenNote && <p className="text-[11px] text-slate-500">{hiddenNote}</p>}
        </div>
    );
}

/**
 * The one list. Rows are separated by a hairline and by hover, never by a box
 * each — at 77 rows an outline per row plus its pills stacks four frames deep and
 * the eye stops resolving the only thing that matters, which row is under the
 * pointer.
 */
export function DataList({ children, className = '' }: { children: React.ReactNode; className?: string }) {
    return (
        <ul className={`divide-y divide-slate-800/50 border-t border-slate-800/50 ${className}`}>{children}</ul>
    );
}

const CODE_TONE = {
    neutral: 'text-slate-600',
    primary: 'text-blue-400',
    danger: 'text-red-400',
} as const;

/**
 * The one row: one dimension, one hover, one selection expression, and one
 * answer to what belongs where.
 *
 * ## The hierarchy, and why it is three named slots
 *
 * A row shows a thing. The reader is a person, so **the thing's NAME is the
 * primary text** — the Japanese or English one. The SGBD identifier is
 * provenance: useful, secondary, and the first thing that should give way when
 * the column narrows. A raw code (`0x2A`, a block number) is an index, not a
 * name; it goes in a fixed-width gutter or nowhere.
 *
 * This was exactly inverted in eight of the ten rows in the app. `title` was
 * `shrink-0 font-mono text-slate-200` — brightest, monospace, guaranteed full
 * width — and every call site put `job.id` in it, while `label(job, lang)` went
 * into `subtitle`, which is the slot that truncates first. So the identifier was
 * promoted to the name's position and the name was cut off to make room for it.
 *
 * ## Why `name` is a branded type
 *
 * Renaming the props is necessary and not sufficient: nothing stops
 * `name={job.id}`. `HumanName` is minted only by `humanName()` and by the
 * catalogue's own resolvers (`label()`, `text()`), so putting an identifier in
 * the primary slot requires an explicit, greppable assertion rather than a
 * typo. The system has only two type sizes, so the hierarchy is carried by
 * colour, font family, and — the load-bearing one — which slot is allowed to
 * shrink.
 */
export function DataRow({
    selected = false,
    onSelect,
    leading,
    name,
    ident,
    code,
    codeTone = 'neutral',
    trailing,
    detail,
    below,
    data,
}: {
    selected?: boolean;
    onSelect?: () => void;
    /** `data-*` marks on the row, for a test to find it by what it is (a fault by its code). */
    data?: Record<`data-${string}`, string>;
    /** Pill or checkbox. Baseline-aligned with the name. */
    leading?: React.ReactNode;
    /**
     * The primary text: what this thing is called, in the reader's language.
     * May be empty — see the fallback below — but never an identifier.
     */
    name: HumanName;
    /** The SGBD identifier. Provenance, and the first thing to truncate. */
    ident?: string;
    /** A raw code. A fixed-width index column, not a name. */
    code?: string;
    /** Closed set, not a className: a code's colour is a verdict, never decoration. */
    codeTone?: keyof typeof CODE_TONE;
    trailing?: React.ReactNode;
    /** Extra lines under the row. */
    detail?: React.ReactNode;
    /**
     * What the row opens to, under it and outside its press: a pressable row is a button, and what opens
     * under it may hold its own presses (a fold of bytes, a fault's own rows), which a button may not.
     */
    below?: React.ReactNode;
}) {
    // No human name exists for this row — some SGBD results genuinely have no
    // comment. Promote the identifier, but keep it looking like what it is.
    // A blank primary slot would read as "this thing has no name", which is a
    // different claim from "nobody has written one".
    const nameless = !name;
    const body = (
        <>
            <div className="flex items-baseline gap-x-3">
                {leading}
                {code !== undefined && (
                    <span className={`w-10 shrink-0 text-right font-mono text-[11px] tabular-nums ${CODE_TONE[codeTone]}`}>
                        {code}
                    </span>
                )}
                <span
                    className={`min-w-0 flex-1 truncate text-xs ${
                        nameless ? 'font-mono text-slate-400' : selected ? 'text-blue-300' : 'text-slate-200'
                    }`}
                >
                    {nameless ? ident : name}
                </span>
                {ident !== undefined && !nameless && (
                    <span className="min-w-0 shrink truncate font-mono text-[11px] text-slate-500">{ident}</span>
                )}
                {trailing}
            </div>
            {detail && <div className="mt-1 space-y-1">{detail}</div>}
        </>
    );

    if (!onSelect) return <li className="px-2 py-2" {...data}>{body}{below && <div className="mt-1 space-y-1">{below}</div>}</li>;
    return (
        <li {...data}>
            <button
                type="button"
                onClick={onSelect}
                aria-pressed={selected}
                className={`w-full px-2 py-2 text-left transition-colors ${
                    selected ? 'bg-blue-500/10' : 'hover:bg-slate-800/40'
                }`}
            >
                {body}
            </button>
            {below && <div className="space-y-1 px-2 pb-2">{below}</div>}
        </li>
    );
}

/**
 * Something kept and folded: the bytes of an answer, the records after the first. Shut until pressed,
 * and said what it holds, so folding it away is not hiding it (audit K4, U10: the hex is off the main
 * screen and still on it, one press away, and in the record).
 */
export function Fold({ label, note, children, open }: { label: React.ReactNode; note?: React.ReactNode; children: React.ReactNode; open?: boolean }) {
    return (
        <details open={open} className="group">
            <summary className={`flex cursor-pointer select-none items-baseline gap-x-2 py-1 ${LABEL} text-slate-500`}>
                <span aria-hidden className="transition-transform group-open:rotate-90">▸</span>
                <span className="min-w-0 flex-1">{label}</span>
                {note !== undefined && <span className="shrink-0 normal-case tracking-normal text-slate-600">{note}</span>}
            </summary>
            <div className="space-y-1 pb-1 pl-4">{children}</div>
        </details>
    );
}

/**
 * ## The four row parts of a job tab
 *
 * Every job of a module is a row on one tab (lib/surface), and each row is one of four parts by what a
 * person does with it (canvas J1, M7 and G; PR 4, 2026-11-29):
 *
 *   ValueRow     — reads; its value beside its name (値を見る)
 *   PickReadRow  — reads one of its values, chosen on the row (値を選んで読む)
 *   OutputRow    — switches a part on and off; it stops by itself (入れる・切る)
 *   StepRow      — runs once or in steps, after the read-back where it does something (手順の段)
 *
 * They share one frame: the name in the reader's language (a `HumanName`, as in DataRow, so an SGBD
 * identifier cannot take the name's place), the SGBD's job name small beside it, the gate's word for
 * now (`when`), and the press at the end. The row is a list item that is not drawn while it is off the
 * screen (`content-visibility`): MSS54 alone has 223 jobs, and a long tab costs only the rows in view.
 * `data-row` carries the job name, which is how the end-to-end test lays the screen beside
 * `monitoring_status` (T7).
 */
export interface JobRowProps {
    job: string;
    name: HumanName;
    selected?: boolean;
    onSelect?: () => void;
    /** Risk pill, or anything that leads the name. */
    leading?: React.ReactNode;
    /** The gate's word for now: 走行中も, 停車中, or why not. */
    when?: React.ReactNode;
    /** The press at the end of the row (READ, RUN, START…). */
    action?: React.ReactNode;
    /** Said quietly after a name that is not the owner's word (J4): 訳案, or 未訳 where the SGBD's name stands in. */
    nameTag?: string;
    /** The SGBD's name drawn small beside the name, where it is not the job's (an item: `HYDROPUMPE/AKTIV`). */
    ident?: string;
    /** A quiet note after the SGBD's name: what this app does with what the row reads (a VIN: the last 7 only, canvas J2). */
    flag?: string;
    /** Lines under the row, the row's whole width (canvas M7: how the chosen row stops, what is measured). */
    below?: React.ReactNode;
}

function JobRowFrame({ job, name, selected = false, onSelect, leading, when, action, middle, kind, nameTag, ident, flag, below }: JobRowProps & { middle?: React.ReactNode; kind: 'value' | 'pick' | 'output' | 'step' }) {
    // The name keeps room to be read: what follows it gives way first (design v20, M7 — a row whose name was
    // squeezed to nothing by the SGBD's name and the reserved badges). The name is as wide as its words
    // (basis auto, never under 6rem) and the SGBD's name yields a hundred times faster: with the name at
    // basis 0 the SGBD's name kept its whole width, and at 900 「燃料ポンプリレー駆動」 read 「燃料ポンプリ…」
    // beside STEUERN_EKP in full (round 2, 2026-12-18).
    const nameLine = (
        <>
            {/* A head unit's width draws the short row (canvas N2): no weight, no 訳案, no SGBD name. */}
            {leading && <span className="contents max-[899px]:hidden">{leading}</span>}
            <span data-row-name className={`min-w-[6rem] flex-[1_1_auto] truncate text-xs ${selected ? 'text-blue-300' : 'text-slate-200'}`}>{name || job}</span>
            {nameTag && <span data-name-tag className="shrink-0 text-[10px] text-slate-600 max-[899px]:hidden">{nameTag}</span>}
            <span className="hidden min-w-0 shrink-[100] truncate font-mono text-[11px] text-slate-500 min-[720px]:inline">{ident ?? job}</span>
            {flag && <span data-row-flag className="shrink-0 rounded-sm bg-indigo-500/15 px-1.5 text-[10px] text-indigo-300 max-[899px]:hidden">{flag}</span>}
        </>
    );
    return (
        <li data-row={job} data-part={kind} className="flex flex-wrap items-center gap-x-3 gap-y-1 px-2 py-1.5" style={{ contentVisibility: 'auto', containIntrinsicSize: 'auto 32px' }}>
            {onSelect ? (
                <button
                    type="button"
                    onClick={onSelect}
                    aria-pressed={selected}
                    className={`flex min-w-0 flex-1 basis-40 items-baseline gap-x-3 py-0.5 text-left transition-colors ${selected ? 'bg-blue-500/10' : 'hover:bg-slate-800/40'}`}
                >
                    {nameLine}
                </button>
            ) : (
                <span className="flex min-w-0 flex-1 basis-40 items-baseline gap-x-3 py-0.5">{nameLine}</span>
            )}
            {middle}
            {when !== undefined && <span className="shrink-0">{when}</span>}
            {action !== undefined && <span className="shrink-0">{action}</span>}
            {below !== undefined && <span className="basis-full pl-2">{below}</span>}
        </li>
    );
}

/** Reads; its value (or 「—」 until read) beside its name. */
export function ValueRow({ value, ...p }: JobRowProps & { value?: React.ReactNode }) {
    return <JobRowFrame {...p} kind="value" middle={<span className="shrink-0 font-mono text-xs tabular-nums text-slate-200">{value ?? <span className="text-slate-600">—</span>}</span>} />;
}

/** Reads one of its values: the choice sits in the row, before the press. */
export function PickReadRow({ picker, value, ...p }: JobRowProps & { picker: React.ReactNode; value?: React.ReactNode }) {
    return (
        <JobRowFrame
            {...p}
            kind="pick"
            middle={
                <>
                    <span className="shrink-0">{picker}</span>
                    {value !== undefined && <span className="shrink-0 font-mono text-xs tabular-nums text-slate-200">{value}</span>}
                </>
            }
        />
    );
}

/** Switches a part on and off: what is on and its seconds left sit in `state`, the STOP in `action`. */
export function OutputRow({ state, ...p }: JobRowProps & { state?: React.ReactNode }) {
    return <JobRowFrame {...p} kind="output" middle={state !== undefined ? <span className="flex min-w-0 max-w-full items-center gap-3">{state}</span> : undefined} />;
}

/** Runs once or in steps: its steps (or 「›」 to open them) before the press. */
export function StepRow({ steps, ...p }: JobRowProps & { steps?: React.ReactNode }) {
    return <JobRowFrame {...p} kind="step" middle={steps !== undefined ? <span className="shrink-0 text-[11px] text-slate-400">{steps}</span> : undefined} />;
}

/**
 * A label and its value — the ///M readout atom.
 *
 * `JobPlan::Stat`, `page::MixCell` and `page::Readout` were three copies of this
 * with three different label sizes and two different stack directions.
 */
/**
 * Between a value and its unit: a space a reader and a copy both see, which does not break the line.
 * A margin alone drew the gap and left none in the text, so `1280` and `1/min` read as `12801/min`
 * wherever the text was taken rather than looked at (a screen reader, a copy, a test).
 */
const UNIT_GAP = '\u00a0';

export function Field({
    label,
    value,
    unit,
    tone = 'text-slate-200',
    stacked = false,
    column = false,
    labelKind = 'chrome',
    title,
}: {
    label: React.ReactNode;
    value: React.ReactNode;
    unit?: string;
    /** A text colour class. Semantic only — a verdict, never decoration. */
    tone?: string;
    /** Stacked for a grid of readouts; inline for a run of metadata. */
    stacked?: boolean;
    /**
     * One line of a readout BLOCK — the menu sheet's VEHICLE and SESSION. The label holds a stated
     * width, so every row of the block starts its value at one x and the eye has something to read
     * down; `w-fit` labels would give each row its own (tsunagi-m-mobile §12). The value truncates
     * rather than wraps: the block holds a fixed height, and a long IDENT on two lines would take it.
     */
    column?: boolean;
    /**
     * `chrome` is a name WE chose and gets the uppercase label treatment.
     * `data` is a name the ECU supplied — a freeze-frame field, a result — and
     * must not be uppercased: the system's own rule is sans for chrome, and a
     * machine-supplied string is not chrome. Uppercasing it also turns an
     * untranslated German fallback into shouting, which is how
     * `Versorgungsspannung HR` appeared as VERSORGUNGSSPANNUNG HR.
     */
    labelKind?: 'chrome' | 'data';
    title?: string;
}) {
    const labelCls = labelKind === 'chrome' ? `${LABEL} text-slate-600` : 'text-[11px] text-slate-500';
    if (column) {
        return (
            <div className="flex items-baseline gap-3 py-1 [@media(max-height:560px)]:py-0.5" title={title}>
                <span className={`w-14 shrink-0 ${labelCls}`}>{label}</span>
                <span className={`min-w-0 flex-1 truncate font-mono text-[11px] tabular-nums ${tone}`}>
                    {value}
                    {unit && <span className="text-slate-500">{UNIT_GAP}{unit}</span>}
                </span>
            </div>
        );
    }
    if (stacked) {
        return (
            <div className="flex flex-col leading-none" title={title}>
                <span className={labelCls}>{label}</span>
                <span className={`mt-1.5 font-mono text-[11px] font-bold tabular-nums ${tone}`}>
                    {value}
                    {unit && <span className="font-normal text-slate-500">{UNIT_GAP}{unit}</span>}
                </span>
            </div>
        );
    }
    return (
        <span className="flex items-baseline gap-1.5" title={title}>
            <span className={labelCls}>{label}</span>
            <span className={`font-mono text-xs tabular-nums ${tone}`}>
                {value}
                {unit && <span className="text-slate-500">{UNIT_GAP}{unit}</span>}
            </span>
        </span>
    );
}

/**
 * Where a statement came from, said in the statement's own margin.
 *
 * Rendered as quiet text rather than a pill: on a panel where most lines carry
 * one, a tint per line is a wall of colour. It is the ones that say `name-heuristic`
 * that need to be findable, and they are findable because everything else says
 * something better.
 */
export function Provenance({ children, title }: { children: React.ReactNode; title?: string }) {
    return (
        <span title={title} className={`shrink-0 ${LABEL} text-slate-600`}>
            {children}
        </span>
    );
}
