# Record with Codex Computer Use

Use Computer Use for inspection and input. Thumbsim records silent video of the selected iOS Simulator display and aligns it with the tap log. Skip cua-driver and the Thumbsim `devices`, `simulator`, and `run` commands on this path.

## Prepare the session

1. Match the target Device Hub or Simulator window in Computer Use to one entry in `xcrun simctl list devices booted`. Set `UDID` to that device's identifier and `SESSION` to a new directory path. Verify the test app and its initial state.
2. Locate the entire display in the screenshot, including the status bar and excluding the bezel and toolbar. Use the same pixel coordinates for the tap and the display bounds. Calculate `x = (tapX - left) / (width - 1)` and `y = (tapY - top) / (height - 1)`. Both range from 0 to 1. For an accessibility click, use the visible button center and describe the coordinates as estimates. Keep window geometry and orientation fixed.
3. Plan a short sequence of 1–12 taps. Leave at least 820 ms between tap starts and at least 400 ms between the previous acknowledgment and the next tap. Budget time to inspect each result.

Prepare the tap log before starting the timer. The following example uses the Computer Use app API. Check the available API and select the app in advance.

```js
var taps = []
var tap = async (app, target, label, x, y, stopAt) => {
  const at = Date.now()
  const prev = taps.at(-1)
  if (at + 2000 > stopAt || (prev && (at - prev.at < 820 || at - prev.ackAt < 400)))
    throw Error('Check the recording time remaining and the interval between taps')
  await app.click(target)
  taps.push({ label, x, y, at, ackAt: Date.now() })
  nodeRepl.write(JSON.stringify(taps))
  await app.getAXState()
}
```

## Capture and synchronize

```sh
"$TS" capture "$UDID" --out "$SESSION" --seconds 30
```

Use a short shell yield so the process keeps running. Wait for it to print `startAt` and `stopAt` in Unix milliseconds, then perform the taps using the same host clock. Recording stops automatically after the requested duration of 2–30 seconds.

- Choose each `target` from the latest screen. The click acknowledgment records dispatch. Check the display for actual success. Stop on an unexpected screen or error. Never retry a tap of uncertain delivery or invent a missing acknowledgment.
- If time is short, finish with the confirmed actions and record the rest in a new directory. If timing or coordinates are unreliable, reconstruct the task from verified before-and-after images and explain the limitations.
- Save the logged array as `taps` in `$SESSION/taps.json`, alongside a descriptive `title`. Each entry contains `label`, `x`, `y`, `at`, and `ackAt`. Optional `tailMs` keeps footage after the final acknowledgment, defaulting to 1500 ms and capped at 30000 ms or the end of the recording.
- Include the requested settings in the top-level `setup` object, for example `"setup": {"side": "left"}`. It accepts `side` (left or right), `device` (mini, standard, or max), `span` (161–220 mm), and `grip` (50–105 mm). These settings control playback. Computer Use can send a tap outside the modeled reach.

Wait for a successful process exit and `capture.json`, then run the following command. It sends no further input.

```sh
"$TS" sync "$SESSION"
```

The `take/` directory contains `project.json`, the first-person video, and review evidence. Defaults are the standard phone, right hand, 190 mm span, and 75 mm grip height. To compare conditions or retry an export, use `render` on the saved project with a new output directory.

Playback approximates contact from dispatch to acknowledgment, with a minimum of 120 ms. It keeps up to 700 ms before the first tap and preserves elapsed time between taps.
