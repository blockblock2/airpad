// AirPad — main process. Opens the little camera window, and turns the moves and
// clicks it sends into real mouse events (mouse-native.cjs; mouse.js is a backup).
const { app, BrowserWindow, ipcMain, systemPreferences, globalShortcut, protocol, net, shell, session, Tray, Menu, nativeImage, screen } = require("electron");
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");

const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const isMac = process.platform === "darwin", isWin = process.platform === "win32";

app.setName("AirPad");
if (isWin) app.setAppUserModelId("com.blockblock2.airpad"); // Windows shows "AirPad", not "Electron"
// Only one AirPad at a time: opening it again just shows the camera window.
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
app.on("second-instance", () => showWindow());
// Keep tracking at full speed even when AirPad's window is behind other windows.
app.commandLine.appendSwitch("disable-renderer-backgrounding");
app.commandLine.appendSwitch("disable-background-timer-throttling");
app.commandLine.appendSwitch("disable-backgrounding-occluded-windows");

// The page loads from app://airpad/… (a private, secure address) so the camera
// and the hand-tracking engine work without running any local server.
protocol.registerSchemesAsPrivileged([{
  scheme: "app",
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
}]);

let win = null, helper = null, quitting = false, tray = null;
let ui = { enabled: true, status: "Starting…", onTop: true };

// ---------- keyboard shortcuts (chosen in AirPad's window) ----------
let keys = { toggle: "Control+Alt+A", stop: "Control+Alt+S" };
function emergencyStop() {
  ui.enabled = false;            // block moves right away, before the window even hears about it
  mouse("up");                    // let go of any drag
  if (win) win.webContents.send("stop");
  updateTray();
}
function registerKeys(next) {
  globalShortcut.unregisterAll();
  const ok = {};
  const add = (name, fn) => {
    const acc = next[name];
    if (!acc) { ok[name] = true; return; }
    try { ok[name] = globalShortcut.register(acc, fn); } catch { ok[name] = false; }
  };
  add("toggle", () => { if (win) win.webContents.send("toggle"); });
  add("stop", emergencyStop);
  keys = next;
  updateTray();
  return ok; // false = macOS/Windows or another app already uses that shortcut
}

// ---------- pause while you use the real mouse ----------
// AirPad remembers where it last put the cursor. If the cursor is somewhere else,
// you moved the real mouse/trackpad: AirPad pauses until it's been still for a moment.
let pauseOnMouse = true, paused = false, expect = null, lastReal = null, quietSince = 0;
const RESUME_MS = 1500;
function watchRealMouse() {
  setInterval(() => {
    if (!native) return;
    const p = screen.getCursorScreenPoint();
    const now = Date.now();
    if (!pauseOnMouse || !ui.enabled) { expect = p; lastReal = p; if (paused) setPaused(false); return; }
    if (!paused) {
      if (expect && Math.hypot(p.x - expect.x, p.y - expect.y) > 6) { setPaused(true); quietSince = now; lastReal = p; }
      else if (!expect) expect = p;
    } else {
      if (lastReal && Math.hypot(p.x - lastReal.x, p.y - lastReal.y) > 1) quietSince = now; // still moving it
      lastReal = p;
      if (now - quietSince > RESUME_MS) { expect = p; setPaused(false); }
    }
  }, 50);
}
function setPaused(on) {
  paused = on;
  if (on) mouse("up");
  if (win) win.webContents.send("paused", on);
}

// ---------- mouse ----------
// Main way: AirPad posts mouse events itself (so macOS checks AirPad's own permission).
let native = null, nativeError = "";
function loadNative() {
  if (!isMac && !isWin) return;
  try { native = require("./mouse-native.cjs").load(screen); }
  catch (e) { native = null; nativeError = e.message; console.error("[mouse] native failed, using helper:", e.message); }
}
// The renderer's moves and clicks are ignored while AirPad is off, stopped, or
// paused because you're using the real mouse.
function fromHand(action, ...args) {
  if (!ui.enabled || paused) return;
  mouse(action, ...args);
}
function mouse(action, ...args) {
  if (native && (action === "move" || action === "moveTo")) {
    if (native.busy()) return;
    try { const to = native[action](...args); if (to) expect = { x: to.x, y: to.y }; } catch (e) { nativeError = e.message; }
    return;
  }
  if (native) {
    // while a click is pressed (35 ms), don't move — the click must land where it started
    if ((action === "move" || action === "moveTo") && native.busy()) return;
    try { native[action](...args); } catch (e) { nativeError = e.message; }
    return;
  }
  if (action === "move") send(`m ${args[0] | 0} ${args[1] | 0}`);
  else if (action === "moveTo") send(`a ${Math.round(args[0])} ${Math.round(args[1])}`);
  else if (action === "click") send(`c ${args[0]}`);
  else if (action === "down") send("d");
  else if (action === "up") send("u");
}

// Backup way: the osascript helper (mouse.js), only used if the main way can't load.
let helperError = "", posWaiters = [];
function startHelper() {
  if (!isMac || quitting) return;
  helper = spawn("/usr/bin/osascript", ["-l", "JavaScript", path.join(__dirname, "mouse.js")], { stdio: ["pipe", "pipe", "pipe"] });
  helper.stdin.on("error", () => {});
  let buf = "";
  helper.stdout.on("data", (d) => {
    buf += d; const lines = buf.split("\n"); buf = lines.pop();
    for (const line of lines) {
      if (line.startsWith("pos ")) { const [x, y] = line.slice(4).split(" ").map(Number); const w = posWaiters.shift(); if (w) w({ x, y }); }
      else if (line.startsWith("error ")) helperError = line.slice(6);
    }
  });
  helper.stderr.on("data", (d) => { helperError = String(d).trim(); console.error("[mouse]", helperError); });
  helper.on("exit", () => {
    helper = null; posWaiters.splice(0).forEach((w) => w(null));
    if (!quitting) setTimeout(startHelper, 1000);
  });
}
function cursor() {
  return new Promise((resolve) => {
    if (!helper) return resolve(null);
    posWaiters.push(resolve); send("p");
    setTimeout(() => { const i = posWaiters.indexOf(resolve); if (i >= 0) { posWaiters.splice(i, 1); resolve(null); } }, 1500);
  });
}
const wait = (ms) => new Promise((r) => setTimeout(r, ms));
// Really tries to move the mouse a little and checks that it moved.
async function mouseCheck() {
  if (!isMac && !isWin) return { ok: false, reason: "AirPad works on Mac and Windows." };
  if (!native && isWin) return { ok: false, reason: "AirPad couldn't load its mouse control: " + nativeError };
  if (native) {
    let allowed = false;
    try { allowed = native.allowed(); } catch {}
    try {
      const a = native.where();
      native.move(40, 0); await wait(120);
      let b = native.where();
      native.move(-40, 0);
      if (Math.abs(b.x - a.x) < 5) { // maybe at the right edge: try left
        native.move(-40, 0); await wait(120); b = native.where(); native.move(40, 0);
      }
      if (Math.abs(b.x - a.x) >= 5) return { ok: true };
    } catch (e) { nativeError = e.message; }
    return { ok: false, reason: allowed
      ? "macOS says AirPad is allowed, but the cursor didn't move." + (nativeError ? " (" + nativeError + ")" : "")
      : "macOS hasn't given AirPad permission to control the mouse yet." };
  }
  if (!helper) { startHelper(); await wait(800); }
  helperError = helperError || nativeError;
  const a = await cursor();
  if (!a) return { ok: false, reason: "AirPad's mouse helper didn't answer. " + helperError };
  send("m 40 0"); await wait(150);
  const b = await cursor();
  send("m -40 0");
  if (!b) return { ok: false, reason: "AirPad's mouse helper stopped. " + helperError };
  const moved = Math.abs(b.x - a.x) >= 5;
  // At a screen edge the cursor can't go right; try left instead.
  if (!moved) {
    send("m -40 0"); await wait(150); const c = await cursor(); send("m 40 0");
    if (c && Math.abs(c.x - a.x) >= 5) return { ok: true };
  }
  return moved ? { ok: true } : { ok: false, reason: "macOS blocked AirPad from moving the mouse." + (helperError ? " (" + helperError + ")" : "") };
}

function send(line) {
  if (helper && helper.stdin.writable) helper.stdin.write(line + "\n");
}

// ---------- hand model: downloaded once, then kept for offline use ----------
let modelJob = null;
function modelFile() {
  const file = path.join(app.getPath("userData"), "hand_landmarker.task");
  if (fs.existsSync(file) && fs.statSync(file).size > 100000) return Promise.resolve(file);
  if (!modelJob) {
    modelJob = (async () => {
      const res = await net.fetch(MODEL_URL);
      if (!res.ok) throw new Error("HTTP " + res.status);
      const buf = Buffer.from(await res.arrayBuffer());
      fs.mkdirSync(path.dirname(file), { recursive: true });
      fs.writeFileSync(file + ".part", buf);
      fs.renameSync(file + ".part", file);
      return file;
    })().finally(() => { modelJob = null; });
  }
  return modelJob;
}

function createWindow() {
  win = new BrowserWindow({
    width: 340, height: 640, minWidth: 300, minHeight: 460,
    title: "AirPad", alwaysOnTop: true, acceptFirstMouse: true, resizable: true, fullscreenable: false,
    backgroundColor: "#14161c", icon: path.join(__dirname, "icon.png"), autoHideMenuBar: true,
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      backgroundThrottling: false, contextIsolation: true, sandbox: true,
    },
  });
  if (isMac) win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  win.loadURL("app://airpad/renderer/index.html");
  // Closing the window just hides it; AirPad keeps working from the menu bar.
  win.on("close", (e) => { if (!quitting) { e.preventDefault(); win.hide(); updateTray(); } });
  win.on("show", updateTray);
  win.on("closed", () => { win = null; });
}

// ---------- menu bar icon ----------
function showWindow() {
  if (!win) return;
  win.show(); win.focus(); app.focus({ steal: true });
}
function updateTray() {
  if (!tray) return;
  let img;
  if (isMac) {
    img = nativeImage.createFromPath(path.join(__dirname, "tray", ui.enabled ? "trayOnTemplate.png" : "trayOffTemplate.png"));
    img.setTemplateImage(true); // black/white that follows the menu bar's look
  } else {
    // Windows/Linux: the coloured app icon (faded when off), so it shows on dark and light taskbars
    img = nativeImage.createFromPath(path.join(__dirname, ui.enabled ? "icon.png" : "tray/trayOff.png")).resize({ width: 16, height: 16, quality: "best" });
  }
  tray.setImage(img);
  tray.setToolTip("AirPad — " + ui.status);
  const visible = !!(win && win.isVisible());
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "AirPad: " + ui.status, enabled: false },
    { type: "separator" },
    { label: ui.enabled ? "Turn Off" : "Turn On", accelerator: keys.toggle || undefined, click: () => win && win.webContents.send("toggle") },
    { label: "Emergency Stop", accelerator: keys.stop || undefined, enabled: ui.enabled, click: emergencyStop },
    { label: visible ? "Hide Camera Window" : "Show Camera Window", click: () => (visible ? win.hide() : showWindow()) },
    { label: "Keep Window on Top", type: "checkbox", checked: ui.onTop, click: (m) => win && win.webContents.send("on-top", m.checked) },
    { type: "separator" },
    { label: "Quit AirPad", accelerator: isMac ? "Command+Q" : undefined, click: () => app.quit() },
  ]));
}

app.whenReady().then(async () => {
  protocol.handle("app", async (req) => {
    const rel = decodeURIComponent(new URL(req.url).pathname);
    if (rel === "/model/hand_landmarker.task") {
      try { return net.fetch(pathToFileURL(await modelFile()).toString()); }
      catch (e) { return new Response("Couldn't download the hand model: " + e.message, { status: 502 }); }
    }
    const file = path.normalize(path.join(__dirname, rel));
    if (!file.startsWith(__dirname + path.sep)) return new Response("Not found", { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });

  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(perm === "media"));
  session.defaultSession.setPermissionCheckHandler((wc, perm) => perm === "media");

  if (isMac) { try { await systemPreferences.askForMediaAccess("camera"); } catch {} }
  loadNative();
  if (!native) startHelper();
  if (isMac && app.dock) app.dock.hide(); // a menu bar app: no Dock icon
  tray = new Tray(nativeImage.createEmpty());
  updateTray();
  if (!isMac) tray.on("click", () => (win && win.isVisible() ? win.hide() : showWindow())); // Windows: left-click opens it
  createWindow();

  registerKeys(keys); // the window sends your own choices once it loads
  watchRealMouse();
});

ipcMain.on("move", (e, dx, dy) => fromHand("move", dx | 0, dy | 0));
ipcMain.handle("set-keys", (e, next) => registerKeys({ toggle: String(next.toggle || ""), stop: String(next.stop || "") }));
ipcMain.on("pause-keys", () => globalShortcut.unregisterAll()); // while you're picking new keys
ipcMain.on("set-pause-on-mouse", (e, on) => { pauseOnMouse = !!on; if (!on && paused) setPaused(false); });
// Follow hand: u, v are 0..1 across the main screen
ipcMain.on("move-to", (e, u, v) => {
  const b = screen.getPrimaryDisplay().bounds;
  fromHand("moveTo", b.x + Math.min(1, Math.max(0, u)) * (b.width - 1), b.y + Math.min(1, Math.max(0, v)) * (b.height - 1));
});
// Click test: really clicks a spot in AirPad's own window (x, y in the window), then puts the cursor back.
ipcMain.handle("click-test", async (e, x, y) => {
  if (!win) return false;
  const back = native ? native.where() : null;
  const b = win.getContentBounds();
  win.show();
  mouse("moveTo", b.x + x, b.y + y); await wait(80);
  mouse("click", 1); await wait(250);
  if (back) mouse("moveTo", back.x, back.y);
  return true;
});
ipcMain.on("click", (e, n) => fromHand("click", Math.max(1, Math.min(3, n | 0))));
ipcMain.on("down", () => fromHand("down"));
ipcMain.on("up", () => mouse("up")); // letting go is always allowed
ipcMain.handle("mouse-check", () => mouseCheck());
ipcMain.handle("status", () => ({
  mac: isMac, win: isWin,
  accessibility: isMac ? systemPreferences.isTrustedAccessibilityClient(false) : false,
}));
ipcMain.handle("ask-access", () => {
  if (!isMac) return false;
  let ok = false;
  try { if (native) ok = native.ask(); } catch {}                  // macOS's "control your computer" prompt
  ok = systemPreferences.isTrustedAccessibilityClient(!ok) || ok;   // the Accessibility prompt
  if (!ok) shell.openExternal("x-apple.systempreferences:com.apple.preference.security");
  return ok;
});
ipcMain.on("on-top", (e, on) => { ui.onTop = !!on; if (win) win.setAlwaysOnTop(ui.onTop); updateTray(); });
ipcMain.on("state", (e, s) => {
  const changed = s.enabled !== ui.enabled || s.status !== ui.status;
  ui.enabled = !!s.enabled; ui.status = String(s.status || "");
  if (changed) updateTray();
});

app.on("before-quit", () => { quitting = true; });
app.on("activate", showWindow); // opening AirPad again (Spotlight/Finder) shows the window
app.on("will-quit", () => {
  quitting = true;
  globalShortcut.unregisterAll();
  mouse("up");
  if (helper) helper.stdin.end();
});
