# Third-party notices and data provenance

This file records what this project depends on, what it is derived from, and which
of those things are shipped to users versus used only on the developer's machine.

**This is a record of facts, not legal advice.** The provenance questions in §3 are
judgement calls that need to be made deliberately, not inherited by accident.

---

## 1. Runtime dependencies (shipped in the deployed app)

Ordinary npm packages, all permissively licensed. See `package.json` and
`package-lock.json` for exact versions.

| Package | License | How it reaches a user |
|---|---|---|
| next, react, react-dom | MIT | bundled into the export |
| lucide-react | ISC | bundled (the icons the UI draws) |
| tailwindcss, @tailwindcss/postcss | MIT | build-time; its output is the shipped CSS |
| `@tsunagi/ds2-core`, `@tsunagi/ds2-mss54` | MIT, except what comes from the MSS54 DS2 Tool (§3.2) | this repository's own workspaces (§5) |

The table used to list plotly.js, react-plotly.js, clsx, tailwind-merge and
framer-motion, carried over from the predecessor. None of them is a dependency of
this app, so none of them is shipped.

Development-only packages (eslint, typescript, vitest, wrangler and their
transitive dependencies) never reach a user and are not listed. The ACW build's
Pages Functions (`functions/`) are this repository's own code; the owner gate in
`functions/_owner-gate/` is copied from tsunagi-m3 (MIT, same author).

The app makes **no network calls to any third party at runtime**. The production
build talks to the vehicle over Web Serial / WebUSB and to nothing else — not even
to its own origin, beyond loading itself.

**The ACW build is the one exception, and it is deliberate.** (ACW is what the
owner-gated build is called for its users, by the operator's decision of 2026-09-25;
its variant, host and identifiers still say `preview`.) The operator decided on
2026-09-23 that owners holding `owner_preview` on m3 (MOROMI purchasers and the owners
whose cars were worked on) get per-owner SYNC in the ACW build: saved sessions
they choose to send, and error records the app sends by itself when an operation
fails. It overrides, for the ACW build only, the hashed and opt-in design in
`docs/PLAN.md` §8-1, which records what is sent and why. The requests go only to
`/api/*` on the ACW build's own origin, behind the owner gate, and are stored per
owner in Cloudflare D1. What is sent, and why, is shown in the ACW build's own
first-run dialog before anything is sent, and nothing is sent until it has been
acknowledged (`src/lib/previewNotice.ts`). m3's privacy policy
(<https://m3.tsunagi.app/privacy-policy#preview>) says the same at length, including
for how long it is kept, and the ACW build links it from that dialog and from its
header. `src/lib/features.ts` keeps all of it (`sessionSync`, `preview-only`) out of
the production build, and its test pins that.

Since 2026-10-28 (v2 of that notice, which every owner is asked to acknowledge
again), the ACW build also sends, by itself and to the same `/api/*`: read
records — each kind of read it sent to the car and what came back, at most once a
minute (`src/lib/sync/readRecords.ts`) — and, for an investigation the owner handed
over and only while it is handed over, its CO-WORK record and PROBE runs
(`src/lib/sync/investigations.ts`). The operator's development environment reads the
latter through its own Worker (`workers/desk/`), which serves only what a standing
mandate covers and gives out neither the owner's account nor the VIN.

The ACW build has one more, off until the owner switches it on, on each device:
ASSISTANT (2026-10-27). The tab then holds a WebSocket to `/api/bridge/socket` on its
own origin, which passes it through to the TSUNAGI///Matrix relay (the operator's own
Cloudflare Worker, `matrix-mcp.tsunagi.app`), so that the AI assistant the owner
connected can ask it questions (`src/lib/bridge/`). The answers go to that AI service,
which handles them under its own terms; no VIN is in them. The relay keeps the tab's
declared tool list and guide, and not the questions or the answers. What is sent and
to whom is said beside the switch, and in the privacy policy (#preview, アシスタント連携).

---

## 2. EdiabasLib — GPLv3, build-time only

<https://github.com/uholeschak/ediabaslib> — Ulrich Holeschak's .NET reimplementation
of the BMW EDIABAS interpreter. **Licensed GPLv3.**

**This project does not link, bundle, or distribute EdiabasLib.** It is used only as a
local developer tool, on the maintainer's machine, to read BMW SGBD `.prg` files and
emit the job/telegram/label tables under `public/ecu-data/`. Those tables are not
committed (§3.3); the deployed app reads them directly, and talks to the car over Web
Serial / WebUSB. No part of EdiabasLib reaches a user.

This is a deliberate change from the previous architecture (`OldBMW-Diag-PWA`), which
ran a local .NET host that **did** link EdiabasLib and would have been distributed to
users. GPLv3 attaches obligations to *distribution* of a linked work, and "closed
source, public binary" is exactly the case those obligations bite on. Moving
EdiabasLib to a build-time tool removes the question rather than answering it.

**Scope note, now that this repository is public.** `tools/SgbdDump/` is a program
whose only purpose is to link EdiabasLib, and its source is now publicly readable.
Publishing that source is not distribution of EdiabasLib and does not trigger GPLv3's
distribution obligations — but the repository's MIT `LICENSE` must not be read as
covering what comes *out* of building it:

- The source in `tools/SgbdDump/` is MIT, like the rest of this repository.
- **A built `SgbdDump.exe` is a GPLv3 combined work. Do not redistribute it.**
  `.gitignore` excludes `bin/` and `obj/` for this reason, not merely for tidiness.
- EdiabasLib is referenced by path (`<EdiabasLibPath>`, checked by the
  `CheckEdiabasLib` target) and is never vendored. Clone it yourself from the URL
  above.

The `host/` bridge that linked EdiabasLib at RUNTIME is now deleted, not merely
unused: the app talks to the cable itself over Web Serial and WebUSB, so there is
no longer a component that could be distributed with EdiabasLib inside it. If
anything of that shape is ever built again, this decision must be revisited
first — the question it answers is about distribution, and a build-time tool and
an installed one are not the same artifact.

---

## 3. Vehicle data provenance

`ecu-data/*.json` is **generated**, not authored. It is derived from two sources, and
neither is this project's to relicense.

### 3.1 BMW SGBD files (`C:\EDIABAS\ECU\*.prg`)

Job names, job comments, argument names, result names and fault text are extracted
from BMW's own SGBD files, which are proprietary and are **not** redistributed here —
the generator requires the operator to have their own EDIABAS installation.

What *is* committed is the extracted metadata. That is a derived work of BMW's data.

### 3.2 MSS54 DS2 Tool — karter16

**MSS54 DS2 Tool**, by **karter16**.
Official project: <https://github.com/karter16/MSS54-DS2-Tool-Public>
Copyright © 2026 karter16. Licensed under the *MSS54 DS2 Tool Freeware Licence*.

Two files of this project could not exist without it:

| Generated here | What came from there |
|---|---|
| `packages/ds2-mss54/src/liveValueBlocks.generated.ts` | 8 live-measurement blocks, 213 fields — byte offset, data format and scaling for each |
| `packages/ds2-mss54/src/adaptationBlocks.generated.ts` | the adaptation block layouts, and the DTC catalogue schema |

The DS2 codec is ported from it too: frame and checksum, the login, the memory payloads and the field formats.
Those files are in one folder, `packages/ds2-core/src/ported/ds2-tool/`, which is **not covered by this
repository's MIT licence**; its README has the credit, the terms, and the files outside it that follow the
tool in one step or value. `npm run verify:ported` keeps it that way.

**The SGBD cannot supply any of it.** BMW's `.prg` files publish job names and result
names; they do not publish where in a response payload a value sits or what to
multiply it by. Every live value this app shows, and every adaptation value it
decodes, rests on that work.

Stated plainly, because the alternative is to leave it vague:

- The **route was a decompilation** of the published application. The licence grants
  use and unmodified redistribution; it does not grant decompilation, and this
  project did it anyway.
- What is used are byte offsets and scaling factors for a hardware protocol —
  arguably facts about a BMW ECU rather than that author's creative expression. That
  is an argument, not a ruling, and it is recorded here as an argument.
- **Neither the tool's source nor its binary is redistributed by this project.** No
  file from it is committed here, and the generators read a local copy the operator
  supplies (`docs/REFERENCES.md` §4).
- The licence asks that attribution and project links stay intact. They are here, in
  `README.md`, in the header of each generated file, and in the app's own credits
  dialog — which is reachable at any time and is deliberately NOT inside the
  disclaimer, because a disclaimer is dismissed once and then never seen again.

If karter16 would prefer this project not derive from that work, that is a request
this project will honour: the two generated files and their generators are separable,
and removing them costs the live values and the adaptation decode, not the app.

### 3.3 What follows from this

This section used to say the repository was private and that the cleanest long-term
answer would be to stop shipping the tables. Half of that has now happened, so the
arrangement is stated here as it actually is rather than as a plan.

- The **repository is public and carries code only**. `public/ecu-data/`,
  `tools/terms/` and the SGBD dumps are not committed and are **not in the published
  history** — they were removed from every commit, not merely gitignored. What a
  clone gets, and what it cannot do without them, is in `README.md` and `docs/OVERVIEW.md`.
- The **deployment is not code-only**. Cloudflare Pages is deployed from the
  maintainer's machine, so the uploaded `out/` contains the generated tables. They are
  served only to a signed-in owner (next bullet). This is a deliberate, accepted
  trade-off: it is what lets the app be usable by an owner who does not own an EDIABAS
  installation. **The exposure is therefore the deployment, not the repository.**
- **The one deployment made from this repository now is the ACW build**,
  `e46m3-monitoring-preview.pages.dev`. Since 0.7.0 (operator 2026-12-02, m3 ledger §3a
  decision 18) the app itself is open to everyone — the owner gate
  (`functions/_middleware.ts`) runs with `GATE_MODE=open` — but the BMW-derived data is
  not: `/ecu-data/` and `/review/` (the name tables' review pages), and the API, are
  served only to an account m3 says holds `owner_preview`, and answer 401 to anyone else,
  however the path is spelled (escaped bytes, backslashes, doubled slashes, case;
  `OWNER_ONLY` in the middleware, `src/lib/sync/ownerOnly.test.ts`). The page does not ask
  for the tables when the gate says nobody is signed in (`src/lib/ecuDataAccess.ts`),
  and the Service Worker caches them only when the first one comes back genuine
  (`scripts/sw.template.js`). A deployment hash or branch alias still answers 404.
  `npm run deploy` refuses to ship without the gate.
- **The deployments that used to sit outside the gate are gone.** The old production
  project `e46m3-monitoring.pages.dev` was behind Cloudflare Access with
  `ALLOW include: everyone` (a one-time PIN to any email address), and the staging
  project `e46m3-diagnosis.pages.dev` had no Access application at all. Both are
  deleted (production on 2026-10-02), so the tables are served only from
  `e46m3-monitoring-preview.pages.dev`, to signed-in owners, as above.
- `X-Robots-Tag: noindex` and `robots.txt` are also set, but those only **ask** search
  engines. They are not access control and are not counted as mitigation here.
- The end state the second bullet still falls short of is for each user to generate
  the tables from their own EDIABAS installation. The generators and their
  documentation (`docs/REFERENCES.md`) are published precisely so that is possible.

### 3.4 What this repository does not contain, and what keeps it out

The repository is public under MIT, and MIT can only cover what is ours. So these
are never committed, and each has a reason that is not tidiness:

| Not in the repository | Why |
|---|---|
| `public/ecu-data/`, `tools/terms/` | derived from BMW's SGBD files and from the karter16 decompilation (§3.1, §3.2) — not ours to relicense |
| BMW SGBD `.prg` files, SGBD dumps, `SgbdDump.exe` | BMW's proprietary data; a built `SgbdDump.exe` is a GPLv3 combined work (§2) |
| the karter16 tool, its source or binary | its licence is the author's, not this project's to extend (§3.2) |
| `recordings/`, `*.trc` | real-car sessions: the vehicle's identifiers and its fault history. Privacy, not licensing |
| ECU/EEPROM dumps, calibrations, third-party XDFs | not ours, and a dump identifies a car |
| `.dev.vars`, `.env*`, tokens, `.wrangler/` | secrets and local database state for the ACW build's functions |

`.gitignore` keeps them out of `git add`. `scripts/check-public-tree.mjs` refuses
them by what they are — the extensions `.bin .0da .0pa .prg .xdf .sqlite`, the
secret file names, `.wrangler/`, and anything shaped like a real BMW M VIN in a
text file — from the pre-commit hook (`npm run hooks:install`), from CI, and from
`npm run deploy`. The history was rewritten once to remove the tables
(`docs/PRESERVED.md`); these checks are what stop it needing to happen again.

---

## 4. Dependency audit status

`npm audit` reports **12 high-severity findings**. As of this writing none of them
are reachable in this application, and the reasoning needs to be re-checked rather
than inherited whenever dependencies move.

**`next`** — every advisory in the list concerns a *server* feature: the Image
Optimizer, Server Components, Server Actions, Middleware/Proxy, rewrites, PPR
resume, RSC cache poisoning, the dev HMR websocket. This app is `output: 'export'`
with `images.unoptimized`, so it ships no Next.js server at all — Cloudflare serves
static files. There is currently **no patched stable release**: the advisory range
extends to `16.3.0-preview.7` and the newest stable is `16.2.12`, so upgrading
within 16.x would not clear the audit. The pin stays at 16.1.1, matching the CSL
tuner, so the two apps share one framework version alongside the shared DS2
package.

**`brace-expansion` / `minimatch` / eslint chain** — a DoS in the linter's
transitive dependencies. Development-only; nothing in the chain is bundled.
`npm audit fix --force` wants to install `eslint@10`, a breaking change, to fix a
tool that never runs in production. Not taken.

Re-evaluate if any of these becomes true: the app gains a server or middleware,
`images.unoptimized` is removed, or a stable Next.js release lands above the
advisory range.

The ACW build's Pages Functions (`functions/`) do not change this: they are Cloudflare
Pages middleware and handlers written against the Workers runtime, not Next.js
Middleware or a Next.js server, and the export is still static. Next's advisories
concern code this deployment still does not run.

---

## 5. Shared code

`packages/monitoring-engine/src/mate` is a copy of the sources of TSUNAGI///Mate (`mushitaro/mate-tsunagi`, MIT, same
author): the USB cable reached from a browser, and the exchange of one question and its answer. Where each of its
files comes from is in its own `PROVENANCE.md`. Nothing of the MSS54 DS2 Tool (§3.2) is in it: the engine joins the
two in `src/link/ds2Peer.ts`.

`packages/ds2-core` is extracted from the MSS54HP CSL Convert Tuner
(`E46M3CSL_TuningTool`, MIT, same author), except `src/ported/ds2-tool/`, which is karter16's work on its own
terms (§3.2). The DS2 conventions it encodes —
echo verification, the electrical-vs-desync classifier, the retry/resync ordering,
the CommandGate, the timing constants — were established by measurement on a real
vehicle.

**The comments in that package are the specification.** They record measurements,
corrections, hypotheses that were tested and rejected, and the specific incident
behind each guard. Several of those guards were removed once already on reasoning the
files now record as wrong. Do not strip them.
