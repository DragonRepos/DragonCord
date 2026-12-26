"use strict";
const { contextBridge, ipcRenderer } = require("electron");

const invoke = name => arg => ipcRenderer.invoke("dragoncord:" + name, arg);
contextBridge.exposeInMainWorld("dragonCord", Object.freeze({
  state: invoke("state"), navigate: invoke("navigate"), openRoute: invoke("open-route"),
  host: invoke("host"), saveAppearance: invoke("save-appearance"), previewAppearance: invoke("preview-appearance"),
  resetAppearance: invoke("reset-appearance"), safeMode: invoke("safe-mode"),
  settingRecent: invoke("setting-recent"), favoriteAdd: invoke("favorite-add"), favoriteRemove: invoke("favorite-remove"),
  onState(listener) {
    if (typeof listener !== "function") return () => {};
    const receive = (_, data) => listener(data);
    ipcRenderer.on("dragoncord:state", receive);
    return () => ipcRenderer.removeListener("dragoncord:state", receive);
  },
}));
