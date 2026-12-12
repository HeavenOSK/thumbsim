---
name: thumbsim
description: Evaluate one-handed mobile UI tasks with Thumbsim. Use for thumb reach, travel, visual feedback, first-person video reviews, recording taps in iOS Simulator, or comparing a task across hands and phones. Exclude general design critiques and app latency benchmarks.
---

# Thumbsim

Use the user's language for both the conversation and the review. Turn the goal into a short sequence of actions, find the coordinates yourself, and handle recording and first-person playback without asking the user to operate the browser.

## Agree on the question

- If the user has a specific question, briefly state the task, what counts as success, and what you will check. Proceed without asking them to confirm details they already gave. For a recording-only request, deliver the video without a critique.
- For a broad request like “Evaluate this app,” propose a short task and ask one focused question before operating, recording, or evaluating. For example, “For Drift, I suggest playing a track, adding it to favorites, then skipping to the next track. Should I focus on completing that sequence without changing grip, minimizing travel, or seeing the result of each tap?” Wait for the answer.
- If the user leaves the choice to you, pick the most relevant task and state your assumptions. Use only the [review questions and measures](references/evaluation.md) that help answer the user's question. Avoid a fixed scorecard or an overall score.

## Choose the input

Use the absolute path to `scripts/thumbsim` beside this file as `TS`. Run it from the app's project. For Japanese or English requests, use `--lang ja` or `--lang en` to match the command output and report notes to the review language. Preserve the original project text. Keep recordings and outputs in a new private directory outside version control. Rendering requires Node.js 22.13 or later, FFmpeg, and Chromium or Chrome. If needed, build once with `npm ci && npm run build` in the Thumbsim repository.

- **Saved project or scenario** — Go to [playback and review](#playback-and-review). Do not send the actions to the device again.
- **Video only** — Review what the footage shows. Skip steps that require a project or report. Do not infer millimeters without screen dimensions and coordinates.
- **Live app** — Check the project's launch instructions and test screens. Prefer recording in iOS Simulator. Use `xcrun simctl` for installation and launch. Work on the selected test device with test data. Avoid unrequested sends, purchases, or deletions.
- **Screenshots** — Save a `scenario.json` alongside the images and render it. Derive the coordinates from the supplied images. State that actual transitions and responses remain unverified. The following example uses one screenshot.

```json
{
  "version": 1,
  "title": "Drift player",
  "steps": [
    { "action": "tap", "label": "Play Afterglow", "screen": "player.jpg", "x": 0.5, "y": 0.806 }
  ]
}
```

## Record in iOS Simulator

Choose an observable success cue for each step. In Drift, Play changes to Pause, the heart turns green, and the title and artwork change when you skip a track. Record individual taps in portrait orientation. Use a new directory path for `SESSION` and include the requested hand, phone, span, and grip in `setup`.

Use one method for inspection and input per recording. Honor the user's choice when specified. Otherwise choose an available method.

- [Codex Computer Use](references/computer-use.md) lets you inspect the UI between actions. Use `capture` to record the device and `sync` to align the video with the tap log. This path works without cua-driver.
- [cua-driver](references/cua-driver.md) checks the target window before each tap. Use `run` for a known sequence or `simulator` for before-and-after images when the next action depends on the result.

Ask which device to use only if you cannot identify it uniquely. On error, inspect the current screen and saved evidence. Never resend a tap of uncertain delivery through either method.

## Playback and review

1. Compare `setup` in `take/report.json` with the requested conditions. Reuse the video in `take/` if they match. To render a new video or change conditions, run `"$TS" render "$PROJECT" --out "$NEW_DIR"` with a fresh output path. If only the hand changes, add just `--side left` or `--side right` to preserve the other settings.
2. Inspect the entire first-person `recording.mp4`. If the current session cannot view the video directly, open every page in `evidence.json` under `timeline.sheets` in order. Read each page left to right, top to bottom for `count` frames, starting at `firstMs` and advancing by `intervalMs` (usually 250 ms). [Inspect brief or unclear changes frame by frame](references/evaluation.md#inspect-motion).
3. Open the available `before`, `target`, and `end` images for each action. Check what the thumb covers, what remains visible after release, and whether the next action is clear. Compare with `original` when available. The video sample time is `targetMs`. A freeze from `blockedByStep` onward is a fixed-grip prediction. Verify the app's actual outcome separately and avoid inferring latency.
4. Write `review.md` in the output directory. Answer the agreed question, identify the setup and how you inspected the footage, and cite timestamps. Separate observations, model predictions, and unknowns. Suggest a change and how to test it. Keep the review in this chat without launching another Codex process or transferring materials elsewhere. Return a short summary and links to the video, review, and `replay.html` when available.
