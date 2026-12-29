/**
 * Code that comes from karter16's MSS54 DS2 Tool stays in its folder, with its credit.
 *
 *     npm run verify:ported
 *
 * It reads names and comments, so it finds a file that says where it comes from and a ported definition
 * that was copied out. It cannot recognise ported code that says nothing: whoever ports more, says so.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join } from 'node:path';

const PACKAGE = 'packages/ds2-core/src';
const FOLDER = `${PACKAGE}/ported/ds2-tool`;
const [inside, outside = ''] = readFileSync(`${FOLDER}/README.md`, 'utf8').split('## Mixed files outside this folder');
const rows = (text) => new Set([...text.matchAll(/^\| `([^`]+)` \|/gm)].map((m) => m[1]));
const listed = rows(inside), mixed = rows(outside);

/** How a comment says that code follows the tool. */
const FOLLOWS = /Mss54Ds2Tool|what the reference tool does/;

const problems = [];
const files = readdirSync(FOLDER).filter((f) => f !== 'README.md');
const names = new Map();
for (const f of files) {
    if (!listed.has(f)) problems.push(`${FOLDER}/${f} has no row in the README`);
    const text = readFileSync(join(FOLDER, f), 'utf8');
    if (!/karter16's Mss54Ds2Tool/.test(text)) problems.push(`${FOLDER}/${f} does not say what it is ported from`);
    for (const m of text.matchAll(/^export (?:async )?(?:const|function|class|interface|type|enum) (\w+)/gm)) names.set(m[1], f);
}
for (const f of listed) if (!files.includes(f)) problems.push(`the README lists ${f}, which is not in the folder`);
for (const word of ['karter16', 'https://github.com/karter16/MSS54-DS2-Tool-Public', 'not covered by the MIT']) {
    if (!inside.includes(word)) problems.push(`the README no longer says "${word}"`);
}

const sources = ['packages', 'src'].flatMap((root) => readdirSync(root, { recursive: true })
    .map((f) => `${root}/${String(f).replaceAll('\\', '/')}`)
    .filter((f) => /\.tsx?$/.test(f) && !f.includes('node_modules/') && !f.startsWith(`${FOLDER}/`)));
for (const f of sources) {
    const text = readFileSync(f, 'utf8');
    if (f.startsWith(`${PACKAGE}/`) && FOLLOWS.test(text) && !mixed.has(f)) {
        problems.push(`${f} says it follows the tool ("${text.match(FOLLOWS)[0]}"): move that part into ${FOLDER}, or give the file a row`);
    }
    for (const m of text.matchAll(/^(?:export )?(?:async )?(?:const|function|class|interface|type|enum) (\w+)/gm)) {
        if (names.has(m[1])) problems.push(`${f} defines ${m[1]} again; it is in ${FOLDER}/${names.get(m[1])}`);
    }
}
for (const f of mixed) if (!sources.includes(f)) problems.push(`the README lists ${f}, which does not exist`);

for (const p of problems) console.log(`  FAIL ${p}`);
console.log(problems.length ? `verify-ported: ${problems.length} problem(s)`
    : `verify-ported: ${files.length} ported files in their folder, ${mixed.size} mixed files listed`);
process.exit(problems.length ? 1 : 0);
