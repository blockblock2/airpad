// AirPad window: camera → MediaPipe hand tracking → gesture.js → mouse.
import { FilesetResolver, HandLandmarker } from "../node_modules/@mediapipe/tasks-vision/vision_bundle.mjs";

const $ = (id) => document.getElementById(id);
const WIN = navigator.userAgent.includes("Windows");
if (WIN) { // Windows wording
  $("access").querySelector("div").innerHTML = "<b>AirPad can't move your mouse.</b> Something on this PC is blocking it. Try quitting AirPad (right-click its icon near the clock → Quit AirPad) and opening it again.";
  $("grant").style.display = "none";
}
const bridge = window.airpad || { // lets the page open in a normal browser for testing
  setKeys: async () => ({ toggle: true, stop: true }), pauseKeys() {}, setPauseOnMouse() {}, onStop() {}, onPaused() {},
  move() {}, moveTo() {}, clickTest: async () => false, click() {}, down() {}, up() {}, setOnTop() {}, onToggle() {}, onOnTop() {}, state() {},
  status: async () => ({ mac: false }), askAccess: async () => true,
  mouseCheck: async () => ({ ok: false, reason: "Not running inside AirPad (browser preview)." }),
};

// ---------- settings (remembered between launches) ----------
const saved = (() => { try { return JSON.parse(localStorage.getItem("airpad") || "{}"); } catch { return {}; } })();
const settings = { speed: 5, tapSensitivity: 5, tapThreshold: 0, clickMode: "tap", moveMode: "follow", onTop: true,
  pauseOnMouse: true, keys: { toggle: "Control+Alt+A", stop: "Control+Alt+S" }, ...saved };
const save = () => { try { localStorage.setItem("airpad", JSON.stringify(settings)); } catch {} };
// v2 measures taps by 3D finger bend, so old calibrations don't fit: calibrate again.
if (settings.calibVersion !== 2) { settings.calibVersion = 2; settings.tapThreshold = 0; settings.offeredCalib = false; save(); }

const gesture = window.AirPadGesture.createGesture(settings);
let enabled = true, handSeen = false, mouseOk = null, mouseReason = "";

function showTapSetting() {
  $("tap").value = settings.tapSensitivity;
  $("tapOut").textContent = settings.tapThreshold > 0 ? "✓" : settings.tapSensitivity;
  $("tapOut").title = settings.tapThreshold > 0 ? "Set by calibration. Move the slider to set it by hand." : "";
}
$("speed").value = settings.speed; $("speedOut").textContent = settings.speed;
$("speed").addEventListener("input", () => {
  settings.speed = Number($("speed").value); $("speedOut").textContent = settings.speed;
  gesture.set({ speed: settings.speed }); save();
});
showTapSetting();
$("tap").addEventListener("input", () => {
  settings.tapSensitivity = Number($("tap").value); settings.tapThreshold = 0; // by hand replaces calibration
  gesture.set({ tapSensitivity: settings.tapSensitivity, tapThreshold: 0 }); save(); showTapSetting();
});
function showClickMode() {
  for (const b of document.querySelectorAll("#clickMode button")) b.classList.toggle("on", b.dataset.mode === settings.clickMode);
  $("tapRow").style.display = settings.clickMode === "tap" ? "" : "none";
  $("meterLabel").textContent = settings.clickMode === "tap" ? "Tap" : "Pinch";
  $("hintClick").textContent = settings.clickMode === "tap" ? "Tap your pointer finger to click" : "Pinch thumb and pointer to click";
}
for (const b of document.querySelectorAll("#clickMode button")) b.addEventListener("click", () => {
  settings.clickMode = b.dataset.mode; gesture.set({ clickMode: settings.clickMode }); save(); showClickMode();
});
showClickMode();
function showMoveMode() {
  for (const b of document.querySelectorAll("#moveMode button")) b.classList.toggle("on", b.dataset.mode === settings.moveMode);
  $("speedLabel").textContent = settings.moveMode === "follow" ? "Reach" : "Speed";
  $("speedLabel").title = settings.moveMode === "follow" ? "Higher = a smaller hand movement covers the whole screen" : "";
}
for (const b of document.querySelectorAll("#moveMode button")) b.addEventListener("click", () => {
  settings.moveMode = b.dataset.mode; gesture.set({ moveMode: settings.moveMode }); save(); showMoveMode();
});
showMoveMode();
$("ontop").checked = settings.onTop;
bridge.setOnTop(settings.onTop);
$("ontop").addEventListener("change", () => { settings.onTop = $("ontop").checked; bridge.setOnTop(settings.onTop); save(); });
bridge.onOnTop((on) => { settings.onTop = on; $("ontop").checked = on; bridge.setOnTop(on); save(); });

function setEnabled(on) {
  enabled = on;
  if (!on) for (const e of gesture.lost()) apply(e);
  $("toggle").textContent = on ? "Turn off" : "Turn on";
  $("toggle").classList.toggle("off", !on);
  $("stage").classList.toggle("off", !on);
  showStatus();
}
$("toggle").addEventListener("click", () => setEnabled(!enabled));
bridge.onToggle(() => setEnabled(!enabled));

// ---------- keyboard shortcuts you choose ----------
const MAC = !WIN && navigator.userAgent.includes("Mac");
function keyLabel(acc) {
  if (!acc) return "None";
  const parts = acc.split("+");
  if (MAC) {
    const sym = { Control: "⌃", Alt: "⌥", Shift: "⇧", Command: "⌘" };
    return parts.map((p) => sym[p] || p).join("");
  }
  return parts.map((p) => (p === "Control" ? "Ctrl" : p === "Super" ? "Win" : p)).join("+");
}
const CODE_KEYS = { Space: "Space", Enter: "Return", Tab: "Tab", Escape: "Escape", Backspace: "Backspace", Delete: "Delete",
  ArrowUp: "Up", ArrowDown: "Down", ArrowLeft: "Left", ArrowRight: "Right", Home: "Home", End: "End", PageUp: "PageUp", PageDown: "PageDown",
  Minus: "-", Equal: "=", BracketLeft: "[", BracketRight: "]", Semicolon: ";", Quote: "'", Comma: ",", Period: ".", Slash: "/", Backslash: "\\", Backquote: "`" };
function accelFrom(e) {
  let key = null;
  if (/^Key[A-Z]$/.test(e.code)) key = e.code.slice(3);
  else if (/^Digit\d$/.test(e.code)) key = e.code.slice(5);
  else if (/^F\d{1,2}$/.test(e.code)) key = e.code;
  else key = CODE_KEYS[e.code] || null;
  if (!key) return null; // a modifier on its own: keep waiting
  const mods = [];
  if (e.ctrlKey) mods.push("Control");
  if (e.altKey) mods.push("Alt");
  if (e.shiftKey) mods.push("Shift");
  if (e.metaKey) mods.push(MAC ? "Command" : "Super");
  return [...mods, key].join("+");
}
function showKeys(msg, bad) {
  for (const b of document.querySelectorAll(".keybtn")) if (!b.classList.contains("rec")) b.textContent = keyLabel(settings.keys[b.dataset.key]);
  $("hintStop").textContent = keyLabel(settings.keys.stop);
  $("hintToggle").textContent = keyLabel(settings.keys.toggle);
  if (msg !== undefined) { $("keyMsg").textContent = msg; $("keyMsg").classList.toggle("bad", !!bad); }
}
async function applyKeys() {
  const ok = await bridge.setKeys(settings.keys);
  const taken = Object.keys(ok).filter((k) => !ok[k]).map((k) => (k === "stop" ? "Emergency stop" : "On / off"));
  showKeys(taken.length ? `${taken.join(" and ")}: that shortcut is already used by something else. Pick another.` : "", taken.length > 0);
}
let recording = null;
function stopRecording() {
  if (!recording) return;
  recording.classList.remove("rec"); recording = null;
  window.removeEventListener("keydown", onRecordKey, true);
  applyKeys();
}
function onRecordKey(e) {
  e.preventDefault(); e.stopPropagation();
  const acc = accelFrom(e);
  if (!acc) return;
  const name = recording.dataset.key;
  const hasMod = acc.includes("+");
  if (!hasMod && !/^F\d/.test(acc) && acc !== "Escape") { showKeys("Use at least one of " + (MAC ? "⌃ ⌥ ⇧ ⌘" : "Ctrl, Alt, Shift") + " with that key.", true); return; }
  const other = name === "stop" ? "toggle" : "stop";
  if (settings.keys[other] === acc) { showKeys("That's already your other AirPad shortcut.", true); return; }
  settings.keys = { ...settings.keys, [name]: acc }; save();
  showKeys(acc === "Escape" ? "Note: Escape won't work normally in other apps while AirPad is running." : "");
  stopRecording();
}
for (const b of document.querySelectorAll(".keybtn")) b.addEventListener("click", () => {
  if (recording === b) { stopRecording(); return; } // click again to cancel
  stopRecording();
  recording = b; b.classList.add("rec"); b.textContent = "Press keys…";
  showKeys("Press the keys you want together. Click the button again to cancel.");
  bridge.pauseKeys(); // so pressing the old shortcut doesn't fire while picking
  window.addEventListener("keydown", onRecordKey, true);
});
showKeys(); applyKeys();

// Emergency stop (from the shortcut or the menu bar)
let stoppedAt = 0;
bridge.onStop(() => { stoppedAt = performance.now(); setEnabled(false); });

// Pause while you use the real mouse
let mousePaused = false, resumeAnchor = null;
$("pauseMouse").checked = settings.pauseOnMouse;
bridge.setPauseOnMouse(settings.pauseOnMouse);
$("pauseMouse").addEventListener("change", () => { settings.pauseOnMouse = $("pauseMouse").checked; bridge.setPauseOnMouse(settings.pauseOnMouse); save(); });
bridge.onPaused((on) => {
  mousePaused = on;
  if (on) for (const e of gesture.lost()) apply(e);
  else resumeAnchor = "next"; // Follow hand: wait until your hand moves before taking the cursor back
  showStatus();
});

// ---------- can AirPad really move the mouse? (tries it, instead of trusting macOS's answer) ----------
async function checkMouse() {
  $("recheck").disabled = true; $("recheck").textContent = "Checking…";
  let r;
  try { r = await bridge.mouseCheck(); } catch (e) { r = { ok: false, reason: String(e) }; }
  mouseOk = !!r.ok; mouseReason = r.reason || "";
  $("accessWhy").textContent = mouseReason;
  $("access").classList.toggle("show", !mouseOk);
  $("recheck").disabled = false; $("recheck").textContent = "Check again";
  showStatus();
  return r;
}
$("grant").addEventListener("click", () => bridge.askAccess());
$("recheck").addEventListener("click", checkMouse);

let fatal = "", lastState = "";
function report() {
  const s = { enabled, status: $("status").textContent };
  const k = JSON.stringify(s);
  if (k !== lastState) { lastState = k; bridge.state(s); }
}
let shown = "";
function showStatus(text) {
  if (text) fatal = text;
  let label, cls = "";
  if (fatal) { label = fatal; cls = "warn"; }
  else if (calib) { label = "Calibrating"; cls = "go"; }
  else if (!enabled) label = performance.now() - stoppedAt < 4000 ? "Stopped" : "Off";
  else if (mousePaused) { label = "Paused · you're using the mouse"; cls = "pause"; }
  else if (mouseOk === false) { label = "Mouse blocked"; cls = "warn"; }
  else if (gesture.state() === "dragging") { label = "Dragging"; cls = "go"; }
  else if (handSeen) { label = "Tracking"; cls = "go"; }
  else label = "Show your hand";
  if (label + cls === shown) return; // nothing changed: don't touch the page
  shown = label + cls;
  const el = $("status");
  el.className = "pill" + (cls ? " " + cls : "");
  el.textContent = label;
  report();
}

// ---------- mouse ----------
let lastPos = null;
function sendMove(r) {
  if (settings.moveMode === "follow") {
    if (r.hold || !r.pos || mousePaused) return;
    if (resumeAnchor === "next") resumeAnchor = { ...r.pos };
    if (resumeAnchor) {
      if (Math.hypot(r.pos.u - resumeAnchor.u, r.pos.v - resumeAnchor.v) < 0.03) return;
      resumeAnchor = null;
    }
    // skip tiny changes (< about 1 pixel) so a still hand means a still cursor
    if (lastPos && Math.abs(r.pos.u - lastPos.u) < 0.0007 && Math.abs(r.pos.v - lastPos.v) < 0.0007) return false;
    lastPos = r.pos; bridge.moveTo(r.pos.u, r.pos.v); return true;
  }
  if (r.dx || r.dy) { bridge.move(r.dx, r.dy); return true; }
  return false;
}
function apply(e) {
  if (e.startsWith("click:")) bridge.click(Number(e.slice(6)));
  else if (e === "down") bridge.down();
  else if (e === "up") bridge.up();
}

// ---------- calibrate & test ----------
// Steps: mouse check → hold still (learns how much your hand shakes) →
// tap 5 times (learns how big your taps are) → try it (clicks are shown, not sent).
const REST_MS = 2500, TAPS = 5, TAP_TIMEOUT_MS = 25000;
let calib = null;

function calibView(html, buttons) {
  $("calibBody").innerHTML = html;
  const row = $("calibButtons"); row.innerHTML = "";
  for (const [label, fn, cls] of buttons) {
    const b = document.createElement("button"); b.textContent = label; b.className = cls || "";
    b.addEventListener("click", fn); row.appendChild(b);
  }
}
const bar = (f) => `<div class="prog"><i style="width:${Math.round(Math.min(1, f) * 100)}%"></i></div>`;
const dots = (n) => `<div class="dots">${Array.from({ length: TAPS }, (_, i) => `<span class="${i < n ? "on" : ""}"></span>`).join("")}</div>`;
const median = (a) => { const s = [...a].sort((x, y) => x - y); return s[Math.floor(s.length / 2)] || 0; };
const pct = (a, p) => { const s = [...a].sort((x, y) => x - y); return s[Math.min(s.length - 1, Math.floor(s.length * p))] || 0; };

function startCalib() {
  for (const e of gesture.lost()) apply(e);
  calib = { step: "mouse" };
  document.body.classList.add("calibrating");
  showStatus();
  calibView(`<h2>1 · Mouse check</h2><p>AirPad is nudging your cursor a little to check that macOS lets it…</p>`, [["Cancel", endCalib, "ghost"]]);
  checkMouse().then(async (r) => {
    if (!calib || calib.step !== "mouse") return;
    let clicked = null;
    if (r.ok) {
      calibView(`<h2>1 · Mouse check</h2><p>Moving works ✓. Now AirPad is clicking this button by itself…</p>
        <button id="clickTarget" class="target">Click target</button>`, [["Cancel", endCalib, "ghost"]]);
      clicked = false;
      const t = $("clickTarget");
      t.addEventListener("click", () => { clicked = true; t.textContent = "Clicked ✓"; });
      const rc = t.getBoundingClientRect();
      try { await bridge.clickTest(rc.left + rc.width / 2, rc.top + rc.height / 2); } catch {}
      await new Promise((res) => setTimeout(res, 300));
      if (!calib || calib.step !== "mouse") return;
    }
    const help = WIN ? `<p>Quit AirPad (right-click its icon near the clock → <b>Quit AirPad</b>) and open it again. If it still fails, some apps that run "as administrator" can't be clicked by normal apps — that's a Windows rule.</p>` : `<p>In <b>System Settings → Privacy &amp; Security</b>, turn on <b>AirPad</b> under <b>System &amp; App Protection Override</b> (choose <b>At Any Time</b>, and allow <b>all apps</b> if it asks which apps), and also under <b>Accessibility</b>. Then quit AirPad from the menu bar and open it again.</p>`;
    const next = settings.clickMode === "pinch" ? tryStep : restStep;
    if (r.ok && clicked) {
      calibView(`<h2>1 · Mouse check <span class="ok">✓</span></h2><p>AirPad can move <b>and click</b> your mouse.</p>`, [["Cancel", endCalib, "ghost"], ["Next", next]]);
    } else if (r.ok) {
      calibView(`<h2>1 · Mouse check <span class="bad">✗</span></h2><p>AirPad can <b>move</b> the mouse, but macOS blocked its <b>click</b>.</p>${help}<p class="small">You can still calibrate now.</p>`,
        [["Cancel", endCalib, "ghost"], ["Check again", startCalib, "ghost"], ["Next", next]]);
    } else {
      calibView(`<h2>1 · Mouse check <span class="bad">✗</span></h2><p>${r.reason || "macOS blocked AirPad."}</p>${help}<p class="small">You can still calibrate now.</p>`,
        [["Cancel", endCalib, "ghost"], ["Check again", startCalib, "ghost"], ["Next", next]]);
    }
  });
}

function restStep() {
  calib = { step: "rest", devs: [], ms: 0, last: 0 };
  showStatus();
  calibView(`<h2>2 · Hold still</h2><p>Hold your hand up in front of the camera like you're about to tap, pointer finger out. Keep it still.</p>${bar(0)}`, [["Cancel", endCalib, "ghost"]]);
}

function tapStep() {
  const noise = pct(calib.devs, 0.95);
  calib = { step: "taps", noise, floor: Math.max(noise * 2, 0.06), peaks: [], cur: null, start: performance.now() };
  calibView(`<h2>3 · Tap 5 times</h2><p>Now tap your pointer finger down and back up, like clicking a mouse. Wait a moment between taps.</p>${dots(0)}`, [["Cancel", endCalib, "ghost"], ["Start over", restStep, "ghost"]]);
}

function finishTaps() {
  const { noise, peaks } = calib;
  if (peaks.length < 3) {
    calibView(`<h2>3 · Tap 5 times <span class="bad">✗</span></h2><p>AirPad only saw ${peaks.length} tap${peaks.length === 1 ? "" : "s"}. Try moving your hand a little closer to the camera, keep your palm steady, and make each tap a clear flick of the finger. If taps keep getting missed, <b>Pinch</b> (thumb to pointer) is easier for the camera to see.</p>`,
      [["Cancel", endCalib, "ghost"], ["Use Pinch", () => { settings.clickMode = "pinch"; gesture.set({ clickMode: "pinch" }); save(); showClickMode(); tryStep(); }, "ghost"], ["Try again", restStep]]);
    return;
  }
  const typical = median(peaks);
  const on = Math.min(0.9, Math.max(noise * 2.2, typical * 0.55, 0.06));
  const shaky = on > typical * 0.85;
  settings.tapThreshold = Number(on.toFixed(3)); save(); gesture.set({ tapThreshold: settings.tapThreshold }); showTapSetting();
  tryStep(shaky);
}

function tryStep(shaky) {
  const pinch = settings.clickMode === "pinch";
  gesture.lost(); // start the test fresh
  calib = { step: "try", clicks: 0, moved: 0, last: "" };
  calibView(`<h2>${pinch ? "2" : "4"} · Try it</h2>${shaky === true ? `<p class="warnText">Your hand shook almost as much as you tapped, so clicks may be unreliable. Try resting your elbow, or tap a bit bigger.</p>` : ""}
    <p>Move your hand to move the cursor, and ${pinch ? "pinch your thumb and pointer together" : "tap"} to click. Clicks are only shown here, not clicked for real.</p>
    <div class="tries"><div><b id="tryMoved">—</b>Cursor moved</div><div><b id="tryClicks">0</b>Clicks seen</div></div>
    <div id="tryFlash" class="flash"></div>`,
    [[pinch ? "Check mouse again" : "Calibrate again", pinch ? startCalib : restStep, "ghost"], ["Done", endCalib]]);
}

function endCalib() {
  calib = null;
  for (const e of gesture.lost()) apply(e);
  document.body.classList.remove("calibrating");
  showStatus();
}
$("calibrate").addEventListener("click", startCalib);

// Called for every camera frame while calibrating. Returns true if the frame was used here.
function calibFrame(lm, now, aspect, world) {
  if (!calib || calib.step === "mouse") return !!calib;
  if (!lm) { gesture.lost(); if (calib.step === "rest") calib.last = 0; return true; }
  const r = gesture.update(lm, now, aspect, world);

  if (calib.step === "rest") {
    if (calib.last) calib.ms += now - calib.last;
    calib.last = now;
    if (calib.ms > 400) calib.devs.push(r.dev); // skip the first moment while the hand settles
    const p = document.querySelector("#calibBody .prog i"); if (p) p.style.width = Math.min(100, calib.ms / REST_MS * 100) + "%";
    if (calib.ms >= REST_MS && calib.devs.length >= 10) tapStep();
  } else if (calib.step === "taps") {
    const c = calib;
    if (!c.cur && r.dev > c.floor) c.cur = { peak: r.dev, t: now };
    else if (c.cur) {
      c.cur.peak = Math.max(c.cur.peak, r.dev);
      if (r.dev < c.floor * 0.7) {
        if (now - c.cur.t < 900) c.peaks.push(c.cur.peak); // long bends aren't taps
        c.cur = null;
        const d = document.querySelector("#calibBody .dots"); if (d) d.outerHTML = dots(c.peaks.length);
      }
    }
    if (c.peaks.length >= TAPS || now - c.start > TAP_TIMEOUT_MS) finishTaps();
  } else if (calib.step === "try") {
    if (sendMove(r)) calib.moved += settings.moveMode === "follow" ? 4 : Math.abs(r.dx) + Math.abs(r.dy);
    for (const e of r.events) {
      let label = "";
      if (e.startsWith("click:")) { calib.clicks++; label = ["", "Click!", "Double-click!", "Triple-click!"][Number(e.slice(6))]; }
      else if (e === "down") label = "Drag started…";
      else if (e === "up") label = "Dropped";
      const f = $("tryFlash"); if (f) { f.textContent = label; f.classList.remove("pop"); void f.offsetWidth; f.classList.add("pop"); }
    }
    if ($("tryClicks")) $("tryClicks").textContent = calib.clicks;
    if ($("tryMoved")) $("tryMoved").textContent = calib.moved > 100 ? "✓" : "—";
  }
  return true;
}

// ---------- drawing ----------
const BONES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],
  [9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];
const canvas = $("canvas"), ctx = canvas.getContext("2d");
function draw(lm, pressing) {
  if (document.hidden) return; // window hidden: skip drawing, tracking keeps going
  const w = Math.round(canvas.clientWidth * devicePixelRatio), h = Math.round(canvas.clientHeight * devicePixelRatio);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; } // resizing every frame is slow
  ctx.clearRect(0, 0, w, h);
  if (!lm) return;
  // match the video's object-fit: cover
  const v = $("video"), vw = v.videoWidth || 640, vh = v.videoHeight || 480;
  const s = Math.max(w / vw, h / vh), ox = (w - vw * s) / 2, oy = (h - vh * s) / 2;
  const P = (p) => [ox + p.x * vw * s, oy + p.y * vh * s];
  ctx.lineWidth = 2 * devicePixelRatio; ctx.strokeStyle = "rgba(233,235,241,.55)";
  for (const [a, b] of BONES) { const A = P(lm[a]), B = P(lm[b]); ctx.beginPath(); ctx.moveTo(...A); ctx.lineTo(...B); ctx.stroke(); }
  for (let i = 0; i < 21; i++) {
    const [x, y] = P(lm[i]), tip = i === 8;
    ctx.fillStyle = tip ? (pressing ? "#ffd23f" : "#fff") : "rgba(233,235,241,.8)";
    ctx.beginPath(); ctx.arc(x, y, (tip ? 7 : 3) * devicePixelRatio, 0, 7); ctx.fill();
  }
}

// ---------- camera + tracking ----------
async function makeTracker() {
  const files = await FilesetResolver.forVisionTasks(new URL("../node_modules/@mediapipe/tasks-vision/wasm", location.href).href);
  const opts = (delegate) => ({
    baseOptions: { modelAssetPath: new URL("/model/hand_landmarker.task", location.href).href, delegate },
    runningMode: "VIDEO", numHands: 1,
    minHandDetectionConfidence: 0.6, minHandPresenceConfidence: 0.6, minTrackingConfidence: 0.5,
  });
  try { return await HandLandmarker.createFromOptions(files, opts("GPU")); }
  catch { return await HandLandmarker.createFromOptions(files, opts("CPU")); }
}

// ---------- choosing the camera ----------
// Virtual cameras (OBS and friends) show a blank or old picture when their app is
// closed, so AirPad skips them unless you pick one yourself.
const VIRTUAL = /obs|virtual|snap camera|manycam|xsplit|mmhmm|ndi|droidcam virtual|e2esoft/i;
async function cameras() {
  try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput"); } catch { return []; }
}
async function pickCamera() {
  const list = await cameras();
  const saved = list.find((d) => d.deviceId === settings.cameraId) || list.find((d) => settings.cameraLabel && d.label === settings.cameraLabel);
  if (saved) return saved.deviceId;
  const real = list.filter((d) => !VIRTUAL.test(d.label));
  const builtIn = real.find((d) => /facetime|built-in|integrated|internal/i.test(d.label));
  return (builtIn || real[0] || list[0] || {}).deviceId;
}
async function fillCameraList() {
  const list = await cameras(), sel = $("camera");
  const current = $("video").srcObject && $("video").srcObject.getVideoTracks()[0];
  const currentId = current && current.getSettings().deviceId;
  sel.innerHTML = "";
  list.forEach((d, i) => {
    const o = document.createElement("option");
    o.value = d.deviceId;
    o.textContent = (d.label || "Camera " + (i + 1)) + (VIRTUAL.test(d.label) ? " (virtual)" : "");
    o.selected = d.deviceId === currentId;
    sel.appendChild(o);
  });
  sel.disabled = list.length < 2;
}
async function openCamera(deviceId) {
  const video = $("video");
  const old = video.srcObject;
  if (old) old.getTracks().forEach((t) => t.stop());
  const base = { width: 640, height: 480, frameRate: { ideal: 60 } };
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: deviceId ? { ...base, deviceId: { exact: deviceId } } : base, audio: false }); }
  catch (e) { if (!deviceId) throw e; stream = await navigator.mediaDevices.getUserMedia({ video: base, audio: false }); } // that camera is gone: use any
  video.srcObject = stream;
  await video.play();
  return stream.getVideoTracks()[0];
}
$("camera").addEventListener("change", async () => {
  const sel = $("camera");
  try {
    const track = await openCamera(sel.value);
    settings.cameraId = track.getSettings().deviceId; settings.cameraLabel = track.label; save();
    for (const e of gesture.lost()) apply(e);
  } catch { $("msg").textContent = "Couldn't open that camera. It may be in use by another app."; }
  fillCameraList();
});
try { navigator.mediaDevices.addEventListener("devicechange", fillCameraList); } catch {}

async function start() {
  const video = $("video");
  try {
    // First open any camera (this asks permission, which reveals camera names), then switch to the right one.
    let track = await openCamera(settings.cameraId || undefined);
    const want = await pickCamera();
    if (want && track.getSettings().deviceId !== want) track = await openCamera(want);
    fillCameraList();
  } catch (e) {
    $("msg").textContent = WIN
      ? "AirPad can't use the camera. Check Settings → Privacy & security → Camera (and that no other app is using it), then reopen AirPad."
      : "AirPad can't use the camera. Allow it in System Settings → Privacy & Security → Camera, then reopen AirPad.";
    showStatus("No camera"); return;
  }
  $("msg").textContent = "Loading hand tracking… (first time downloads about 8 MB)";
  let tracker;
  try { tracker = await makeTracker(); }
  catch (e) {
    $("msg").textContent = "Couldn't load hand tracking. Check your internet for the first launch, then reopen AirPad.";
    showStatus("Error"); console.error(e); return;
  }
  $("msg").textContent = "";
  if (!settings.tapThreshold && !settings.offeredCalib) { settings.offeredCalib = true; save(); startCalib(); }

  let lastFrame = -1;
  const meter = $("meter"), fill = meter.querySelector("i");
  const frame = () => {
    if (video.readyState >= 2 && video.currentTime !== lastFrame) {
      lastFrame = video.currentTime;
      const now = performance.now();
      const res = tracker.detectForVideo(video, now);
      const lm = res.landmarks && res.landmarks[0];
      const world = res.worldLandmarks && res.worldLandmarks[0];
      const was = handSeen;
      handSeen = !!lm;
      const aspect = (video.videoWidth || 640) / (video.videoHeight || 480);
      if (calib) {
        calibFrame(lm, now, aspect, world);
      } else if (lm && enabled) {
        const r = gesture.update(lm, now, aspect, world);
        sendMove(r); // always send: the mouse check tells you if macOS blocks it
        r.events.forEach(apply);
      } else if (was && !lm) {
        for (const e of gesture.lost()) apply(e);
      }
      // tap meter: how close the last finger movement was to a click
      const m = lm && (enabled || calib) ? Math.min(1.5, meterNow) : 0;
      fill.style.width = Math.min(100, m * 100) + "%";
      meter.classList.toggle("hit", m >= 1);
      draw(lm && (enabled || calib) ? lm : null, gesture.state() !== "idle");
      showStatus();
    }
  };
  // Run on each new camera frame as soon as it arrives; the timer is a backup for
  // when the window is hidden (frame callbacks can pause then, timers don't).
  if (video.requestVideoFrameCallback) {
    const onFrame = () => { frame(); video.requestVideoFrameCallback(onFrame); };
    video.requestVideoFrameCallback(onFrame);
  }
  const backup = () => { frame(); setTimeout(backup, 10); };
  backup();
}
// The tap meter shows the latest finger movement against the click line, in every mode.
let meterNow = 0;
const realUpdate = gesture.update;
gesture.update = (lm, t, a, w) => { const r = realUpdate(lm, t, a, w); meterNow = r.meter; return r; };

checkMouse();
start();

// Browser preview only (not inside AirPad): lets automated tests feed fake hands.
if (!window.airpad) window.__airpadTest = { frame: (lm, t, w) => { handSeen = !!lm; calibFrame(lm, t, 4 / 3, w); showStatus(); }, settings };
