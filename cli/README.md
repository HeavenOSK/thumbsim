# Thumbsim CLI

**English** | [日本語](README.ja.md)

Run these commands from the repository root. Rendering requires Playwright's Chromium or Google Chrome and an FFmpeg build with `libx264`. Video reviews also use `ffprobe`, which ships with FFmpeg.

```sh
npm ci
npx playwright install chromium
npm run build
npm run thumbsim -- render --demo --out run
```

The demo uses the default grip and camera. It writes `run/recording.mp4` and `run/report.json`. If those files already exist, choose a new output directory such as `--out run-2`.

## Choose a language

Use `--lang en` or `--lang ja` before or after the command. This overrides `THUMBSIM_LANG`, which takes precedence over the system locale. Japanese locales select Japanese. Other locales default to English.

```sh
npm run thumbsim -- --lang en --help
THUMBSIM_LANG=ja npm run thumbsim -- render --demo --out artifacts/ja-demo
```

This setting controls CLI messages and the language requested from Codex for scenario titles, action labels, and reviews. Existing project text, filenames, and JSON keys stay unchanged. The web app and offline replays use the viewer's language settings.

## Render a recorded project

After recording a session with [Live iOS Simulator](../README.md#live-ios-simulator), choose **Export** → **Project**. The project JSON includes the images, so you can render it on its own.

```sh
npm run thumbsim -- render project.json --out artifacts/pov --view pov --fps 30
npm run thumbsim -- render project.json --out artifacts/small-left --side left --span 170
```

Each command renders the selected scenario and saves `recording.mp4`, `report.json`, and an offline `replay.html`. Thumbsim keeps the saved device, hand, grip, and camera settings unless you override them. Replaying a project sends no input to the device.

The `travel` field in `report.json` includes the planned distance in millimeters on the selected screen, the longest move between actions, the first unreachable step, and the distance covered by the preceding reachable steps. See [metrics and evaluation examples](../skills/thumbsim/references/evaluation.md) for details.

For each recorded tap, `recording` stores the start and end of contact relative to the start of the step (`contactMs` and `releaseMs`), the step duration (`durationMs`), and the displayed frames (`ms` and `screen` in each `frames` entry). You can also use ordinary taps and drags or switch between two still images with `afterScreen`.

## Record taps in iOS Simulator

This section covers the CLI's `simulator` command. In a Codex chat, you can also [sync Computer Use taps with a screen recording](../skills/thumbsim/references/computer-use.md).

You'll need macOS, Xcode, FFmpeg, and a running instance of `cua-driver`. We tested this workflow in Device Hub's compact view. Open the test app in a single window and give the simulator a name distinct from other booted devices. Copy its UDID from the list below. Run `simulator` without `--tap` first to inspect the window.

```sh
xcrun simctl list devices booted
UDID='replace-with-the-target-UDID'
npm run thumbsim -- simulator "$UDID" --out artifacts/session --title 'Play a track and add it to favorites in Drift'
```

Open `artifacts/session/window.png` and locate the display, excluding the bezel and toolbar. On the first tap, set `--viewport left,top,width,height` in pixels of that PNG. Use `--tap x,y` for coordinates within the display, from (0, 0) at the top left to (1, 1) at the bottom right.

The example starts with “Afterglow” paused in Drift, a demo music player. Adjust the coordinates for your window and device. **Each command with `--tap` sends a real tap to the selected simulator.** Verify the target and check the result of each action before continuing.

```sh
npm run thumbsim -- simulator "$UDID" --out artifacts/session \
  --viewport 63,135,681,1478 --tap 0.50,0.806 --label 'Play Afterglow' --wait 1350
```

Check that the play button has changed to a pause button in `1-after.png`. Then tap the heart to the right of the track title. The `--wait` option sets the delay between the tap and the screenshot in milliseconds. It defaults to 700 and accepts integers from 0 to 15000. Each tap appends a step to the same session and reuses the initial viewport. Keep the window size and orientation fixed.

```sh
npm run thumbsim -- simulator "$UDID" --out artifacts/session \
  --tap 0.887,0.647 --label 'Add to favorites' --wait 1050
```

- If you see an unexpected result or error, inspect the current window by omitting `--tap` before trying again. Use a new directory if the device name, window, or dimensions change.
- The command saves before and after PNGs, window metadata, `scenario.json`, and a self-contained `project.json` locally. If you've built Thumbsim, you can also open `replay.html` in that directory. Use test data because the files retain the contents of the screen.
- Check the images to see whether each action succeeded. This command captures just the two states around a tap. Playback skips the wait time, so you can't assess transition animations or response time. The command supports single taps only.
- Changing device size scales the same screen. To check layout changes on a different model, record the app on that model.

To save a first-person video and a reach report for all 30 conditions, run the following command.

```sh
npm run thumbsim -- render artifacts/session/scenario.json --out artifacts/left \
  --device standard --side left --span 170 --grip 75 --view pov
```

## Render a scenario from screenshots

Use a PNG, JPEG, or WebP screenshot from immediately before each action. Save the example below as `scenario.json` and place the images in `screens/`. You can also use a scenario exported from the web app.

```json
{
  "version": 1,
  "title": "Choose a photo",
  "steps": [
    { "screen": "home.png", "label": "Open the post", "action": "tap", "x": 0.5, "y": 0.91 },
    {
      "screen": "gallery.png",
      "label": "Scroll through the gallery",
      "action": "drag",
      "x": 0.56,
      "y": 0.78,
      "endX": 0.56,
      "endY": 0.31
    }
  ]
}
```

Coordinates run from (0, 0) at the top left of the image to (1, 1) at the bottom right. For a drag, specify the direction the finger moves. The optional `afterScreen` field names the image to show when the finger lifts after a reachable action. It adds a one-second hold at the end of that step. Still images cannot reproduce the app's transition animations or scrolling behavior.

```sh
npm run thumbsim -- render scenario.json --screens ./screens --out trial \
  --device max --side left --span 170 --grip 75 --view pov --fps 20
```

- Choose `mini`, `standard`, or `max` for `--device`, and `left` or `right` for `--side`.
- `--span` is the distance between the tips of the thumb and index finger spread on a flat surface (161–220 mm). `--grip` is the height of the index finger on the back of the device, measured from the bottom edge (50–105 mm).
- `--view` accepts `pov`, `orbit`, or `back`. Set `--fps` to an integer from 1 to 60. The video shows one setup at 900 × 1200 px. The report's `matrix` contains estimates for 30 combinations of device, hand, and span at the same grip height.
- If you omit `--screens`, Thumbsim loads images from the scenario's directory. Give each `screen` a filename without a directory path.
- `render` serves the build on the loopback interface and plays it in a headless browser. It runs locally without calling Codex.

## Plan and review with Astra

The `plan`, `review`, and `evaluate` commands send images to Codex. Use only material you can share. Sign in to the Codex CLI and choose a model that accepts images. The default is `gpt-6.3-astra`. Set `THUMBSIM_MODEL` to use another model available to your account.

```sh
npm run thumbsim -- plan ./screens --task 'Choose a photo' --out draft.json
npm run thumbsim -- render draft.json --screens ./screens --out draft-run
npm run thumbsim -- review draft-run/recording.mp4 --out review.md
```

- `plan` sends the task and all supported images directly inside the specified directory, including their filenames. Use 1–20 images. Hidden files and symbolic links are excluded. You can check the coordinates and screen order before rendering.
- `review` samples up to 20 roughly evenly spaced frames from an MP4 or WebM and sends them to Codex. The model sees only the simulated view. It receives no source screenshots, expected results, or reach estimates. Brief changes can fall between frames.
- Thumbsim runs Codex in a temporary directory with `--ephemeral --ignore-user-config --sandbox read-only` and disables the shell, apps, and web search. It removes temporary files on normal exit.

Run `evaluate` to complete the workflow in one command. It saves `scenario.json`, `recording.mp4`, `report.json`, and `review.md` in the output directory. The review combines the model's observations from the frames with a local summary of the 30 conditions and the reach margin for each action.

```sh
npm run thumbsim -- evaluate ./screens --task 'Choose a photo' --out study
```

## Verification

Run `node --test cli/workflow.test.mjs` to test video rendering and frame extraction. The test uses a synthetic page and a mock Codex executable. No images leave your machine.

In first-person mode, the CLI report's `povThumbOcclusion` field records each frame's timestamp in milliseconds and the estimated percentage of the screen covered by the thumb.
