# E46M3 /// MONITORING

<!-- BEGIN:tsunagi-m — tsunagi-m の scripts/check.mjs --write が書く。手で直さない -->
## TSUNAGI///M

このリポジトリは **E46M3 /// MONITORING**。TSUNAGI///M の MONITORING カテゴリのアプリ（ACW 群）。

- TSUNAGI///M は、ツール（七つのカテゴリのアプリ）、M の土台、土台の上の Mainstay、M の接点でできている（運営者、2026-11-12。七つ目の MANA は 2026-12-21 に足した）。**土台**は、本人・利用権・委任とエンジンの口を、全部の Mainstay に同じ口で出す。本番は `tsunagi-m.pages.dev` で本人・利用権・委任を持ち、m3 は 2026-11-28 からそのクライアント（住所 `m.tsunagi.app` はまだ向けていない）。**Mainstay** は、M の道具を自分の事業で回す会社（今は **m3** と **GREN BLUE**）。m3 に特別な入口は無い。**接点**は二つ：**Matrix** は LLM とツール、**Manifold** は車とオーナーをつなぐ。
- カテゴリごとに PUBLIC 群と ACW 群（AGENTS Co-WORKS）があり、どちらも誰でもサインインせずに使える（運営者、2026-12-02）。見える所では「ACW 版」と呼び、識別子（`preview`、`owner_preview`、`/mcp/works`）は変えない。AI を使える機能（Matrix コネクタ、SYNC、記録の送信）は、MESH で MOROMI を仕込んでサインインした人のもの（利用権 `owner_preview`）。Matrix の public はログイン不要のロジックだけで、Matrix コネクタはその人が開いている ACW 版をその人の AI と動かす。
- 書き込み・フラッシュと、新しい機器の接続の許可は、アプリの画面で人が行う。LLM のツールにしない。画面で一度許可したケーブルのつなぎ直しと切断、ACW 版どうしの切り替えは、オーナーが声で頼めばよい（運営者、2026-10-28）。
- 開発の規範は tsunagi-m リポジトリの Skill で、正本はそこだけ。最初に `tsunagi-m` を読み、その索引から場面の Skill を選ぶ。Claude ではプラグイン `tsunagi-m`、ほかのクライアントでは `../tsunagi-m/skills/<名前>/SKILL.md`（手元に無ければ GitHub の `mushitaro/tsunagi-m`、private）を読む。このリポジトリに Skill の写しを置かない。
- 仕事を終える前に、`tsunagi-m-project` の「終わった、と言える条件」を通す（コード、コメント、README、この AGENTS.md、docs、Skill、法務文書、カタログ、検査、リリース）。
- ずれの検査：`node ../tsunagi-m/scripts/check.mjs e46m3-monitoring`
<!-- END:tsunagi-m -->

BMW E46 M3 を DS2 で読むブラウザ専用ツール。K+DCAN ケーブルに直接話す——デスクトップは
Web Serial、Android は WebUSB（Chrome for Android の `navigator.serial` は Bluetooth の
シリアルポート模倣しか列挙しないので、USB ケーブルはそちらの選択肢に現れない）。
サーバもローカルホストも無い（理由は `README.md`）。

対象は **E46 M3 の 52 モジュール**と、**M3 でない DS2 の E46 の DME 5 つと GS20**（2026-11-11、`fit: nonm3`）。エンジン MSS54 `0x12` / 変速機 SMG II `0x32` から
ボディ・快適装備・AV まで、INPA の E46 メニュー × M3 の装備で列挙してある
（`tools/gen_ecu_data.py` の `MODULES`）。`0x56` は年式で中身が入れ替わる: 前期は
ASCMK20、後期は DSC_E46 で、同時装着は無い。**DSC MK60**（運営者の車の DSC、2026-11-10）だけは
DS2 の回線の上に KWP2000 の形の電文（`B8 29 F1 LL …`、線上の宛先 0xB8・KWP の宛先 0x29）を載せる。
識別と故障の読み取りは、ほかのモジュールと同じく走行中も（運営者 2026-11-12。`packages/monitoring-engine/src/kwpOnDs2.ts`）。
動かすジョブ（作動テスト・油圧・調整・動作モードほか）は、ほかのモジュールと同じく運営者の表に従い、ジョブ自身の
コードが組んで EdiabasLib と一致した電文だけを送る（2026-11-18、`session.ts` の `runByCode`）。答えの形は実車でまだ確かめていない。

Next.js 16 / React 19 / Tailwind v4、`output: 'export'` の静的書き出し。

## まず読むもの

| 知りたいこと | 場所 |
|---|---|
| 外部の参照物がどこにあるか | **`docs/REFERENCES.md`** |
| どの SGBD を載せ、どれを載せないか | `docs/FITMENT.md` ＋ `tools/sgbd/fitment.py` |
| 何を作ってきたか・なぜそう決めたか | `docs/PLAN.md` |
| 診断エンジンと画面の境目、GREN BLUE SUITE への渡し方 | **`docs/ENGINE.md`** |
| 車と例題で自分を育てる仕組み（机・タブ・Matrix） | `docs/AUTONOMY.md` |
| 「実車未確認」で止めない決まり・止めてよい理由の一覧・実車で確かめること | **`docs/NO-STOP.md`** |
| いま何ができて、何が止めるか（コードから生成。AI は `monitoring_capabilities`） | **`docs/CAPABILITIES.md`** |
| ライセンスとデータの出所 | `THIRD-PARTY-NOTICES.md` |
| ///M の意匠体系 | `tsunagi-m-design` スキル（`SKILL.md` だけでなく `references/` も） |

## この repo の決まり

- **診断エンジンは `packages/monitoring-engine`（`@tsunagi/monitoring-engine`）。** リンクのセッション・電文・
  `runGate`・変種・走査・記録の形・練習の車はここで、React も画面も持たない（`boundary.test.ts` が見る）。
  画面（views・文言・facade・ヘッダ）は `src/`。GREN BLUE SUITE も同じエンジンを使うので、エンジンに画面の
  都合を入れない。境目と公開する関数は `docs/ENGINE.md`。
- **karter16 の MSS54 DS2 Tool から移した DS2 の電文の部品は `packages/ds2-core/src/ported/ds2-tool` に置く。** MIT の外で、扱いは
  そこの README。待ち方・聞き直し・立て直し・門は独自で、その外。電文の動きを変えないつもりの変更は
  `node scripts/compare-ds2-core.mjs <前のコミット>` で、送るバイト・時刻・結果が同じことを確かめる。
- **ケーブルと一往復は Mate の写し（`packages/monitoring-engine/src/mate`、`mushitaro/mate-tsunagi`）。** ここで編集しない。
  元を直して `node scripts/verify-mate-sync.mjs --update <clone>`（版は `mate.vendor.json`、照合は `npm run mate:verify`）。
  DS2 の電文の部品は Mate に入れず、`src/link/ds2Peer.ts` が外からつなぐ。待ち時間・送る門・目印は `src/link/carLink.ts`、
  回線の設定は `src/link/cable.ts`。
- **UI は `src/components/ui.tsx` のプリミティブから組む。** 生の Tailwind で行を書き起こさない。
  `DataRow` の主スロットは `HumanName` しか受け取らないので、SGBD 識別子を人間向けの位置に
  入れるとコンパイルエラーになる。これは規約ではなく機構。
- **ジョブの行は、画面と AI で一つ（2026-11-29、PR 4）。** どのジョブがどのタブの行かは `src/lib/surface.ts` の
  `placeOf` 一箇所（行が無いのは書き込み・安全装置・アプリ自身の電文・イモビの同期の四つだけ）。行は `src/lib/rows.ts` の
  `rowsOf()` が組み、各タブ（`components/JobRows.tsx`、`ui.tsx` の `ValueRow`・`PickReadRow`・`OutputRow`・`StepRow`）と
  `monitoring_status` の `rows` が同じものを読む。行の「走行中も・停車中・理由」は押したときと同じ門の答え。絞り込みは
  MAIN の頭の一つの欄で、AI の `monitoring_status` / `monitoring_display` の `filter` も同じ `matchesFilter`。
  チャンネルの名前（`module:JOB:RESULT`）は変えない。`scenarios/e2e/31-rows-screen-status.mjs` が画面と status を突き合わせる。
- **枠線は領域と領域の**間**の罫**。物の周りを囲まない（`border-b/-t/-l/-r` は可、裸の `border` は不可）。
- **「実車未確認」で止めない（運営者 2026-11-26）。** 「実車未確認」「推定」「未検証」は出所を言い添える言葉で、
  送る・作る・開ける・取り込むのを止める理由にしない。送る直前に止めてよいのは `docs/NO-STOP.md` §2 の閉じた一覧
  （停車・電圧とエンジンの状態の実測、読み返しと「いいよ」、電文の一致、IDENT が言う別のモジュール、運営者の表の
  「出さない」と取り下げ、一度に一つ）だけで、ほかの理由の門を足さない。実車で確かめることはアプリが台帳に自分で
  記録し、人の手順にしない。開発の AI も「実車で確かめていない」を理由に作業を止めず、模擬で確かめて PR にする。
  止まったときは、同じ番で次の手（誰が何をすれば進むか、開発への依頼）を出す。
- **実車に何を送るかは、運営者が項目ごとに決める。** 「実車に送るのは読取だけ」の決まりは運営者が廃止した
  （2026-11-14）。項目ごとに、いつ（走行中も／停車中だけ）・どこまで（実行／画面に表示だけ／出さない）・
  誰が始めるか（画面の人／AI も）を運営者が決め（2026-11-15、`packages/monitoring-engine/src/policy.ts` の
  `OWNER_DECISION`。項目の性質は `natureOf` が SGBD の名前と分類から判断し、書き込みの名前のものは必ず書き込み）、
  その表に従う。判断する場所は `packages/monitoring-engine/src/runGate.ts` の `mayRun` 一箇所で、ここを迂回する経路を
  作らない。部品を動かすものは、停車中に、画面の確認のあとで、`permitFor` の許可をつけて送る。練習はビルドが
  全項目を模擬実車で本物の送る道に一度ずつ流して済ませ（`src/lib/practiceEveryItem.test.ts`、運営者 2026-11-26）、
  端末ごと・項目ごとには求めない。リンクは許可がその電文そのものかを確かめ、送る直前に車速・電圧（12 V 以上）・
  SGBD が言うエンジンの状態を測る（`session.ts` の `preflightRun`）。一度に一つ、時間切れで止める（`useActuatorArming`）。
  実車での実行は台帳に残る（`recordVehicleRun`）。SMG II の手順は `mayRunProcedure`（状態の問い直しは
  測り直さない `follow` の許可）。M3 でない E46 では、停車・電圧・エンジンをその車の DME 自身のジョブで測り、
  その車で一度 0 より上を見た車速だけを停車の証にする（`readDmeState`）。
- **モジュールには、そのモジュール自身の SGBD が送るものだけを送る。** 宛先は送るたびに名前で
  言う（`link.to(address)`）。ジョブのコードが別のモジュールのアドレスへ送るもの（DSC の舵角の較正 → 0x57 の舵角センサ、
  DME の ECU_CONFIG → 0x32 の変速機、ナビ → 0x3B の表示部）は、`packages/monitoring-engine/src/otherAddress.ts` の表にあり、
  そのアドレスの IDENT が表のモジュールだと言うか、規則の無いアドレスなら IDENT に答えたときだけ送り、読み返しが
  送り先を言う（運営者の決定 D1、2026-11-29）。イモビの同期（0x44）と、その DME 側の EWS の初期化（DS2 の命令 0x6c、`runGate.ts` の `sendsEwsInit`）は出さない。IDENT・消去・ハートビートは `packages/monitoring-engine/src/moduleProtocol.ts` が
  そのモジュールのテレグラム表から完全一致で取る。故障読取は、そのモジュール自身の FS_LESEN ジョブを
  アプリの中で動かして進める（`packages/monitoring-engine/src/sgbd/faultRead.ts`。運営者 2026-11-13）：ジョブが組む電文を
  一つずつ `runGate` の `mayJobSend`（このモジュール宛て・読取か、エアバッグが自分のジョブで先に送る
  ログインだけ）に通して送り、答えをジョブに返す。項目はジョブ自身の文で出る。ジョブが無いときは表の電文。
  表の電文の答えは、MSS54 は専用の解読器、ほかはそのモジュール自身の SGBD の故障読取のコード（`sgbd/results.ts`）で読む。
  そのコードが無いモジュール（非 M3 の DME・GS20 ほか）は、そのモジュール自身の SGBD の FS_LESEN が読む場所から読む
  （`faultLayouts.ts`、`tools/sgbd/gen_fault_layouts.py` が EDIABAS の模擬で確かめた `fault-layouts.json`）。実車未確認と
  画面と報告が言い、生のバイトは答えとして残す。それ以外はバイトのまま。どの読み方の故障も `packages/monitoring-engine/src/faultEntry.ts` の一つの形（何が・今か過去か・いつ・条件・何回・印）にし、
  画面は DIAGNOSIS・ALL MODULES・MEMORY とも `src/views/shared/FaultEntries.tsx` で描き、AI には `describeFault` の同じ形で渡す。
  重要度は作らない（SGBD が言う印だけ。運営者の決定 D5、2026-11-29）。バイトは畳むが、記録と答えからは落とさない。
- **どのモジュールがいるかは、そのアドレスの IDENT が決める。** 一覧は E46 M3 のもので、非 M3 の E46
  では同じアドレスに別のモジュールがいる（0x12 に MS43、0x32 に GS20）。共通の IDENT（`<addr> 04 00`）の
  答えから、グループファイル（`D_00xx.grp`）と同じ選び方で SGBD を選び（`packages/monitoring-engine/src/variants.ts`、規則は
  `tools/sgbd/gen_variants.py` が作り EDIABAS 自身の選び方と突き合わせる）、このアプリが載せている
  SGBD に当たったときだけ、そのモジュールの電文を送る。0x12 が MSS54 と答えた車（M3）では、規則の無い
  アドレスは M3 の装備として扱う（DSC MK60 もこのときだけ読む）。それ以外の車では、変種の分からないアドレスは「?」で、IDENT のほかは
  送らない。`CarLink.setSendGuard` が全経路の最後の砦。推測で変種を決めない。規則は 0x12（D_0012）・
  0x32（D_0032）・0x80（D_0080。診断インデックスを BCD の数として範囲で選ぶ）。
- **VIN はメーターから一度だけ読む。** 全モジュールの読取で、0x80 の IDENT が KOMBI46・46R を選んだときだけ、
  そのメーター自身の `80 05 02 02`（AIF ブロック 2）を送り、VIN の下 7 桁の文字だけを走査の `vin` に置く
  （`packages/monitoring-engine/src/clusterVin.ts`。17 桁はメーターに無い。実車未確認）。答えのバイトは走査の結果・台帳・AI の返り値に入れない。
  VIN を返すほかのジョブ（その SGBD が VIN と名付ける結果を返す 74 件、`vin.ts`）も、画面には下 7 桁だけで、
  答えのバイトは `>_`・台帳・CO-WORK・記録・e2e の報告に残さない（リンクが伏せる。`session.ts` の `vinJob`）。
- **止まっているかは実測する。** `mayRun` は motion を必須で受け、停車中だけのものは送る直前に DME の
  車速（M3 はブロック 19、ほかの E46 はその DME 自身の車速のジョブ）が 0 のときだけ出る。読めなければ出さない。走行中も送るのは、運営者が決めたもの
  （識別と故障の読み取り、状態の値の読み取り。`policy.ts`）と、オーナーが台帳で認めたもの（`grantMovingOk`）。
  アプリは自分で格上げしない。故障の消去は停車中だけ（誰が始めるかは表）。
- **時刻は `packages/monitoring-engine/src/clock.ts` の `appNow()`。** ナビの時計は 2006・2007 年で起き、走行中に飛ぶ。記録の順序と
  車速の鮮度は、飛ばない時計（ページ内で単調、サーバーの Date で一度だけ合わせる）で測る。
  合わせる前の記録は `loose` で、合わせた時に同じだけ動かす。動かせなかったもの（2026 年より前か `loose`）は
  日付が確かでないものとして、時計の合ったページが見つけた時から 7 日で消す（`packages/monitoring-engine/src/journal.ts` の `expired`）。
  クラウドへ送った CO-WORK の記録で 2026 年より前のものは、サーバーが今に寄せる（`settleUndated`）。
- **アシスタントに届くのは道具の一覧だけ。** Matrix から呼べるのは `src/lib/bridge/tools.ts` の一覧だけで、
  答えは `useMonitoringFacade` が組む。読取・記録の開始と停止・CO-WORK・画面の切り替え・手順を画面に置く・
  保存と送信・TUNER への切り替え。接続は、一度画面で許可したケーブルへのつなぎ直しと切断だけ（記録中は
  止める確認のあと。運営者 2026-10-28）で、選ぶ画面は出さない（`reconnectPermitted`）。AI の三つのモード
  （事後保全・予兆保全・症状。運営者 2026-11-01）のために、全モジュールの故障の読み取り（`packages/monitoring-engine/src/probe/scan.ts`）、
  画面のモジュールの切り替え（DISCONNECT・CONNECT と同じ手順）、任された調査の PROBE の開始も届く。
  PROBE のモード（運営者 2026-11-02）では、セッションを開く・始める・引き継ぐ（NEW SESSION・NEXT）ことと、
  ボードに部品を置くこと（値はタブが描く）。データログのチャンネルを選び、記録の中身を読むことも届く
  （運営者 2026-11-04）。
  IDENT の規則が無いアドレス（0x56 ほか）にどのモジュールが付いているかを、オーナーの言葉で記録すること
  （`monitoring_variant`。画面の ACTUATOR の選択と同じ所に車ごとに残る。何も送らない。運営者 2026-11-26）。
  作動テスト・手順・調整・消去・書き込みを AI が始められるかは、上の運営者の表の「誰が」で決まる
  （2026-11-16 に書き込みと安全装置のほかは「AI も」）。口は `monitoring_actuate`（一つのジョブ）と
  `monitoring_procedure`（SMG II の手順）で、画面と同じ関門・測定を通る。新しい機器の許可は画面の人。
- **送る電文は、ジョブ自身のコードが組み、EdiabasLib が同じものを組むときだけ。** 読むジョブも同じで、拾った字面
  だけでは送らない（運営者の計画 2026-11-29。何も送らない INFO の類はアプリが答え、名前は読むのに電文が読む形で
  ないものは動かすジョブと同じく停車中に読み返して送り、名前は動かす側でも電文が全部読むものは読み取りとして走行中も送る。
  読む形かは、命令のバイトがそのモジュール自身の SGBD で読むものか（`runGate.ts` の `ownReadControls`）で見る）。動かすジョブは、値を
  取るものも取らないものも、2 通以上送るものも、そのモジュール自身の SGBD のコード（`sgbd/vm.ts`）で組み、
  `job-frames.oracle.json`（`tools/sgbd/gen_job_frames.py` が EdiabasLib の模擬で値の組ごとに記録）と一致した
  ものだけを開く（`sgbd/agreedFrame.ts`。数は、比べた値のあいだが全部一致したときだけ）。2 通以上のものは
  リンクがジョブを動かし、比べた電文の順のものだけを送る（`session.ts` の `runByCode`）。表で「実行」なのに
  動かない項目は `npm run coverage:runs` が一覧に出し（SGBD のジョブ名の一覧なのでデータ repo の `run-coverage/` に置く）、
  外の理由の無いものが残れば試験が落ちる（`src/lib/runCoverage.test.ts`）。
- **名前は運営者の言葉・訳案・辞書の順（J4、運営者 2026-11-29）。** ジョブと結果の名前は、運営者が J5 の確認ページで確定した言葉、
  開発の AI が原文から文として書いた訳案（「訳案」の札と出所つき）、生成器の辞書の名前の順で、語を三つ以上「・」でつないだ
  名前は作らず「未訳」と SGBD の名前を出す（`tools/names.py`。名前の表はデータ repo の `labels/<module>.py`、用語集は
  `terms/glossary.py` で運営者が決める）。AI は自分で確定せず、用語集を変えない。検査は `verify_translation_quality.py`。
- **出所を落とさない。** 分類・訳・規定値には `provenance` が付く。分からないものは
  「分からない」と表示する。推定値を実測値の顔で出さない。
- **「できる・できない」はコードから言う（運営者 2026-11-26）。** AI が README や docs を読んで「できない」と答えて
  いたので、道具の一覧・運営者の表・止める理由（`packages/monitoring-engine/src/stopReasons.ts`、`NO-STOP.md` §2）から
  `src/lib/bridge/capabilities.ts` が答えを組み、`monitoring_capabilities` と `docs/CAPABILITIES.md`（`npm run gen:capabilities`）
  の両方に出す。README・docs に、できること・できないことの一覧を手で書かない（そこを指す）。表・道具・門を変えたら
  生成し直す（`capabilities.test.ts` がずれと、廃止した決まりの言い回しが戻ることを止める）。新しい断りは `RUN_BLOCK_STOP`
  の S1〜S7 のどれかに当て、当たらないなら先に運営者が決める。
- **AI が読む手順書（`public/guide`）は、足した分だけ減らす。** `main` に入っている量が上限で、CI が比べる（`node scripts/ai-text.mjs --base origin/main`、設定は隣の `ai-text.json`）。
  増やす時は、運営者の言葉を `approved` に書く。日付と経緯は文に入れない。ある値だけの読み方は、手順書でなく、その値の答えに付ける（`src/lib/datalogQuery.ts` の `noteOf`）。
- **予約スロット**。状態が変わっても再レイアウトが起きないよう、通知行・サブアクション行などは
  空でも高さを保つ。

## 検査

```
npm run lint && npm run typecheck && npm test
node tools/check_ui_tokens.mjs
npm run verify:ported
npm run mate:verify
python tools/check_references.py
python tools/check_term_scope.py
python tools/jobtext/gen_jobtext.py --check
python tools/verify_ecu_data.py
python tools/verify_translation_quality.py
npm run build:e2e && npm run e2e          # デモテスト（下）
```

**デモテスト**（`tools/e2e/run.mjs`、`scenarios/e2e/*.mjs`）は、本物のアプリを PRACTICE の模擬実車
（`packages/monitoring-engine/src/practiceCar.ts`：後期 E46 M3 SMG II、DSC、ナビ。故障と車速をシナリオが変える）で動かし、
アシスタントの道具（`src/lib/e2e.ts` の口、テスト用のビルドだけが持つ）で操作して、各段階の想定する反応を
確かめる。PRACTICE を入れずに CONNECT から通すのは S43〜S46（`_cable.mjs` がブラウザの Web Serial と
WebUSB の代わりをし、車の側は模擬の車。画面の操作だけで、値が画面に戻るまでと、失敗が画面の言葉になるまでを見る）。
報告は `e2e-report/`。ACW 版への配信の前に毎回回り、一つでも落ちたら配信しない。
画面や道具を変えたら、シナリオを足すか直す。

**設計と比べる検査**（`npm run e2e:design`、`scenarios/design/d*.mjs`、運営者 2026-11-30）は、運営者が OK した画面の
設計（キャンバス v20。絵はデータ repo の `design/v20/`）の盤ごとに、盤が描く部品が描く場所にあるかを確かめ、報告
（`e2e-report/design/`）に盤の絵と撮った画面を並べる。e2e は動きと文字を見るが、並びと形は見ないので、これが無いと
「通ったけれど形が違う」になる。盤を作り終えたら、その盤のシナリオを `scenarios/e2e/` に移し、配信の前の e2e に入れる。
試験の合格の数（計画の合格基準）は、実際の数に合わせて書き換えない。違ったら、差を運営者に出して決めてもらう。

`check_references.py` は開発機（`C:\EDIABAS` ほか）の参照物を検査するので、クラウドでは落ちる。
クラウドのセッションは `.claude/hooks/session-start.sh` が隣の `E46M3-Monitoring-data` から
データを置き、それ以外の検査はそこで回る。

`public/ecu-data/*.json` と `packages/ds2-mss54/src/*.generated.ts` は**生成物**。
手で直さず、`docs/REFERENCES.md` §3 の表にある生成器を回す。

## デプロイ

Cloudflare Pages の `e46m3-monitoring-preview`（ACW 版）ひとつだけ。ゲート（`functions/_middleware.ts`、m3 の
`tools/owner-gate` の複写）は `GATE_MODE=open`（`wrangler.jsonc`、運営者 2026-12-02）で、アプリは誰にでも開く。
`ecu-data/`（BMW SGBD 由来＋逆コンパイル由来。`THIRD-PARTY-NOTICES.md` §3）・`review/`・`/api/*` は、m3 が
`owner_preview` を確かめたオーナーだけに渡し、ほかは 401（`_middleware.ts` の `OWNER_ONLY`）。サインインしていない人には
何も送らない：送る道は `src/lib/sync/ownerApi.ts` 一つで、表を読む前は `src/lib/ecuDataAccess.ts` がゲートに問う。
Service Worker は表を、最初の一つが本物のときだけ入れる（`scripts/sw.template.js`）。`scenarios/e2e/37-acw-visitor.mjs` が
サインインしていない人の画面と、表と API への問い合わせが 0 なことを見る。
Access の内側にあった旧本番 `e46m3-monitoring` と staging の `e46m3-diagnosis` は 2026-10-02 に
削除した。GitHub Pages は採らない。`npm run deploy`。デプロイ後はビルドログではなく**配信物**を確認する。

**版は TUNER と同じ形（運営者 2026-11-29）。** `package.json` の `version`（`src/lib/version.ts` の `APP_VERSION` と
同じ数。`versionLabel.test.ts` が見る）を、アプリが変わる配信のたびに上げる（新しいものは minor、直しは patch）。
PR とリリースの題は版で始める（「0.2.0 — …」）。画面は「V0.2.0 β」と書く。配信ごとの番号（`scripts/build-id.mjs`）は
版ではなく、文書の `build-id` に置いて、新しい版の知らせと診断が読む。
