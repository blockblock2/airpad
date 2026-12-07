// AirFit coach: turns body points (MediaPipe Pose, 33 per person) into rep counts,
// hold timers and form tips. No camera or page code here, so it can be tested with
// made-up bodies (see test/coach.test.js).
(function (root) {
  "use strict";

  // MediaPipe Pose point numbers
  var NOSE = 0, L_SH = 11, R_SH = 12, L_EL = 13, R_EL = 14, L_WR = 15, R_WR = 16,
      L_HIP = 23, R_HIP = 24, L_KN = 25, R_KN = 26, L_AN = 27, R_AN = 28;

  function pt(lm, i, aspect) { var p = lm[i]; return { x: p.x * aspect, y: p.y, v: p.visibility == null ? 1 : p.visibility }; }
  function dist(a, b) { return Math.hypot(a.x - b.x, a.y - b.y); }
  function angle(a, b, c) { // angle at b, degrees
    var u = { x: a.x - b.x, y: a.y - b.y }, w = { x: c.x - b.x, y: c.y - b.y };
    var cos = (u.x * w.x + u.y * w.y) / ((Math.hypot(u.x, u.y) * Math.hypot(w.x, w.y)) || 1);
    return Math.acos(Math.max(-1, Math.min(1, cos))) * 180 / Math.PI;
  }
  var SEEN = 0.5;
  function seen() { for (var i = 0; i < arguments.length; i++) if (arguments[i].v < SEEN) return false; return true; }
  // average of the two sides, using only the side(s) the camera can see
  function sides(fl, fr) {
    var a = fl(), b = fr();
    if (a != null && b != null) return (a + b) / 2;
    return a != null ? a : b;
  }

  // Each exercise: what it needs to see, a reading from the body, and the rule for one rep.
  var EXERCISES = {
    squat: {
      name: "Squats", icon: "🦵", unit: "reps", needs: "legs",
      how: "Stand facing the camera, feet shoulder-width apart. Sit back and down until your thighs are about level, then stand tall.",
      read: function (b) {
        return sides(
          function () { return seen(b.lh, b.lk, b.la) ? angle(b.lh, b.lk, b.la) : null; },
          function () { return seen(b.rh, b.rk, b.ra) ? angle(b.rh, b.rk, b.ra) : null; });
      },
      down: function (k) { return k < 110; }, up: function (k) { return k > 160; },
      tip: function (lowest) { return lowest > 100 ? "Good — try going a little lower" : null; },
      partial: 145, partialTip: "Go lower — that one didn't count",
    },
    jacks: {
      name: "Jumping Jacks", icon: "⭐", unit: "reps", needs: "legs",
      how: "Face the camera. Jump your feet out wide while your hands go up over your head, then back together.",
      read: function (b) {
        if (!seen(b.ls, b.rs, b.lw, b.rw, b.la, b.ra)) return null;
        var sw = dist(b.ls, b.rs) || 0.1;
        var handsUp = (b.lw.y < b.nose.y && b.rw.y < b.nose.y) ? 1 : (b.lw.y > b.ls.y && b.rw.y > b.rs.y) ? 0 : 0.5;
        var feet = dist(b.la, b.ra) / sw;
        return { open: handsUp === 1 && feet > 1.5, closed: handsUp === 0 && feet < 1.2 };
      },
      down: function (r) { return r.open; }, up: function (r) { return r.closed; },
    },
    arms: {
      name: "Arm Raises", icon: "🙌", unit: "reps", needs: "upper",
      how: "Stand or sit facing the camera. Raise both arms straight up over your head, then lower them to your sides.",
      read: function (b) {
        if (!seen(b.ls, b.rs, b.lw, b.rw, b.nose)) return null;
        var up = b.lw.y < b.nose.y && b.rw.y < b.nose.y;
        var down = b.lw.y > b.ls.y + 0.05 && b.rw.y > b.rs.y + 0.05;
        return { up: up, down: down, oneArm: (b.lw.y < b.nose.y) !== (b.rw.y < b.nose.y) };
      },
      down: function (r) { return r.up; }, up: function (r) { return r.down; },
    },
    knees: {
      name: "High Knees", icon: "🏃", unit: "reps", needs: "legs",
      how: "Face the camera and march or run in place, bringing each knee up to hip height. Each knee counts.",
      alternate: true,
      read: function (b) {
        if (!seen(b.lh, b.rh, b.lk, b.rk, b.ls, b.rs)) return null;
        var torso = (dist(b.ls, b.lh) + dist(b.rs, b.rh)) / 2 || 0.2;
        // how high each knee is, compared to its hip (0 = at the hip, bigger = lower)
        return { l: (b.lk.y - b.lh.y) / torso, r: (b.rk.y - b.rh.y) / torso };
      },
    },
    pushup: {
      name: "Push-ups", icon: "💪", unit: "reps", needs: "side",
      how: "Turn sideways to the camera so it sees you from the side. Lower until your elbows bend to about 90°, then push back up.",
      read: function (b) {
        return sides(
          function () { return seen(b.ls, b.le, b.lw) ? angle(b.ls, b.le, b.lw) : null; },
          function () { return seen(b.rs, b.re, b.rw) ? angle(b.rs, b.re, b.rw) : null; });
      },
      down: function (e) { return e < 100; }, up: function (e) { return e > 150; },
      tip: function (lowest) { return lowest > 90 ? "Good — try lowering a bit more" : null; },
      partial: 135, partialTip: "Bend your elbows more — that one didn't count",
    },
    plank: {
      name: "Plank", icon: "🧱", unit: "seconds", needs: "side", hold: true,
      how: "Turn sideways to the camera. Hold a straight line from shoulders to ankles, on your forearms or hands.",
      read: function (b) {
        var side = (b.ls.v + b.lh.v + b.la.v) >= (b.rs.v + b.rh.v + b.ra.v)
          ? { s: b.ls, h: b.lh, a: b.la } : { s: b.rs, h: b.rh, a: b.ra };
        if (!seen(side.s, side.h, side.a)) return null;
        var straight = angle(side.s, side.h, side.a);
        var flat = Math.abs(side.s.y - side.a.y) < 0.6 * Math.abs(side.s.x - side.a.x); // body more sideways than upright
        return { ok: straight > 160 && flat, straight: straight, flat: flat, sag: side.h.y > (side.s.y + side.a.y) / 2 };
      },
    },
  };

  function body(lm, aspect) {
    var P = function (i) { return pt(lm, i, aspect); };
    return {
      nose: P(NOSE), ls: P(L_SH), rs: P(R_SH), le: P(L_EL), re: P(R_EL), lw: P(L_WR), rw: P(R_WR),
      lh: P(L_HIP), rh: P(R_HIP), lk: P(L_KN), rk: P(R_KN), la: P(L_AN), ra: P(R_AN),
    };
  }

  function createCoach(id) {
    var ex = EXERCISES[id];
    var c = { id: id, ex: ex, reps: 0, held: 0, phase: "up", lowest: Infinity, tip: null, lastSeen: 0, missing: false };
    var knee = { l: "down", r: "down" }, holdT = null, okSince = null;

    // lm: 33 points {x, y, visibility} (0..1, camera picture); t: ms; aspect: width / height
    // Returns { rep: true when a rep was just finished, tip, missing (can't see enough) }
    c.update = function (lm, t, aspect) {
      var out = { rep: false, tip: null, missing: false };
      if (!lm) { c.missing = out.missing = true; holdT = null; okSince = null; return out; }
      var b = body(lm, aspect || 16 / 9);
      var r = ex.read(b);
      if (r == null) { c.missing = out.missing = true; holdT = null; okSince = null; return out; }
      c.missing = false;

      if (ex.hold) { // plank: count seconds while the pose is right
        if (r.ok) {
          if (okSince == null) okSince = t;
          if (t - okSince > 400) { if (holdT != null) c.held += (t - holdT) / 1000; holdT = t; } // 0.4 s to settle first
          out.tip = null;
        } else {
          holdT = null; okSince = null;
          out.tip = !r.flat ? "Get down into a plank, side-on to the camera" : r.sag ? "Lift your hips a little" : "Lower your hips a little";
        }
        c.tip = out.tip;
        return out;
      }

      if (ex.alternate) { // high knees: each knee up-and-down counts
        ["l", "r"].forEach(function (s) {
          if (knee[s] === "down" && r[s] < 0.45) knee[s] = "up";
          else if (knee[s] === "up" && r[s] > 0.7) { knee[s] = "down"; c.reps++; out.rep = true; }
        });
        return out;
      }

      if (typeof r === "number") c.lowest = Math.min(c.lowest, r);
      if (c.phase === "up") {
        if (ex.down(r)) c.phase = "down";
        else if (ex.up(r)) {
          // came back up after only going part of the way: say it didn't count
          if (ex.partial && c.lowest < ex.partial) out.tip = ex.partialTip;
          c.lowest = Infinity;
        }
      } else if (ex.up(r)) {
        c.phase = "up"; c.reps++; out.rep = true;
        out.tip = ex.tip ? ex.tip(c.lowest) : null; c.lowest = Infinity;
      }
      if (id === "arms" && r.oneArm) out.tip = "Raise both arms together";
      if (out.tip) c.tip = out.tip;
      return out;
    };
    c.count = function () { return ex.hold ? Math.floor(c.held) : c.reps; };
    return c;
  }

  // A short guided workout.
  var QUICK = [
    { id: "squat", target: 10 }, { id: "jacks", target: 20 }, { id: "arms", target: 12 },
    { id: "knees", target: 30 }, { id: "plank", target: 30 },
  ];

  var api = { EXERCISES: EXERCISES, QUICK: QUICK, createCoach: createCoach, angle: angle };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.AirFitCoach = api;
})(typeof window !== "undefined" ? window : globalThis);
