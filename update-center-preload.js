const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("updateCenter", {
  versions: () => ipcRenderer.invoke("update-center:versions"),
  install: (target) => ipcRenderer.invoke("update-center:install", target),
  upgradeBaseline: () => ipcRenderer.invoke("update-center:upgrade-baseline"),
  openNotes: (url) => ipcRenderer.invoke("update-center:notes", url),
  close: () => ipcRenderer.invoke("update-center:close"),
  // 无边框透明窗口按卡片实际外形调整尺寸（含阴影留白），内容变化后自动跟随。
  resize: (width, height) => ipcRenderer.send("update-center:resize", width, height),
  onProgress: (cb) => ipcRenderer.on("update-center:progress", (_event, value) => cb(value)),
});
