#!/usr/bin/env node
/**
 * Holds the texts the assistant reads (Skills, guides) to the size they have on the base branch.
 *
 *     node <this file> --base origin/develop [--dir <a checkout to judge>] [--config <path>]
 *
 * Each change to a guide was right by itself, and they were only ever added: TUNER's went from 15,253
 * to 37,653 characters in two months. So there is no number to keep up to date: what the base branch
 * has is the ceiling, group by group, and it comes down by itself whenever something is cut. A pull
 * request that adds a passage cuts as much elsewhere in its group.
 *
 * More than that needs the operator's own words, in the config's `approved`:
 *     { "group": "…", "by": 400, "date": "2026-12-30", "words": "…" }
 * Only the entries new in the pull request count, and the report prints them for a person to read.
 * A date in such a text is history, which belongs in a comment or in git: their number cannot rise.
 *
 * It reads files and runs nothing from the checkout it judges. The same file is in matrix-tsunagi-dev
 * (bridge/scripts/) and E46M3-Monitoring (scripts/); the groups are each repository's own config.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const chars = (s) => [...s].length;
/** What is sent to the assistant: a Markdown file whole, a source file without its comment lines. */
export const textOf = (file, src) => (/\.m?[tj]s$/.test(file) ? src.split('\n').filter((l) => !/^\s*(\/\/|\/?\*)/.test(l)).join('\n') : src);

/** { group: { chars, dates } } of a tree, which is { path: text }. */
export function measure(groups, tree) {
    const out = {};
    for (const [name, places] of Object.entries(groups)) {
        const texts = Object.entries(tree).filter(([f]) => places.some((p) => (p.endsWith('/') ? f.startsWith(p) : f === p))).map(([f, t]) => textOf(f, t));
        out[name] = { chars: texts.reduce((n, t) => n + chars(t), 0), dates: texts.reduce((n, t) => n + (t.match(/20\d\d-\d\d-\d\d/g)?.length ?? 0), 0) };
    }
    return out;
}

/** What has grown from `before` to `after` beyond what the operator's words allow. */
export function growth(before, after, added = []) {
    const errors = [];
    const room = {};
    for (const a of added) {
        if (!(a.group in before) || !(a.by > 0) || !/^20\d\d-\d\d-\d\d$/.test(a.date ?? '') || chars(a.words ?? '') < 5) errors.push(`approved の「${a.group}」：group、by、日付、運営者の言葉（原文のまま）が要る`);
        else room[a.group] = (room[a.group] ?? 0) + a.by;
    }
    for (const [g, b] of Object.entries(before)) {
        const a = after[g];
        const top = b.chars + (room[g] ?? 0);
        if (b.chars && !a.chars) errors.push(`${g}：文が見つからない。場所を移したなら、設定の groups も直す`);
        if (a.chars > top) errors.push(`${g}：${b.chars} → ${a.chars} 字（上限 ${top}）。足した ${a.chars - top} 字だけ、同じ組の重なりや古い文を減らす`);
        if (a.dates > b.dates) errors.push(`${g}：日付が ${b.dates} → ${a.dates}。経緯は AI に渡さず、コードのコメントか git に残す`);
    }
    return errors;
}

function main() {
    const args = process.argv.slice(2);
    const opt = (n, d) => (args.includes(n) ? args[args.indexOf(n) + 1] : d);
    const root = path.resolve(opt('--dir', '.'));
    const base = opt('--base', 'HEAD');
    const conf = opt('--config', path.relative(process.cwd(), fileURLToPath(import.meta.url)).replace(/\.mjs$/, '.json')).split(path.sep).join('/');
    const git = (...a) => execFileSync('git', a, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], maxBuffer: 1 << 27 });
    const show = (f) => { try { return git('show', `${base}:${f}`); } catch { return null; } };
    const mine = JSON.parse(fs.readFileSync(path.join(root, conf), 'utf8'));
    const theirs = JSON.parse(show(conf) ?? 'null');
    const groups = theirs?.groups ?? mine.groups;
    const places = Object.values(groups).flat();
    git('rev-parse', '--verify', `${base}^{commit}`);

    const old = Object.fromEntries(git('ls-tree', '-r', '-z', '--name-only', '--full-tree', base, ...places).split('\0').filter(Boolean).map((f) => [f, show(f)]));
    const now = {};
    const walk = (f) => {
        const at = path.join(root, f);
        const st = fs.lstatSync(at, { throwIfNoEntry: false });
        if (st?.isDirectory()) for (const e of fs.readdirSync(at)) walk(`${f.replace(/\/$/, '')}/${e}`);
        else if (st?.isFile()) now[f] = fs.readFileSync(at, 'utf8');
    };
    places.forEach(walk);

    const known = new Set((theirs?.approved ?? []).map((a) => JSON.stringify(a)));
    const added = (mine.approved ?? []).filter((a) => !known.has(JSON.stringify(a)));
    const [b, a] = [measure(groups, old), measure(groups, now)];
    const errors = growth(b, a, added);
    const out = ['| AI が読む文 | 前 | 後 | 差 |', '|---|---:|---:|---:|', ...Object.keys(groups).map((g) => `| ${g} | ${b[g].chars} | ${a[g].chars} | ${a[g].chars - b[g].chars} |`), ''];
    if (added.length) out.push('**運営者の言葉で認めた分。原文が、この変更のことを言っているかを人が読む：**', ...added.map((x) => `- ${x.group} ${x.by} 字：「${x.words}」（${x.date}）`), '');
    out.push(...errors.map((e) => `- error ${e}`), errors.length ? `\n${errors.length} error。合流も配信もしない` : '0 error');
    console.log(out.join('\n'));
    if (process.env.GITHUB_STEP_SUMMARY) fs.appendFileSync(process.env.GITHUB_STEP_SUMMARY, `## AI が読む文の量\n\n${out.join('\n')}\n`);
    process.exitCode = errors.length ? 1 : 0;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) main();
