# 🖐 AirPad

Turn the air in front of your webcam into a mouse — on **Mac** and **Windows**.

- **Move your hand** → the cursor goes where your hand is (**Follow hand**), or moves like a trackpad (**Trackpad**)
- **Tap your pointer finger** (bend it down toward the screen and back) → click
- Or switch **Click with** to **Pinch**: touch thumb and pointer together → click (easiest for the camera to see)
- **Tap twice quickly** → double-click
- **Tap and hold, then move** → drag (straighten your finger to drop)
- **Take your hand away** → like lifting off a trackpad; put it back anywhere and the cursor doesn't jump
- **Emergency stop** — **⌃⌥S** on Mac / **Ctrl+Alt+S** on Windows: AirPad stops right away and lets go of any drag
- **⌃⌥A** on Mac / **Ctrl+Alt+A** on Windows turns AirPad on and off from anywhere
- You can change both shortcuts in AirPad's window: click the shortcut and press the keys you want
- **Pause while I use the real mouse** (on by default): touch your mouse or trackpad and AirPad steps aside; it comes back 1.5 seconds after you stop
- **Menu bar icon** (top right): filled = on, outline = off. Click it to turn AirPad on/off, show or hide the camera window, or quit. Closing the camera window keeps AirPad running up there.

## Install

```bash
bananapeel install blockblock2/airpad
```

- **Mac:** press ⌘ Space and type **AirPad**. It lives in the menu bar (top right), not the Dock.
- **Windows:** open the Start menu and type **AirPad**. It lives near the clock (click **^** if it's hidden). Left-click the icon to show or hide the camera window, right-click for the menu.

The first launch takes about a minute (it installs Electron and downloads the 8 MB hand-tracking model once). You need [Node.js](https://nodejs.org) 18 or newer.

### The first time (Mac)

1. macOS asks to use the **camera** → click **OK**.
2. In **System Settings → Privacy & Security**, turn on **AirPad** under **System & App Protection Override** (macOS 27.3 and newer) and under **Accessibility**. If AirPad isn't in a list, click **+**, press **Command + Shift + G**, paste `~/.airpad/AirPad.app`, and click **Open**. Then quit AirPad from the menu bar and open it again.
3. **Calibrate & test** starts by itself the first time. It checks that AirPad can really move your mouse, learns how still your hand is and how big your taps are, then lets you try clicking safely.

AirPad checks for real that it can move the mouse. If it can't, an orange banner says so. After an update, turn AirPad off and on again in those lists.

### The first time (Windows)

Windows may ask to let AirPad use the camera — click **Yes**. No other permission is needed. (Windows doesn't let normal apps click inside apps that run "as administrator", so AirPad can't click those.)

## Tips

- **Camera** (under the camera picture): pick which camera AirPad uses. It skips virtual cameras like OBS unless you choose one, and remembers your choice.

- Keep your hand 30–60 cm (1–2 ft) from the camera, palm facing down or toward the screen.
- The **Tap** bar under the camera shows how hard you're tapping. Cross the yellow line to click. If clicks are hard to do, raise **Tap sensitivity**; if it clicks by accident, lower it.
- Slow hand movements are precise, fast ones go far.
- Everything runs on your Mac. The camera picture never leaves it.

## How it works

- `renderer/app.js` reads the camera and finds 21 points on your hand with Google's MediaPipe Hand Landmarker.
- `renderer/gesture.js` turns those points into moves and taps (tested in `test/`, run `npm test`).
- `mouse-native.cjs` moves and clicks the mouse from inside AirPad — CoreGraphics on Mac, user32 on Windows (through [koffi](https://koffi.dev)). `mouse.js` is a Mac backup helper in case that can't load.

- `start.cjs` is the launcher BananaPeel runs on every system: it installs packages the first time and opens AirPad.
