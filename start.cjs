#!/usr/bin/env node
// AirPad launcher for Mac, Windows and Linux (used by `bananapeel install` and `bananapeel dmg`).
// First run: copies the app somewhere writable and installs its packages
// (Electron + MediaPipe hand tracking). After that it just opens AirPad.
"use strict";
const fs = require("node:fs");
const path = require("node:path");
const os = require("node:os");
const crypto = require("node:crypto");
const { spawn, spawnSync, execFileSync } = require("node:child_process");

const SRC = __dirname;
const RT = path.join(os.homedir(), ".airpad");
const WORK = path.join(RT, "app");
const LOG = path.join(RT, "launcher.log");
const MAC = process.platform === "darwin", WIN = process.platform === "win32";

const say = (s) => console.log("\x1b[33m🍌 " + s + "\x1b[0m");
function fail(msg) {
  console.log("\n\x1b[31m✖ " + msg + "\x1b[0m");
  if (WIN) { console.log("\nPress Enter to close."); try { fs.readSync(0, Buffer.alloc(1)); } catch {} }
  process.exit(1);
}
const log = (s) => fs.appendFileSync(LOG, s);
const tail = () => { try { return fs.readFileSync(LOG, "utf8").split("\n").slice(-25).join("\n"); } catch { return ""; } };
const sleep = (ms) => Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
const readOr = (f, d = "") => { try { return fs.readFileSync(f, "utf8").trim(); } catch { return d; } };

fs.mkdirSync(WORK, { recursive: true });
console.log("\n   🖐  AirPad\n");

// 1. Copy the app to a writable folder when it has changed (inside a .app it may be read-only)
const SKIP = new Set(["node_modules", ".git"]);
function files(dir, rel = "") {
  let out = [];
  for (const e of fs.readdirSync(path.join(dir, rel), { withFileTypes: true })) {
    if (!rel && SKIP.has(e.name)) continue;
    const r = rel ? rel + "/" + e.name : e.name;
    if (e.isDirectory()) out = out.concat(files(dir, r));
    else if (e.isFile()) out.push(r);
  }
  return out;
}
const hashOf = (list, dir) => {
  const h = crypto.createHash("sha1");
  for (const f of list.sort()) { h.update(f + "\0"); h.update(fs.readFileSync(path.join(dir, f))); }
  return h.digest("hex");
};
const HASH = hashOf(files(SRC), SRC);
if (readOr(path.join(RT, ".copied")) !== HASH) {
  say("Setting up…");
  try {
    for (const e of fs.readdirSync(WORK)) if (e !== "node_modules") fs.rmSync(path.join(WORK, e), { recursive: true, force: true });
    for (const f of files(SRC)) {
      fs.mkdirSync(path.dirname(path.join(WORK, f)), { recursive: true });
      fs.copyFileSync(path.join(SRC, f), path.join(WORK, f));
    }
  } catch (e) { fail("Couldn't copy the app to " + WORK + ": " + e.message); }
  fs.writeFileSync(path.join(RT, ".copied"), HASH);
}

// 2. Install packages when package-lock.json changes
const LOCK = crypto.createHash("sha1").update(readOr(path.join(WORK, "package-lock.json"))).digest("hex");
if (!fs.existsSync(path.join(WORK, "node_modules")) || readOr(path.join(RT, ".installed")) !== LOCK) {
  say("Installing (first time only, about a minute)…");
  // Use the npm that came with this Node, and put this Node first on PATH for install scripts.
  const nodeDir = path.dirname(process.execPath);
  const env = { ...process.env, PATH: nodeDir + path.delimiter + (process.env.PATH || "") };
  const cliSpots = [
    path.join(nodeDir, "node_modules", "npm", "bin", "npm-cli.js"),           // Windows
    path.join(nodeDir, "..", "lib", "node_modules", "npm", "bin", "npm-cli.js"), // Mac/Linux
  ];
  const cli = cliSpots.find((p) => fs.existsSync(p));
  const npm = (args) => {
    const fd = fs.openSync(LOG, "a");
    const r = cli
      ? spawnSync(process.execPath, [cli, ...args], { cwd: WORK, env, stdio: ["ignore", fd, fd] })
      : spawnSync(WIN ? "npm.cmd" : "npm", args, { cwd: WORK, env, stdio: ["ignore", fd, fd], shell: WIN });
    fs.closeSync(fd);
    return r.status === 0;
  };
  if (!npm(["ci", "--no-audit", "--no-fund"]) && !npm(["install", "--no-audit", "--no-fund"]))
    fail("Installing packages failed. Details: " + LOG);
  fs.writeFileSync(path.join(RT, ".installed"), LOCK);
}

// 3. Open it
if (MAC) {
  // A renamed copy of Electron, so macOS shows "AirPad" with its icon and keeps
  // your permissions for it. (The "built" note lives outside AirPad.app: any extra
  // file inside the app breaks its signature, and then macOS forgets your permissions.)
  const APP = path.join(RT, "AirPad.app");
  const sh = (cmd, args, ok) => { try { execFileSync(cmd, args, { stdio: "ignore" }); return true; } catch { return !!ok; } };
  fs.rmSync(path.join(APP, ".built"), { force: true });
  let fresh = false;
  if (!fs.existsSync(APP) || readOr(path.join(RT, ".built")) !== HASH + LOCK || !sh("codesign", ["--verify", APP])) {
    const E = path.join(WORK, "node_modules", "electron", "dist", "Electron.app");
    if (!fs.existsSync(E)) fail("Electron didn't install. Details: " + LOG);
    fs.rmSync(APP, { recursive: true, force: true });
    execFileSync("cp", ["-R", E, APP]);
    const P = path.join(APP, "Contents", "Info.plist");
    const plist = (key, value) =>
      sh("/usr/libexec/PlistBuddy", ["-c", `Set :${key} ${value}`, P]) || sh("/usr/libexec/PlistBuddy", ["-c", `Add :${key} string ${value}`, P]);
    plist("CFBundleName", "AirPad");
    plist("CFBundleDisplayName", "AirPad");
    plist("CFBundleIdentifier", "com.blockblock2.airpad");
    plist("NSCameraUsageDescription", "AirPad watches your hand through the camera to move the mouse. Nothing is recorded or sent anywhere.");
    let icon = "electron.icns";
    try { icon = execFileSync("/usr/libexec/PlistBuddy", ["-c", "Print :CFBundleIconFile", P]).toString().trim() || icon; } catch {}
    if (!icon.endsWith(".icns")) icon += ".icns";
    if (fs.existsSync(path.join(WORK, "icon.png")))
      sh("sips", ["-s", "format", "icns", path.join(WORK, "icon.png"), "--out", path.join(APP, "Contents", "Resources", icon)], true);
    sh("codesign", ["--force", "--deep", "--sign", "-", APP], true);
    fs.writeFileSync(path.join(RT, ".built"), HASH + LOCK);
    fresh = true;
  }
  // Open it through macOS (not as a child of this Terminal window), so macOS
  // sees AirPad itself — not Terminal — as the app using the camera and mouse.
  say("Opening AirPad…");
  if (!sh("open", [APP, "--stdout", LOG, "--stderr", LOG, "--args", WORK])) fail("Couldn't open " + APP);
  sleep(4000);
  if (!sh("pgrep", ["-f", path.join(APP, "Contents", "MacOS") + "/"])) fail("AirPad closed right after starting.\n" + tail() + "\nThe log is in " + LOG);
  console.log("\n   AirPad is open — look for its icon in the menu bar. You can close this window.");
  if (fresh) {
    console.log("\n   AirPad was just (re)built, so macOS needs your OK again:");
    console.log("   System Settings → Privacy & Security → System & App Protection Override");
    console.log("   (and Accessibility): remove any old AirPad with −, then add " + APP + " with +.");
  }
} else {
  const exe = WIN
    ? path.join(WORK, "node_modules", "electron", "dist", "electron.exe")
    : path.join(WORK, "node_modules", "electron", "dist", "electron");
  if (!fs.existsSync(exe)) fail("Electron didn't install. Details: " + LOG);
  say("Opening AirPad…");
  const fd = fs.openSync(LOG, "a");
  const child = spawn(exe, [WORK], { detached: true, stdio: ["ignore", fd, fd], windowsHide: false });
  child.unref();
  let exited = false;
  child.on("exit", () => { exited = true; });
  setTimeout(() => {
    if (exited) fail("AirPad closed right after starting.\n" + tail() + "\nThe log is in " + LOG);
    console.log("\n   AirPad is open — look for its icon " + (WIN ? "near the clock (click ^ if it's hidden)" : "in the tray") + ". This window closes by itself.");
    setTimeout(() => process.exit(0), 3000);
  }, 4000);
}
