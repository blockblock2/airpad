// AirPad — main process. Opens the little camera window, and passes mouse
// moves/clicks from it to the macOS mouse helper (mouse.js).
const { app, BrowserWindow, ipcMain, systemPreferences, globalShortcut, protocol, net, shell, session, Tray, Menu, nativeImage } = require("electron");
const { spawn } = require("node:child_process");
const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");

const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/hand_landmarker/hand_landmarker/float16/1/hand_landmarker.task";
const isMac = process.platform === "darwin";

app.setName("AirPad");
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

// ---------- mouse helper ----------
function startHelper() {
  if (!isMac || quitting) return;
  helper = spawn("/usr/bin/osascript", ["-l", "JavaScript", path.join(__dirname, "mouse.js")], { stdio: ["pipe", "ignore", "pipe"] });
  helper.stdin.on("error", () => {});
  helper.stderr.on("data", (d) => console.error("[mouse]", String(d).trim()));
  helper.on("exit", () => { helper = null; if (!quitting) setTimeout(startHelper, 1000); });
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
    width: 340, height: 470, minWidth: 300, minHeight: 400,
    title: "AirPad", alwaysOnTop: true, resizable: true, fullscreenable: false,
    backgroundColor: "#14161c",
    webPreferences: {
      preload: path.join(__dirname, "preload.cjs"),
      backgroundThrottling: false, contextIsolation: true, sandbox: true,
    },
  });
  win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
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
  const img = nativeImage.createFromPath(path.join(__dirname, "tray", ui.enabled ? "trayOnTemplate.png" : "trayOffTemplate.png"));
  img.setTemplateImage(true);
  tray.setImage(img);
  tray.setToolTip("AirPad — " + ui.status);
  const visible = !!(win && win.isVisible());
  tray.setContextMenu(Menu.buildFromTemplate([
    { label: "AirPad: " + ui.status, enabled: false },
    { type: "separator" },
    { label: ui.enabled ? "Turn Off" : "Turn On", accelerator: "Control+Alt+A", click: () => win && win.webContents.send("toggle") },
    { label: visible ? "Hide Camera Window" : "Show Camera Window", click: () => (visible ? win.hide() : showWindow()) },
    { label: "Keep Window on Top", type: "checkbox", checked: ui.onTop, click: (m) => win && win.webContents.send("on-top", m.checked) },
    { type: "separator" },
    { label: "Quit AirPad", accelerator: "Command+Q", click: () => app.quit() },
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
  startHelper();
  if (isMac && app.dock) app.dock.hide(); // a menu bar app: no Dock icon
  tray = new Tray(nativeImage.createEmpty());
  updateTray();
  createWindow();

  globalShortcut.register("Control+Alt+A", () => { if (win) win.webContents.send("toggle"); });
});

ipcMain.on("move", (e, dx, dy) => send(`m ${dx | 0} ${dy | 0}`));
ipcMain.on("click", (e, n) => send(`c ${Math.max(1, Math.min(3, n | 0))}`));
ipcMain.on("down", () => send("d"));
ipcMain.on("up", () => send("u"));
ipcMain.handle("status", () => ({
  mac: isMac,
  accessibility: isMac ? systemPreferences.isTrustedAccessibilityClient(false) : false,
}));
ipcMain.handle("ask-access", () => {
  if (!isMac) return false;
  const ok = systemPreferences.isTrustedAccessibilityClient(true); // shows the macOS prompt
  if (!ok) shell.openExternal("x-apple.systempreferences:com.apple.preference.security?Privacy_Accessibility");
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
  if (helper) { send("u"); helper.stdin.end(); }
});
