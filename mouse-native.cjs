// Moves and clicks the mouse from inside AirPad itself (no helper process), through koffi:
//  - Mac: macOS's CoreGraphics. Because AirPad posts the events itself, the
//    permission you give AirPad in System Settings is the one macOS checks.
//  - Windows: user32 (SetCursorPos / SendInput's older sibling mouse_event).
// Positions are in "points" (Electron's screen units) on both.
const koffi = require("koffi");

function load(screen) {
  if (process.platform === "win32") return loadWindows(screen);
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
  const clamp = (x, y) => clampTo(screen, x, y);
  return {
    kind: "native",
    allowed: () => CGPreflightPostEventAccess(),
    ask: () => CGRequestPostEventAccess(),
    where,
    // move/moveTo return where the cursor ends up (used to notice your real mouse)
    move(dx, dy) {
      const p = where(), to = clamp(p.x + dx, p.y + dy);
      post(buttonDown ? DRAGGED : MOVED, to);
      return to;
    },
    moveTo(x, y) {
      const to = clamp(x, y);
      post(buttonDown ? DRAGGED : MOVED, to);
      return to;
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

// Keeps the cursor on a screen (works with more than one display).
function clampTo(screen, x, y) {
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

function loadWindows(screen) {
  const user32 = koffi.load("user32.dll");
  const POINT = koffi.struct("AIRPAD_POINT", { x: "long", y: "long" });
  const GetCursorPos = user32.func("bool __stdcall GetCursorPos(_Out_ AIRPAD_POINT *pt)");
  const SetCursorPos = user32.func("bool __stdcall SetCursorPos(int x, int y)");
  const mouse_event = user32.func("void __stdcall mouse_event(uint32_t flags, uint32_t dx, uint32_t dy, uint32_t data, uintptr_t extra)");
  const LEFTDOWN = 0x02, LEFTUP = 0x04;
  let buttonDown = false, busy = false;

  // Windows uses real pixels; Electron uses points (pixels ÷ display scaling).
  function where() {
    const p = {};
    GetCursorPos(p);
    return screen.screenToDipPoint({ x: p.x, y: p.y });
  }
  function setPos(x, y) {
    const c = clampTo(screen, x, y);
    const p = screen.dipToScreenPoint({ x: c.x, y: c.y });
    SetCursorPos(Math.round(p.x), Math.round(p.y));
    return c;
  }
  return {
    kind: "native",
    allowed: () => true, // Windows doesn't ask
    ask: () => true,
    where,
    move(dx, dy) { const p = where(); return setPos(p.x + dx, p.y + dy); },
    moveTo(x, y) { return setPos(x, y); },
    // Windows works out double-clicks from two clicks close together, so n isn't needed.
    click() {
      if (buttonDown) { mouse_event(LEFTUP, 0, 0, 0, 0); buttonDown = false; }
      mouse_event(LEFTDOWN, 0, 0, 0, 0);
      busy = true;
      setTimeout(() => { busy = false; mouse_event(LEFTUP, 0, 0, 0, 0); }, 35);
    },
    busy: () => busy,
    down() { if (!buttonDown) { mouse_event(LEFTDOWN, 0, 0, 0, 0); buttonDown = true; } },
    up() { if (buttonDown) { mouse_event(LEFTUP, 0, 0, 0, 0); buttonDown = false; } },
  };
}

module.exports = { load };
