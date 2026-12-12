# cua-driver で短い操作を収録する

1. `cua-driver status` と `"$TS" devices` で対象を特定する。必要なら `cua-driver serve` を起動する。対象が曖昧で選べない場合だけ確認する。新規パスを `SESSION` とし、`"$TS" simulator "$UDID" --out "$SESSION"` を実行する。出力の `window.png` を画像として開いて初期状態と表示部分を確認する。
2. 安全なテスト画面で結果と次のタップ先が既知の場合、`$SESSION/plan.json` を作る。下記は Drift の「Afterglow」を一時停止した初期画面での例。実際の画面に合わせて座標を求め直す。`viewport` は時計を含む表示部分全体、`anchor` は全操作で変わらない特徴的な見出しなど。両方とも元のウィンドウ PNG 内の整数ピクセルで左・上・幅・高さ。時刻や点滅する場所を照合に使わない。`x,y` は表示部分の左上 (0,0) から右下 (1,1) までの比率。縦画面、1〜12タップ、各応答後 820〜10000 ms、待ち時間合計24秒以内にする。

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

3. `"$TS" run "$SESSION"` は実際にタップする。照合箇所の一致だけでは操作成功を判定できない。予期しない状態や送信エラーでは再送せず、現在の画面を確認する。`take/project.json` があれば書き出しの再試行も「再生」を使う。通常は `take/` に動画と評価素材がそろう。
4. 次の操作が画面次第で変わる場合や固定の照合箇所がない場合は、手順2〜3を省き、同じ初期確認フォルダに `"$TS" simulator "$UDID" --out "$SESSION" --viewport "$BOX" --tap "$XY" --label "$LABEL" --wait 1300` で1件ずつ記録する。BOX と XY はカンマ区切り。毎回 after.png で終わる画像を開いて次を決める。最後に `$SESSION/project.json` を再生し、前後の静止画による再構成と伝える。
