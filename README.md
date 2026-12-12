# Thumbsim

**English** | [日本語](README.ja.md)

Can you reach the next button without shifting your grip? Can you see what changed while your thumb is still on the screen?

Thumbsim is a local 3D prototype for testing one-handed mobile interfaces. Start with screenshots, or use the 3D phone on macOS to tap an app in iOS Simulator. Replay the screen and thumb together from the user's point of view, then change the phone, hand, or grip to see where the task gets harder.

## Quick start

[Download Thumbsim.html](https://github.com/HeavenOSK/thumbsim/releases/latest/download/Thumbsim.html) and open it in Chrome to try the music player demo or test your own screenshots. The standalone app works offline without installing Node.js. Live iOS input and Codex integration require the source checkout.

To build from source, use Node.js 22.13 or later and run these commands from the repository root.

```sh
npm ci
npm run build
```

Open `dist/Thumbsim.html` in a browser with WebGL 2 support. The file includes the images, 3D model, and code. Chrome is recommended for importing files and recording video.

1. In the music player demo, select **First person** and press Play. Watch the thumb cover the playback position during the drag in step 3.
2. Turn on **Reach** and select step 5, **Close player**. Switch hands or move the grip higher to see how the reach estimate changes.
3. Open **Compare 30 setups** for the full sequence or a single action. Select a cell to see that setup in 3D.

In **Orbit**, drag to rotate and scroll to zoom. Press Space to play or pause. Use the left and right arrow keys to move between actions.

## Choose a language

Use the language menu in the header to switch between **English** and **日本語** without losing your playback position or edits. The v0.1.0 download has Japanese controls only. Build from source to use the language menu.

On first launch, Thumbsim uses the first supported language in your browser preferences and defaults to English if neither is listed. It remembers your choice when browser storage is available. Add `?lang=ja` or `?lang=en` to the URL to override the saved choice.

Thumbsim requests new Codex scenarios in the selected language. Existing project text and images stay unchanged. For the [CLI](cli/README.md#choose-a-language), use `--lang ja` or `--lang en`.

## Review an app in Codex

Install the [Thumbsim skill](skills/thumbsim/SKILL.md) to evaluate an app from a Codex chat, even when you are working in another repository. The skill requires Node.js 22.13 or later, FFmpeg, and either Playwright's Chromium or Google Chrome. Run the following once from the Thumbsim repository root.

```sh
npm ci
npm run build
npm run skill:install
```

The installer creates a symlink at `~/.agents/skills/thumbsim` pointing into this checkout. Keep the checkout in place. The installer preserves any unrelated skill with the same name.

In a new Codex chat, name the app and the task. The skill uses your language for the conversation and the review. This example uses Drift, a demo music player in a separate repository.

> $thumbsim In Drift, play “Afterglow,” add it to favorites, tap the seek bar at 70%, and skip to the next track. For a left-handed grip, report total thumb travel and check the video to see whether my thumb hides the result of each tap.

If you ask for a general one-handed review, Codex proposes a task and asks what matters most. If the goal is clear, it proceeds directly. [Example review questions](skills/thumbsim/references/evaluation.md) cover how often an action occurs, travel distance, visible feedback, possible grip changes, and comparisons between layouts.

- **Record an app.** On macOS, prepare a test screen in iOS Simulator with Xcode. The skill can send real taps to the selected simulator without opening the Thumbsim web app. [Codex Computer Use](skills/thumbsim/references/computer-use.md) lets Codex inspect each result and synchronize tap timestamps with the device recording. [cua-driver](skills/thumbsim/references/cua-driver.md) can record a sequence by checking a fixed part of the screen before each tap, or reconstruct individual actions from before-and-after images.
- **Replay a saved task.** Supply a `project.json` to evaluate a recording without sending the actions again. The defaults are an iPhone 16, the right hand, a 190 mm thumb-to-index span, and a 75 mm grip height.
- **Inspect the result.** The skill produces a first-person MP4, reach estimates for 30 conditions, and images for each action. If the chat model cannot inspect the video directly, it reviews samples every 0.25 seconds across the recording alongside frames from before, during, and after each tap. It can inspect brief changes frame by frame.
- **Choose test data carefully.** Images and recordings retain the screen contents. Use data you can share in the current chat. The skill runs the review in that session without starting a separate `codex exec` process.

## Live iOS Simulator

Use this mode to tap the 3D phone yourself. It requires macOS, Xcode, a booted iOS Simulator, FFmpeg, and `cua-driver`. Build the project as shown in [Quick start](#quick-start) and use the local server for live input.

1. Open the test screen in Device Hub's compact view. Give the device a name distinct from other booted simulators. Check `cua-driver status`. If the driver is stopped, run `cua-driver serve` in a separate terminal.
2. Run `npm start` and open the printed URL. Choose the phone, hand, span, and grip height. Select **Live iOS** in the header and pick the target device.
3. Align the purple outline with the display. If it includes the bezel or toolbar, drag from the top left to the bottom right of the display to correct it. Keep the window size and orientation fixed during recording.
4. Select **Connect and record**, then tap the 3D screen. **These taps control the selected simulator.** You can name each action before tapping. Check the result before continuing. Thumbsim ignores taps on the case and targets outside the modeled reach.
5. Select **Finish and replay**. A recording lasts up to 30 seconds. Change the camera or hand and use **Record** to save the 3D video. Choose **Export** → **Project** to save the recording with its frames for later playback. You can also [render an MP4 from the CLI](cli/README.md#render-a-recorded-project).

Live input supports individual taps in portrait orientation. Rapid repeated taps, long presses, and swipes are unsupported. Thumbsim uses `cua-driver` to refresh the window preview and `xcrun simctl io recordVideo` to record only the simulator display. It processes the silent footage locally.

Playback samples the device recording at up to 15 fps and reuses the previous frame while the screen is still. The thumb appears to touch the screen from input dispatch until the driver acknowledges it, for at least 120 ms. Playback keeps up to 700 ms before the first tap and preserves the intervals between taps. Load on the Mac or simulator can delay the preview. These timings cannot establish exactly when the device accepted a touch or how quickly the app responded.

## Generate a scenario with the Codex CLI

Sign in to the Codex CLI and [build Thumbsim](#quick-start). Run `npm start` and open the local URL, or use `npm run dev` during development. The standalone HTML file cannot start the CLI.

1. Under **Scenario**, select **Add with Codex** and describe the task. In the demo, try “Play the track, add it to favorites, then seek back near the beginning.”
2. Select the screenshots that precede the actions. Importing files with **Add images** or drag and drop clears the previous selection. The numbers show the order in which Codex will receive them. Select 1–20 images, with a limit of 48 MiB for the entire request.
3. Choose **New scenario** or **Append to current**, then select **Generate scenario**. Thumbsim sends the prompt and selected images through the local Codex CLI. It gives the images temporary numbered names so the model does not receive the original filenames. The default model is `gpt-6.3-astra`. Set `THUMBSIM_MODEL` before starting the server to choose a different model.
4. Inspect each action and adjust the tap point or drag path before adding it. Closing the dialog leaves the original scenario unchanged. Use **Stop generation** to cancel a running request.
5. Switch between scenarios in the list under **Scenario**. In **Export**, choose **Project** to save all scenarios or **Scenario** to save only the selected sequence.

## Use your own screenshots

Choose **Import** and select one or more PNG, JPEG, or WebP images showing the screen before each action. Thumbsim orders them by filename. In the editor, click to place a tap or drag in the direction the finger should move. Use **Add action** for multiple actions on the same screen.

- **Save your work before closing the page.** There is no autosave. An exported project includes images, actions, device, hand, grip, and camera mode.
- If you export only the scenario JSON, import it together with the matching image files. Coordinates range from (0, 0) at the top left to (1, 1) at the bottom right. Images stretch to fill the display. Use screenshots from each target device if the aspect ratio or layout changes.
- **Record** saves the whole scenario at normal speed from the current camera, without action markers or colored overlays. Keep the browser tab visible during recording.
- Editing, playback, and measurements run in the browser. The [CLI commands](cli/README.md) `plan`, `review`, and `evaluate` send images or extracted video frames to Codex when you run them. Choose only material you can share.

## Interpret the measurements

**Travel.** In the report, `travel.plannedMm` adds the straight-line distance from the end of each action to the start of the next and the lengths of all drag paths. It excludes movement to the first target and the final return to rest. If a target is unreachable, `travel.reachablePrefix` gives the number of consecutive actions and the distance up to that point. The planned distance cannot tell you the thumb's actual trajectory or how tiring a task feels.

**Reach and playback.** Thumbsim estimates reach for each action. When replaying a live recording, it freezes the screen at the first target outside the selected grip's reach and skips subsequent input. Changing phones scales the same screen. Record the app on each phone to compare actual layouts.

In screenshot scenarios, each step is an independent trial. The thumb stops at the reach boundary if it cannot reach the target. For a reachable action, an optional result image appears when the thumb lifts. The next step begins with its specified starting image. Check the recorded screen to establish whether the action succeeded. Thumbsim does not model the full hit area, rounded display corners, camera cutouts, muscle strength, drop risk, fatigue, or individual joint limits.

**Model assumptions.** Thumbsim estimates the reach boundary from the [CHI 2014 model](https://www.netlab.tkk.fi/~oulasvir/pubs/paper2117.pdf), using physical device dimensions, grip height, and the distance between the tips of the thumb and index finger spread on a flat surface. The index finger extends horizontally 56 mm across the back from the gripping edge. The model mirrors this geometry for the left hand. The comparison uses five test spans of 170, 180, 190, 200, and 210 mm. These values carry no population or percentile estimates.

**Reach margin.** The signed distance in millimeters runs from the target center to the nearest point on the estimated boundary. For a straight drag, Thumbsim uses the smallest margin along the path.

| English | 日本語 | Margin |
| --- | --- | --- |
| In reach | 余裕あり | At least 16 mm inside the boundary |
| Near limit | 境界付近 | From 0 to less than 16 mm inside |
| Out of reach | 範囲外 | Below 0 mm |

The original study reported a mean cross-validation RMSE of about 16 mm. Thumbsim uses that distance as a rough guide. It has no measured threshold for comfort.

**Visibility.** The 3D hand illustrates the reach estimate. In first-person view, Thumbsim projects the thumb onto a rectangular screen to estimate the area it covers. This cannot establish where a person looked or what they missed. Device dimensions come from Apple's specifications for the [iPhone 13 mini](https://support.apple.com/ja-jp/111873), [iPhone 16](https://support.apple.com/ja-jp/121029), and [iPhone 16 Pro Max](https://support.apple.com/ja-jp/121032).

## Development and testing

Use a version of Node.js supported by Vite, at least 22.13. To start the development server, run the following commands.

```sh
npm ci
npm run dev
```

The build writes the web app to `dist/` and creates the standalone `dist/Thumbsim.html`. Integration tests require FFmpeg, ffprobe, and either Playwright's Chromium or Google Chrome.

```sh
npm run build
npm test
npm run test:integration
```

See the [CLI guide](cli/README.md) for batch workflows, JSON formats, and details of what the CLI sends to Codex.

## License

Thumbsim is available under the [MIT License](LICENSE). Bundled dependencies retain their own licenses. The build writes their notices to `dist/licenses.md` and embeds them in the standalone HTML file.
