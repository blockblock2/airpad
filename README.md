# 🖐 AirPad

Turn the air in front of your Mac's camera into a trackpad.

- **Move your hand** → the mouse moves (like your finger on a trackpad)
- **Tap your pointer finger** (bend it down toward the screen and back) → click
- Or switch **Click with** to **Pinch**: touch thumb and pointer together → click (easiest for the camera to see)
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
2. In **System Settings → Privacy & Security**, turn on **AirPad** under **System & App Protection Override** (macOS 27.3 and newer) and under **Accessibility**. If AirPad isn't in a list, click **+**, press **Command + Shift + G**, paste `~/.airpad/AirPad.app`, and click **Open**. Then quit AirPad from the menu bar and open it again.
3. **Calibrate & test** starts by itself the first time. It checks that AirPad can really move your mouse, learns how still your hand is and how big your taps are, then lets you try clicking safely.

AirPad checks for real that it can move the mouse. If it can't, an orange banner says so. After an update, turn AirPad off and on again in those lists.

## Tips

- Keep your hand 30–60 cm (1–2 ft) from the camera, palm facing down or toward the screen.
- The **Tap** bar under the camera shows how hard you're tapping. Cross the yellow line to click. If clicks are hard to do, raise **Tap sensitivity**; if it clicks by accident, lower it.
- Slow hand movements are precise, fast ones go far.
- Everything runs on your Mac. The camera picture never leaves it.

## How it works

- `renderer/app.js` reads the camera and finds 21 points on your hand with Google's MediaPipe Hand Landmarker.
- `renderer/gesture.js` turns those points into moves and taps (tested in `test/`, run `npm test`).
- `mouse-native.cjs` moves and clicks the mouse from inside AirPad with macOS's CoreGraphics (through [koffi](https://koffi.dev)). `mouse.js` is a backup helper in case that can't load.

Mac only for now.
