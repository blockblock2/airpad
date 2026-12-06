// AirPad window: camera → MediaPipe hand tracking → gesture.js → mouse.
import { FilesetResolver, HandLandmarker } from "../node_modules/@mediapipe/tasks-vision/vision_bundle.mjs";

const $ = (id) => document.getElementById(id);
const bridge = window.airpad || { // lets the page open in a normal browser for testing
  move() {}, click() {}, down() {}, up() {}, setOnTop() {}, onToggle() {}, onOnTop() {}, state() {},
  status: async () => ({ mac: false, accessibility: true }), askAccess: async () => true,
};

// ---------- settings (remembered between launches) ----------
const saved = (() => { try { return JSON.parse(localStorage.getItem("airpad") || "{}"); } catch { return {}; } })();
const settings = { speed: 5, tapSensitivity: 5, onTop: true, ...saved };
const save = () => { try { localStorage.setItem("airpad", JSON.stringify(settings)); } catch {} };

const gesture = window.AirPadGesture.createGesture(settings);
let enabled = true, handSeen = false;

function bindSlider(id, out, key) {
  $(id).value = settings[key]; $(out).textContent = settings[key];
  $(id).addEventListener("input", () => {
    settings[key] = Number($(id).value); $(out).textContent = settings[key];
    gesture.set({ [key]: settings[key] }); save();
  });
}
bindSlider("speed", "speedOut", "speed");
bindSlider("tap", "tapOut", "tapSensitivity");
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

// ---------- macOS permission ----------
let hasAccess = true;
async function checkAccess() {
  try {
    const s = await bridge.status();
    hasAccess = !s.mac || s.accessibility;
  } catch { hasAccess = true; }
  $("access").classList.toggle("show", !hasAccess);
  showStatus();
}
$("grant").addEventListener("click", () => bridge.askAccess().then(checkAccess));
checkAccess(); setInterval(checkAccess, 2000);

let fatal = "";
let lastState = "";
function report() {
  const s = { enabled, status: $("status").textContent };
  const k = JSON.stringify(s);
  if (k !== lastState) { lastState = k; bridge.state(s); }
}
function showStatus(text) {
  queueMicrotask(report);
  const el = $("status");
  el.className = "pill";
  if (text) fatal = text;
  text = fatal;
  if (text) { el.textContent = text; el.classList.add("warn"); return; }
  if (!enabled) el.textContent = "Off";
  else if (!hasAccess) { el.textContent = "Needs access"; el.classList.add("warn"); }
  else if (gesture.state() === "dragging") { el.textContent = "Dragging"; el.classList.add("go"); }
  else if (handSeen) { el.textContent = "Tracking"; el.classList.add("go"); }
  else el.textContent = "Show your hand";
}

// ---------- mouse ----------
function apply(e) {
  if (e.startsWith("click:")) bridge.click(Number(e.slice(6)));
  else if (e === "down") bridge.down();
  else if (e === "up") bridge.up();
}

// ---------- drawing ----------
const BONES = [[0,1],[1,2],[2,3],[3,4],[0,5],[5,6],[6,7],[7,8],[5,9],[9,10],[10,11],[11,12],
  [9,13],[13,14],[14,15],[15,16],[13,17],[0,17],[17,18],[18,19],[19,20]];
const canvas = $("canvas"), ctx = canvas.getContext("2d");
function draw(lm, pressing) {
  const w = canvas.width = canvas.clientWidth * devicePixelRatio;
  const h = canvas.height = canvas.clientHeight * devicePixelRatio;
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

async function start() {
  const video = $("video");
  try {
    video.srcObject = await navigator.mediaDevices.getUserMedia({ video: { width: 640, height: 480, frameRate: { ideal: 30 } }, audio: false });
    await video.play();
  } catch (e) {
    $("msg").textContent = "AirPad can't use the camera. Allow it in System Settings → Privacy & Security → Camera, then reopen AirPad.";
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

  let lastFrame = -1;
  const meter = $("meter"), bar = meter.querySelector("i");
  const tick = () => {
    if (video.readyState >= 2 && video.currentTime !== lastFrame) {
      lastFrame = video.currentTime;
      const now = performance.now();
      const res = tracker.detectForVideo(video, now);
      const lm = res.landmarks && res.landmarks[0];
      const was = handSeen;
      handSeen = !!lm;
      if (lm && enabled) {
        const r = gesture.update(lm, now, (video.videoWidth || 640) / (video.videoHeight || 480));
        if (hasAccess) {
          if (r.dx || r.dy) bridge.move(r.dx, r.dy);
          r.events.forEach(apply);
        }
        bar.style.width = Math.min(100, r.meter * 100) + "%";
        meter.classList.toggle("hit", r.meter >= 1);
        draw(lm, r.state !== "idle");
      } else {
        if (was) for (const e of gesture.lost()) apply(e);
        bar.style.width = "0%"; meter.classList.remove("hit");
        draw(enabled ? null : lm, false);
      }
      showStatus();
    }
    setTimeout(tick, 8); // timers keep running when the window is in the background
  };
  tick();
}
start();
