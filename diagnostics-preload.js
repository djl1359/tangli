"use strict";

const { contextBridge, ipcRenderer } = require("electron");

contextBridge.exposeInMainWorld("diagnostics", {
  get: () => ipcRenderer.invoke("diagnostics:get"),
  close: () => ipcRenderer.invoke("diagnostics:close"),
});
