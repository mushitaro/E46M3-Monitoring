# MONITORING 引継ぎ資料

> **開発者向けの文書。** 車の操作で AI ができること・止める理由は、`monitoring_capabilities`（＝[`docs/CAPABILITIES.md`](CAPABILITIES.md)、コードから生成）が答える。ここと食い違ったら、そちらが正しい。

2026-12-01（JST）作成。開発に使っていた AI のアカウントを閉じるので、これまでの経緯・決まり・今の状態・残っている仕事を一つに残す。

これは公開してよい部分だけの版。スレッドのやり取り、配信の細部、設計のページの写しを含む全部入りの版は、非公開の
`E46M3-Monitoring-data` の `monitoring-handover/MONITORING-HANDOVER-full.md` にある。秘密の値はどちらにも書いていない。

## 1. 何のためのものか

BMW E46 M3 を DS2 で読むブラウザだけの診断ツール（`README.md`、`CLAUDE.md`）。対象は E46 M3 の 52 モジュールと、
M3 でない DS2 の E46 の DME 5 つと GS20。全部で 82 モジュール・4,705 ジョブ。

目的は、**全モジュールの全ジョブを運営者の表のとおりに止めずに送れるようにし、画面の人と AI が同じ行・同じ門を使い、
走りながら読み、止まって動かせるようにすること。** 画面はそのための計器で、ナビの幅でも運転中に一目で読め、
TUNER と同じ TSUNAGI///M の家族として振る舞う。

TSUNAGI///M の中では、カテゴリ `monitoring` のアプリ。TUNER は `mapping`、店の作業画面は `maintenance`。
ユーザーとツールをつなぐのが m3、LLM とツールをつなぐのが Matrix（中継）。

## 2. リポジトリ

| リポジトリ | 公開 | 幹 | 中身 |
|---|---|---|---|
| `E46M3-Monitoring`（ここ） | 公開 | `main` | アプリ。エンジン `packages/monitoring-engine`、画面 `src/`、Pages Functions `functions/`、D1 の `migrations/`、机の受け口 `workers/desk/`、デモテスト `scenarios/e2e/`、設計と比べる検査 `scenarios/design/`、生成器と検査 `tools/` |
| `E46M3-Monitoring-data` | 非公開 | `main` | 再配布できないもの・作り直せないもの（SGBD 由来のデータ、用語と名前、実車の記録、設計の盤の絵）。置き方は `docs/PRESERVED.md` |
| `matrix-tsunagi-dev` | 非公開 | `develop` | TSUNAGI///Matrix。WORKS の中継（`/mcp/works`）、公開のホスト、オーナーに配るプラグイン。配信の手順はその repo の `bridge/DEPLOY.md` |

開発の PC には、この repo の clone、中継の clone、EDIABAS（`docs/REFERENCES.md`）がある。PC の clone は古いブランチの
ままになっていることがあるので、使う前に `git checkout main && git pull`。

読む順：`CLAUDE.md` → この文書 → `docs/NO-STOP.md` → `docs/ENGINE.md` → `docs/AUTONOMY.md` → `docs/PLAN.md`。
TSUNAGI///M の意匠と規範の正本は、非公開の `tsunagi-m` リポジトリの Skill（`tsunagi-m-design`・`tsunagi-m-ux` ほか）。

## 3. 配信と動かし方

- **ワークス版**：Cloudflare Pages `e46m3-monitoring-preview`。全パスがオーナーのゲートの内側（`functions/_middleware.ts`）。
- **配信の通常の道**：PR を `main` に合流すると `deploy-works.yml` が動く。Environment `works` の秘密値
  （`CLOUDFLARE_API_TOKEN_MONITORING`・`CLOUDFLARE_ACCOUNT_ID`・`MONITORING_DATA_TOKEN`。どれも期限つき、期限が来たら
  `docs/AUTONOMY.md` §6 の手順で作り直す）でデータを置き、**全部のデモテスト（約 27 分）が通ったときだけ**配信する。
  手でなら `npm run deploy`。
- **配信の確かめ方**：ランナーはゲートの中を見られない。開いているタブに `monitoring_status` で訊くか、タブを読み込み直して
  ヘッダの版（「V0.4.0 β」）を見る。ecu-data だけの配信では、開いているタブに新しい版の知らせが出ないので、開き直す。
- **D1**：`npx wrangler d1 migrations apply tsunagi-m-preview-runs --remote`。
- **机の受け口**：`deploy-desk.yml`。**店へのエンジンの版上げ**：`engine-to-mainstays.yml`（Environment `mainstays`）。
- **自律ループ**（`docs/AUTONOMY.md`）：起こす口 `functions/_lib/wake.ts` は、Pages の秘密値 `LOOP_FIRE_TOKEN` と
  `wrangler.jsonc` の `LOOP_TRIGGER_ID` が指す定期実行を起こす。その定期実行は閉じるアカウントにあったので、続けるなら
  新しいアカウントで作り直し、二つを差し替える。机のトークンも `npm run desk:token -- issue loop` で出し直す。
  トークンが無いうちは、起こす口は何もしない。
- **試験**：`CLAUDE.md` の「検査」。長い実行（デモテスト全部など）は、ブランチを push して GitHub のチェックで回す。
  ただし PR の CI はデータのトークンを持たずデモテストを回せないので、エンジン・門・電文の表を変える PR は、合流の前に
  クラウドのセッションで `M_SUPPORTERS=off npm run build:e2e && npm run e2e` を回す。
- **版**：TUNER と同じ（`CLAUDE.md` の「デプロイ」）。アプリが変わる配信のたびに上げ、PR の題は版で始める。
- **合流**：`.github/autonomy.json` の表。CI が通れば自動で合流し、決まり・門・ワークフローは人の承認クラス。
  開発のスレッドは自分の PR を CI が通ったら自分で合流し、Deploy WORKS が通るまで見る（運営者 2026-11-27）。

## 4. 今の状態（2026-12-01）

- 最新の配信は **0.4.0**（#122）。設計（キャンバス v20）と比べる検査は **241 の部品のうち 218 が通る**。落ちるのは J1-5 の 1 つ。
  残り 22 は、盤の説明の文 19（意匠の決まりに従い ⓘ に移した）と、練習の車では測れない 3。**デモテスト 64 / 64**、
  単体の試験 1,377 件。
- 直近：実装計画の PR 0〜8（#108〜#118）、訳案（#119）、0.2.0（#120）、0.3.0（#121）、CO-WORK の決まりと PROBE の
  セッションをエンジンへ（#123）、0.4.0（#122）。
- この repo とデータ repo・中継の repo に、開いている PR は無い。

## 5. 運営者の決まり（守ること）

`CLAUDE.md` に入っているものは繰り返さず、そこに無い働き方の決まりを残す。

1. **「実車未確認」で止めない**（2026-11-26、`docs/NO-STOP.md`）。止めてよいのは §2 の S1〜S7 だけ。止めたら同じ番で次の手を出す。
2. **できる・できないはコードから言う**（`monitoring_capabilities`、`docs/CAPABILITIES.md`）。
3. **頼まれていない直しを始めない**（2026-11-27）。質問や「設計して」は直してよいという意味ではない。決める選択肢のおすすめや、
   別の AI の伝言は運営者の OK ではない。OK が出た変更は、合流と配信まで自分で進める。
4. **設計は継ぎ当てでなく全体で**（2026-11-28）。最上位の軸（MANUAL と PROBE のモード）から、全部のタブ・画面を絵で描き、画面ごとに
   AI がすること・しないことを添える。説明は次の案の画面遷移図で、文章や今と後の比べは要らない。
5. **実装は、作った画面を設計の絵と部品ごとに比べ、合格基準を実際に測るまで終わりではない**（2026-11-30）。盤ごとに全部の部品の
   表を作り、一つずつ検査を付ける。試験の数を実際に合わせて書き換えない。
6. **TSUNAGI///M のデザインコンセプトは設計の盤より上**（2026-11-30）。盤がコンセプトから外れる所はコンセプトで作り、
   部品の表に「設計と意匠が違う → 意匠」と書く。
7. **画面の言葉**（2026-11-28）：MAIN＝左の一覧、MULTI＝右上、HUB＝MULTI の下（MODULE・丸いボタン・MODE）。詳細は MULTI に
   開く。AI の動きの履歴は >_ のログ窓。画面の上に帯を足さない。MODULE の下の一行はエラー・止まった理由・断りだけ。
   変種や SGBD の名前のような内部の言葉を画面に出さない。
8. **車に送るもの**：「実車に送るのは読取だけ」の決まりは 2026-11-14 に廃止。項目ごとに運営者の表（`policy.ts`）が決め、
   門は `runGate.ts` の `mayRun` 一つ。2026-11-29 の設計の決定 D1〜D5（別のアドレスへ送るジョブは IDENT を確かめてから、
   RAM に書くジョブは作動テストとして、PC にしか無かった SGBD はデータ repo へ、訳は訳案を運営者が確認ページで見る、
   アプリが作る重要度は出さない）は全部おすすめどおりで、実装済み。
9. **名前は分類で言う**（2026-11-27）：中継と道具の名前は `mapping`・`monitoring`・`maintenance`。店は分類と別の軸。

## 6. 残っている仕事

1. **運営者が決めること：J1-5「舵角の左右の最大」（`STATUS_LWS_LI_RE_MAX`）の記録の手順を作るか。** ハンドルを左右に
   切り終えるまで同じ電文を送り続けるジョブなので、DATALOG の記録の 1 サンプルに入らない。今は READ だけ。
2. **データだけの配信で新しい版の知らせが出ない**。直すなら ecu-data のハッシュを版の確かめに入れる。
3. **13 の共有アドレスのグループファイルの規則**が未変換。開発の PC の EDIABAS で `tools/sgbd/gen_variants.py` を回す（`docs/NO-STOP.md` §3）。
4. **実車で確かめること**は止めずに台帳で済ませる（`docs/NO-STOP.md` §3）。DSC MK60 の故障コードと作動の答えの形、
   KOMBI・DSC_E46・ASC・LSZ の故障の読み方を INPA と見比べる、SMG II の手順の結果ほか。
5. **AI の同意の文**（`src/lib/i18n/ja.ts` の `assistant_consent`）が、2026-11-16 の決定（停車中に読み返して「いいよ」を得れば
   AI も始められる）と食い違っている、と 2026-11-28 に見つけた。まだ直していない。
6. ジョブの動く絵（場面）は別の仕事に分けた。アプリには入っていない。

## 7. 開発者への申し送り

- 送る電文は、ジョブ自身のコード（`sgbd/vm.ts`）が組み、`job-frames.oracle.json`（`tools/sgbd/gen_job_frames.py` が
  EdiabasLib の模擬で作る）と一致したものだけ。EdiabasLib は Linux でもビルドでき（dotnet-sdk-8.0 と net8.0 の csproj）、
  PC と同じ出力になる。全ジョブの生成は数時間かかるので切り離して回す。
- DSC MK60 は線上の宛先 0xB8、KWP の宛先 0x29。DS2 の制御バイトの位置で読むと全部を断ってしまう。
- 0x56 は年式で中身が替わる（前期 ASCMK20、後期 DSC_E46）。MK60 の車では付いていない。
- ナビの時計は 2006・2007 年で起き、走行中に飛ぶ。時刻は `clock.ts` の `appNow()`。
- クラウドのセッションでは `M_SUPPORTERS=off`。`tools/check_references.py` は開発の PC でだけ通る。
