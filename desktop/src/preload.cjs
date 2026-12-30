// O que a página da IDE pode pedir ao programa. O contrato está em web/shared/ide.ts.
const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("ide", {
  state: () => ipcRenderer.invoke("state"),
  onState: (listener) => void ipcRenderer.on("state", (_event, state) => listener(state)),
  files: (request) => ipcRenderer.invoke("files", request),
  unlock: (fields) => ipcRenderer.invoke("unlock", fields),
  openInPanel: (recent) => ipcRenderer.send("open-in-panel", recent),
});
