# 診断エンジン — `@tsunagi/monitoring-engine`

> **開発者向けの文書。** 車の操作で AI ができること・止める理由は、`monitoring_capabilities`（＝[`docs/CAPABILITIES.md`](CAPABILITIES.md)、コードから生成）が答える。ここと食い違ったら、そちらが正しい。

E46M3 /// MONITORING の診断エンジンを、画面から切り離した部品。この文書がエンジンと画面の境目の正本。

## 1. 何のために（運営者 2026-11-11）

- MESH に出す **E46M3 /// MONITORING**（このリポジトリ）と、GREN BLUE の管理アプリ **GREN BLUE SUITE**
  （`mushitaro/tsunagi-gren-blue-private`）は、入口（UX・UI・URL・ブランド）を分ける。どちらにも
  「E46M3 か E46 か」を選ぶ操作を置かない。
- GREN BLUE SUITE は一つの入口で MONITORING と MAINTENANCE を切り替えて使う。**SUITE が使うのはこの
  エンジンだけ**で、画面は SUITE が自分で持つ。
- 更新は、運営者がこのリポジトリの main に入れると、各 Mainstay のリポジトリへ「エンジンの版を上げる PR」が出る（§6）。
  Mainstay の必須のチェックが通れば入り、壊れた組み合わせは店に届かない。M は Mainstay の main に直接書かない。

エンジンを切り出しても、E46M3 /// MONITORING の画面・URL・操作・車に送るものは一つも変わらない。

## 2. 境目

### エンジン（`packages/monitoring-engine/src/`）

`src/lib/<path>` から **同じ相対パスのまま** `packages/monitoring-engine/src/<path>` に移した（`git mv`。
開いている PR は、同じファイルの新しい場所に当たる）。

| 役目 | ファイル |
|---|---|
| リンクのセッション（React を持たない核）。送るガード・停車の事前読取・IDENT による変種の確認・走行の境目・ハートビートの判断 | `link/session.ts`（`src/hooks/useDs2Link.ts` から移した）、`link/types.ts` |
| 薄い React のフック（`@tsunagi/monitoring-engine/react`） | `react.ts` の `useLinkSession` |
| 電文の台帳と送るかの判断 | `telegrams.ts`、`moduleProtocol.ts`、`kwpOnDs2.ts`、`policy.ts`、`runGate.ts`、`stopReasons.ts`、`actuationGate.ts`、`ledger.ts`、`vehicleState.ts` |
| SGBD の分類を読む（`classify.py` の結果） | `ecuCatalog.ts`、`jobOps.ts`、`humanName.ts` |
| 変種の選び方 | `variants.ts`、`identity.ts` |
| 全モジュールの走査、故障の読み・解読 | `probe/scan.ts`、`probe/modules.ts`、（PROBE の実行器）`probe/executor.ts`・`plan.ts`・`criteria.ts`、（ランの比べ・計画の版の項目・値の広がり）`probe/compare.ts`・`items.ts`・`runStats.ts`・`runTiming.ts`、（ライブ値の基準と判定）`probe/standards.ts`、（PROBE の盤の部品とグラフ）`probe/board.ts`・`graph.ts` |
| 各モジュール自身の SGBD のジョブを動かす：故障読取 FS_LESEN を実車相手に進める・答えを値と単位に読む・データログの値（`<id>.results.json`。main の #48〜#58 で入り、ここに置いた） | `sgbd/vm.ts`、`sgbd/results.ts`、`sgbd/faultRead.ts`、`sgbd/logChannels.ts`、（答えにあって SGBD が名付けない値：メーターが受けた CAN 0x545 のオイル量）`sgbd/canMessage.ts`、（何通かに分けて送る読み取りを、1 サンプルで全部送って読む：メーターの油圧スイッチ、DSC_E46 のセンサほか）`sgbd/sequenceRead.ts` |
| MSS54 以外の故障コードの読み方（各モジュール自身の SGBD が読む場所。`fault-layouts.json`、実車未確認）。ジョブのコードが無いモジュール（非 M3 の DME・GS20 ほか）で使う | `faultLayouts.ts` |
| 故障の一つの形（六つの問い、要望 #14・PR 5）。四つの読み方を同じ `FaultEntry` に | `faultEntry.ts` |
| 記録の形 | CO-WORK の記録の決まり（2026-11-30、GREN BLUE SUITE の頼み §7.2 の 3）`entryProblem`・`addProblem`・`mergeEntries`・`liveMandate`・`currentPlan`・`nextPlanVersion`・`versionProblem`・`statusOf`・`openAsks`・`notebookLine`・`runnablePlan`・`NOTEBOOK_LIMITS`・`STALE_PLAN`（型 `NotebookEntry`・`NotebookBody`・`InvestigationMode`）、時計の寄せ `shiftEntry`・`settleUndated`・`retimed`、PROBE のセッション `probeSessions`・`describeSession`・`lineage`・`nextSession`・`formOf`（型 `ProbeSession`・`NextRefusal`）。純粋な関数で、端末の保存（`notebook/store.ts`）は画面の側。`journal.ts`、`sync/session.ts`、`investigation/readRecord.ts`、`investigation/redact.ts`、`logText.ts` |
| 点検報告 `e46.intake-check.v1` の形と組み立て、メーターの VIN の下 7 桁 | `intake/intakeCheck.ts`、`intake/build.ts`、`clusterVin.ts` |
| 練習用の車（PRACTICE） | `practiceCar.ts`、`practiceEcu.ts` |
| 時計 | `clock.ts` |
| 非公開データの受け取り口 | `ecuData.ts`（§4） |
| 試験の道具（入口には入れない。`/testing/*`） | `testing/shipped.ts`、`testing/variantFixture.ts` |

通信は四つに分かれている。

| 受け持ち | 場所 |
|---|---|
| ケーブル（Web Serial / WebUSB）と一往復（順番、待ち、聞き直し、立て直し、残った答えの帳面） | `src/mate/`（TSUNAGI///Mate の写し。版は `mate.vendor.json`、照合は `npm run mate:verify`） |
| DS2 の電文の部品（枠、照合、ログイン） | `packages/ds2-core/src/ported/ds2-tool`（karter16 の MSS54 DS2 Tool から。MIT の外） |
| 二つのつなぎ目（枠の口、答えの見分け、目印） | `link/ds2Peer.ts`、KWP2000 の形は `kwpOnDs2.ts`、速い測定は `sgbd/nativeMeasurement.ts` |
| このアプリの待ち時間・送る門・止める時の順番・回線の設定 | `link/carLink.ts`、`link/cable.ts` |

待ち時間は前のリンク（`packages/ds2-core/src/link.ts`）が実車で測った値をそのまま渡す。前のリンクとケーブルのクラスは、
試験と、同じかを比べる相手として残してある。MSS54 の表と解読は `packages/ds2-mss54`。

**遅れて届いた答え。** DS2 の答えは、どのブロック・番地・ジョブの答えかを言わない。そこで、要求が失敗した後だけ、同じ
モジュールへ次を送る前に、答えを取り違えようのない電文（目印：接続確認 `9E`、空の答えでは区別できないときはそのモジュールの
IDENT）を送り、その答えが来るまでに届いたものを捨てる。どちらもアプリが前から送る電文で、`setSendGuard` を通る。すべての
答えが来る間は何も足さない。目印の分からないアドレスは前と同じに聞き直す。
止める電文のある開始（作動テスト）と故障の消去は、二度届いても結果が同じなので、答えが無ければ読み取りと同じに自分で
聞き直す（運営者 2026-12-30）。止める電文の無いもの（一度だけ動く、数だけ進む）と手順は一度だけ送り、送り直さない。
聞き直しても答えの無かった開始には、その停止を続けて送る。停止は目印を待たずに出し、前の答えが残りうるときは、目印の後に
もう一度送った停止の答えを数える。前の要求が線から何も戻らなかった時は、動かす電文の前に一度聞いて、答えた時だけ送る。

**答えの後の休み（`link/carLink.ts`）。** 一つの回線を全部のモジュールが聞いていて、別のモジュールの答えの直後に
出した要求は聞き落とされる（運営者の車、2026-11-28〜12-30 の走行：DME の次に SMG II かメーターを読む PROBE で、周の 57〜73 % が
2 秒の時間切れを待っていた。DME か SMG II へ続けて聞く時は一度も落ちない）。ほかのモジュールは、自分の答えの直後の要求も聞き落とす（2026-12-30 の実車：
IDENT の直後に聞いたメーター・ボディ電装・エアバッグ・舵角センサの故障が読めなかった。間が 0 ms で 16 回中 0 回、40 ms で 16 回中 16 回届いた）。
そこで、前と違うモジュールへ送る時と、DME と SMG II のほか（`PROMPT`）へ送る時は、最後の交信が
終わってから 50 ms（`REST_MS`）空くまで待つ（待つのは Mate の `restBehindAnotherMs` と `restMs`、数と延ばす決まりはこのアプリ）。止める電文も同じだけ待つ。待たないと聞き落とされて、答えの無い 2 秒を待つことになる。答えの計算や画面の時間はその中に入る。それでも聞き落としたモジュールは、次から
100・200 ms と延ばす。BMW の SGBD が電文の間に置く時間は 25〜100 ms。50 ms で足りるかは実車で未確認で、PROBE のランの
`timing.line`（聞き落としの数、相手を替えた時の休みの数、延ばした先）に出る。

**ランの内訳（`probe/runTiming.ts`）。** PROBE は、周の間隔、読み取りごとの往復、値の計算（`decode`）、画面（`page`）の時間を測り、
ランの `timing` に残す。`monitoring_run_overview` が返す。入るのは時間と回数だけ。車速（ブロック 19）は、停車中だけの段や読み取りが
あるか計画が求めた周では毎周、そうでなければ 2 秒ごとに読む。DATALOG も同じ。

### 画面に残したもの（`src/`）

- views、components、ヘッダ・メニュー（`src/components/shell/`）、文言（`src/lib/i18n/`）。
- Matrix の facade（`src/hooks/useMonitoringFacade.ts`）と橋渡し（`src/lib/bridge/`）。アシスタントが
  届くのは今までどおり画面の操作まで。
- `src/hooks/useDs2Link.ts`：エンジンの `useLinkSession` に、ページだけができることを足す薄い層
  （記録中の離脱の警告、画面を点けておく、隠れたことの記録、隠れて休んでいるときにケーブルを放す）。
  返すものは前と同じ形。
- M3 だけの機能の画面：作動テスト・調整・手順（`actuatorArgs`・`argFrame`・`procedure*`・`wizardSteps`・
  `smg2Workflows`・`adaptationReset`・`dscHydraulics`）、PROBE の盤・セッション
  （`runStore`・`boardStore`。セッションはエンジンの `probe/sessions`、比べはエンジンの `probe/compare`・`items`・`runStats`、盤の部品とグラフはエンジンの `probe/board`・`graph`）、CO-WORK
  の端末の保存（`notebook/store.ts`。記録の決まりと時計の寄せはエンジンの `notebook/rules`・`notebook/clock`）、調査の委任（`investigation/share.ts`）、SYNC（`sync/` のうち `session.ts` 以外）、
  ファイルを渡す `download.ts`（文の形はエンジンの `logText.ts` を再輸出）。
- 故障の画面の部品（`src/views/shared/FaultEntries.tsx` の `FaultEntries`・`FaultEntryRow`、2026-11-29）と、故障を人の言葉にする `src/lib/faultWords.ts`（`describeFault` は AI の答えの形）。DIAGNOSIS・ALL MODULES・MEMORY が同じ部品で、エンジンの `FaultEntry` を六つの問い（何が・今か過去か・いつ・条件・何回・印）で描き、バイトは畳む（`Fold`）。GREN BLUE SUITE には `@tsunagi/monitoring-ui/instruments` から出す。
- ジョブをどのタブの行にするか（`src/lib/surface.ts` の `placeOf`）と、その行（`src/lib/rows.ts` の `rowsOf`。
  2026-11-29）。タブは画面の言葉なのでエンジンに入れない。エンジンが言うのは性質（`natureOf`・`decisionFor`）と門の
  答え（`mayRun`・`mayActuate`）で、GREN BLUE SUITE は同じ性質から自分の画面に置く。

### 境目を守るもの

- `packages/monitoring-engine/src/boundary.test.ts`：エンジンは `@/…` も、パッケージの外への相対パスも
  import しない（GREN BLUE には私たちの `src/` が無い）。外は `@tsunagi/ds2-core`・`@tsunagi/ds2-mss54` だけ。
  `src/mate` は外の何も import しない。React を import するのは `react.ts` だけ。試験の道具は入口に入れない。
- `.github/autonomy.json` と `CODEOWNERS`：車に何を送ってよいかを決めるファイル（`policy.ts`・`runGate.ts`・`ledger.ts`・
  `actuationGate.ts`・`vehicleState.ts`・`variants.ts`）は人の承認（`autonomy:human`）で、自律ループは自分でマージできない。
  エンジンのほかのファイルは、運営者の 2026-11-13 の決まり（CI が通れば自動で取り込む）に従う。GREN BLUE に届くのは、
  Mainstay の側の必須のチェックが通った版だけ（§6）。

## 3. 公開する関数（入口 `@tsunagi/monitoring-engine`）

主なものを役目ごとに。全部は `src/index.ts`（各ファイルの `export *`）。

| 役目 | 名前 |
|---|---|
| リンク | `LinkSession`（`connect`・`reconnectPermitted`・`disconnect`・`readIdent`・`readFaults`・`readAdaptations`・`runRead`・`clearFaults`・`startLog`・`retuneLog`・`stopLog`・`startProbe`・`scanAll`・`readVehicleState`・`heartbeat`・`releaseWhileHidden`・`clearLog`・`clearError`・`lastError`・`lastNotSent`・`subscribe`・`getSnapshot`・`setTarget`・`setHandlers`・`dispose`）、`KEEP_ALIVE_INTERVAL_MS`、型 `LogRetuned`・`LinkSnapshot`・`LinkHandlers`・`LinkState`・`LinkMode`・`CommsLogLine`・`LiveSample`・`JobRunResult`・`AdaptationRead`・`RawFaultRead`・`LinkFailure`・`ParkedObservation` |
| 送らなかった理由の形 | `lastNotSent()` が返す `NotSent`（`reason`：`link` 車の状態が測れなかった・`moving` 0 km/h でない・`voltage` 電圧・`engine` エンジンの状態が SGBD の求めと違う・`permission` 許可がその電文でない。`measured` にそのとき測った車速・電圧・回転数）、`NotSentError`・`notSentOf`。門（`mayRun`・`mayActuate`）の断り（練習がまだ・表で出さない等）はリンクに来る前の `{ allowed: false, reason }` で返る |
| 線が切れた | `LinkSnapshot.lineLost`：モジュールが心拍に `LINE_LOST_BEATS` 回続けて答えない（何かが動いている間は、答えの無い操作も数える）。最初に答えた心拍で戻る。心拍はそのモジュールの keep-alive、無いモジュール（SMG II・DSC）は何かが動いている間（`setWatch`）だけ自分の IDENT。IDENT が別のモジュールと決めたアドレスには打たない。`LinkSnapshot.notSent` は `lastNotSent()` と同じ形を画面に渡す。`lastGasp(stopHexes)` はページが閉じるときに止めの電文を transport に直接書く（待たない・測らない。止めは常に送る） |
| React（`/react`） | `useLinkSession({ target, onFailure?, onObserved?, onRead? })` → `{ session, snapshot }` |
| 非公開データ | `configureEcuData`、`readEcuData`、`fetchEcuDataFromPage`、型 `EcuDataLoader`・`EcuDataResponse` |
| カタログ | `loadEcuIndex`、`loadEcuCatalog`、`label`（名前の無いもの〈J4 の未訳〉は SGBD の名前で呼ぶ。2026-11-29）・`nameStatus`・型 `NameStatus`・`NameSource`（`CatalogJob.names`・`CatalogResult.ja/en/names`：名前の出所。`confirmed` 運営者の言葉・`draft` 開発の AI の訳案・`machine` 辞書・`none` 未訳。J4、PR 7）・`text`・`description`、`jobIndex`、`jobRiskOf`、`verdictFor`、`facetCounts`、`humanName` |
| 電文 | `loadTelegrams`、`loadAgreedTelegrams`、`loadProtocolTelegrams`、`otherAddressFor`、`otherAddressesOf`、`othersOf`、`bestTelegram`、`moduleProtocol`、`noProtocol`、`hasIdent`、`hasFaultRead`、`mayTryFaultRead`、`kwpFrameOf`、`kwpExchange`、`parseDtcsByStatus` |
| 送るかの判断 | `mayRun`、`mayRunProtocolRead`、`mayJobSend`、`telegramBytes`、`clearFaultsCommand`、`READ_ONLY_CONTROLS`、`isReadOnlyControl`、`ownReadControls`、`learnReadControls`、`frameReadsInJob`、`mayActuate`、`whyNotSendable`、`permitFor`、`stopPermit`、`permitCovers`、`actuationTerms` |
| 運営者の決定 | `OWNER_DECISION`、`OWNER_RULES`、`natureOf`、`decisionFor`、`isReadNature`、`NATURES`、`MIN_RUN_VOLTAGE`、`DEFAULT_RUN_TIMEOUT_S` |
| 能力の答えと断り（2026-11-27、GREN BLUE の頼み 2-1・2-2） | `moduleRoster`・型 `ModuleCapability`（`chosenBy`：`ident`・`profile-default`・`owner`・`ident-only`）、`ownerRules({ stopTool, wordsArg })`、`assistantMay`・`assistantLine`・`assistantLineJa`・`ownerTable(toolsFor)`、`stopList`・`refusalKinds`、`refusal`・型 `Refusal`・`RefusalKind`。道具の名前は持たず、使う側が渡す（ACW は `monitoring_*`、SUITE は `maintenance_*`）。ACW の `monitoring_capabilities` と `docs/CAPABILITIES.md` はこれで組む |
| SGBD のジョブ | `loadSgbdResults`、`runSgbdJob`、`decodeRead`、`decodeFaultRead`（ジョブのコードで故障の答えを読む）、`readFaultsByJob`、`hasFaultJob`、`moduleLogReads`・`moduleChannels`・`moduleLogGate` |
| 台帳 | `EMPTY_LEDGER`、`recordParkedObservation`、`recordClear`、`grantMovingOk`、`mayReadWhileMoving`、`applyKillList`、`fetchKillList`、`mayRunOnVehicle`、`recordPracticeRun`、`hasPracticed`、`recordVehicleRun` |
| 車の状態 | `vehicleStateFrom`、`motionOf`、`VEHICLE_STATE_MAX_AGE_MS` |
| 変種 | `loadIdentity`、`loadVariantRules`、`fittedFrom`、`isM3`、`mayModuleBeSent`、`frameVerdict`、`commonIdent`、`isCommonIdent`、`DME_ADDRESS` |
| 走査 | `loadScanTargets`、`scanTargets`、`runScan`、`scanCounts`、`ALL_MODULES` |
| 速度源 | `SPEED_SOURCES`、`usableSpeedSource(dmeModuleId)`（M3 は MSS54 のブロック 19。非 M3 はその DME 自身の車速のジョブで、その車で一度 0 より上を見たら停車の証になる。`LinkHandlers.speedSourceSeen`・`onSpeedSourceSeen` で端末が覚える。2026-11-26） |
| 故障の読み方 | `loadFaultLayouts`、`decodeByLayout(layout, reads)` → `DecodedFault[]`（`{ code: '0x2A', count, present }`）。読取の `RawFaultRead.decoded`、走査の `ScanResult.faults` に入る |
| PROBE | `runProbe`、`probeBlocks`、`loadProbeModules`、`judge`、`stepsProblem`・`judgesProblem`・`hypothesesProblem` |
| ランの比べ（前と後、2026-11-28、GREN BLUE SUITE の頼み §7.2 の 3） | `compareRuns`・`trend`・`channelStats`・`runRef`（型 `Comparison`・`RunRef`・`ChannelStats`）、計画の版の項目 `formItems`・`diffForms`・`judgeKey`・`measures`（型 `Form`・`ItemDiff`）、値の広がり `runStats`。純粋な関数で、ランの記録（`ProbeRun`）を渡す |
| 記録を基準と照らす（2026-12-26） | `judgeByStandards(recorded, samples, { from })`・`standardFor(channel)`・`STANDARDS`・`isOutside`（型 `Standard`・`StandardResult`・`StandardVerdict`・`Judged`）。基準は出所を持つものだけで、いまは DME（CSL 0401）と SMG II のプログラムが、故障を記録する値・警告を出す値として持つ定数（`program`）。SGBD と INPA の画面には、ライブ値の合否の境目が無い。境目が何を決めるものかと、記録からは分からない条件は `basis` が言う。範囲内は「故障と判断されない」で、部品が元気という意味ではない。続いた時間や始動のあとの待ちも見るので、`samples` は記録の全部を渡し、見る範囲は `from` で言う。アプリの目安は置かない（運営者 2026-12-26）。基準の無い値は `noStandard` で返す。純粋な関数 |
| PROBE の盤（2026-11-28、GREN BLUE SUITE の頼み §7.2 の 3） | 部品 `PART_KINDS`・`place`・`setShow`・`toggle`・`move`・`emptyBoard`・`partProblem`・`boardLine`・`BOARD_LIMITS`（型 `Board`・`Part`・`PartSpec`・`PartKind`）、グラフ `graphOf`・`readoutsOf`・`READOUTS`・`defaultReadouts`（型 `Readout`・`GraphTone`）。純粋な関数で、盤の保存（`boardStore`）は画面の側 |
| 故障の一つの形（2026-11-29、PR 5。要望 #14） | `faultEntries(source, profile)` → `FaultEntry[]`、`faultSourceOfScan(scanResult)`・`faultSourceOfRaw(rawFaults)`・`faultSourceSize`、型 `FaultSource`（`via`：`mss54-decoder`・`sgbd-job`・`fault-layout`・`kwp-iso14230`）・`FaultEntry`・`FaultCondition`・`FaultName`・`FaultVia`・`PresentFrom`。MSS54 の解読器・モジュール自身の FS_LESEN・`fault-layouts.json`・KWP の `$58` の四つを同じ形にする：何が（`code`・`codeText`・`sgbdText`・カタログの名前 `name` の de/ja/en）、今か過去か（`present`。SGBD が言わなければ `null`、`presentFrom` に出所）、いつ（`when`：走行距離の条件）、条件（`conditions`：組 `set` ごと、カタログの名前と SGBD の名前 `sgbd`）、何回（`count`）、印（`lamp`・`sporadic`・`kinds`）、出所（`via`・`unverified`）。重要度は作らない（運営者の決定 D5）。読みが言ったほかのもの（`other`）は SGBD の名前のまま。名前はカタログ（`EcuProfile`）から引き、無ければ SGBD の独語のまま（推測で訳さない）。画面の言葉にするのは使う側 |
| 記録に故障の読みを残す | `SavedScanModule.source`（その読みの `FaultSource`。名前は開く側がカタログで付ける）と `.reads`（故障の読みの送った電文と返ったバイト。共通の IDENT は入れない。監査 K4）、`SavedSession.rawFaults`（`RawFaultRead[]`）。どれも任意で、前の記録はそのまま読める |
| 記録の形 | CO-WORK の記録の決まり（2026-11-30、GREN BLUE SUITE の頼み §7.2 の 3）`entryProblem`・`addProblem`・`mergeEntries`・`liveMandate`・`currentPlan`・`nextPlanVersion`・`versionProblem`・`statusOf`・`openAsks`・`notebookLine`・`runnablePlan`・`NOTEBOOK_LIMITS`・`STALE_PLAN`（型 `NotebookEntry`・`NotebookBody`・`InvestigationMode`）、時計の寄せ `shiftEntry`・`settleUndated`・`retimed`、PROBE のセッション `probeSessions`・`describeSession`・`lineage`・`nextSession`・`formOf`（型 `ProbeSession`・`NextRefusal`）。純粋な関数で、端末の保存（`notebook/store.ts`）は画面の側。`episodes`、`toSession`、`expired`、`SavedSession`・`FailureNote`・`excerpt`・`isSavedSession`、`ReadRecord`・`readRecordProblem`、`redactText`・`redactHex`・`redactResponse`・`redactDeep`、`logLine`、`datalogCsv` |
| 点検報告 | `buildIntakeCheck`、`intakeCheckReport`（zod）、`INTAKE_CHECK_SCHEMA`、`decodeIdent`、`sha256Hex`、`intakeFileName`、`clusterVinShort` |
| 練習の車 | `practiceCar`、`resetPracticeCar`、`smg2PhydBytes`、`PracticePort`、`practiceBus`、`PRACTICE_SMG2_SAFETY_LEVEL3`（SMG II の故障 0xB2「安全コンセプト レベル3」の FS_LESEN の答え。既定の故障には入れず、`moduleFaults[0x32]` に置いて使う） |
| 時計 | `appNow`、`monoNow`、`advanceClock`（テストだけ）、`learnServerTime`、`isAnchored`、`onAnchor`、`PLAUSIBLE_FROM` |

### 使う側の決まり（GREN BLUE SUITE も同じ）

- **車に送れるのは `LinkSession` の操作だけ。** 送るガード（`CarLink.setSendGuard`）、IDENT での変種の確認、
  停車の事前読取（DME の車速 0。部品を動かすものは電圧とエンジンの状態も）、`runGate` の判断は全部セッションの中にあり、画面からは迂回できない。
- **`clearFaults` は確認しない。** 呼ぶ前に、停車中に、画面で人に確かめるのは呼ぶ側の仕事（このアプリでは
  確認ダイアログ）。送る関数が確認を持つと、確認なしで呼べる関数になるから。
- 走行中の読取を認める（`grantMovingOk`）のは画面の人だけ。アプリもアシスタントも格上げしない。
- **読むジョブも、ジョブ自身のコードが組んで EdiabasLib と一致した電文だけを送る**（運営者の計画 2026-11-29）。
  拾った字面（`confidence: 'single'`）は見せるだけ。2 通以上送るもの・値を取るもの・KWP の形のモジュールのものは、
  リンクがジョブを動かし、門が開けた電文の順のものだけを送る（`session.ts` の `readByCode`）。答えはジョブ自身が読む。
  `runRead` の最後の引数は `readFramesOf(verdict)`。
- **何も送らないジョブ（INFO の類）はアプリが答える。** EdiabasLib もジョブ自身のコードも何も送らず、エラーなく終わる
  ものは、電文が `local: true` で、門は車を測らずに開け（読む性質のものと INFO だけ）、リンクはジョブのコードを
  手元で動かして SGBD の表から答える（`answerLocally`）。INITIALISIERUNG は回線の支度なのでリンクが自分でする。
- **電文が読む形かは、命令のバイトがそのモジュール自身の SGBD で読むものかで見る**（運営者の計画 2026-11-29、監査の穴 3）。
  共通の読み（`READ_ONLY_CONTROLS`）のほか、そのモジュールのジョブのうちそのバイトを送るものが全部読み取りか、読み取りと同じ
  電文でしか送らない（書き込みの前に読むもの）なら、そのモジュールでは読み（`ownReadControls`。0x0E・0x1B・0x08 など）。
  消去・書き込み・作動・手順のバイト（`NON_READ_CONTROLS`）と、診断の開始・終了のバイト（`SESSION_CONTROLS`）は覚えない。
  電文の表を読むとき（`withAgreedFrames` にジョブの一覧を渡す。`loadTelegrams` が渡す）に覚え、門もリンクも同じものを見る。
- **モジュールの決まった電文（IDENT・故障読取・消去・ハートビート・メーターの AIF）は、そのモジュールの表の電文を完全一致で取り、
  表に無いときだけ合意した電文を使う**（`moduleProtocol`。表の写しは `TelegramTable.scraped`）。MSS54 の FS_LESEN は
  合意した電文が無く、専用の解読器で 04 00（件数）と 04 01 を読む。1 回の答えに入るのは 11 件なので、件数に足りなければ続きの番号を聞く（`faultPages.ts`。
  BMW の FS_LESEN_TEXT のコードが組む電文と同じことを試験が見る。続きの読みは実車で未確認）。ジョブの電文は、初めて訊かれたときに合意する（`withAgreedFrames`。
  全ジョブを一度に組み直すと SMG II だけで数秒かかり、つなぐのとページの最初の数秒が待たされる）。全ジョブの電文を一度に読むところ
  （画面と AI の行、`monitoring_catalog`）は `loadAgreedTelegrams` で、`agreeInSlices` が前もって全ジョブを数十ミリ秒ずつ合意し、
  その合間にページを返す（SMG II の FS_LESEN・FS_SHADOW_LESEN はジョブのコードが数百万歩走り、ナビが 20 秒以上黙った。2026-12-17）。
  インタプリタは `pauseEvery` の歩ごとに止まれる（`traceSgbdJobSteps`）。値を取るジョブの組（`agreedCases`）も同じく少しずつ合意する。全モジュールの決まった電文が
  要るところ（識別・全モジュールの読取）は `loadProtocolTelegrams` で、全モジュールのジョブの一覧までは読まない。
- **ジョブのコードが別のモジュールのアドレスへ送る電文は、`otherAddress.ts` の表にあるものだけ**（運営者の決定 D1、2026-11-29）。
  DSC の舵角の較正は 0x57 の舵角センサへ、DME の ECU_CONFIG は 0x32 の変速機へ、ナビは 0x3B の表示部へも送る。合意
  （`exactAgreement`）は表のアドレスを受け、リンク（`readByCode`・`runByCode` の `otherFor`）は送る前にそのアドレスを確かめる：
  規則のあるアドレスは IDENT が表のモジュールだと言うとき（`clearFor`）、規則の無いアドレスは M3 でこの接続の IDENT に
  答えたとき。門は送り先を `actuation.others` に載せ、読み返し（画面の確認と AI の `readBack.alsoTo`）がそれを言う。
  イモビの同期（0x44）は `OTHER_ADDRESS_WITHHELD` で出さない。データに新しい組が出ると `otherAddress.test.ts` が落ちる。
- **EdiabasLib の模擬が時間切れ（EDIABAS_IFH_0009）で止まった実行の先は分からない。** アプリのジョブがその先に新しい電文を
  送るなら合意しない（`IFH_CUT`。走査の数え方では外の理由）。`gen_job_frames.py --recheck` で回し直す。
- **名前は読むのに、電文が読む形でないもの（仮の置き場）は、動かすジョブと同じ道を通る**（運営者の計画 2026-11-29）。
  分類が仮なので、表で一番慎重な行に置く：停車中に、何を送るかを読み返し、画面の確認か「いいよ」のあとで、`permitFor` の
  許可をつけて送る。走行中は出ない。`mayRun` は `mayDrive` に回し、`actuation.provisional` が付く。AI は `monitoring_actuate` で始める。
- **名前は動かす側でも、電文が全部読むものは読み取りとして送る（仮の置き場）。** 「分類が仮の行は、読む電文なら走行中も」。
  EdiabasLib の模擬が最後まで走った（`OKAY`、`endedOkay`）ものだけで、条件で止まったもの（ペダルを踏んでいないなど）は
  先に確かめる電文しか送っていないので数えない。消去は何を送っても消去。書き込み側に分けられていた読取（`r_misc`）も走行中も。
- **VIN を返すジョブ**（その SGBD が VIN と名付ける結果を返す 74 件、`jobReturnsVin`）は、リンクが答えを伏せる：画面には VIN の
  下 7 桁だけ、`>_`・台帳・CO-WORK・記録・e2e の報告には答えのバイトを残さない（`session.ts` の `vinJob`、`withoutVin`）。
- 読むジョブのコードはすべて載せる（`tools/gen_sgbd_results.py` の `is_read`。書き込みの名前のものは載せない）。
  EdiabasLib の記録も読むジョブ全部を回す（`tools/sgbd/gen_job_frames.py` の `is_read`）。
- 画面の文は使う側の言葉で書く。エンジンが返すのは英語のログと拒否の文で、そのまま人に見せる文ではない。

### GREN BLUE での取り込み（e46-maintenance と同じ形）

1. git submodule：`vendor/e46m3-monitoring` ← `https://github.com/mushitaro/E46M3-Monitoring.git`（公開。
   認証は要らない）。
2. root の npm workspaces に `vendor/e46m3-monitoring/packages/*` を足す（`@tsunagi/ds2-core`・
   `@tsunagi/ds2-mss54`・`@tsunagi/monitoring-engine` の三つが入る）。
3. 使うアプリの `dependencies` に `@tsunagi/monitoring-engine`、`next.config.ts` の `transpilePackages` に
   三つ全部。ビルドなしの TS（`exports` は `src/*.ts`）。
4. 起動のはじめに一度、`configureEcuData(...)`（§4）。

エンジンと `@tsunagi/ds2-core`・`@tsunagi/ds2-mss54` の相対 import は `.ts` を名指し、構文は消すだけの TypeScript
（`erasableSyntaxOnly`・`verbatimModuleSyntax`。各パッケージの `tsconfig.json` が GREN BLUE の設定と同じ）なので、
バンドラなしの `node --experimental-strip-types --test` からも読める（`boundary.test.ts` が Node で入口を読み込んで
確かめる）。各パッケージの `npm run typecheck` は試験を除いて型を見る（GREN BLUE には vitest が無いため）。
`"test"` の script は置かない：GREN BLUE の `npm test --workspaces` に私たちの vitest の試験を走らせないため。

### 点検報告 `e46.intake-check.v1`

形（`intake/intakeCheck.ts`、zod だけに依る。E46 /// MAINTENANCE の `packages/contract` と同じバイト）と、走査からの
組み立て（`intake/build.ts` の `buildIntakeCheck`・`decodeIdent`・`sha256Hex`・`intakeFileName`）はエンジンにある。
JSON Schema は `docs/schemas/e46.intake-check.v1.schema.json`（`node scripts/gen-intake-schema.mjs` が書く）。

- `vinShort` は走査の `vin.vinShort`（メーターが自分で答えた下 7 桁、`clusterVin.ts`）。読んだバイトが別の VIN を
  綴っていたら、`vin` も `vinShort` も null にして選ばない。17 桁の `vin` は、読んだバイトに一つだけ綴られていたとき
  だけ（DS2 の E46 では null）。
- 渡し方は画面のもの。E46M3 /// MONITORING では `feat/intake-check-send` の SEND（MAINTENANCE のタブへの postMessage、
  `handoff.ts`）で、GREN BLUE SUITE では SUITE の中で渡す。どちらもエンジンには入れない。
- ジャーナルの `scan`（走査を記録に残す）は、プライバシーポリシーの改訂と組なので `feat/intake-check-send` に残した。

## 4. 非公開データ（ecu-data）の受け取り方

### 実装した：差し込める口

エンジンは URL を一つも持たない。読むのはファイル名だけで、全部 `ecuData.ts` の一つの口を通る。

```ts
import { configureEcuData } from '@tsunagi/monitoring-engine';
configureEcuData((file) => fetch(`/api/monitoring/ecu-data/${file}`, { cache: 'no-store' }));
```

- 読むファイルは `index.json`・`variants.json`・`<module>.jobs.json`・`<module>.telegrams.json`。
- 既定の口は `./ecu-data/<file>`（`fetchEcuDataFromPage`）で、E46M3 /// MONITORING は何も設定しない。
  前と同じものを同じ所から読む。
- 一度だけ、最初の読込みより前に呼ぶ（カタログと電文の表はページの間キャッシュされる）。
- 読めないときの振る舞いは前と同じ：カタログ・索引は HTTP の状態つきで投げ、電文の表と変種の規則は
  「無い」になって何も送らない側に倒れる。
- `link/session.test.ts` が、ディスクから読む口を渡して練習の車につなぎ、IDENT・故障の読み・走行中の拒否まで
  通ることを確かめる。

### 店のサーバーへの読み口：M の土台の「エンジンの口」（運営者 2026-11-11、2026-11-12）

データは BMW SGBD 由来と逆コンパイル由来で、`THIRD-PARTY-NOTICES.md` §3 が配信を閉じた内側と定めている。
GREN BLUE のリポジトリにもビルドにも写さない。

読み口は、このリポジトリには無い。**M の土台（`m.tsunagi.app`、リポジトリ `tsunagi-m-platform`）のエンジンの口**が持つ
（運営者 2026-11-12。エンジンは M、アプリは Mainstay。ハブの Skill `tsunagi-m-mainstay` §3）。MESH の道具である
E46M3 /// MONITORING の ACW の配信や不具合が、店の流れに効かないようにするため。

前は、このリポジトリに `workers/engine-gateway`（`tsunagi-engine-gateway`）として置く計画だった。配信する前に、
同じ役目を土台の `m-engine` に置き直したので、ゲートウェイは消した（`feat/desk-inbox`）。

```
 GREN BLUE SUITE（ブラウザ）── 同じオリジン ──► GREN BLUE のサーバー（スタッフのサインインは店のもの）
   configureEcuData(f => fetch(`<店のサーバーの口>/${f}`))         店の engine-data の鍵で、札を作る（60 秒、その道だけ）
                                                                      ▼
                       M の土台  GET /engine/data/<file>
                         ① ファイル名は index.json・variants.json・fault-layouts.json・<id>.jobs.json・<id>.telegrams.json だけ
                         ② 鍵の名簿で、店の札を確かめる
                         ③ R2 の <束>/<版>/<file> を返す。版と ETag を付ける。同じものを持っていれば 304
```

- 道、札の形、鍵の出し方、データの上げ方は、土台の `docs/design.md` §7 の S5 と `docs/runbook-s5.md`。
- データは、運営者が手元の `ecu-data`（E46M3-Monitoring-data）から、土台の `npm run data:publish` で版にして R2 に上げる。
  このリポジトリの配信とは関係しない。**データを直したら、土台へ上げ直す**（版を有効にするまで、店は前の版を読む）。
- 店のスタッフのうち誰が読めるかは店のサインイン、どの店が読めるかは土台の鍵の名簿。m3 のトークンは使わない。
- エンジンの報告は、店のサーバー → 土台の `POST /engine/report` → このリポジトリの机の受け箱
  （`workers/desk`、`POST /inbox/engine-report`）の順に届く。机と自律ループはここに残る（`docs/AUTONOMY.md` §7）。

### このアプリ（m3 の ACW）も、同じ口から読む（運営者 2026-11-14）

m3 も GREN BLUE と同じ、土台の上の Mainstay で、特別な入口を持たない。だから E46M3 /// MONITORING の ACW も、
モジュールのデータ（エンジンが読むものと、画面が読む `<id>.jobtext.json`・`<id>.hydraulics.json`・`<id>.results.json`・
`smg2-workflows.json`）を土台のエンジンの口から読み、ビルドとリポジトリに入れない。

```
 MONITORING ACW（ブラウザ）── ./ecu-data/<file>（今までと同じ道。エンジンも画面も設定を変えない）
   └ Service Worker：ecu-data-<版> のキャッシュ。車の中で電波が無くても開ける
        ▼ オーナーのゲート（functions/_middleware.ts）
 functions/ecu-data/[[path]].ts ── functions/_lib/engineData.ts（束を isolate のメモリにだけ、版が同じ間）
        ▼ m3 の engine-data の鍵で札（functions/_lib/door.ts は土台の正本の写し。npm run door:verify）
 M の土台  GET /engine/data/_bundle（index.json を求められたときだけ、一分に一度まで「変わった？」）
```

- **土台の口がまだ運ばないもの：** エンジンが読む `job-frames.oracle.json`（値を取るジョブと 2 通以上のジョブを開く）は、
  土台の契約の `ENGINE_DATA_FILE`（`door.ts`）に無い。`scripts/outside-the-door.json` に名前があり、その間は
  `npm run deploy -- --data-from-door` が止まる（その配信ではこのファイルが 404 になり、それが開くジョブが全部閉じるから）。
  GREN BLUE の鍵で SUITE が読めるようにするのも同じ所で、土台が契約と束を広げ、`door.ts` を写し直したら名前を外す
  （`src/lib/outsideTheDoor.test.ts` が、新しく口の外を読むものと、外し忘れを止める）。
- **一つだけ GREN BLUE と違う：** 車の中で使う道具なので、ゲートの内側の端末に、版が同じ間だけ置いてよい（土台の
  `docs/design.md` §10、S5 の「写さない、残さない」の例外）。だから答えは `no-store` ではなく `private, no-cache` で、
  版（`x-m-dataset-version`）を名乗る。Service Worker は、新しい版のファイルが来たら古い版のキャッシュを消し、ゲートに
  断られたら（401・403・`/_gate/` への戻し）持っているデータを全部消す。
- **土台がこの配信に設定されるまでは、今までどおり**：`M_ENGINE_DATA_URL`・`M_MAINSTAY`・秘密値 `M_ENGINE_DATA_KEY` が
  揃っていなければ、道はビルドの中の写しへそのまま渡す。揃えた後は `npm run deploy -- --data-from-door` で、
  `public/ecu-data/` を外してビルドし、配信する（`out/ecu-data/` があれば止まる）。配信の後の確かめが、
  `/ecu-data/index.json` が版を名乗ることを見る。
- 土台に訊けないとき（電波、429、503）は、持っている束を使い続ける。何も持っていなければ、429 は「今日の上限、UTC 0 時に
  戻る」、それ以外は 503。どちらも「データが無い」とは言わない。

## 5. 公開の範囲

Mainstay の直接記録で追加する ECU ごとの要求電文、値の位置と換算式、練習車の識別値と応答例は、所有元の私有データで版管理する。店舗は認証済みのデータ取得経路で `<module>.results.json` と `variants.json` を読む。エンジンは識別済みモジュール・ジョブ・要求・換算式を含む定義の SHA-256 を、独立した通信再生で照合済みの値と比較する。一致した定義だけを記録計画に渡す。練習車の機種別定義は `loadPracticeFleet()` で取得する。旧配信を含む受入では、索引に続いて対象 ECU の定義そのものを店舗の経路で取得し、記録結果と単位まで確認する。

- エンジンはコードだけ。`public/ecu-data/`・`tools/terms/` は今までどおり `.gitignore` の内側で、パッケージに
  入らない（`check:public` が追跡中のファイル全部を見る）。
- 試験が読む `testing/shipped.ts` は、リポジトリの `public/ecu-data/` があれば読み、無ければ試験を飛ばす。
  GREN BLUE の `vendor/` の中には無いので、そこでは飛ぶ。

## 6. 更新の知らせ：Mainstay へ「エンジンの版を上げる PR」（運営者 2026-11-12）

正本は `tsunagi-m-mainstay` §6。エンジンは M のリポジトリだけで直し、M の main に入ると、M の CI が各 Mainstay の
リポジトリへ **エンジンの版を上げる PR** を出す。Mainstay の CI（必須のチェック）が適合の試験と自分の試験を回し、通れば入って
配信され、落ちれば前の版のまま。M は Mainstay の main に直接書かない：Mainstay のリポジトリは引き渡しの後は店のものになるから。

- ワークフロー：`.github/workflows/engine-to-mainstays.yml`。エンジンに触れる変更（`packages/monitoring-engine/**`・
  `packages/ds2-core/**`・`packages/ds2-mss54/**`）が main に入ると走る。エンジンは人の承認のクラスなので、届くのは人が見た変更だけ。
- 宛先の表：`.github/mainstays.json`（Mainstay ごとに `repo`・`path`（このリポジトリの submodule の場所。GREN BLUE は
  `vendor/e46m3-monitoring`）・`base`・`tokenSecret`）。引き渡しで宛先が変わったら、この表を直す（人の承認）。
- Mainstay ごとにすること：`base` の先頭の上に、submodule の gitlink だけを新しい SHA にするコミットを置いた枝
  `engine/e46m3-monitoring-<sha7>` を作り、PR を開き、**自動マージを有効にする**。同じ枝の名前の前の PR がまだ開いていれば閉じる
  （新しい方が置き換える）。すでにその SHA なら何もしない。
- 秘密値（名前だけ。値は運営者が入れる）：Environment `mainstays`（Deployment branches は `main` だけ）に、Mainstay ごとに一つ。

| 名前 | 中身 |
|---|---|
| `MAINSTAY_PR_TOKEN_GREN_BLUE_AUTO` | GitHub の fine-grained トークン。`mushitaro/tsunagi-gren-blue-private` だけ。Contents: Read and write（PR の枝を置くため）、Pull requests: Read and write。期限つき |

  トークンが無いとき、submodule がまだ無いときは、警告を出して何もしない。

Mainstay の側に要るもの（Mainstay の仕事）：

- submodule `vendor/e46m3-monitoring`（このリポジトリは公開なので認証は要らない）と workspaces（§3）。
- `base` の枝の保護：PR を必須にし、**必須のチェック**に Cloudflare のビルド（Git 連携。適合の試験と自分の試験を含む）を入れる。
  この保護が、上のトークンで main に直接書けないことを保つ。
- リポジトリの設定で「Allow auto-merge」。無いと PR は開いたまま（ワークフローは警告を出す）。
- `vendor/` の中は直さない。直してほしいことは、エンジンの報告（土台の `POST /engine/report`）か運営者への頼みで届ける。
