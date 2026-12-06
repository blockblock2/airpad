# 🖐 AirPad

Turn the air in front of your Mac's camera into a trackpad.

- **Move your hand** → the mouse moves (like your finger on a trackpad)
- **Tap your pointer finger** → click
- **Tap twice quickly** → double-click
- **Tap and hold, then move** → drag (straighten your finger to drop)
- **Take your hand away** → like lifting off a trackpad; put it back anywhere and the cursor doesn't jump
- **⌃⌥A** (Control-Option-A) turns AirPad on and off from anywhere
- **Menu bar icon** (top right): filled = on, outline = off. Click it to turn AirPad on/off, show or hide the camera window, or quit. Closing the camera window keeps AirPad running up there.

## Install

```bash
bananapeel install blockblock2/airpad
```

Then press ⌘ Space and type **AirPad**. It lives in the menu bar (top right of your screen), not the Dock. The first launch takes about a minute (it installs Electron and downloads the 8 MB hand-tracking model once).

### The first time

1. macOS asks to use the **camera** → click **OK**.
2. AirPad shows an orange banner: click **Open Accessibility settings** and turn on **AirPad**. (macOS won't let any app move the mouse without this.) The banner goes away by itself.

If you update AirPad and the mouse stops moving, turn AirPad off and on again in that same Accessibility list.

## Tips

- Keep your hand 30–60 cm (1–2 ft) from the camera, palm facing down or toward the screen.
- The **Tap** bar under the camera shows how hard you're tapping. Cross the yellow line to click. If clicks are hard to do, raise **Tap sensitivity**; if it clicks by accident, lower it.
- Slow hand movements are precise, fast ones go far.
- Everything runs on your Mac. The camera picture never leaves it.

## How it works

- `renderer/app.js` reads the camera and finds 21 points on your hand with Google's MediaPipe Hand Landmarker.
- `renderer/gesture.js` turns those points into moves and taps (tested in `test/`, run `npm test`).
- `mouse.js` is a tiny JavaScript-for-Automation helper (built into macOS) that actually moves and clicks the mouse.

Mac only for now.
