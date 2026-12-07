// AirFit — main process: opens the window and serves the app and the body-tracking model.
const { app, BrowserWindow, protocol, net, session, systemPreferences } = require("electron");
const path = require("node:path");
const fs = require("node:fs");
const { pathToFileURL } = require("node:url");

const MODEL_URL = "https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task";
const isMac = process.platform === "darwin", isWin = process.platform === "win32";

app.setName("AirFit");
if (isWin) app.setAppUserModelId("com.blockblock2.airfit");
if (!app.requestSingleInstanceLock()) { app.quit(); process.exit(0); }
let win = null;
app.on("second-instance", () => { if (win) { if (win.isMinimized()) win.restore(); win.show(); win.focus(); } });

// The page loads from app://airfit/… (private and secure), so the camera works without a local server.
protocol.registerSchemesAsPrivileged([{
  scheme: "app",
  privileges: { standard: true, secure: true, supportFetchAPI: true, corsEnabled: true, stream: true },
}]);

// The body model is downloaded once (about 9 MB), then kept for offline use.
let modelJob = null;
function modelFile() {
  const file = path.join(app.getPath("userData"), "pose_landmarker_full.task");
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

app.whenReady().then(async () => {
  protocol.handle("app", async (req) => {
    const rel = decodeURIComponent(new URL(req.url).pathname);
    if (rel === "/model/pose.task") {
      try { return net.fetch(pathToFileURL(await modelFile()).toString()); }
      catch (e) { return new Response("Couldn't download the body model: " + e.message, { status: 502 }); }
    }
    const file = path.normalize(path.join(__dirname, rel));
    if (!file.startsWith(__dirname + path.sep)) return new Response("Not found", { status: 404 });
    return net.fetch(pathToFileURL(file).toString());
  });
  session.defaultSession.setPermissionRequestHandler((wc, perm, cb) => cb(perm === "media"));
  session.defaultSession.setPermissionCheckHandler((wc, perm) => perm === "media");
  if (isMac) { try { await systemPreferences.askForMediaAccess("camera"); } catch {} }

  win = new BrowserWindow({
    width: 1200, height: 780, minWidth: 900, minHeight: 600, title: "AirFit",
    backgroundColor: "#0f1117", icon: path.join(__dirname, "icon.png"), autoHideMenuBar: true,
    webPreferences: { contextIsolation: true, sandbox: true },
  });
  win.loadURL("app://airfit/renderer/index.html");
  win.on("closed", () => { win = null; });
});
app.on("window-all-closed", () => app.quit());
