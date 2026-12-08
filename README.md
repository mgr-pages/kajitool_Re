# 職人アドバイザー

> © 2026 mgr-pages. All rights reserved. 権利者の許可なく、複製・改変・転用・再配布すること、AI の学習やデータセット・AI への入力に使うことを禁じます(`LICENSE`)。

ドラクエ10の職人(鍛冶・裁縫)で、盤面などから推奨手を出すツール。

## 著作権・利用条件

Copyright (c) 2026 mgr-pages. All rights reserved. オープンソースではありません。

権利者の許可なく、このリポジトリと公開サイトの内容(プログラム・文章・データ・画像・デザイン)を
複製・コピー・改変・編集・転用・再配布すること、AI・機械学習の学習やデータセットに使うこと、
AI に入力して解析・要約・書き換えに使うことを禁じます。公開サイトをツールとして使うことはできます。
詳しくは [`LICENSE`](LICENSE)。

This repository is not open source. All rights reserved. No copying, modification, reuse,
redistribution, or use for AI/ML training, datasets, or AI input without permission. See [`LICENSE`](LICENSE).

## 使い方

`index.html`(トップページ)をブラウザで開き、鍛冶か裁縫を選ぶ。鍛冶は `kaji.html`、裁縫は `sew.html`。
すべてのファイルを同じ場所に置いておくこと(HTML だけを持ち出しても動かない)。

## 版の番号

`index.html` の `<title>` にある `V4.xx`。`kaji.html`・`sew.html` の番号は `tools/stamp.py` が書き写す。
画面の一番下と、対局の記録に出る。
マージのたびに、PR を出す時にその PR の中で上げる。上げ方は PR の中で一番大きい変更の種類で決める。

| 変更の種類 | 上げ方 | 例 |
|---|---|---|
| 新しい商材を追加した | 次の整数にする | V1.13 → V2.00 |
| 大成功率が変わる更新(推奨手が変わる・大成功率の目安を変える) | 次の 0.1 に切り上げる | V1.03 → V1.10 |
| それ以外(画面・記録・説明など) | 0.01 足す | V1.10 → V1.11 |

## ファイル構成

| ファイル | 役割 |
|---|---|
| `index.html` | トップページ(鍛冶/裁縫を選ぶ)。`top.js` を読み込む |
| `kaji.html` | 鍛冶の画面の骨組み。下の鍛冶のファイルを読み込む |
| `style.css` | 見た目 |
| `engine.js` | 計算。状態 `G`・素材データ・推奨手の評価・先読み・理想値の推定・手順の作成。画面(DOM)には触れない |
| `ui.js` | 画面。描画・テンキー・設定・保存・起動処理 |
| `mc-pool.js` | 先読みと手順作成の試行を複数の Worker に分担させる |
| `mc-worker.js` | Worker 本体。`engine.js` を読み込んで割り当てられた試行を回す |
| `tests/sim.js` | 計算エンジンの成績テスト |
| `tests/baseline.json` | 成績テストの基準 |
| `tests/power-table.js` | 温度別の威力の実測表(計算式の照合用) |
| `gamelog.js` | 対局の記録の送信(鍛冶・裁縫で共通) |
| `sew.html` | 裁縫の画面の骨組み。下の裁縫のファイルを読み込む |
| `sew.css` | 裁縫の画面だけの見た目(共通の部品は `style.css`) |
| `sew-recipes.js` | 裁縫のレシピ(`SEW_RECIPES`。部位・布・装備Lv・各マスの基準値・ぬいパワーの順番) |
| `sew-engine.js` | 裁縫のルール(`SEW`)。乱数で1局を進める関数と、画面用にゲームで起きたことを入れて進める関数(`startTurn`・`applyMove`)。画面には触れない |
| `sew-ai.js` | 裁縫の推奨手(`SEW_AI`)。際どい判断を試し打ち(先読み)で確かめる。必殺がたまったら無我の境地を推奨する |
| `sew-ui.js` | 裁縫の画面。描画・入力・保存・記録 |
| `sew-worker.js` | 裁縫の推奨手を画面とは別のスレッドで計算する Worker(端末のコア数まで作り、試し打ちを分ける) |
| `tests/sew-rules.js` | 裁縫のルールの回帰テスト(指紋) |
| `tests/sew-play.js` | 画面用の進め方が、乱数で進めた局面と同じになるかの照合 |
| `tools/sew-try.js`・`sew-trace.js`・`sew-ab.js`・`sew-mc.js` | 裁縫の推奨手の成績・1局の流れ・同じ種での打ち比べ(作業用) |
| `tools/sew-batch.js`・`sew-select.js` | 裁縫の試験をコアの数だけ並べて回す・レシピごとに設定の組を打ち切りありで選ぶ(作業用) |
| `tools/sew-click.js` | 裁縫の画面をボタン操作だけで1局打ち、毎手で画面とエンジンの局面を突き合わせる(作業用。Playwright と、画面を出すサーバーが要る) |
| `tools/pool.js`・`kaji-batch.js` | 試験の共通の並べ方・鍛冶の打ち比べ(先読みなし)を並べて回す(作業用) |
| `tools/kaji-select.js`・`kaji-confirm.js` | 鍛冶の商材ごとに重みの案を打ち切りありで選ぶ・選んだ案を別の種で確かめる(作業用) |

鍛冶は `engine.js` → `mc-pool.js` → `ui.js`、裁縫は `sew-recipes.js` → `sew-engine.js` → `sew-ai.js` → `gamelog.js` → `sew-ui.js` の順に通常の `<script>` で読み込む。
裁縫の名前は `SEW`・`SEW_AI`・`SEW_RECIPES` の中に入れてあり、鍛冶の大域変数とはぶつからない。
ES Modules は `file://` で開くと読み込めないため使っていない。

先読みは鍛冶・裁縫とも、端末のコア数(最大8)ぶんの Worker で分担し、計算中も画面が固まらない。
分担しても推奨手と手順は画面側だけで計算した場合と完全に同じになる。
ファイルを直接開いた場合など Worker が使えない環境では、自動で画面側の計算に切り替わる(遅く、計算中は画面が止まる)。

## 更新するとき

各ページ(`index.html`・`kaji.html`・`sew.html`)と `style.css` が読み込むファイルには、中身から計算した版の印(`?v=...`)が付いている。
ファイル名が同じだとブラウザが古いファイルを使い続けることがあるため。
コードや見た目を変えたら、コミットの前に次を実行して印を付け直す。

```
python3 tools/stamp.py
```

背景の柄(鍛冶の `bg-motif.svg`・裁縫の `bg-motif-sew.svg`)は `tools/make-bg-motif.py` で作っている。柄を変える時はスクリプトを直して
`python3 tools/make-bg-motif.py > bg-motif.svg`(裁縫は `python3 tools/make-bg-motif.py sew > bg-motif-sew.svg`)で作り直し、
続けて `tools/stamp.py` を実行する。

## 成績テスト

Node.js が必要(v22 で動作確認)。リポジトリの直下で実行する。

```
node tests/sim.js            # 基準と照合する。違えば終了コード1(4コアで約25秒)
node tests/sim.js --update   # 今の結果で基準を書き換える
node tests/sim.js --games 5000 --mc 0 --preset kagayaki   # 条件を変えて成績だけ見る
```

- 各素材を乱数の種を固定して最後まで打ち、大成功率・未到達率・超過率などを出す。
  種が固定なので、エンジンを変えていなければ毎回同じ結果になる。
- **貪欲**(評価関数だけ)を300局打つ。挙動が1手でも変わったかは、指紋(`[xxxxxxxx]`)で検出する。
- 先読み(アプリと同じ選び方)は既定では打たない(利用者の指示 2026-10-16。1局に15秒〜3分かかり、テストの時間の大半だった)。
  見る時は `--mc 2` などを付ける(その時は基準とは照合しない)。
- 威力の計算式を実測表と照合する(現在248点すべて一致)。

裁縫のテスト(どちらも数秒):

```
node tests/sew-rules.js      # ルールの指紋が記録と同じか。違えば終了コード1
node tests/sew-play.js       # 画面用の進め方が、乱数で進めた局面と同じになるか。違えば終了コード1
```

エンジンを変更したら:

1. 動作だけを整理した(挙動は変えないつもりの)変更 → `node tests/sim.js` が「一致」になることを確かめる。
2. 推奨手を変える変更 → `--games` を増やして成績を比べ、良くなったことを確かめてから `--update` する。
   300局の大成功率の誤差はおよそ±3ポイントなので、差を見るなら数千局で比べる。

## 大成功率の改善の検討

- `tools/analyze.js`: 失敗の内訳(未到達・超過・誤差超え、マスごとの誤差、最後の一打の分類)を出す。
  `--log` で1局ごとに記録し、止まっても続きから再開できる。
- `tools/tune.js`: 評価の重みを素材向けに座標探索する。見つけた重みは別の種で `tools/analyze.js --params` を使って確かめる。
- 素材ごとの重みの上書きは `engine.js` の `PRESETS` の `params` に書く。変えたら `node tests/sim.js --update` で基準を更新する。

