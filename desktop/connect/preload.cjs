const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("pmx", {
  state: () => ipcRenderer.invoke("state"),
  connect: (typed) => ipcRenderer.invoke("connect", typed),
});
