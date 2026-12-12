---
name: thumbsim
description: Evaluate a mobile UI with Thumbsim when asked to try a one-handed flow, check thumb reach or visibility, record taps on iOS Simulator, or compare a recorded project across hands and phones. 「この音楽プレーヤーの片手操作を評価して」「片手で届く？」「本人視点の操作動画を撮って」など、スマホの操作性を実際の画面や保存した操作から検証するときに使う。一般的なデザイン批評やアプリの応答速度の測定には使わない。
---

# Thumbsim

依頼の言語で回答する。ユーザーの目的から短い操作シナリオを自分で組み、収録、本人視点での再生、評価まで進める。座標の指定やブラウザの手操作をユーザーに求めない。

この SKILL.md と同じディレクトリの実行ファイル `scripts/thumbsim` の絶対パスを以下の `TS` とする。依頼元のプロジェクトから実行できる。出力は新規の非公開フォルダに保存し、素材や生成物を Git に含めない。初回にビルドが必要ならリンク先の Thumbsim ルートで `npm ci && npm run build` を実行する。Node.js 22.13 以上、FFmpeg、Chromium または Chrome が必要。

## 入力を選ぶ

- 収録済みの `project.json` やシナリオが指定されたら「再生」へ。端末への再入力は不要。
- 操作を試す依頼では、対象プロジェクトのテスト画面や起動手順を調べ、iOS Simulator での収録を優先する。テスト対象の起動・インストールは `xcrun simctl`、画面確認と入力は下記の cua-driver 経由のコマンドを使う。無関係な端末やアプリを操作しない。
- 静止画だけで進める場合は、対象画像をひとつのフォルダに置き、同じ場所に以下の形式で `scenario.json` を書いて再生する。実際の遷移や応答は未確認と記す。例の座標は必ず実画像から求め直す。

```json
{"version":1,"title":"Drift の再生画面","steps":[{"action":"tap","label":"Afterglow を再生","screen":"player.jpg","x":0.50,"y":0.806}]}
```

## 収録

1. タスクと各手順の成功条件を決める。デモ用音楽プレーヤー Drift なら、再生 → お気に入りに追加 → 再生バーをタップ → 次の曲へ進む。再生ボタンの変化、ハートの色、経過時間、曲名とジャケットを確認する。テスト用データを使い、未依頼の送信・課金や既存データの削除を避ける。
2. `cua-driver status` と `"$TS" devices` で対象を特定する。必要なら `cua-driver serve` を起動する。対象が曖昧で選べない場合だけ確認する。新規パスを `SESSION` とし、`"$TS" simulator "$UDID" --out "$SESSION"` を実行する。出力の `window.png` を画像として開いて初期状態と表示部分を確認する。
3. 安全なテスト画面で結果と次のタップ先が既知の場合、`$SESSION/plan.json` を作る。下記は Drift の「Afterglow」を一時停止した初期画面での例。実際の画面に合わせて座標を求め直す。`viewport` は時計を含む表示部分全体、`anchor` は全操作で変わらない特徴的な見出しなど。両方とも元のウィンドウ PNG 内の整数ピクセルで左・上・幅・高さ。時刻や点滅する場所を照合に使わない。`x,y` は表示部分の左上 (0,0) から右下 (1,1) までの比率。縦画面、1〜12タップ、各応答後 820〜10000 ms、待ち時間合計24秒以内にする。

```json
{
  "title": "Night Drive · 再生、保存、シーク、曲送り",
  "viewport": [63, 135, 681, 1478],
  "anchor": [300, 246, 219, 76],
  "setup": { "device": "standard", "side": "right", "span": 190, "grip": 75 },
  "steps": [
    { "label": "Afterglow を再生", "x": 0.5, "y": 0.806, "waitMs": 1350 },
    { "label": "お気に入りに追加", "x": 0.887, "y": 0.647, "waitMs": 1050 },
    { "label": "再生バーで約 70% に移動", "x": 0.673, "y": 0.713, "waitMs": 1000 },
    { "label": "次の曲へ", "x": 0.717, "y": 0.806, "waitMs": 1500 }
  ]
}
```

4. `"$TS" run "$SESSION"` は実際にタップする。照合箇所の一致だけでは操作成功を判定できない。予期しない状態や送信エラーでは再送せず、現在の画面を確認する。`take/project.json` があれば書き出しの再試行も「再生」を使う。通常は `take/` に動画と評価素材がそろう。
5. 次の操作が画面次第で変わる場合や固定の照合箇所がない場合は、手順3〜4を省き、同じ初期確認フォルダに `"$TS" simulator "$UDID" --out "$SESSION" --viewport "$BOX" --tap "$XY" --label "$LABEL" --wait 1300` で1件ずつ記録する。BOX と XY はカンマ区切り。毎回 after.png で終わる画像を開いて次を決める。最後に `$SESSION/project.json` を再生し、前後の静止画による再構成と伝える。

## 再生と評価

- `"$TS" render "$PROJECT" --out "$NEW_DIR"` で本人視点の動画を作る。比較は同じ記録を別の新規パスへ、例として `--side left --span 170 --device standard --grip 75` を追加する。指定がなければ既定条件と、30条件の中で問題が出た代表条件を選ぶ。
- `evidence.json` にある各操作の before・target・end の画像を開き、操作名が正しいか、何が隠れ、何が見えたかを自分で確かめる。original があれば収録元の結果も照合する。必要なら動画の前後フレームを調べる。targetMs は動画内のサンプル時刻。blockedByStep 以降の停止はモデルの予測。収録元の操作失敗やアプリの応答速度と混同しない。
- `report.json` の matrix は端末3種 × 左右 × 親指と人差し指の開き幅5種。固定した握りでの座標の余裕を mm で示す。負は範囲外、0〜16 mm 未満は仮の境界帯。条件数を人口比に換算しない。端末変更は同じ配置の拡縮。画面全体の遮蔽率は特定の文字が隠れる割合と区別する。筋力、疲労、落下のリスクは測れない。
- このチャットで観察・推定・未確認事項を区別し、影響が大きい操作、時刻、改善案と再検証方法を `review.md` にまとめる。別の Codex 実行や素材の外部転送は不要。要点を返し、`recording.mp4`、存在する場合の `replay.html`、レビューをリンクする。
