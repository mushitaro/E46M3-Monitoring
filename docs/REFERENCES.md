# 参照物の所在

> **開発者向けの文書。** 車の操作で AI ができること・止める理由は、`monitoring_capabilities`（＝[`docs/CAPABILITIES.md`](CAPABILITIES.md)、コードから生成）が答える。ここと食い違ったら、そちらが正しい。

このリポジトリが依存している「正」がどこにあるか。**5 つは repo の外にある。**

散らばっていたので 1 枚にした。以前は `tools/*.py` の定数と `.csproj` の
`<EdiabasLibPath>` と `gearWindows.ts` のコメントに分かれていて、全体像を
持っている場所が無かった。

機械検査は `tools/check_references.py`。この文書が古くなったら **落ちる**。

---

## 1. repo の外にあるもの

| # | もの | 実パス | 読むもの | 環境変数 | 失うと |
|---|---|---|---|---|---|
| 1 | SGBD バイナリ | `C:\EDIABAS\ECU\` | `SgbdDump/Program.cs`, `extract_telegrams.py`, `gen_live_blocks.py`, `gen_ecu_data.py` | `EDIABAS_ECU_DIR` / `EDIABAS_ECU_PATH` | 再ダンプ・テレグラム再抽出・故障本文抽出が **不可** |
| 2 | EDIABAS シミュレーション | `C:\EDIABAS\SIM` | `SgbdDump/Program.cs` | `EDIABAS_SIM_PATH` | 再ダンプ **不可**（`Simulation=1` が無いと仮想ジョブでも `IFH-0018`） |
| 3 | EdiabasLib（GPLv3） | `C:\EC-APPS\ediabaslib` | `tools/SgbdDump/SgbdDump.csproj` の **ビルド時のみ** | `-p:EdiabasLibPath=<path>` | `SgbdDump.exe` の再ビルド不可。github.com/uholeschak/ediabaslib から再取得できる |
| 4 | 逆コンパイル済みカタログ | `C:\Users\kazuh\MSS54-DS2-Tool-Public-1.2.1\decompiled-source\Core\Mss54Ds2Tool.Core\` | `gen_live_blocks.py`, `gen_adaptation_blocks.py` | `MSS54_CATALOG` / `MSS54_ADAPTATIONS` | **最も危険。下記参照** |
| 5 | INPA 画面ソース | `C:\EC-APPS\INPA\SGDAT\SMG2.IPO` | **無し**（`src/lib/gearWindows.ts:57` が出典として引用するだけ） | — | 影響なし。内容は手写し済み |

### #1 の内訳

`MSS54DS0.prg` 824,810 B ／ `SMG2.prg` 535,906 B ／ `DSC_E46.prg` 231,805 B（いずれも 2021-09-18）。
`C:\EDIABAS\ECU` 全体では 2,357 ファイル。BMW の所有物であり、**このリポジトリには入れない**
（`THIRD-PARTY-NOTICES.md` §3.1）。`.gitattributes` は `*.prg binary` を宣言しているが、
一致するファイルは 1 つも無い。これは意図どおり。

### #4 が一番危ない

`DmeLiveValueCatalog.cs`（17,342 B）と `DmeAdaptationProfiles.cs`（14,277 B）。
**ライブ値 213ch と適応ブロックの、バイト位置・データ形式・スケール係数の唯一の出所**で、
SGBD からは復元できない（SGBD はジョブと結果の名前しか公表していない）。

他の外部入力と違い、**この 2 つには repo 内の中間生成物が無い。**
`gen_live_blocks.py` と `gen_adaptation_blocks.py` は毎回この `.cs` を直接読む。
失えば `packages/ds2-mss54/src/liveValueBlocks.generated.ts` と
`adaptationBlocks.generated.ts` は二度と再生成できず、手編集しか道が無くなる。

対して #1 の SGBD は `tools/SgbdDump/out/*.json` としてコミット済みなので、
`C:\EDIABAS` を失っても **今あるものは作り直せる**。再ダンプができなくなるだけ。

repo に取り込むかどうかは、逆コンパイル物であるためライセンス面の判断が要る
（`THIRD-PARTY-NOTICES.md` §3.2）。**未決。**

### EC-APPS の残り

`INPA` / `NFS` / `BMWCodingTool` / `FindECU` はこのリポジトリのどのスクリプトも読まない。

前身の PWA は 2026-08-30 に `C:\EC-APPS\OldBMW-Diag-PWA` から
**`C:\Users\kazuh\OldBMW-Diag-PWA`** へ移した（参照用であり、ビルド入力ではない）。
BMW ツールチェーンの導入物として `C:\EC-APPS` に置いてある。`C:\EDIABAS` も同じ理由で動かさない
（`EDIABAS.INI` とレジストリが実パスを持っている）。

---

## 2. repo の中にある「正」

> **この節の見出しは「repo の中」だが、上の 2 行はもう repo の中に無い。**
> repo が public になった時点で、SGBD ダンプとその派生物はコミットできなくなった
> （BMW SGBD 由来。`THIRD-PARTY-NOTICES.md` §3）。置き場は `$SGBD_DUMP_DIR`
> （既定 `C:\EDIABAS-derived\sgbd-dumps`）で、理由は `tools/paths.py` に書いてある。
> 用語表 `tools/terms/` も同じ理由で ignore されている。

| もの | パス | 性質 |
|---|---|---|
| SGBD ダンプ | `$SGBD_DUMP_DIR/<SGBD>.json`（51 モジュール分＋除外候補） | **repo の外。** BMW SGBD 由来なのでコミットしない |
| テレグラム抽出 | `$SGBD_DUMP_DIR/{mss54,smg2,dsc_e46}.telegrams.json` | 同上 |
| 用語表 | `tools/terms/*.py` | 手書き。SGBD の独語原文を含むので ignore。失っても再生成は通るが、訳が機械翻訳まで劣化する |
| ライブ値の和名 | `tools/terms/live_channels.py` | 手書き 213ch ＋ ブロック名 8。**機械生成できない**（英→日の経路をこの repo は持たない） |
| 注意文 | `tools/jobtext/cautions.py` ＋ `jobtext/overrides/*` | `gen_jobtext.py` は高リスク/不可逆ジョブに注意文が無いと非ゼロ終了する |
| 分類規則 | `tools/sgbd/{classify,model,specs}.py` | ジョブの risk / class の単一の正 |
| 実車記録 | `recordings/m3-{mss54,smg2}-real.json` | テスト用。生成器の入力ではない |

### ダンプの台帳 — `tools/SgbdDump/out.manifest.json`

ダンプ本体は repo の外にあるが、**台帳はコミットされている**。名前・SHA-256・
バイト数・ジョブ数・テーブル数だけで、SGBD の文字列は 1 つも入らない。だから
public repo を clone した人が、**何がどれだけ欠けているか**を形と大きさで確認できる。

87 ファイル（51 モジュール＋装備違いの候補＋テレグラム抽出 3 件）。更新は
`python tools/gen_dump_manifest.py` で、差分はレビュー対象。

ここには以前 SHA-256 が 6 個、この文書とチェッカーの両方にリテラルで並んでいた。
3 モジュールのうちは 2 箇所 × 6 行で足りたが、51 では手で維持する表になり、
維持されなくなる。**同じ値を 2 箇所に書くのをやめた**のがこの台帳である。

`check_references.py` はこれを**二方向**に使う。台帳→ディスクでダンプが差し替わった
ことを、ディスク→台帳で**台帳を書き直さずにダンプを増やした**ことを検出する。後者が
無いと、上の「何がどれだけ欠けているか」という主張が黙って偽になる。

あわせて、`generatedFrom.dumpSha256` を名乗る生成物 **52 件**（`*.jobs.json` 51 ＋
`dsc_e46.hydraulics.json`）を全部その場で照合する。以前は 2 件を手で並べていたので、
名乗り始めた 50 個目の生成物は誰にも見られていなかった。

**台帳に入っていない 2 つの欄。** `dumpedAt` と `sgbdSha256`（元の `.prg` のハッシュ）。
`SgbdDump/Program.cs` は既に両方を書くが、**手元の 63 ダンプは 0 件しか持っていない**——
古い exe で取ったものだから。無いものを台帳に書けばそれは我々がでっち上げた値になる。
`python tools/dump_modules.py` で全数を取り直したときに入る。それまでは「どのダンプから
出たか」は言えるが、「そのダンプがいつ、どの `.prg` から出たか」は言えない。

---

## 3. 何がどれを書くか

| 生成器 | 入力 | 出力 |
|---|---|---|
| `tools/SgbdDump/Program.cs` | #1 ＋ #2（EdiabasLib 経由） | `$SGBD_DUMP_DIR/<SGBD>.json` |
| `gen_dump_manifest.py` | `$SGBD_DUMP_DIR/*.json` | `tools/SgbdDump/out.manifest.json`（**コミットされる**） |
| `extract_telegrams.py` | #1 | `public/ecu-data/<id>.telegrams.json`（51 モジュール） |
| `sgbd/gen_variants.py` | #1 の `D_00xx.grp`（`SgbdDump --tables`）＋ `RULES`（逆アセンブルを読んで書いた選び方）。`SgbdDump --ident` で EdiabasLib にグループファイルそのものを走らせ、食い違えば書かない | `public/ecu-data/variants.json`, `variants.oracle.json` |
| `gen_ecu_data.py` | ダンプ ＋ `sgbd/*` ＋ `translate.py` ＋ `names.py` | `public/ecu-data/<id>.jobs.json`, `index.json` |
| `names.py` | `tools/labels/<module>.py`（データ repo の `labels/`）＋ `tools/terms/glossary.py` | `public/ecu-data/<id>.jobs.json` の名前と出所（`names`。J4、2026-11-29）。ほかの道で作ったカタログにも当てる。`--check` で確かめる |
| `gen_names_review.py` | `public/ecu-data/*.jobs.json` ＋ `tools/labels/` | J5 の確認ページ（既定はデータ repo の `labels/review.html`。SGBD 由来なので公開側に置かない） |
| `apply_names_review.py` | 確認ページが書き出す `names-decisions.json` | データ repo の `labels/<module>.py` の確定（運営者の決定だけ） |
| `sgbd/gen_fault_layouts.py` | #1 の各モジュールの FS_LESEN（`SgbdDump --exec` を EdiabasLib の模擬で走らせる。答えは使い捨ての `.sim`）。乱数の答えで EdiabasLib と一致しなければ書かない | `public/ecu-data/fault-layouts.json` |
| `sgbd/gen_job_frames.py` | #1 の全モジュール（E46 M3・M3 以外の E46・DSC MK60）の、書き込みを除く全部のジョブ（動かすもの：作動テスト・検査・模擬・リセット・消去・初期化ほか。2026-11-29 から読むもの：読み取り・識別も）を、値を取らないものも含めて、値の組ごと（選択肢は全部、数は型の端まで散らした値）に `SgbdDump --exec … --string` で EdiabasLib の模擬に走らせ、送った電文と与えた答えを順に記録する（答えは使い捨ての `.sim`。IDENT は `variants.oracle.json` の答え、ほかは肯定の空の答え、KWP は SID+0x40。空の答えでジョブが OKAY で終わらないときは、データを足した答えと、KWP の識別の変種番号ごとの答えでも回し、いちばん先まで進んだものを残す。`answerMode`）。アプリが同じジョブのコードで組む電文（二通以上なら、同じ答えを返して順に）と一致したものだけを実車に開く（`sgbd/agreedFrame.ts`）。Linux でも動く：EdiabasLib のソースを net8.0 で SgbdDump と一緒に組み、`SGBD_DUMP_EXE`・`EDIABAS_ECU_PATH`（データ repo の `sgbd/prg`）・`EDIABAS_SIM_PATH`（`sgbd/sim`）を渡す。全部回したあと `--recheck` | `public/ecu-data/job-frames.oracle.json` |
| `gen_smg2_workflows.py` | `SMG2.json` | `public/ecu-data/smg2-workflows.json` |
| `gen_dsc_hydraulics.py` | `DSC_E46.json` ＋ `dsc_e46.telegrams.json` | `public/ecu-data/dsc_e46.hydraulics.json` |
| `scenes/gen_scenes.py` | データ repo の `monitoring-handover/artifacts/scenes-*.html`（設計「動く絵の部品」2026-11-29。元の build.py は残っていない） | データ repo の `ecu-data/scenes.json`（ジョブ → 場面 → 所）、`src/components/scenes/art.generated.ts` と `scene.css`（**コミットされる**。描く場面の絵だけで、SGBD の名前を持たない） |
| `gen_sgbd_results.py` | #1（`.prg` のジョブのコード）＋ `<SGBD>.json` の `tables` | `public/ecu-data/<id>.results.json`（SMG II の 6 ジョブと、34 モジュールの故障読取 FS_LESEN、M3 でない DME 5 つの車速 STATUS_GESCHWINDIGKEIT と学習値の読取（名前が学習値を言う引数の無い STATUS_…、`sgbd/adaptationReads.ts` と同じ規則）。エンジンの `packages/monitoring-engine/src/sgbd/vm.ts` が答えを読むのに走らせる） |
| `jobtext/gen_jobtext.py` | `<id>.jobs.json` ＋ `cautions.py` | `public/ecu-data/<id>.jobtext.json` |
| `gen_live_blocks.py` | **#4** ＋ `MSS54DS0.json` ＋ #1 ＋ `terms/live_channels.py` | `packages/ds2-mss54/src/liveValueBlocks.generated.ts` |
| `gen_adaptation_blocks.py` | **#4** ＋ `MSS54DS0.json` | `packages/ds2-mss54/src/adaptationBlocks.generated.ts` |
| tsunagi-m3 の `scripts/m-icons.mjs --word monitoring` | M ICON の 1024px 原版（repo の外） | `public/icons/monitoring{,-dev}{,-maskable}-*.png`（**コミットされる**。本番の組と、ワークス版が `brand-preview.mjs` で差し替える dev の組） |

**退役済み**（`tools/deprecated/`。実行しても出荷物に届かない）:

| 生成器 | 何だったか | なぜ退役したか |
|---|---|---|
| `gen_from_dump.py` | schema 1 の `ecu-data/<id>.json`（3 モジュール） | `gen_ecu_data.py`（schema 2、51 モジュール）が置き換えた。出力はアプリが一度も読んでおらず、唯一の読者だった `verify_translation_quality.py` が schema 2 に向き直った時点で読者がゼロになった |
| `extract_sgbd.py` | `.prg` の正規表現スクレイピング | 推測だった。EdiabasLib の仮想ジョブが権威表を返す |
| `detect_address.py` | DS2 アドレスの総当たり探索 | **負の結果**。既知 3 モジュールで全滅した。アドレスは実送信トレースから取る（`dump_modules.py`） |

どちらも `__main__` を落とし `OUT` をスクラッチに向けてある。`gen_from_dump.py` の
`__main__` は `index.json` を**3 モジュールで**書き直すので、置きっぱなしにすると
51 モジュールの索引を一発で壊せた。

除外していた SGBD とその理由は `tools/sgbd/fitment.py` と **`docs/FITMENT.md`** に移した。
ヘッダに散文で書かれていたせいで、書き忘れた 5 件が理由ごと存在しなくなっていた——
うち 1 件が `ASCMK20` で、前期車の 0x56 が丸ごと落ちていた。

検査側:

| 検査 | 何を見るか |
|---|---|
| `verify_ecu_data.py` | モジュール毎の出力数 == ダンプの `jobCount`、＋ `tools/ecu_data_counts.json` との員数照合 |
| `verify_translation_quality.py` | **`<id>.jobs.json` の `ja` に残った独語**（51 モジュール × 7 区分、`tools/translation_baseline.json` から増えたら失敗） |
| `check_ui_tokens.mjs` | ///M のトークン規則（型サイズ・枠線・行の作法） |
| `check_references.py` | **この文書**（外部 5 件の存在、ダンプ台帳 87 件、出所を名乗る生成物 52 件） |
| `check_term_scope.py` | 族の用語ファイルが、族外の SGBD の識別子を主張していないこと |
| `jobtext/gen_jobtext.py --check` | 高リスク/不可逆ジョブに注意文があること、＋生成物がディスクと一致すること |

---

## 4. 既知の穴

直っていない。踏む前に読むこと。

**(a) 塞いだ。** `extract_telegrams.py` は `public/ecu-data/` に直接書く。

かつては `$SGBD_DUMP_DIR` に書いており、そこからアプリの読む場所へは**人が手で
コピーしていた**。2 つの木がバイト一致していたのは仕組みがあったからではなく、
直近のコピーが正しかったからで、実際 `dsc_e46.telegrams.json` の `module` 欄は
`dsc_mk60` のまま——改名がコピーされていなかった。ダンプ側の 3 ファイルは削除した。

対象は 3 → **51 モジュール**。モジュール一覧は表で持たず `index.json` から読む。

**(a2) `STEUERN_DIGITAL` 族の `kind` はまだ `pulse` と言っている。**
6 ジョブ（LWS5 / SHD46 / SHD46_2 / ZKE5 / ZKE5_S12 ×2）の `STEUERN_DIGITAL` /
`STEUERN_LIN_ASP` は `EIN` という引数を取り、その説明が
`'1', wenn einschalten / '0', wenn ausschalten`——つまり **`0` を送るまで出力は
駆動されたまま**である。IHKA の 38 ジョブは同じ性質を*ジョブのコメント*が述べていた
ので `kind=hold` / `stop_job=DIAGNOSE_ENDE` に直せたが、こちらの根拠は**引数の
コメント**にあり、`classify()` は引数の名前しか受け取っていない。

危険度と対象読者は直っている（`high` / `technician`、`_drives_unbounded_set`）。
残っているのは「押せば終わる」という `kind` の表示だけ。

**配管は要らない、と実測で分かった。** 引数コメントは既に出荷物に載っている——
`<id>.jobs.json` の `texts[arg.comment].de` がドイツ語原文をそのまま持っており、
`jobOps.operationFor()` は TypeScript 側でプロファイルを読んでいる。だから step 47
（ACTUATOR の実行様式を `op` から導く）は、Python 側に何も足さずにこの判定ができる。
`classify()` に引数コメントを渡す改造は**不要**。

7 件目の `ZKE5_S12.STEUERN_LIN_SZT` は `EIN` が 1/0 ではなく `'auf'` / `'zu'` /
`'maut-auf'` という名前を取るので、同じ規則では直せない。

**やってはいけない読み替えが 1 つある。** DSC_E46 / ASCMK20 の `STEUERN_DIGITAL` の
第 1 引数 `E_OR_W` は ON/OFF に見えるが、SGBD の説明は
`Einmal = E oder Wiederholung = W`——**一回か繰り返しか**である。`stop_args` に
使えない（`W` は繰り返し駆動で、止め方を SGBD は述べていない）。

**(b) 生成パイプラインは CI で一度も走っていない。**
`.github/workflows/ci.yml` の `data-pipeline` ジョブは `if: false` で無効
（コメント: "enable once `C:\EDIABAS` and the reference catalog are on a runner"）。
`C:\EDIABAS` と #4 はローカルにしか無いので、これは正しい判断だが、**結果として
生成物のドリフトを検知する仕組みが存在しない**。`verify_ecu_data.py` もワークフローに
繋がっていない。
