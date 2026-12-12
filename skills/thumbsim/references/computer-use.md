# Codex Computer Use で収録する

Computer Use が画面確認と入力を受け持つ。Thumbsim は指定した iOS Simulator の映像だけを無音で収録し、記録した送信時刻に合わせて再生する。この経路では `devices`、`simulator`、`run`、cua-driver の起動は不要。

## 収録前

1. `xcrun simctl list devices booted` の端末と、Computer Use で開いた Device Hub または Simulator の対象ウィンドウを照合する。該当する1台の UDID を `UDID` とする。初期画面が目的のテストアプリであることを確認する。
2. スクリーンショットで時刻表示を含む画面全体の領域を求める。筐体やツールバーは除く。画面と同じピクセル座標系で `x = (タップ位置X − 左端) / (幅 − 1)`、縦も同様に 0〜1 にする。アクセシビリティ要素をクリックする場合は表示されたボタン中心を使い、座標は推定と記す。収録中にウィンドウや向きを変えない。
3. 1〜12タップの短い区間を選び、時刻を残す準備をする。入力の始点同士は820 ms以上、前の応答から次の入力までは400 ms以上空ける。操作ごとに画面を確認する時間も含める。

## 実行

```sh
"$TS" capture "$UDID" --out "$SESSION" --seconds 30
```

シェルの短い待ち時間を使ってプロセスを継続させる。出力の `startAt` と `stopAt`（Unix 時刻のミリ秒）を受け取ってから、同じホストの時計を使って操作する。収録は指定秒数（2〜30秒）で自動終了する。次は Computer Use のアプリ操作 API を使う場合の記録例。事前にその環境の操作方法を確認し、対象アプリを選んでおく。

```js
var taps = []
var tap = async (app, target, label, x, y, stopAt) => {
  const at = Date.now()
  const prev = taps.at(-1)
  if (at + 2000 > stopAt || (prev && (at - prev.at < 820 || at - prev.ackAt < 400)))
    throw Error('収録残り時間または操作間隔を確認')
  await app.click(target)
  taps.push({ label, x, y, at, ackAt: Date.now() })
  nodeRepl.write(JSON.stringify(taps))
  await app.getAXState()
}
```

- 毎回、最新の画面から選んだ操作対象を `target` に渡す。クリックの応答は入力送信の記録。アプリの成功は表示で確認する。予期しない画面や送信エラーで止め、送信の有無が不明なら再試行しない。応答時刻のない操作を補完しない。
- 収録終了が近ければ確認済みの区間で切る。続きは新規フォルダで別収録にする。正確な時刻や座標を記録できない場合は同期を行わず、確認した前後画像からの再構成と限界を明記する。
- ログを `{"title":"Drift の再生と保存","taps":[...],"tailMs":1500}` の形で `$SESSION/taps.json` に書く。`[...]` は出力した配列そのものに置き換える。各要素は `label,x,y,at,ackAt`。末尾の応答後に残す `tailMs` は任意で既定1500 ms、最大30000 ms。収録末尾で打ち切られる。
- 条件指定があれば `taps.json` の最上位に `"setup":{"side":"left"}` のように加える。指定できるのは `side`（left / right）、`device`（mini / standard / max）、`span`（161〜220 mm）、`grip`（50〜105 mm）。これは再生時に使う設定で、Computer Use でのタップ自体は到達範囲外でも実行される。

収録プロセスが正常終了し、`capture.json` ができたら以下を実行する。端末への再入力はない。

```sh
"$TS" sync "$SESSION"
```

`take/` に `project.json`、本人視点の動画、評価素材ができる。初期設定は標準端末・右手・開き幅190 mm・握り高さ75 mm。別の条件や書き出しの再試行には同じプロジェクトを新規パスへ `render` する。接触区間は送信開始から応答まで（最短120 ms）の近似。最初のタップ前は最大700 msを残し、タップ間の経過時間を保つ。
