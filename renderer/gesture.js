// AirPad gesture engine: turns hand landmarks (from MediaPipe, 21 points per hand)
// into mouse moves and clicks. No camera or DOM code in here, so it can be tested
// with made-up hands (see test/gesture.test.js).
//
//  - Moving: follows the middle of your palm, like a finger on a trackpad.
//    When your hand leaves the camera and comes back, the cursor doesn't jump
//    (same as lifting your finger off a trackpad).
//  - Clicking: a quick "tap" of your index finger (it flicks and comes back).
//    Two quick taps = double-click. Tap and hold = drag, let go to drop.
(function (root) {
  "use strict";

  var WRIST = 0, THUMB_TIP = 4, INDEX_TIP = 8, INDEX_KNUCKLE = 5, MIDDLE_KNUCKLE = 9, PINKY_KNUCKLE = 17;
  var DEG = 180 / Math.PI;
  function sub(a, b) { return [a.x - b.x, a.y - b.y, (a.z || 0) - (b.z || 0)]; }
  function len(v) { return Math.hypot(v[0], v[1], v[2]); }
  function angle(u, v) {
    var c = (u[0] * v[0] + u[1] * v[1] + u[2] * v[2]) / ((len(u) * len(v)) || 1);
    return Math.acos(Math.max(-1, Math.min(1, c))) * DEG;
  }

  // One Euro filter: smooths jitter when the hand is still, stays snappy when it moves.
  function OneEuro(minCutoff, beta) {
    this.minCutoff = minCutoff; this.beta = beta; this.dCutoff = 1;
    this.x = null; this.dx = 0; this.t = 0;
  }
  function alpha(cutoff, dt) { var tau = 1 / (2 * Math.PI * cutoff); return 1 / (1 + tau / dt); }
  OneEuro.prototype.filter = function (x, t) {
    if (this.x === null) { this.x = x; this.t = t; return x; }
    var dt = Math.max(1e-3, (t - this.t) / 1000); this.t = t;
    var d = (x - this.x) / dt;
    this.dx += alpha(this.dCutoff, dt) * (d - this.dx);
    var cutoff = this.minCutoff + this.beta * Math.abs(this.dx);
    this.x += alpha(cutoff, dt) * (x - this.x);
    return this.x;
  };

  var TAP_MAX_MS = 450;      // longer than this = hold (drag)
  var DOUBLE_MS = 450;       // second tap within this = double-click
  var ONSET_MS = 400;        // a tap has to happen fast; slow finger drift is ignored
  var DRAG_MAX_MS = 8000;    // a drag lets go by itself after this, so it can't get stuck
  var AFTER_CLICK_MS = 120;  // keep the cursor still for a moment after a click

  function createGesture(options) {
    var opts = { speed: 5, tapSensitivity: 5, tapThreshold: 0, clickMode: "tap", moveMode: "follow" };
    var g = {};
    var fx, fy, ax, ay, prev, size, base, remX, remY;
    var state, pressStart, lastLow, lastClick, clickCount, freezeUntil, waitRelease;

    function reset() {
      fx = new OneEuro(2.5, 12); fy = new OneEuro(2.5, 12);
      ax = new OneEuro(2.5, 20); ay = new OneEuro(2.5, 20);
      prev = null; size = null; base = null; remX = 0; remY = 0;
      state = "idle"; pressStart = 0; lastLow = 0; freezeUntil = 0; waitRelease = false;
    }
    reset(); lastClick = -1e9; clickCount = 0;

    g.set = function (o) {
      for (var k in o) if (o[k] !== undefined) opts[k] = (k === "clickMode" || k === "moveMode") ? String(o[k]) : Number(o[k]);
    };
    g.set(options || {});
    // tapThreshold comes from calibration; otherwise the Tap sensitivity slider decides.
    g.thresholds = function () {
      var on = opts.tapThreshold > 0 ? opts.tapThreshold : Math.max(0.12, 0.45 - 0.03 * opts.tapSensitivity);
      return { on: on, off: on * 0.5 };
    };
    g.state = function () { return state; };

    // The hand went out of view. Lets go of a drag, and forgets the hand's position.
    g.lost = function () {
      var events = state === "dragging" ? ["up"] : [];
      reset();
      return events;
    };

    // lm: 21 points {x, y, z} (0..1, from the camera image, not mirrored)
    // t: time in ms; aspect: camera width / height
    // world: optional 21 points in meters (MediaPipe's 3D guess of your real hand),
    //        which shows a finger bending toward the camera much better than the picture does
    g.update = function (lm, t, aspect, world) {
      aspect = aspect || 16 / 9;
      var P = function (i) { return [lm[i].x * aspect, lm[i].y, (lm[i].z || 0) * aspect]; };
      var w = P(WRIST), a = P(INDEX_KNUCKLE), m = P(MIDDLE_KNUCKLE), p = P(PINKY_KNUCKLE), tip = P(INDEX_TIP);
      var palm = [0, 1, 2].map(function (k) { return (w[k] + a[k] + m[k] + p[k]) / 4; });
      var rawSize = Math.hypot(m[0] - w[0], m[1] - w[1]) || 0.2;
      size = size === null ? rawSize : size + 0.1 * (rawSize - size);

      var out = { dx: 0, dy: 0, events: [], meter: 0, state: state };

      // ---- click detection ----
      var pinch = opts.clickMode === "pinch", dev, th;
      if (pinch) {
        // thumb tip to pointer tip, compared to the size of the hand
        var H = world || lm;
        var r = len(sub(H[THUMB_TIP], H[INDEX_TIP])) / (len(sub(H[WRIST], H[MIDDLE_KNUCKLE])) || 1);
        dev = (0.75 - r) / 0.45; // touching ≈ 1+, apart ≈ 0 or less
        th = { on: 1, off: 0.73 };
      } else {
        var o;
        if (world) {
          // how bent the pointer finger is at the knuckle (degrees / 30)
          o = [angle(sub(world[INDEX_KNUCKLE], world[WRIST]), sub(world[INDEX_TIP], world[INDEX_KNUCKLE])) / 30];
        } else {
          // where the fingertip is compared to the palm, in the picture
          o = [0, 1, 2].map(function (k) { return (tip[k] - palm[k]) / size; });
        }
        if (base === null || base.length !== o.length) { base = o.slice(); lastLow = t; }
        dev = Math.hypot.apply(null, o.map(function (v, k) { return v - base[k]; }));
        th = g.thresholds();
      }
      out.meter = dev / th.on;
      out.dev = dev;

      if (waitRelease && dev < th.off) waitRelease = false;
      if (state === "idle" && !waitRelease) {
        if (dev < th.on * 0.6) lastLow = t;
        if (!pinch && dev < th.on) {
          var rate = dev < th.off ? 0.08 : 0.02; // slowly learn your resting finger
          for (var k = 0; k < o.length; k++) base[k] += rate * (o[k] - base[k]);
        }
        if (dev > th.on) {
          if (pinch || t - lastLow <= ONSET_MS) { state = "pressing"; pressStart = t; }
          else { base = o.slice(); lastLow = t; } // a slow change of pose, not a tap
        }
      } else if (state === "pressing") {
        if (dev < th.off) {
          if (t - pressStart <= TAP_MAX_MS) {
            clickCount = (t - lastClick <= DOUBLE_MS) ? Math.min(clickCount + 1, 3) : 1;
            lastClick = t;
            out.events.push("click:" + clickCount);
            freezeUntil = t + AFTER_CLICK_MS;
          }
          state = "idle"; lastLow = t;
        } else if (t - pressStart > TAP_MAX_MS) {
          state = "dragging"; out.events.push("down");
        }
      } else if (state === "dragging") {
        if (dev < th.off || t - pressStart > DRAG_MAX_MS) {
          if (dev >= th.off) waitRelease = true; // timed out: wait for the finger to come back first
          state = "idle"; lastLow = t; out.events.push("up"); freezeUntil = t + AFTER_CLICK_MS;
        }
      }
      out.state = state;

      // ---- where the cursor should be (Follow hand): the pointer knuckle's spot in the picture ----
      // It barely moves when you tap. The middle part of the picture covers the whole screen;
      // a higher Reach (speed) makes that part smaller, so less hand movement covers the screen.
      var still = state === "pressing" || t < freezeUntil;
      var kx = ax.filter(1 - lm[INDEX_KNUCKLE].x, t), ky = ay.filter(lm[INDEX_KNUCKLE].y, t); // mirrored
      // look slightly ahead (about 1 frame) to make up for the camera's delay
      var LEAD = 0.035;
      kx += Math.max(-0.05, Math.min(0.05, ax.dx * LEAD)); ky += Math.max(-0.05, Math.min(0.05, ay.dx * LEAD));
      var half = Math.max(0.15, 0.5 - 0.03 * opts.speed);
      out.pos = {
        u: Math.min(1, Math.max(0, (kx - (0.5 - half)) / (2 * half))),
        v: Math.min(1, Math.max(0, (ky - (0.45 - half)) / (2 * half))),
      };
      out.hold = still;

      // ---- moving (Trackpad) ----
      var sx = fx.filter(palm[0], t), sy = fy.filter(palm[1], t);
      if (prev) {
        var dt = Math.max(1, t - prev.t) / 1000;
        var scale = Math.min(2, Math.max(0.5, 0.25 / size)); // far-away hand still moves the cursor
        var ux = -(sx - prev.x) * scale, uy = (sy - prev.y) * scale; // mirror left/right
        var v = Math.hypot(ux, uy) / dt;
        var accel = 0.5 + 1.5 * Math.min(1.5, v / 1.0); // slow = precise, fast = far
        var gain = 1000 * (opts.speed / 5) * accel;
        if (!still) {
          remX += ux * gain; remY += uy * gain;
          out.dx = Math.trunc(remX); out.dy = Math.trunc(remY);
          remX -= out.dx; remY -= out.dy;
        } else { remX = 0; remY = 0; }
      }
      prev = { x: sx, y: sy, t: t };
      return out;
    };

    return g;
  }

  var api = { createGesture: createGesture };
  if (typeof module !== "undefined" && module.exports) module.exports = api;
  else root.AirPadGesture = api;
})(typeof window !== "undefined" ? window : globalThis);
