// Tests AirFit's rep counting with made-up bodies: node --test test/*.test.js
const test = require("node:test");
const assert = require("node:assert");
const { createCoach } = require("../renderer/coach.js");

const blank = () => Array.from({ length: 33 }, () => ({ x: 0.5, y: 0.5, visibility: 1 }));
const set = (lm, i, x, y, v = 1) => { lm[i] = { x, y, visibility: v }; };

// Someone facing the camera.
//  kneeAngle: 180 = standing straight, 90 = deep squat
//  arms: "down" | "up" | "left" (only the left arm up)
//  feet: how far apart the ankles are (0.06 = together, 0.4 = wide)
//  lift: { l, r } how high each knee is lifted (0 = standing, 1 = up at the hip)
function front({ kneeAngle = 180, arms = "down", feet = 0.08, lift = { l: 0, r: 0 } } = {}) {
  const lm = blank();
  const drop = (180 - kneeAngle) / 90 * 0.12; // the body sinks as the knees bend
  set(lm, 0, 0.5, 0.15 + drop);
  set(lm, 11, 0.42, 0.3 + drop); set(lm, 12, 0.58, 0.3 + drop);
  const handUp = (s) => arms === "up" || (arms === "left" && s === "l");
  for (const [s, sx, el, wr] of [["l", 0.42, 13, 15], ["r", 0.58, 14, 16]]) {
    const up = handUp(s);
    set(lm, el, sx, up ? 0.18 + drop : 0.42 + drop);
    set(lm, wr, sx, up ? 0.04 + drop : 0.56 + drop);
  }
  for (const [s, hx, hip, kn, an, dir] of [["l", 0.45, 23, 25, 27, -1], ["r", 0.55, 24, 26, 28, 1]]) {
    const ankleX = 0.5 + dir * feet / 2, ankle = { x: ankleX, y: 0.95 };
    const knee = { x: ankleX, y: 0.78 };
    // the hip sits on a circle around the knee (thigh 0.2 long), so the knee angle really is kneeAngle
    const th = (kneeAngle * Math.PI) / 180;
    const hipP = { x: knee.x + 0.2 * Math.sin(Math.PI - th) * dir, y: knee.y - 0.2 * Math.cos(Math.PI - th) };
    const l = lift[s] || 0;
    if (l) { // knee lifted toward hip height
      set(lm, hip, hx, 0.55); set(lm, kn, hx, 0.55 + 0.23 * (1 - l)); set(lm, an, hx, 0.75); continue;
    }
    set(lm, hip, hipP.x, hipP.y); set(lm, kn, knee.x, knee.y); set(lm, an, ankle.x, ankle.y);
  }
  // high knees use the standing torso: shoulders 0.3 → hips 0.55
  if (lift.l || lift.r) for (const [s, hx, hip, kn, an] of [["l", 0.45, 23, 25, 27], ["r", 0.55, 24, 26, 28]]) {
    if (!lift[s]) { set(lm, hip, hx, 0.55); set(lm, kn, hx, 0.78); set(lm, an, hx, 0.95); }
  }
  return lm;
}

// Someone side-on (push-ups, plank). elbow: 180 = arms straight. sag: hips drop.
function side({ elbow = 170, sag = 0, upright = false } = {}) {
  const lm = blank();
  const S = upright ? { x: 0.5, y: 0.3 } : { x: 0.3, y: 0.5 };
  const H = upright ? { x: 0.5, y: 0.55 } : { x: 0.52, y: 0.52 + sag };
  const A = upright ? { x: 0.5, y: 0.95 } : { x: 0.78, y: 0.55 };
  const E = { x: S.x, y: S.y + 0.12 };
  const th = (elbow * Math.PI) / 180; // wrist placed so angle S-E-W = elbow
  const W = { x: E.x + 0.12 * Math.sin(th), y: E.y - 0.12 * Math.cos(th) };
  for (const [s, e, w, h, k, a] of [[11, 13, 15, 23, 25, 27], [12, 14, 16, 24, 26, 28]]) {
    set(lm, s, S.x, S.y); set(lm, e, E.x, E.y); set(lm, w, W.x, W.y);
    set(lm, h, H.x, H.y); set(lm, k, (H.x + A.x) / 2, (H.y + A.y) / 2); set(lm, a, A.x, A.y);
  }
  set(lm, 0, S.x - 0.05, S.y - 0.05);
  return lm;
}

function run(id, frames) {
  const c = createCoach(id); const tips = []; let t = 0;
  for (const f of frames) { t += 33; const r = c.update(f, t, 1); if (r.tip) tips.push(r.tip); }
  return { count: c.count(), tips, coach: c };
}
const rep = (mk, from, to, steps = 10) => [
  ...Array.from({ length: steps }, (_, i) => mk(from + ((to - from) * i) / steps)),
  ...Array.from({ length: steps }, (_, i) => mk(to + ((from - to) * i) / steps)),
];

test("angle helper sanity: the made-up squat has the knee angle asked for", () => {
  const { angle } = require("../renderer/coach.js");
  for (const k of [175, 120, 90]) {
    const lm = front({ kneeAngle: k });
    const a = angle({ x: lm[23].x, y: lm[23].y }, { x: lm[25].x, y: lm[25].y }, { x: lm[27].x, y: lm[27].y });
    assert.ok(Math.abs(a - k) < 2, `${k} vs ${a}`);
  }
});

test("squats: three full squats count 3", () => {
  const sq = (k) => front({ kneeAngle: k });
  assert.strictEqual(run("squat", [...rep(sq, 175, 90), ...rep(sq, 175, 90), ...rep(sq, 175, 90), sq(175)]).count, 3);
});

test("squats: a half squat doesn't count, and says why", () => {
  const sq = (k) => front({ kneeAngle: k });
  const r = run("squat", [...rep(sq, 175, 130), sq(175), sq(175)]);
  assert.strictEqual(r.count, 0);
  assert.ok(r.tips.some((t) => /didn't count/.test(t)), r.tips.join("|"));
});

test("jumping jacks: open-close twice = 2", () => {
  const open = front({ arms: "up", feet: 0.4 }), closed = front({ arms: "down", feet: 0.08 });
  const f = [closed, closed, open, open, closed, closed, open, open, closed, closed];
  assert.strictEqual(run("jacks", f).count, 2);
});

test("jumping jacks: arms only (feet together) doesn't count", () => {
  const f = [front(), front({ arms: "up" }), front({ arms: "up" }), front(), front()];
  assert.strictEqual(run("jacks", f).count, 0);
});

test("arm raises: up-down 3 times = 3; one arm gets a tip", () => {
  const up = front({ arms: "up" }), down = front();
  assert.strictEqual(run("arms", [down, up, up, down, down, up, down, up, down]).count, 3);
  const r = run("arms", [down, front({ arms: "left" }), down]);
  assert.strictEqual(r.count, 0);
  assert.ok(r.tips.some((t) => /both arms/.test(t)));
});

test("high knees: left, right, left = 3", () => {
  const stand = front({ lift: { l: 0.001, r: 0.001 } });
  const L = front({ lift: { l: 1, r: 0.001 } }), R = front({ lift: { l: 0.001, r: 1 } });
  assert.strictEqual(run("knees", [stand, L, L, stand, R, R, stand, L, stand, stand]).count, 3);
});

test("push-ups: two full = 2, a shallow one doesn't count", () => {
  const p = (e) => side({ elbow: e });
  assert.strictEqual(run("pushup", [...rep(p, 170, 80), ...rep(p, 170, 80), p(170)]).count, 2);
  const r = run("pushup", [...rep(p, 170, 125), p(170)]);
  assert.strictEqual(r.count, 0);
});

test("plank: about 3 seconds held counts ~3 s; sagging hips stop the timer and get a tip", () => {
  const good = Array(100).fill(side()); // 3.3 s of frames
  const r = run("plank", good);
  assert.ok(r.count >= 2 && r.count <= 3, "held " + r.coach.held);
  const bad = run("plank", Array(60).fill(side({ sag: 0.12 })));
  assert.strictEqual(bad.count, 0);
  assert.ok(bad.tips.some((t) => /hips/.test(t)), bad.tips.join("|"));
  const standing = run("plank", Array(60).fill(side({ upright: true })));
  assert.strictEqual(standing.count, 0);
});

test("can't see your legs: squats say so and don't count", () => {
  const lm = front({ kneeAngle: 90 });
  for (const i of [25, 26, 27, 28]) lm[i].visibility = 0.1;
  const c = createCoach("squat");
  assert.strictEqual(c.update(lm, 33, 1).missing, true);
  assert.strictEqual(c.update(null, 66, 1).missing, true);
  assert.strictEqual(c.count(), 0);
});
