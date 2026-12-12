# Record a short task with cua-driver

## Inspect the target

Check `cua-driver status` and start `cua-driver serve` if needed. Use `"$TS" devices` to identify the simulator. Ask the user only if the target is ambiguous. Set `UDID` to its identifier and `SESSION` to a new directory path.

```sh
"$TS" simulator "$UDID" --out "$SESSION"
```

Open `window.png` and verify the initial app state and the edges of the display. Choose one of the following recording methods.

## Record a known sequence

Use this method on a test screen where the outcome and next target are predictable and a distinctive part of the UI stays fixed. Create `$SESSION/plan.json`. The example starts with “Afterglow” paused in Drift. Recalculate the coordinates for the actual window.

- `viewport` covers the display including the status bar. Choose an `anchor` inside it, such as a persistent heading. Avoid clocks and blinking elements. Both rectangles use integer pixels in the original window PNG in the order left, top, width, height.
- `x` and `y` are fractions of the display from (0, 0) at the top left to (1, 1) at the bottom right.
- Use 1–12 taps in portrait orientation. Allow 820–10,000 ms after each driver acknowledgment and at most 24 seconds of total wait time.

```json
{
  "title": "Night Drive · Play, favorite, seek, and skip",
  "viewport": [63, 135, 681, 1478],
  "anchor": [300, 246, 219, 76],
  "setup": { "device": "standard", "side": "right", "span": 190, "grip": 75 },
  "steps": [
    { "label": "Play Afterglow", "x": 0.5, "y": 0.806, "waitMs": 1350 },
    { "label": "Add to favorites", "x": 0.887, "y": 0.647, "waitMs": 1050 },
    { "label": "Seek to about 70%", "x": 0.673, "y": 0.713, "waitMs": 1000 },
    { "label": "Skip to the next track", "x": 0.717, "y": 0.806, "waitMs": 1500 }
  ]
}
```

`"$TS" run "$SESSION"` **sends real taps** to the selected simulator. A matching anchor alone cannot establish success. If the screen changes unexpectedly or a tap fails, inspect the current state without resending the tap. The video and evidence normally appear in `take/`. If `take/project.json` exists, use `render` with a new output directory to retry an export.

## Record one tap at a time

Use this method if the next action depends on the screen or there is no stable anchor. Keep the original inspection directory. Set `BOX` to the comma-separated viewport and `XY` to the comma-separated normalized coordinates.

```sh
"$TS" simulator "$UDID" --out "$SESSION" --viewport "$BOX" --tap "$XY" --label "$LABEL" --wait 1300
```

Open the latest `*-after.png` before choosing the next tap. Render `$SESSION/project.json` at the end. Describe the playback as a reconstruction from before-and-after images.
