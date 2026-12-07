const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("airpad", {
  move: (dx, dy) => ipcRenderer.send("move", dx, dy),
  moveTo: (u, v) => ipcRenderer.send("move-to", u, v),
  clickTest: (x, y) => ipcRenderer.invoke("click-test", x, y),
  click: (n) => ipcRenderer.send("click", n),
  down: () => ipcRenderer.send("down"),
  up: () => ipcRenderer.send("up"),
  status: () => ipcRenderer.invoke("status"),
  mouseCheck: () => ipcRenderer.invoke("mouse-check"),
  askAccess: () => ipcRenderer.invoke("ask-access"),
  setOnTop: (on) => ipcRenderer.send("on-top", on),
  onToggle: (cb) => ipcRenderer.on("toggle", () => cb()),
  onOnTop: (cb) => ipcRenderer.on("on-top", (e, on) => cb(on)),
  state: (s) => ipcRenderer.send("state", s),
});
