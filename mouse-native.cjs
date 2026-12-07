// Moves and clicks the mouse from inside AirPad itself, by calling macOS's
// CoreGraphics through koffi (no helper process). Because AirPad posts the
// events itself, the permission you give AirPad in System Settings is the one
// macOS checks.
const koffi = require("koffi");

function load(screen) {
  const CG = koffi.load("/System/Library/Frameworks/CoreGraphics.framework/CoreGraphics");
  const CF = koffi.load("/System/Library/Frameworks/CoreFoundation.framework/CoreFoundation");
  const CGPoint = koffi.struct("CGPoint", { x: "double", y: "double" });
  const CGEventCreate = CG.func("void *CGEventCreate(void *source)");
  const CGEventGetLocation = CG.func("CGPoint CGEventGetLocation(void *event)");
  const CGEventCreateMouseEvent = CG.func("void *CGEventCreateMouseEvent(void *source, uint32_t type, CGPoint pos, uint32_t button)");
  const CGEventSetIntegerValueField = CG.func("void CGEventSetIntegerValueField(void *event, uint32_t field, int64_t value)");
  const CGEventPost = CG.func("void CGEventPost(uint32_t tap, void *event)");
  const CGPreflightPostEventAccess = CG.func("bool CGPreflightPostEventAccess()");
  const CGRequestPostEventAccess = CG.func("bool CGRequestPostEventAccess()");
  const CFRelease = CF.func("void CFRelease(void *cf)");
  const CGEventSourceCreate = CG.func("void *CGEventSourceCreate(int32_t state)");
  // Events come from a "hardware-like" source, so apps treat them like a real mouse.
  const source = CGEventSourceCreate(1); // kCGEventSourceStateHIDSystemState

  const MOVED = 5, DRAGGED = 6, DOWN = 1, UP = 2, LEFT = 0, HID_TAP = 0, CLICK_STATE = 1;
  let buttonDown = false, busy = false;

  function where() {
    const e = CGEventCreate(null);
    const p = CGEventGetLocation(e);
    CFRelease(e);
    return { x: p.x, y: p.y };
  }
  function post(type, pt, clicks) {
    const e = CGEventCreateMouseEvent(source, type, pt, LEFT);
    if (!e) throw new Error("macOS didn't make the mouse event");
    if (clicks) CGEventSetIntegerValueField(e, CLICK_STATE, clicks);
    CGEventPost(HID_TAP, e);
    CFRelease(e);
  }
  // Keeps the cursor on a screen (works with more than one display).
  function clamp(x, y) {
    const ds = screen.getAllDisplays().map((d) => d.bounds);
    if (ds.some((b) => x >= b.x && x < b.x + b.width && y >= b.y && y < b.y + b.height)) return { x, y };
    let best = null, bd = Infinity;
    for (const b of ds) {
      const cx = Math.min(b.x + b.width - 1, Math.max(b.x, x)), cy = Math.min(b.y + b.height - 1, Math.max(b.y, y));
      const d = (cx - x) ** 2 + (cy - y) ** 2;
      if (d < bd) { bd = d; best = { x: cx, y: cy }; }
    }
    return best || { x, y };
  }

  return {
    kind: "native",
    allowed: () => CGPreflightPostEventAccess(),
    ask: () => CGRequestPostEventAccess(),
    where,
    move(dx, dy) {
      const p = where();
      post(buttonDown ? DRAGGED : MOVED, clamp(p.x + dx, p.y + dy));
    },
    moveTo(x, y) {
      post(buttonDown ? DRAGGED : MOVED, clamp(x, y));
    },
    // Press, wait a moment, let go — like a real click. (Pressing and letting go
    // at the same instant gets ignored by some apps.)
    click(n) {
      const p = where();
      if (buttonDown) { post(UP, p, 1); buttonDown = false; }
      post(MOVED, p);
      post(DOWN, p, n);
      busy = true;
      setTimeout(() => { busy = false; post(UP, where(), n); }, 35);
    },
    busy: () => busy,
    down() { if (!buttonDown) { post(DOWN, where(), 1); buttonDown = true; } },
    up() { if (buttonDown) { post(UP, where(), 1); buttonDown = false; } },
  };
}

module.exports = { load };
