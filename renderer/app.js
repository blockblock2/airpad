// AirFit window: camera → MediaPipe Pose (33 body points) → coach.js → counts, tips, workout.
import { FilesetResolver, PoseLandmarker } from "../node_modules/@mediapipe/tasks-vision/vision_bundle.mjs";

const $ = (id) => document.getElementById(id);
const { EXERCISES, QUICK, createCoach } = window.AirFitCoach;
const WIN = navigator.userAgent.includes("Windows");

// ---------- settings + history (kept on this computer) ----------
const load = (k, d) => { try { return JSON.parse(localStorage.getItem("airfit:" + k)) ?? d; } catch { return d; } };
const keep = (k, v) => { try { localStorage.setItem("airfit:" + k, JSON.stringify(v)); } catch {} };
const settings = { exercise: "squat", voice: true, sound: true,
  targets: { squat: 10, jacks: 20, arms: 12, knees: 30, pushup: 10, plank: 30 }, ...load("settings", {}) };
const saveSettings = () => keep("settings", settings);
const days = load("days", {}); // { "2026-12-07": { squat: 12, plank: 45, ... } }
const dayKey = (d = new Date()) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
function addToday(id, n) {
  const k = dayKey(); days[k] = days[k] || {}; days[k][id] = (days[k][id] || 0) + n; keep("days", days); showToday();
}
function streak() {
  let n = 0; const d = new Date();
  if (!days[dayKey(d)]) d.setDate(d.getDate() - 1); // today not started yet: count up to yesterday
  while (days[dayKey(d)]) { n++; d.setDate(d.getDate() - 1); }
  return n;
}
function showToday() {
  const t = days[dayKey()] || {}, el = $("today"); el.innerHTML = "";
  const ids = Object.keys(EXERCISES).filter((id) => t[id]);
  if (!ids.length) el.innerHTML = `<span class="t">Nothing yet — let's go!</span><span></span>`;
  for (const id of ids) {
    const e = EXERCISES[id];
    el.insertAdjacentHTML("beforeend", `<span class="t">${e.icon} ${e.name}</span><span class="v">${Math.floor(t[id])}${e.unit === "seconds" ? " s" : ""}</span>`);
  }
  const s = streak(); $("streak").textContent = s > 1 ? `· 🔥 ${s}-day streak` : "";
  document.querySelectorAll(".ex").forEach((b) => { const v = t[b.dataset.id]; b.querySelector("small").textContent = v ? `Today: ${Math.floor(v)}${EXERCISES[b.dataset.id].unit === "seconds" ? " s" : ""}` : EXERCISES[b.dataset.id].unit; });
}

// ---------- sound + voice ----------
let AC = null;
function beep(f = 880, d = 0.09) {
  if (!settings.sound) return;
  try {
    AC = AC || new AudioContext();
    const o = AC.createOscillator(), g = AC.createGain(), t = AC.currentTime;
    o.type = "triangle"; o.frequency.value = f; g.gain.setValueAtTime(0.15, t); g.gain.exponentialRampToValueAtTime(0.0001, t + d);
    o.connect(g).connect(AC.destination); o.start(t); o.stop(t + d + 0.02);
  } catch {}
}
function say(text, force) {
  if (!settings.voice && !force) return;
  try { speechSynthesis.cancel(); const u = new SpeechSynthesisUtterance(text); u.rate = 1.1; speechSynthesis.speak(u); } catch {}
}

// ---------- the exercise being done ----------
let coach = null, workout = null, lastTipAt = 0, plankShown = 0;
function choose(id, fromWorkout) {
  settings.exercise = id; saveSettings();
  coach = createCoach(id); plankShown = 0;
  const e = EXERCISES[id];
  document.querySelectorAll(".ex").forEach((b) => b.classList.toggle("on", b.dataset.id === id));
  $("how").textContent = e.how;
  $("what").textContent = `${e.icon} ${e.name}`;
  // target buttons
  const opts = e.hold ? [20, 30, 60, 0] : id === "knees" || id === "jacks" ? [20, 30, 50, 0] : [5, 10, 15, 20, 0];
  $("targets").innerHTML = "";
  for (const v of opts) {
    const b = document.createElement("button");
    b.textContent = v ? (e.hold ? v + " s" : v) : "Free";
    b.classList.toggle("on", (fromWorkout ? workout.step.target : settings.targets[id]) === v);
    b.disabled = !!fromWorkout;
    b.onclick = () => { settings.targets[id] = v; saveSettings(); choose(id); };
    $("targets").appendChild(b);
  }
  showCount(false);
  tip(e.needs === "side" ? "Turn sideways to the camera" : e.needs === "legs" ? "Step back so your whole body is in view" : "Face the camera", "", 4000);
}
const target = () => (workout ? workout.step.target : settings.targets[settings.exercise]);
function showCount(flash) {
  const n = coach ? coach.count() : 0, t = target();
  $("count").textContent = n;
  $("of").textContent = t ? ` / ${t}${EXERCISES[settings.exercise].hold ? " s" : ""}` : EXERCISES[settings.exercise].hold ? " s" : "";
  const f = t ? Math.min(1, n / t) : 0;
  $("ringFill").setAttribute("stroke-dashoffset", String(326.7 * (1 - f)));
  $("ring").style.display = t ? "" : "none";
  if (flash) { const el = $("count"); el.classList.remove("flash"); void el.offsetWidth; el.classList.add("flash"); }
}
function tip(text, kind = "", ms = 2500) {
  const el = $("tip");
  if (!text) { el.classList.remove("show"); return; }
  el.textContent = text; el.className = "tip show " + kind; lastTipAt = performance.now() + ms;
}

// exercise buttons
for (const [id, e] of Object.entries(EXERCISES)) {
  $("exs").insertAdjacentHTML("beforeend", `<button class="ex" data-id="${id}"><span class="i">${e.icon}</span><b>${e.name}</b><small>${e.unit}</small></button>`);
}
document.querySelectorAll(".ex").forEach((b) => (b.onclick = () => { if (workout) stopWorkout(); choose(b.dataset.id); }));
$("reset").onclick = () => choose(settings.exercise);
$("voice").checked = settings.voice; $("voice").onchange = () => { settings.voice = $("voice").checked; saveSettings(); };
$("sound").checked = settings.sound; $("sound").onchange = () => { settings.sound = $("sound").checked; saveSettings(); };

// ---------- quick workout ----------
function overlay(title, count, text) {
  $("overlay").classList.toggle("show", !!title);
  $("ovTitle").textContent = title || ""; $("ovCount").textContent = count ?? ""; $("ovText").textContent = text || "";
}
function startWorkout() {
  workout = { i: -1, phase: "", until: 0, done: [] };
  $("quick").textContent = "■ Stop workout"; $("quick").classList.add("stop");
  nextStep();
}
function nextStep() {
  workout.i++;
  if (workout.i >= QUICK.length) {
    const total = workout.done.map((d) => `${EXERCISES[d.id].icon} ${d.n}${EXERCISES[d.id].hold ? " s" : ""}`).join("   ");
    overlay("Workout done! 🎉", "", total); say("Workout done. Great job!", true); beep(660, 0.25);
    workout = null; $("quick").textContent = "▶ Quick workout · 5 exercises"; $("quick").classList.remove("stop");
    setTimeout(() => { if (!workout) overlay(); }, 6000);
    return;
  }
  workout.step = QUICK[workout.i];
  const e = EXERCISES[workout.step.id];
  choose(workout.step.id, true);
  workout.phase = "ready"; workout.until = performance.now() + 6000;
  say(`Get ready: ${workout.step.target}${e.hold ? " seconds of" : ""} ${e.name}`, true);
}
function stopWorkout() {
  workout = null; overlay();
  $("quick").textContent = "▶ Quick workout · 5 exercises"; $("quick").classList.remove("stop");
}
$("quick").onclick = () => (workout ? stopWorkout() : startWorkout());
function workoutTick(now) {
  if (!workout) return;
  const e = EXERCISES[workout.step.id];
  if (workout.phase === "ready") {
    const left = Math.ceil((workout.until - now) / 1000);
    overlay(`${e.icon} ${e.name}`, left, `${workout.step.target}${e.hold ? " seconds" : " reps"} · step ${workout.i + 1} of ${QUICK.length} · ${e.how}`);
    if (now >= workout.until) { overlay(); workout.phase = "go"; coach = createCoach(workout.step.id); showCount(false); say("Go!", true); beep(990, 0.15); }
  } else if (workout.phase === "go") {
    if (coach.count() >= workout.step.target) {
      workout.done.push({ id: workout.step.id, n: coach.count() });
      beep(660, 0.2);
      if (workout.i + 1 < QUICK.length) { workout.phase = "rest"; workout.until = now + 10000; say("Nice! Rest.", true); }
      else nextStep();
    }
  } else if (workout.phase === "rest") {
    const left = Math.ceil((workout.until - now) / 1000), nx = EXERCISES[QUICK[workout.i + 1].id];
    overlay("Rest", left, `Up next: ${nx.icon} ${nx.name}`);
    if (now >= workout.until) nextStep();
  }
}

// ---------- drawing the body ----------
const BONES = [[11,12],[11,13],[13,15],[12,14],[14,16],[11,23],[12,24],[23,24],[23,25],[25,27],[24,26],[26,28],[27,31],[28,32],[0,11],[0,12]];
const canvas = $("canvas"), ctx = canvas.getContext("2d");
function draw(lm) {
  if (document.hidden) return;
  const w = Math.round(canvas.clientWidth * devicePixelRatio), h = Math.round(canvas.clientHeight * devicePixelRatio);
  if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
  ctx.clearRect(0, 0, w, h);
  if (!lm) return;
  const v = $("video"), vw = v.videoWidth || 640, vh = v.videoHeight || 480;
  const s = Math.max(w / vw, h / vh), ox = (w - vw * s) / 2, oy = (h - vh * s) / 2;
  const P = (p) => [ox + p.x * vw * s, oy + p.y * vh * s];
  const ok = (p) => (p.visibility ?? 1) > 0.5;
  ctx.lineCap = "round"; ctx.lineWidth = 6 * devicePixelRatio; ctx.strokeStyle = "rgba(70,211,154,.85)";
  for (const [a, b] of BONES) if (ok(lm[a]) && ok(lm[b])) { ctx.beginPath(); ctx.moveTo(...P(lm[a])); ctx.lineTo(...P(lm[b])); ctx.stroke(); }
  ctx.fillStyle = "#eef0f6";
  for (const i of [0, 11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28]) if (ok(lm[i])) { const [x, y] = P(lm[i]); ctx.beginPath(); ctx.arc(x, y, 6 * devicePixelRatio, 0, 7); ctx.fill(); }
}

// ---------- one camera frame ----------
let seenAt = 0;
function onPose(lm, now, aspect) {
  workoutTick(now);
  const counting = !workout || workout.phase === "go";
  if (lm) seenAt = now;
  const before = coach.count();
  const r = counting ? coach.update(lm, now, aspect) : { missing: !lm };
  const after = coach.count();
  if (after > before) {
    addToday(settings.exercise, after - before);
    if (!EXERCISES[settings.exercise].hold) { beep(); say(String(after)); showCount(true); }
    else showCount(false);
    const t = target();
    if (t && before < t && after >= t && !workout) { tip(`Done! ${t}${EXERCISES[settings.exercise].hold ? " seconds" : ""} 🎉`, "good", 3000); say("Done! Great job!", true); }
  } else if (EXERCISES[settings.exercise].hold && Math.floor(coach.held) !== plankShown) {
    plankShown = Math.floor(coach.held); showCount(false);
  }
  if (r.tip) tip(r.tip, /didn't count|Lift|Lower|Get down|both/.test(r.tip) ? "warn" : "good");
  else if (r.missing && counting && now > lastTipAt) {
    const need = EXERCISES[settings.exercise].needs;
    tip(need === "side" ? "Turn sideways so the camera sees your whole body" : need === "legs" ? "Step back so the camera sees you from head to feet" : "Move so your head and arms are in view", "warn", 1500);
  } else if (now > lastTipAt) tip("");
  const pill = $("status");
  const label = !lm ? "Step into view" : r.missing ? "Can't see enough" : workout ? `Workout ${workout.i + 1}/${QUICK.length}` : "Tracking";
  if (pill.textContent !== label) { pill.textContent = label; pill.className = "pill " + (!lm || r.missing ? "warn" : "go"); }
}

// ---------- camera (skips virtual cameras like OBS) ----------
const VIRTUAL = /obs|virtual|snap camera|manycam|xsplit|mmhmm|ndi|e2esoft/i;
async function cameras() { try { return (await navigator.mediaDevices.enumerateDevices()).filter((d) => d.kind === "videoinput"); } catch { return []; } }
async function pickCamera() {
  const list = await cameras();
  const saved = list.find((d) => d.deviceId === settings.cameraId) || list.find((d) => settings.cameraLabel && d.label === settings.cameraLabel);
  if (saved) return saved.deviceId;
  const real = list.filter((d) => !VIRTUAL.test(d.label));
  return ((real.find((d) => /facetime|built-in|integrated|internal/i.test(d.label))) || real[0] || list[0] || {}).deviceId;
}
async function fillCameraList() {
  const list = await cameras(), sel = $("camera");
  const cur = $("video").srcObject && $("video").srcObject.getVideoTracks()[0], id = cur && cur.getSettings().deviceId;
  sel.innerHTML = "";
  list.forEach((d, i) => { const o = document.createElement("option"); o.value = d.deviceId; o.textContent = (d.label || "Camera " + (i + 1)) + (VIRTUAL.test(d.label) ? " (virtual)" : ""); o.selected = d.deviceId === id; sel.appendChild(o); });
  sel.disabled = list.length < 2;
}
async function openCamera(deviceId) {
  const video = $("video");
  if (video.srcObject) video.srcObject.getTracks().forEach((t) => t.stop());
  const base = { width: 1280, height: 720, frameRate: { ideal: 30 } };
  let stream;
  try { stream = await navigator.mediaDevices.getUserMedia({ video: deviceId ? { ...base, deviceId: { exact: deviceId } } : base, audio: false }); }
  catch (e) { if (!deviceId) throw e; stream = await navigator.mediaDevices.getUserMedia({ video: base, audio: false }); }
  video.srcObject = stream; await video.play();
  return stream.getVideoTracks()[0];
}
$("camera").addEventListener("change", async () => {
  try { const t = await openCamera($("camera").value); settings.cameraId = t.getSettings().deviceId; settings.cameraLabel = t.label; saveSettings(); }
  catch { tip("Couldn't open that camera. It may be in use by another app.", "warn"); }
  fillCameraList();
});
try { navigator.mediaDevices.addEventListener("devicechange", fillCameraList); } catch {}

async function start() {
  try {
    let t = await openCamera(settings.cameraId || undefined);
    const want = await pickCamera();
    if (want && t.getSettings().deviceId !== want) t = await openCamera(want);
    fillCameraList();
  } catch {
    $("msg").textContent = WIN
      ? "AirFit can't use the camera. Check Settings → Privacy & security → Camera, and that no other app is using it, then reopen AirFit."
      : "AirFit can't use the camera. Allow it in System Settings → Privacy & Security → Camera, then reopen AirFit.";
    $("status").textContent = "No camera"; $("status").className = "pill warn"; return;
  }
  $("msg").textContent = "Loading body tracking… (first time downloads about 9 MB)";
  let pose;
  try {
    const files = await FilesetResolver.forVisionTasks(new URL("../node_modules/@mediapipe/tasks-vision/wasm", location.href).href);
    const opts = (delegate) => ({ baseOptions: { modelAssetPath: new URL("/model/pose.task", location.href).href, delegate }, runningMode: "VIDEO", numPoses: 1 });
    try { pose = await PoseLandmarker.createFromOptions(files, opts("GPU")); } catch { pose = await PoseLandmarker.createFromOptions(files, opts("CPU")); }
  } catch (e) {
    $("msg").textContent = "Couldn't load body tracking. Check your internet for the first launch, then reopen AirFit.";
    $("status").textContent = "Error"; $("status").className = "pill warn"; console.error(e); return;
  }
  $("msg").textContent = "";
  const video = $("video"); let lastFrame = -1;
  const frame = () => {
    if (video.readyState < 2 || video.currentTime === lastFrame) return;
    lastFrame = video.currentTime;
    const now = performance.now(), res = pose.detectForVideo(video, now);
    const lm = res.landmarks && res.landmarks[0];
    onPose(lm, now, (video.videoWidth || 1280) / (video.videoHeight || 720));
    draw(lm);
  };
  if (video.requestVideoFrameCallback) { const f = () => { frame(); video.requestVideoFrameCallback(f); }; video.requestVideoFrameCallback(f); }
  const backup = () => { frame(); setTimeout(backup, 15); }; backup();
}

choose(settings.exercise); showToday();
start();
// for automated tests (feed made-up bodies)
window.__airfit = { pose: (lm, t) => onPose(lm, t, 1), choose, startWorkout, get coach() { return coach; }, get workout() { return workout; }, days };
