# Review questions and measures

Choose the examples that fit the user's question. Give the user's own hypothesis priority. Start with the action and what happened, then use numbers to explain the finding.

## Choose a question

- **Efficiency.** How many actions and how much travel does it take to go from playing a track to skipping it? Look for long moves and repeated trips between controls. Mark the task incomplete if a target is unreachable, even when the planned route is short.
- **Repeated reaches.** When moving between Play and Favorite repeatedly, where do long moves or reaches near the boundary cluster? Report travel alongside reach margin. Neither measures muscle effort or fatigue.
- **Frequency and impact.** Does the issue occur during setup or every day? Use reported frequency or usage data and explain how easily someone can recover. For example, ten independent runs of a 50 mm task add up to 500 mm of planned travel per day within those runs. Label assumptions and avoid assigning weights when frequency is unknown.
- **Visible feedback.** Can the user see the heart change color or the elapsed time update during contact, after release, and before the next action? Inspect the specific indicator. Whole-screen occlusion alone cannot establish whether it was hidden.
- **Possible grip changes.** Which action falls outside reach for which combination of hand, grip, and phone? Change just the grip height and check whether other actions become harder to reach. The model cannot measure actual grip changes or the risk of dropping the phone.
- **Before and after.** Record each layout separately. Hold the task, start state, success criteria, device, hand, span, grip, and camera constant. Report completion and the change in the selected measures. Mention trade-offs, such as shorter travel that hides a progress indicator.

## Read the report

In `report.json`, `travel` describes the planned path on the selected phone's screen in millimeters. It excludes the initial approach, movement above the screen, and the final return to rest. A single tap has 0 mm of travel even if it is difficult to reach.

- `travel.plannedMm` sums the straight lines from each action's endpoint to the next start (`betweenMm`) and the drag paths (`dragMm`). See `travel.steps` for the breakdown. `travel.longestHop` identifies the longest move between actions and the two one-based step numbers. It is null for a single action.
- `travel.firstUnreachableStep` identifies the first target outside reach, or is null if all targets are reachable. The full plan includes actions beyond that step. Also report `travel.reachablePrefix.stepCount` and `travel.reachablePrefix.plannedMm` for the consecutive actions completed before it. Screenshot scenarios test individual steps independently.
- `matrix` combines three phones, both hands, and five thumb-to-index spans at a fixed grip height. A negative margin is outside reach. The range from 0 to just under 16 mm is a provisional boundary band. These test cases do not represent population shares. Switching devices scales the same layout. Render each setup separately to get its travel report.

For the [Drift example](cua-driver.md#record-a-known-sequence), playing a track, adding it to favorites, seeking to 70%, and skipping it takes four taps and about 63.9 mm of planned travel on the standard phone. The move from Play to Favorite accounts for about 33.7 mm. Consider how often the two actions occur together and whether the left thumb can reach the heart before prioritizing a change. These distances apply only to the example coordinates.

## Inspect motion

For each timeline sheet, compute a frame's time as `firstMs + index * intervalMs`, with a zero-based index on that page. Ignore empty cells after `count`. For a brief notification or the moment of release, inspect every frame in a short interval. The following command extracts frames 12–27 from the skill's 20 fps video, covering 0.60–1.35 seconds at 50 ms intervals. Adjust the range for the event.

```sh
ffmpeg -nostdin -n -v error -i recording.mp4 \
  -vf "select='between(n,12,27)',scale=360:-2,tile=4x4" -frames:v 1 detail.jpg
```

If only a video is available, check its frame rate and duration. To make overview sheets, run the following command in a fresh output directory with the correct input path.

```sh
ffmpeg -nostdin -n -v error -i recording.mp4 -vf 'fps=4,scale=360:-2,tile=4x4' flow-%03d.jpg
```

Distinguish device footage, reconstructions from stills, and 3D predictions. Tool dispatch and inspection delays cannot establish human speed, hesitation, or app latency. Cite what you could see, for example, “The thumb covers the heart at 9.10 seconds. The green heart is visible at 9.60 seconds.” Leave anything that may have occurred between samples unverified.
