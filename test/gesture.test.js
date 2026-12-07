// Tests AirPad's gestures with made-up hands: node --test test/*.test.js
const test = require("node:test");
const assert = require("node:assert");
const { createGesture } = require("../renderer/gesture.js");

// A simple flat hand: palm centred at (cx, cy); the index fingertip pushed by `tap` (0 = resting).
function hand(cx, cy, tap = 0) {
  const lm = Array.from({ length: 21 }, () => ({ x: cx, y: cy, z: 0 }));
  const set = (i, dx, dy, dz = 0) => { lm[i] = { x: cx + dx, y: cy + dy, z: dz }; };
  set(0, 0, 0.12);                       // wrist
  set(5, -0.03, -0.04); set(9, 0, -0.05); set(13, 0.03, -0.045); set(17, 0.055, -0.035);
  set(6, -0.035, -0.09); set(7, -0.037, -0.12);
  set(8, -0.04, -0.15 + tap * 0.17, -tap * 0.05); // tap bends the fingertip down/toward the camera
  set(12, 0, -0.17); set(16, 0.03, -0.16); set(20, 0.06, -0.13);
  return lm;
}
const ASPECT = 4 / 3, FRAME = 33;

function run(g, frames, t0 = 0) {
  const events = []; let dx = 0, dy = 0, t = t0;
  for (const f of frames) { t += FRAME; const r = g.update(f, t, ASPECT); events.push(...r.events); dx += r.dx; dy += r.dy; }
  return { events, dx, dy, t };
}
const still = (n, tap = 0) => Array(n).fill(0).map(() => hand(0.5, 0.5, tap));

test("a still hand doesn't move or click", () => {
  const r = run(createGesture(), still(60));
  assert.deepStrictEqual(r.events, []);
  assert.strictEqual(r.dx, 0); assert.strictEqual(r.dy, 0);
});

test("moving the hand right moves the cursor right (mirrored like a mirror)", () => {
  const frames = Array.from({ length: 30 }, (_, i) => hand(0.6 - i * 0.008, 0.5));
  const r = run(createGesture(), frames);
  assert.ok(r.dx > 100, "dx was " + r.dx);
  assert.ok(Math.abs(r.dy) < 10);
  assert.deepStrictEqual(r.events, []);
});

test("moving the hand down moves the cursor down", () => {
  const frames = Array.from({ length: 30 }, (_, i) => hand(0.5, 0.4 + i * 0.008));
  const r = run(createGesture(), frames);
  assert.ok(r.dy > 100, "dy was " + r.dy);
});

test("faster speed setting moves further", () => {
  const frames = Array.from({ length: 30 }, (_, i) => hand(0.6 - i * 0.008, 0.5));
  const slow = run(createGesture({ speed: 2 }), frames).dx;
  const fast = run(createGesture({ speed: 9 }), frames).dx;
  assert.ok(fast > slow * 3, `${slow} vs ${fast}`);
});

test("a quick tap clicks once and doesn't move the cursor", () => {
  const g = createGesture();
  const frames = [...still(20), hand(0.5, 0.5, 0.5), hand(0.5, 0.5, 1), hand(0.5, 0.5, 1), hand(0.5, 0.5, 0.4), ...still(20)];
  const r = run(g, frames);
  assert.deepStrictEqual(r.events, ["click:1"]);
  assert.strictEqual(r.dx, 0); assert.strictEqual(r.dy, 0);
});

test("two quick taps make a double-click", () => {
  const tap = [hand(0.5, 0.5, 1), hand(0.5, 0.5, 1), ...still(3)];
  const r = run(createGesture(), [...still(20), ...tap, ...tap, ...still(10)]);
  assert.deepStrictEqual(r.events, ["click:1", "click:2"]);
});

test("taps far apart are two single clicks", () => {
  const tap = [hand(0.5, 0.5, 1), hand(0.5, 0.5, 1), ...still(30)];
  const r = run(createGesture(), [...still(20), ...tap, ...tap]);
  assert.deepStrictEqual(r.events, ["click:1", "click:1"]);
});

test("tap and hold drags, and moving while holding moves the cursor", () => {
  const hold = Array.from({ length: 30 }, (_, i) => hand(0.5 - i * 0.006, 0.5, 1));
  const r = run(createGesture(), [...still(20), ...hold, ...Array(5).fill(hand(0.326, 0.5, 0))]);
  assert.deepStrictEqual(r.events, ["down", "up"]);
  assert.ok(r.dx > 50, "dx " + r.dx);
});

test("slowly changing finger pose doesn't click", () => {
  const frames = Array.from({ length: 160 }, (_, i) => hand(0.5, 0.5, Math.min(1, i / 150)));
  const r = run(createGesture(), [...still(20), ...frames, ...still(30, 1)]);
  assert.deepStrictEqual(r.events, []);
});

test("losing the hand mid-drag lets go of the button", () => {
  const g = createGesture();
  run(g, [...still(20), ...still(25, 1)]);
  assert.strictEqual(g.state(), "dragging");
  assert.deepStrictEqual(g.lost(), ["up"]);
});

test("hand coming back somewhere else doesn't jump the cursor", () => {
  const g = createGesture();
  run(g, still(10));
  g.lost();
  const r = run(g, Array(10).fill(0).map(() => hand(0.2, 0.3)), 1000);
  assert.strictEqual(r.dx, 0); assert.strictEqual(r.dy, 0);
});

test("lower tap sensitivity needs a harder tap", () => {
  const small = [hand(0.5, 0.5, 0.3), hand(0.5, 0.5, 0.3), ...still(5)];
  assert.deepStrictEqual(run(createGesture({ tapSensitivity: 9 }), [...still(20), ...small]).events, ["click:1"]);
  assert.deepStrictEqual(run(createGesture({ tapSensitivity: 1 }), [...still(20), ...small]).events, []);
});

// ---- 3D hands (MediaPipe "world" points, in meters) ----
// bend: how far the pointer finger bends at the knuckle (degrees, toward the camera)
// pinchGap: distance between thumb and pointer tips (meters)
function world(bend = 0, pinchGap = 0.07, noise = 0) {
  const n = () => (Math.random() - 0.5) * noise;
  const w = Array.from({ length: 21 }, () => ({ x: 0, y: 0, z: 0 }));
  w[0] = { x: n(), y: 0.08 + n(), z: n() };   // wrist
  w[5] = { x: -0.02 + n(), y: n(), z: n() };   // pointer knuckle
  w[9] = { x: n(), y: n(), z: n() };           // middle knuckle
  w[17] = { x: 0.04, y: 0.01, z: 0 };
  const r = (bend * Math.PI) / 180;
  w[8] = { x: -0.02 + n(), y: -0.08 * Math.cos(r) + n(), z: -0.08 * Math.sin(r) + n() };
  w[4] = { x: w[8].x + pinchGap, y: w[8].y, z: w[8].z };
  return w;
}
function run3d(g, frames) {
  const events = []; let t = 0;
  for (const [bend, gap, noise] of frames) { t += FRAME; events.push(...g.update(hand(0.5, 0.5), t, ASPECT, world(bend, gap, noise)).events); }
  return events;
}
const rest3d = (n, noise = 0.001) => Array(n).fill([0, 0.07, noise]);

test("3D: a quick bend of the pointer finger toward the camera clicks", () => {
  const ev = run3d(createGesture(), [...rest3d(20), [20, 0.07, 0], [35, 0.07, 0], [30, 0.07, 0], [5, 0.07, 0], ...rest3d(10)]);
  assert.deepStrictEqual(ev, ["click:1"]);
});

test("3D: normal hand shake doesn't click", () => {
  const ev = run3d(createGesture(), rest3d(200, 0.004));
  assert.deepStrictEqual(ev, []);
});

test("3D: holding the bend drags", () => {
  const ev = run3d(createGesture(), [...rest3d(20), ...Array(25).fill([35, 0.07, 0]), ...rest3d(5)]);
  assert.deepStrictEqual(ev, ["down", "up"]);
});

test("pinch mode: a quick pinch clicks, a slow pinch still clicks, holding drags", () => {
  const g = () => createGesture({ clickMode: "pinch" });
  assert.deepStrictEqual(run3d(g(), [...rest3d(10), [0, 0.005, 0], [0, 0.005, 0], ...rest3d(10)]), ["click:1"]);
  const slow = Array.from({ length: 8 }, (_, i) => [0, 0.07 - i * 0.0085, 0]);
  assert.deepStrictEqual(run3d(g(), [...rest3d(10), ...slow, [0, 0.07, 0], ...rest3d(5)]), ["click:1"]);
  assert.deepStrictEqual(run3d(g(), [...rest3d(10), ...Array(25).fill([0, 0.005, 0]), ...rest3d(5)]), ["down", "up"]);
});

test("pinch mode: bending the pointer finger alone doesn't click", () => {
  const ev = run3d(createGesture({ clickMode: "pinch" }), [...rest3d(10), [35, 0.07, 0], [35, 0.07, 0], ...rest3d(10)]);
  assert.deepStrictEqual(ev, []);
});

test("follow hand: the cursor spot follows the hand (mirrored) and holds still during a tap", () => {
  const g = createGesture();
  let r;
  for (let i = 0; i < 20; i++) r = g.update(hand(0.3, 0.5), i * 33, ASPECT); // hand on the camera's left = your right
  assert.ok(r.pos.u > 0.7, "u " + r.pos.u);
  for (let i = 20; i < 40; i++) r = g.update(hand(0.7, 0.5), i * 33, ASPECT);
  assert.ok(r.pos.u < 0.3, "u " + r.pos.u);
  r = g.update(hand(0.7, 0.5, 1), 40 * 33, ASPECT);
  assert.strictEqual(r.hold, true);
});

test("a drag lets go by itself if the finger never comes back", () => {
  const ev = run(createGesture(), [...still(20), ...still(300, 1)]).events;
  assert.deepStrictEqual(ev, ["down", "up"]);
});
