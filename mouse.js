// AirPad's mouse helper (macOS, JavaScript for Automation — osascript ships with every Mac).
// AirPad starts it with: osascript -l JavaScript mouse.js
// and sends it one command per line:
//   m DX DY   move the cursor by DX, DY pixels (drags if the button is down)
//   a X Y     move the cursor to X, Y on the screen
//   c N       click (N = 1 single, 2 double, 3 triple)
//   d / u     press / let go of the left button (for dragging)
//   p         print where the cursor is ("pos X Y"), used by AirPad's mouse check
// macOS only lets this work after you allow AirPad in
// System Settings → Privacy & Security → Accessibility.
ObjC.import("Cocoa");
ObjC.import("CoreGraphics");

var MOVED = 5, DRAGGED = 6, DOWN = 1, UP = 2, LEFT = 0, HID_TAP = 0, CLICK_STATE = 1;
var buttonDown = false, area = null, areaAt = 0;

// The rectangle covering every screen, in the same coordinates mouse events use.
function screens() {
  var list = $.NSScreen.screens, n = list.count;
  var mainH = list.objectAtIndex(0).frame.size.height;
  var r = { x1: 1e9, y1: 1e9, x2: -1e9, y2: -1e9 };
  for (var i = 0; i < n; i++) {
    var f = list.objectAtIndex(i).frame;
    var x = f.origin.x, y = mainH - (f.origin.y + f.size.height);
    r.x1 = Math.min(r.x1, x); r.y1 = Math.min(r.y1, y);
    r.x2 = Math.max(r.x2, x + f.size.width - 1); r.y2 = Math.max(r.y2, y + f.size.height - 1);
  }
  return r;
}

function where() {
  var p = $.CGEventGetLocation($.CGEventCreate(null));
  return { x: p.x, y: p.y };
}

function post(type, pt, clicks) {
  var e = $.CGEventCreateMouseEvent(null, type, pt, LEFT);
  if (clicks) $.CGEventSetIntegerValueField(e, CLICK_STATE, clicks);
  $.CGEventPost(HID_TAP, e);
}

var stdout = $.NSFileHandle.fileHandleWithStandardOutput;
function say(text) {
  stdout.writeData($(text + "\n").dataUsingEncoding($.NSUTF8StringEncoding));
}

function handle(line) {
  var a = line.trim().split(/\s+/), cmd = a[0];
  if (!cmd) return;
  var p = where();
  if (cmd === "m") {
    var now = Date.now();
    if (!area || now - areaAt > 3000) { area = screens(); areaAt = now; } // notices plugged-in screens
    var x = Math.min(area.x2, Math.max(area.x1, p.x + Number(a[1] || 0)));
    var y = Math.min(area.y2, Math.max(area.y1, p.y + Number(a[2] || 0)));
    post(buttonDown ? DRAGGED : MOVED, { x: x, y: y });
  } else if (cmd === "a") {
    if (!area || Date.now() - areaAt > 3000) { area = screens(); areaAt = Date.now(); }
    var ax = Math.min(area.x2, Math.max(area.x1, Number(a[1] || 0)));
    var ay = Math.min(area.y2, Math.max(area.y1, Number(a[2] || 0)));
    post(buttonDown ? DRAGGED : MOVED, { x: ax, y: ay });
  } else if (cmd === "c") {
    var n = Math.max(1, Math.min(3, Number(a[1]) || 1));
    if (buttonDown) { post(UP, p, 1); buttonDown = false; }
    post(DOWN, p, n); delay(0.035); post(UP, p, n);
  } else if (cmd === "d") {
    if (!buttonDown) { post(DOWN, p, 1); buttonDown = true; }
  } else if (cmd === "u") {
    if (buttonDown) { post(UP, p, 1); buttonDown = false; }
  } else if (cmd === "p") {
    say("pos " + Math.round(p.x) + " " + Math.round(p.y));
  }
}

function run() {
  say("ready");
  var input = $.NSFileHandle.fileHandleWithStandardInput, buf = "";
  while (true) {
    var data = input.availableData;           // waits for the next commands
    if (!data || data.length === 0) break;    // AirPad closed
    buf += $.NSString.alloc.initWithDataEncoding(data, $.NSUTF8StringEncoding).js;
    var lines = buf.split("\n");
    buf = lines.pop();
    for (var i = 0; i < lines.length; i++) {
      try { handle(lines[i]); } catch (e) { say("error " + e); }
    }
  }
  if (buttonDown) { try { post(UP, where(), 1); } catch (e) {} }
}
