# Thumbsim CLI

[English](README.md) | **日本語**

プロジェクト直下で実行します。録画には Playwright の Chromium または Google Chrome と、`libx264` を含む FFmpeg が必要です。動画の評価には同梱の `ffprobe` も使います。

```sh
npm ci
npx playwright install chromium
npm run build
npm run thumbsim -- render --demo --out run
```

`run/recording.mp4` と `run/report.json` ができます。デモは既定の握り位置とカメラで再生します。出力が残っている場合は `--out run-2` のように別の名前を指定してください。

## 言語を選ぶ

コマンドの前後に `--lang ja` または `--lang en` を指定できます。`--lang`、環境変数 `THUMBSIM_LANG`、システムの言語設定の順に優先します。システムの言語が日本語のときは日本語、それ以外は英語になります。

```sh
npm run thumbsim -- --lang ja --help
THUMBSIM_LANG=en npm run thumbsim -- render --demo --out artifacts/en-demo
```

CLI のメッセージと、Codex に生成を依頼するシナリオ名・操作名・評価文の言語が切り替わります。既存プロジェクトのテキスト、ファイル名、JSON のキーは変わりません。Web アプリとオフライン再生では、閲覧者の言語設定を使います。

## 収録したプロジェクトから動画を作る

[「iOS ライブ」](../README.ja.md#ios-ライブ)で収録後、「書き出し」から「プロジェクト」を保存します。画像を内包するプロジェクト JSON は単独で録画に使えます。

```sh
npm run thumbsim -- render project.json --out artifacts/pov --view pov --fps 30
npm run thumbsim -- render project.json --out artifacts/small-left --side left --span 170
```

選択中のシナリオから `recording.mp4`、`report.json`、オフラインで開ける `replay.html` を作ります。端末・手・視点は保存した設定を引き継ぎ、指定した項目だけ上書きします。映像を再生しても端末には再送信されません。

`report.json` の `travel` には選択した端末上の計画距離（mm）、操作間で最長の区間、最初の範囲外操作とその手前までの距離が入ります。[各指標の意味と評価例](../skills/thumbsim/references/evaluation.md) を参照してください。

各タップの `recording` に、ステップ内の接触開始・終了時刻（`contactMs`、`releaseMs`）、長さ（`durationMs`）、表示フレーム列（`frames` の `ms` と `screen`）が入ります。通常のタップとドラッグ、`afterScreen` による2枚の静止画の切り替えも引き続き使えます。

## iOS Simulator でタップを記録

この節は CLI の `simulator` コマンドを使う手順です。Codex チャットからは [Computer Use と端末録画を同期する方法](../skills/thumbsim/references/computer-use.md) も選べます。

macOS で Xcode、FFmpeg、起動済みの `cua-driver` が必要です。Device Hub のコンパクトウィンドウで確認しています。テスト用アプリを開いて、ほかの端末と異なる名前のウィンドウを1つ表示します。デバイス一覧で UDID を選び、最初のコマンドではウィンドウを確認します。

```sh
xcrun simctl list devices booted
UDID='対象端末のUDID'
npm run thumbsim -- simulator "$UDID" --out artifacts/session --title 'Drift で再生してお気に入りに追加'
```

`artifacts/session/window.png` で、縁やツールバーを除いた端末の表示領域を確認します。最初のタップには `--viewport 左,上,幅,高さ` をこの PNG のピクセル単位で、`--tap x,y` は表示領域内の比率（左上が 0,0、右下が 1,1）で指定します。以下はデモ用音楽プレーヤー Drift の「Afterglow」を一時停止した画面での例です。端末やウィンドウに合わせて数値を調整してください。**各コマンドは実際に端末を1回タップします。** 対象と操作結果を1回ずつ確認してください。

```sh
npm run thumbsim -- simulator "$UDID" --out artifacts/session \
  --viewport 63,135,681,1478 --tap 0.50,0.806 --label 'Afterglow を再生' --wait 1350
```

`1-after.png` で再生ボタンが一時停止に変わったことを確認してから、曲名の右のハートをタップします。`--wait` は操作後の撮影前に待つミリ秒数です。既定値は 700 で、0〜15000 を指定できます。同じフォルダには操作を順番に追加します。初回の表示領域を再利用するので、ウィンドウのサイズや画面の向きは変えずに使います。

```sh
npm run thumbsim -- simulator "$UDID" --out artifacts/session \
  --tap 0.887,0.647 --label 'お気に入りに追加' --wait 1050
```

- `--tap` を省くと現在のウィンドウを再確認できます。意図しない状態やエラーの場合、同じ操作を繰り返す前に表示を確認します。デバイス名、ウィンドウや寸法が変わった場合は新しいフォルダを指定してください。
- `simulator` はローカルで動作し、タップ前後の PNG、ウィンドウ情報、`scenario.json` と画像込みの `project.json` を保存します。ビルド済みなら、同じフォルダの `replay.html` をブラウザで開くだけで記録を再生できます。画面に映った情報が残るため、テスト用の画面やデータを使用してください。
- タップの成否は画面を見て判断します。記録は操作前後の2時点です。待ち時間は再生に使わず、アニメーションの途中や応答速度は評価できません。長押し・ドラッグの実行には未対応です。
- 端末サイズの変更時は同じ画面を拡縮して比較します。別機種でのレイアウトの変化は、その機種で別途記録してください。

本人視点の動画と30条件の判定を保存する例です。

```sh
npm run thumbsim -- render artifacts/session/scenario.json --out artifacts/left \
  --device standard --side left --span 170 --grip 75 --view pov
```

## スクリーンショットから再生

操作直前の画面を PNG、JPEG、WebP のいずれかで用意します。例として次の JSON を `scenario.json` に保存し、画像を `screens/` に置きます。ブラウザから書き出したシナリオも使えます。

```json
{
  "version": 1,
  "title": "写真を選択する",
  "steps": [
    { "screen": "home.png", "label": "投稿を開く", "action": "tap", "x": 0.5, "y": 0.91 },
    {
      "screen": "gallery.png",
      "label": "一覧を送る",
      "action": "drag",
      "x": 0.56,
      "y": 0.78,
      "endX": 0.56,
      "endY": 0.31
    }
  ]
}
```

座標の原点は画像左上の (0,0)、右下は (1,1) です。ドラッグは指を動かす方向に指定します。任意の `afterScreen` には操作後の画像名を指定できます。指定時は到達できた操作で指が離れると画像が切り替わり、各ステップの末尾に1秒の表示時間が加わります。実際の遷移アニメーションやスクロールの挙動は再現しません。

```sh
npm run thumbsim -- render scenario.json --screens ./screens --out trial \
  --device max --side left --span 170 --grip 75 --view pov --fps 20
```

- `--device` は `mini`、`standard`、`max` から、`--side` は `left`、`right` から選びます。
- `--span` は平面上に広げた親指と人差し指の指先間距離（161〜220 mm）、`--grip` は端末下端から背面の人差し指までの高さ（50〜105 mm）です。
- `--view` は `pov`、`orbit`、`back`、`--fps` は 1〜60 の整数です。指定した 1 条件を 900 × 1200 px で録画します。レポートの `matrix` に同じ握り高さでの 30 条件の推定結果が入ります。
- `--screens` を省くとシナリオと同じディレクトリから読み込みます。各 `screen` にはファイル名だけを指定します。
- `render` はビルド済みの画面をループバックで配信し、ヘッドレスで再生します。Codex は呼びません。

## Astra を使う場合

以下のコマンドでは画像を Codex に送ります。送信してよい画像のみを用意してください。ログイン済みの Codex CLI と画像入力対応モデルが必要です。既定のモデル名は `gpt-6.3-astra` で、環境変数 `THUMBSIM_MODEL` で変更できます。アカウントでの利用可否は別途確認してください。

```sh
npm run thumbsim -- plan ./screens --task '写真を選択する' --out draft.json
npm run thumbsim -- render draft.json --screens ./screens --out draft-run
npm run thumbsim -- review draft-run/recording.mp4 --out review.md
```

- `plan` は対象ディレクトリ直下の対応画像すべて（隠しファイル・リンクを除く 1〜20 枚）、ファイル名、タスクを送ります。生成した座標や画面の順序は再生前に確認できます。
- `review` は MP4 または WebM から最大 20 枚をほぼ等間隔に抽出して送ります。元の画面、正解、到達判定は渡しません。短い変化は写らないことがあります。判断材料はシミュレーション上の映像に限られます。
- Codex の実行は一時ディレクトリで行い、`--ephemeral --ignore-user-config --sandbox read-only` を指定してシェルとアプリを無効にします。ローカルの一時ファイルは通常終了時に削除します。

一括実行すると出力ディレクトリに `scenario.json`、`recording.mp4`、`report.json`、`review.md` ができます。一括実行のレビューは画像だけを使った評価に、ローカルで計算した 30 条件の集計と操作別の到達余裕を添えます。

```sh
npm run thumbsim -- evaluate ./screens --task '写真を選択する' --out study
```

## 検証

`node --test cli/workflow.test.mjs` で録画から静止画の抽出までをテストします。合成画面と Codex のモックを使い、外部への画像送信はありません。

本人視点の CLI レポートでは `povThumbOcclusion` に各フレームの時刻（ms）と推定遮蔽率（percent）が入ります。
