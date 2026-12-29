# E46M3 /// MONITORING

<!-- BEGIN:readme-switch — tsunagi-m scripts/readme.mjs --write; do not edit by hand -->
[English](README.md) | 日本語
<!-- END:readme-switch -->

<!-- readme: reviewed 0.10.10, english e3dbc5cf67f3 -->

BMW E46 M3 のモジュールを、ブラウザから DS2 で読みます。E46 M3 の 52 モジュール（エンジン MSS54、変速機 SMG II、DSC、ボディ・快適装備・AV）と、M3 でない E46 の DS2 の DME 5 つと GS20 変速機。故障メモリ・ライブ値・学習値・データログ・作動テスト・整備の手順を、K+DCAN ケーブルに直接。TSUNAGI///M の MONITORING のツールです。

開発者向けの文書です。車の操作でアプリと AI ができることは `monitoring_capabilities`（＝[`docs/CAPABILITIES.md`](docs/CAPABILITIES.md)、コードから生成）が答えます。ここと食い違ったら、そちらが正しい。

## 使う

<!-- BEGIN:readme-open — tsunagi-m scripts/readme.mjs --write; do not edit by hand -->
- ACW 版（AGENTS Co-WORKS）：<https://e46m3-monitoring-preview.pages.dev/>
- 誰でも、無償で、サインインせずに使えます。
<!-- END:readme-open -->

- アプリは誰でも開いて使えます。AI を使える機能（Matrix コネクタ、SYNC、記録の送信）は、MESH で MOROMI を仕込んでサインインした方のものです。車両の読み取りには、ほかに BMW 由来の診断データ（車両の各モジュールに何を問い、返ってきた答えをどう読むかを定めたデータ。車両から読み取った結果のことではありません）が要ります。BMW の SGBD から作ったもの（THIRD-PARTY-NOTICES.md §3）なので、その利用権でサインインした方（MOROMI を仕込んだ方と、すでに利用権をお持ちの施工オーナーさん）にだけお渡ししています。サインインしていないときもアプリは開き、PRACTICE につながり、MEMORY はこの端末で読んだものを残しますが、これを使う読み取り（故障や値の読み取りなど、読み取りのほとんど）はできず、その所でサインインすると使えると言います。何も送りません。
- 動くところ：Chrome か Edge の PC（Web Serial）、Android の Chrome（WebUSB）。車のヘッドユニットでは TSUNAGI///Manifold から開きます。
- 要るもの：OBD-II につなぐ K+DCAN の USB ケーブル。PRACTICE は、車が無くても後期 E46 M3（SMG II・DSC・ナビ）の模擬として答えます。
- サインインしていてもいなくても、最初に免責事項のお知らせが出ます。

## AI と一緒に

<!-- BEGIN:readme-ai — tsunagi-m scripts/readme.mjs --write; do not edit by hand -->
- **Matrix コネクタ**：開いている ACW 版を、自分の AI と一緒に使えます。[MESH](https://m3.tsunagi.app/mesh) で MOROMI を仕込んだ方のものです。入れ方：[INSTALL](https://github.com/mushitaro/matrix-tsunagi/blob/main/INSTALL.md)。
- MOROMI について：[MESH](https://m3.tsunagi.app/mesh)
<!-- END:readme-ai -->

サインインしていれば、アシスタントは TSUNAGI///Matrix を通して開いているタブに届きます。全モジュールの故障を読み、記録し、任された調査（PROBE）を進め、停車中には、何が動く・消えるかを読み返してあなたの「いいよ」を聞いたあとで、作動テスト・手順・調整・故障の消去を走らせます。できること・できないことはコードから作ります：[`docs/CAPABILITIES.md`](docs/CAPABILITIES.md)（`monitoring_capabilities` が同じ答えを返します）。

## できること

一覧はコードから作り、試験が見張ります：[`docs/CAPABILITIES.md`](docs/CAPABILITIES.md)。あらまし：

- アドレスごとにモジュールを識別し（EDIABAS のグループファイルと同じく IDENT が SGBD を選ぶ）、故障メモリを読む。走行中も停車中も。
- ライブ値とデータログ（DATALOG）、学習値（ADAPTATION）、整備の手順（SERVICE）、作動テスト（ACTUATOR）。
- MEMORY：この端末で読んだものを、まとまりとして残す・保存する。サインインしていれば、アカウントにあるセッションの件数も出し、SYNC でこの端末に戻せる。

MOROMI を仕込んだ方は：保存したまとまりの SYNC、Matrix コネクタでのアシスタント、アシスタントに任せる調査（CO-WORK・PROBE）。

## 安全

- 車に書くもの：ありません。コーディング・プログラミング・フラッシュは出しません。
- 戻せないもの：故障の消去と学習値のリセット。どちらも先に読み返し、停車中だけ走ります。
- 部品を動かすものは、停車中に、画面の確認のあとで、送る直前の測定（車速 0・12 V 以上・SGBD が言うエンジンの状態）を通して、一度に一つ、時間切れで止まります。項目ごとに運営者の表が決め（`packages/monitoring-engine/src/policy.ts`）、判断は一つの関数（`runGate.ts` の `mayRun`）。止めてよい理由の閉じた一覧は [`docs/NO-STOP.md`](docs/NO-STOP.md) §2。
- 安全装置の展開は出しません。
- 新しい機器の許可・書き込み・フラッシュは、画面の人がします。AI はしません。

## 仕組み

```
[ブラウザ（Cloudflare Pages 上の静的サイト）]
        │  Web Serial / WebUSB  9600 8E1
        ▼
[K+DCAN ケーブル] ──K-line（OBD-II ピン 7）──▶ [ECU]
```

車と話すサーバもローカルホストもありません。診断エンジンは `packages/monitoring-engine`（セッション・電文・`runGate`・変種・走査・記録。React を持たない）で、GREN BLUE SUITE と共有します（[`docs/ENGINE.md`](docs/ENGINE.md)）。画面は `src/` で、`src/components/ui.tsx` から組みます。

ACW 版は `functions/_middleware.ts`（m3 のオーナーのゲートの複写。`npm run gate:verify`）の後ろで、`GATE_MODE=open` で動きます。アプリは誰にでも渡し、`/ecu-data/`・`/review/`・`/api/*` はサインインしたオーナーだけ（それ以外は 401）。ページは、送る前（`src/lib/sync/ownerApi.ts`）と表を読む前（`src/lib/ecuDataAccess.ts`）にゲートに問います。

アーキテクチャ・三つの窓・ディレクトリ・クレジットの全文は [`docs/OVERVIEW.md`](docs/OVERVIEW.md)。計画と決定は [`docs/PLAN.md`](docs/PLAN.md)。外の参照物は [`docs/REFERENCES.md`](docs/REFERENCES.md)。

## 開発

```bash
npm ci
npm run dev
npm run lint
npm run typecheck
npm test
npm run build:e2e
npm run e2e
```

`npm run e2e` は、本物のアプリを PRACTICE の模擬実車の上で、アシスタントの道具で動かします（`scenarios/e2e/`、報告は `e2e-report/`）。ゲートと SYNC まで手元で動かすときは、ACW 版をビルドして `wrangler pages dev` で開きます：

```bash
npm run build:preview
npx wrangler d1 migrations apply tsunagi-m-preview-runs --local
npx wrangler pages dev out --port 8799
```

`.dev.vars`（コミットしない）には `M3_CLIENT_SECRET`（32 文字以上）、`GATE_MODE=open`、m3 を通さずサインインしたオーナーとして扱うなら `GATE_DEV_ACCOUNT` を書きます。

このリポジトリに無いもの：モジュールの表（`public/ecu-data/`）・記録・名前の表。BMW 由来なので private のリポジトリにあります（THIRD-PARTY-NOTICES.md §3）。clone したものはビルドと試験ができ、データを読む試験は飛ばし、モジュールの一覧は空です。自分の EDIABAS から自分のデータを作る手順は [`docs/REFERENCES.md`](docs/REFERENCES.md)。

## リリース

<!-- BEGIN:readme-release — tsunagi-m scripts/readme.mjs --write; do not edit by hand -->
| 環境 | 住所 | 中身 |
|---|---|---|
| ACW | <https://e46m3-monitoring-preview.pages.dev/> | 開発ブランチ |

リリースは、TSUNAGI///M の `tsunagi-m-release` に従います。
<!-- END:readme-release -->

`npm run deploy`（ゲートがあること、ソースが公開済みで作業ツリーがきれいなこと、公開してはならないものが追跡されていないことを確かめる）。版は `package.json` と `src/lib/version.ts` の数で、画面は「V0.7.2 β」と書きます。

## プライバシー

サインインしていないとき、アプリは何も送りません。読んだものは端末に残ります。出る問い合わせは、アプリとそのファイル、新しい版の確認、サインインしているかの確認だけです。権利のあるアカウントでサインインしているときは、最初のお知らせが挙げるもの（保存したまとまりの SYNC、エラー記録、読み取りの記録、任された調査）を送り、アシスタントの答えは何も残さない Matrix の中継を通ります。[プライバシーポリシー](https://m3.tsunagi.app/privacy-policy#preview)

## ライセンスとクレジット

MIT。ライブ値のバイト位置とスケールは karter16 の MSS54 DS2 Tool から取りました。DS2 の電文の部品（[`packages/ds2-core/src/ported/ds2-tool`](packages/ds2-core/src/ported/ds2-tool/README.md)）も同じツールからの移植で、MIT の対象に入りません。ジョブ・結果・故障の文は BMW の SGBD から、Ulrich Holeschak の EdiabasLib（GPLv3、ビルド時だけ）で読み出しました。どちらも元のものはここでは再配布しません。それぞれの告知とこの企画の立場は [THIRD-PARTY-NOTICES.md](THIRD-PARTY-NOTICES.md)、クレジットの全文は [`docs/OVERVIEW.md`](docs/OVERVIEW.md#credits)。
