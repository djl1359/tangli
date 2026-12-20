const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("textEditor", {
  onInit: (cb) => ipcRenderer.on("text-editor:init", (_event, data) => cb(data)),
  submit: (text) => ipcRenderer.invoke("text-editor:submit", text),
  cancel: () => ipcRenderer.invoke("text-editor:cancel"),
});
