# 🏃 AirFit

Exercise with your webcam. AirFit tracks your whole body (33 points — shoulders, elbows, hips, knees, ankles…) and counts for you. Works on **Mac** and **Windows**.

| Exercise | How to stand | What counts |
|---|---|---|
| 🦵 **Squats** | Facing the camera | Knees bend past ~110°, then you stand tall. Half squats don't count (and it tells you). |
| ⭐ **Jumping Jacks** | Facing the camera | Hands over your head **and** feet wide, then back together |
| 🙌 **Arm Raises** | Facing the camera (standing or sitting) | Both hands above your head, then down by your sides |
| 🏃 **High Knees** | Facing the camera | Each knee lifted toward hip height |
| 💪 **Push-ups** | **Sideways** to the camera | Elbows bend to ~90°, then straighten |
| 🧱 **Plank** | **Sideways** to the camera | Seconds held in a straight line (tells you if your hips sag or pike) |

- **Quick workout:** 10 squats → 20 jumping jacks → 12 arm raises → 30 high knees → 30 s plank, with a get-ready countdown and 10 s rest between.
- **Count out loud**, a beep on each rep, and form tips on screen.
- **Today** totals and a 🔥 day streak, saved on your computer only.
- Pick your **camera** (virtual cameras like OBS are skipped unless you choose one).

## Install

```bash
bananapeel install blockblock2/airpad@fit
```

Then open **AirFit** (⌘ Space on Mac, Start menu on Windows). The first launch takes about a minute and downloads the 9 MB body-tracking model once. Needs [Node.js](https://nodejs.org) 18+.

Stand 2–3 metres (6–10 ft) back so the camera sees you from head to feet.

## How it works

- `renderer/app.js`: camera → Google's MediaPipe Pose Landmarker.
- `renderer/coach.js`: turns body points into reps, hold time and tips (tested in `test/`, run `npm test`).
- `start.cjs`: the launcher BananaPeel runs on every system.
