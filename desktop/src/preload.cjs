"use strict";
const { contextBridge, ipcRenderer } = require("electron");

const invoke = name => arg => ipcRenderer.invoke("dragoncord:" + name, arg);
contextBridge.exposeInMainWorld("dragonCord", Object.freeze({
  nativePatchScan: invoke("native-patch-scan"), nativePatchAction: invoke("native-patch-action"),
  state: invoke("state"), navigate: invoke("navigate"), openRoute: invoke("open-route"),
  host: invoke("host"), saveAppearance: invoke("save-appearance"), previewAppearance: invoke("preview-appearance"),
  resetAppearance: invoke("reset-appearance"), safeMode: invoke("safe-mode"),
  pluginCatalog: invoke("plugin-catalog"), pluginToggle: invoke("plugin-toggle"), pluginOption: invoke("plugin-option"),
  pluginReset: invoke("plugin-reset"), pluginNote: invoke("plugin-note"), pluginBookmark: invoke("plugin-bookmark"),
  pluginTool: invoke("plugin-tool"), selectTheme: invoke("select-theme"), selectFont: invoke("select-font"),
  settingsExport: invoke("settings-export"), settingsRestore: invoke("settings-restore"),
  organizerAction: invoke("organizer-action"), organizerText: invoke("organizer-text"), organizerOpen: invoke("organizer-open"),
  updateAction: invoke("update-action"),
  settingRecent: invoke("setting-recent"), favoriteAdd: invoke("favorite-add"), favoriteRemove: invoke("favorite-remove"),
  onState(listener) {
    if (typeof listener !== "function") return () => {};
    const receive = (_, data) => listener(data);
    ipcRenderer.on("dragoncord:state", receive);
    return () => ipcRenderer.removeListener("dragoncord:state", receive);
  },
}));
