const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("airpad", {
  move: (dx, dy) => ipcRenderer.send("move", dx, dy),
  click: (n) => ipcRenderer.send("click", n),
  down: () => ipcRenderer.send("down"),
  up: () => ipcRenderer.send("up"),
  status: () => ipcRenderer.invoke("status"),
  askAccess: () => ipcRenderer.invoke("ask-access"),
  setOnTop: (on) => ipcRenderer.send("on-top", on),
  onToggle: (cb) => ipcRenderer.on("toggle", () => cb()),
});
