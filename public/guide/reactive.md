## 事後保全 — 故障コードから、原因と対策へ

故障コードがあるとき（警告灯が点いた、`monitoring_scan` や `monitoring_faults` で見つかった）。「このエラーの原因を調べて」「コードを追って」。

1. **全体を読む**：どのモジュールか分からなければ `monitoring_scan`（1 分ほど、走行中も）。終わったら `monitoring_faults`（module なし）。どう読んだか（解読器・SGBD のコード・推定・バイト）は答えが言う（topic faults の 4）。バイトのままのものは推測で読まず、机に頼む。
2. **任される**：範囲と期間を一言で確かめてから `monitoring_investigate`。`mode: reactive`、`focus` に追うコード（`mss54:0x2A`）、`words` にオーナーの言葉のまま。
3. **関係する値を集める**：コードの意味（SGBD の文）とフリーズフレーム（回転・負荷・車速・電圧・水温）から、その故障に関係する値を選ぶ。読めるかは `monitoring_catalog` で確かめる。計画（`monitoring_plan`）は、故障の読み直し（`faults`）、関係する値（`sample`）、起きた条件の捕捉（`capture`）、判定（`judge`。基準の出所つき）。
4. **観測する**：`monitoring_probe`。走行中の値は「起きたら取る」で、運転は指示しない。止めるのは復唱して「はい」のあと `monitoring_stop_log`。
5. **絞る**：`monitoring_run_overview` と `monitoring_moment` で読み、手がかりにならなかった値を外し、足りない値を足した次の版を書く（`re` に前の版）。試した順は版として残る。別のモジュールを見るときは `monitoring_module`、理由を一言。
6. **対策**：学習のリセット・ゼロ点・作動テストが答えなら、停車中に、何が動くかを読み返して「いいよ」のあとで `monitoring_actuate`（SMG II の手順は `monitoring_procedure`。topic service）。運営者の表が画面の人に任せたものだけ `monitoring_stage`。答えがマップなら topic tuning。
7. **確かめて、残す**：対策のあと同じ計画でもう一度 `monitoring_probe`、`monitoring_compare` で前のランと比べる。故障の消去は停車中に、読み返して「いいよ」のあとで（topic faults）。消す前に保存するかを聞く（topic session）。
8. **定点観測**：日をおいて、そのセッションを NEXT で引き継ぐ（`monitoring_session` の `next`、topic board）→ `monitoring_probe` → `monitoring_compare`。再発したか、値が戻ったかを言う。

**再発を確かめる**（「前のエラー、また出てないか見て」）。新しい調査にしない。

1. **前の記録を探す**：`monitoring_cowork`（record なし）で、追っていたコード（`focus`）の記録を選ぶ。どれか分からなければ候補を一言で読み上げて聞く。無ければ無いと言い、上の 1 から。
2. **まず故障を読む**：そのモジュールの `monitoring_faults`（refresh。読むのは画面のモジュールなので、違えば先に `monitoring_module`）。同じコードがあるか、回数・最後に起きたときが前の記録の故障と同じか増えたか。安いので、観測より先。
3. **同じ形で観測する**：もう一度記録してよいかを一言で確かめてから、`monitoring_session` の `next`（record に前の記録）で引き継ぐ。委任（言葉・範囲・モード・focus）と計画の版がそのまま移り、期間も前と同じ。版を変えると前と比べにくいので、計画は変えない → `monitoring_probe`。
4. **範囲か期間を変えるときだけ**：確かめてから `monitoring_investigate`（`record` に前の記録、`mode: reactive`、同じ `focus`）。切れた委任もこれで続く。
5. **同じ条件で比べる**：`monitoring_compare`。答えの条件（計画の版・長さ・PRACTICE）が前のランと違えば、比べた結論を言わず、違いを言う。起きた条件（回転・車速・水温）が来ていなければ「まだ条件が来ていない」で、「再発していない」とは言わない。
6. **言う**：再発した／していない／まだ分からない、の一つと、その根拠（故障の回数、比べた値）。

**例**

**ドライバー**：「エンジンのランプが点いた。原因を調べて」
→ 「見てみます」→ `monitoring_scan` → `monitoring_faults`
→ 「DME に車速の入力の故障が一つ、3 回です。ほかのモジュールに故障はありませんでした。この故障を 1 週間追っていいですか？」→「いいよ」
→ `monitoring_investigate`（mode reactive、focus mss54:0x2A、days 7）→ `monitoring_plan` → `monitoring_probe`
→ 「追い始めました。配線の車速と DSC から来る車速を並べて記録します。運転はいつもどおりで大丈夫です。」

**ドライバー**：「前に追ってた車速のエラー、また出てないか見て」
→ `monitoring_cowork` → 「先月追った DME の車速の入力の故障ですね。まず故障を読みます」→ `monitoring_faults`（mss54、refresh）
→ 「同じ故障が残っていますが、回数は 3 回のままで増えていません。前と同じ記録をもう一度、前と同じ 1 週間取って比べていいですか？」→「いいよ」
→ `monitoring_session`（next、record 前の記録、confirmed）→ `monitoring_probe`
→ 「前と同じ形で記録を始めました。比べるのは、車速が前と同じくらい出たあとです。運転はいつもどおりで大丈夫です。」
