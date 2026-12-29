# E46M3 /// MONITORING

<!-- BEGIN:readme-switch — tsunagi-m scripts/readme.mjs --write; do not edit by hand -->
English | [日本語](README.ja.md)
<!-- END:readme-switch -->

<!-- readme: reviewed 0.10.10 -->

Reads a BMW E46 M3's modules over DS2 from the browser — the 52 modules of the E46 M3 (engine MSS54, gearbox SMG II, DSC and the body, comfort and AV modules), plus the DS2 DMEs of five non-M3 E46s and the GS20 gearbox. Fault memory, live values, adaptations, datalogs, actuator tests and service procedures, straight to a K+DCAN cable. A TSUNAGI///M tool in the MONITORING category.

This file is for developers. What the app and the assistant can do on the car is answered by `monitoring_capabilities` (= [`docs/CAPABILITIES.md`](docs/CAPABILITIES.md), generated from the code); where this file differs, that one is right.

## Use it

<!-- BEGIN:readme-open — tsunagi-m scripts/readme.mjs --write; do not edit by hand -->
- ACW build (AGENTS Co-WORKS): <https://e46m3-monitoring-preview.pages.dev/>
- Anyone can use it, free of charge, without signing in.
<!-- END:readme-open -->

- Anyone can open and use the app. The features that use AI — the Matrix connector, SYNC and sending records — are for those who have bought MOROMI on MESH and are signed in. Reading the car also needs BMW-derived diagnostic data (the data that defines what to ask each module of the car and how to read the answer; it is not what is read from your car). It is made from BMW's SGBD (THIRD-PARTY-NOTICES.md §3), so it goes only to those signed in with that right: those who have bought MOROMI, and owners of cars TSUNAGI has worked on who already hold it. Without a sign-in the app still opens, PRACTICE connects and MEMORY keeps what this device read, but the reads that use the data (fault and value reads, which is almost every read) are not available; where they would be, it says that signing in adds them. It sends nothing.
- Runs on: a PC with Chrome or Edge (Web Serial), or Android Chrome (WebUSB). The car's head unit opens it from TSUNAGI///Manifold.
- Needs: a K+DCAN USB cable on the OBD-II port. PRACTICE answers as a simulated late E46 M3 (SMG II, DSC, navigation), with no car.
- Signed in or not, the first-run notice (the disclaimer) comes first.

## With your AI

<!-- BEGIN:readme-ai — tsunagi-m scripts/readme.mjs --write; do not edit by hand -->
- **Matrix connector**: your own AI works together with the ACW build you have open. For people who have bought MOROMI on [MESH](https://m3.tsunagi.app/en/mesh). How to add it: [INSTALL](https://github.com/mushitaro/matrix-tsunagi/blob/main/INSTALL.md).
- About MOROMI: [MESH](https://m3.tsunagi.app/en/mesh)
<!-- END:readme-ai -->

With a sign-in the assistant reaches the open tab through TSUNAGI///Matrix: it reads faults on every module, records, runs an investigation you hand over (PROBE), and — parked, after reading back what will move or be cleared and hearing your OK — runs actuator tests, procedures, adjustments and fault clears. What it can and cannot do is generated from the code: [`docs/CAPABILITIES.md`](docs/CAPABILITIES.md) (`monitoring_capabilities` gives the same answer).

## What it can do

The full list is generated from the code and held by a test: [`docs/CAPABILITIES.md`](docs/CAPABILITIES.md). In short:

- Identify every module at its address (the IDENT picks the SGBD, as EDIABAS's group files do) and read its fault memory, moving or parked.
- Live values and datalogs (DATALOG), learnt values (ADAPTATION), service procedures (SERVICE), actuator tests (ACTUATOR).
- MEMORY: what was read on this device, kept and saved as sessions. Signed in, it also says how many sessions your account holds, and SYNC restores them to this device.

With MOROMI: SYNC of saved sessions to your account, the assistant through the Matrix connector, and investigations handed over to it (CO-WORK, PROBE).

## Safety

- Writes to the car: nothing. Coding, programming and flashing are not offered.
- Cannot be undone: a fault clear and an adaptation reset. Each is read back first and runs only parked.
- Anything that drives a part runs parked, after the screen's confirmation, measured just before it goes (speed 0, 12 V or more, the engine state the SGBD asks for), one at a time, stopped by a timeout. The owner's table decides each item (`packages/monitoring-engine/src/policy.ts`); one function decides it (`runGate.ts` `mayRun`). The closed list of reasons to stop is [`docs/NO-STOP.md`](docs/NO-STOP.md) §2.
- Deploying safety equipment is not offered.
- A person grants a new device, writes and flashes, on the screen. The AI does not.

## How it works

```
[browser, static site on Cloudflare Pages]
        │  Web Serial / WebUSB  9600 8E1
        ▼
[K+DCAN cable] ──K-line (OBD-II pin 7)──▶ [ECU]
```

No server talks to the car, and there is no localhost. The diagnostic engine is `packages/monitoring-engine` (sessions, telegrams, `runGate`, variants, scans, records; no React), shared with GREN BLUE SUITE ([`docs/ENGINE.md`](docs/ENGINE.md)). The screens are `src/`, built from `src/components/ui.tsx`.

The ACW build runs behind `functions/_middleware.ts`, a copy of m3's owner gate (`npm run gate:verify`), with `GATE_MODE=open`: everyone gets the app; `/ecu-data/`, `/review/` and `/api/*` are for a signed-in owner (401 otherwise). The page asks the gate before it sends anything (`src/lib/sync/ownerApi.ts`) and before it reads a table (`src/lib/ecuDataAccess.ts`).

The architecture, the three windows, the folders and the credits in full: [`docs/OVERVIEW.md`](docs/OVERVIEW.md) (Japanese). Plans and decisions: [`docs/PLAN.md`](docs/PLAN.md). External references: [`docs/REFERENCES.md`](docs/REFERENCES.md).

## Development

```bash
npm ci
npm run dev
npm run lint
npm run typecheck
npm test
npm run build:e2e
npm run e2e
```

`npm run e2e` drives the real app on PRACTICE's simulated car through the assistant's tools (`scenarios/e2e/`, report in `e2e-report/`). To run the gate and SYNC locally, build the ACW version and open it with `wrangler pages dev`:

```bash
npm run build:preview
npx wrangler d1 migrations apply tsunagi-m-preview-runs --local
npx wrangler pages dev out --port 8799
```

`.dev.vars` (never committed) holds `M3_CLIENT_SECRET` (32 characters or more), `GATE_MODE=open`, and, to be treated as a signed-in owner without m3, `GATE_DEV_ACCOUNT`.

Not in this repository: the module tables (`public/ecu-data/`), the recordings and the name tables. They are BMW-derived and live in a private repository (THIRD-PARTY-NOTICES.md §3). A clone builds and tests, skips the tests that read the data, and shows an empty module list. How to make your own data from your own EDIABAS: [`docs/REFERENCES.md`](docs/REFERENCES.md).

## Release

<!-- BEGIN:readme-release — tsunagi-m scripts/readme.mjs --write; do not edit by hand -->
| Environment | Address | What it is |
|---|---|---|
| ACW | <https://e46m3-monitoring-preview.pages.dev/> | The development branch |

Releases follow TSUNAGI///M's `tsunagi-m-release`.
<!-- END:readme-release -->

`npm run deploy` (it checks the gate, that the source is published and the tree is clean, and that nothing private is tracked). The version is `package.json`'s and `src/lib/version.ts`'s; the screen shows it as "V0.7.2 β".

## Privacy

Not signed in, the app sends nothing: what it reads stays on the device. Its only requests are the app and its files, the check for a newer version, and whether someone is signed in. Signed in with the right, it sends what the first-run notice lists — saved sessions (SYNC), error records, read records and investigations handed over — and the assistant's answers go through the Matrix relay, which keeps none. [Privacy policy](https://m3.tsunagi.app/en/privacy-policy#preview)

## License and credits

MIT. The live values' byte positions and scales come from karter16's MSS54 DS2 Tool, and so does the DS2 codec in [`packages/ds2-core/src/ported/ds2-tool`](packages/ds2-core/src/ported/ds2-tool/README.md), which the MIT licence does not cover; the jobs, results and fault texts come from BMW's SGBD, read with Ulrich Holeschak's EdiabasLib (GPLv3, at build time only). Neither original is redistributed here. Their notices and this project's position: [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md); the credits in full: [`docs/OVERVIEW.md`](docs/OVERVIEW.md#credits).
