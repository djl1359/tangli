const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("updateCenter", {
  versions: () => ipcRenderer.invoke("update-center:versions"),
  install: (target) => ipcRenderer.invoke("update-center:install", target),
  upgradeBaseline: () => ipcRenderer.invoke("update-center:upgrade-baseline"),
  openNotes: (url) => ipcRenderer.invoke("update-center:notes", url),
  close: () => ipcRenderer.invoke("update-center:close"),
  onProgress: (cb) => ipcRenderer.on("update-center:progress", (_event, value) => cb(value)),
});
