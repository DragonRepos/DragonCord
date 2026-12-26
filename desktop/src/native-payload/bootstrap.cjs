"use strict";

// DragonCord original, fixed local add-on. Keep the official Electron app's own preload and preferences.
const { app } = require("electron");
const fs = require("original-fs");
const archiveFs = require("node:fs");
const path = require("node:path");
const crypto = require("node:crypto");
const Module = require("node:module");

const resources = path.resolve(__dirname, "..");
const backup = path.join(resources, "app.dragoncord-original.asar");
const report = JSON.parse(fs.readFileSync(path.join(__dirname, "dragoncord-native.json"), "utf8"));
const safeEntry = raw => typeof raw === "string" && /^[a-zA-Z0-9_.\/-]{1,140}$/.test(raw) &&
  !raw.startsWith("/") && raw.split("/").every(part => !!part && part !== "." && part !== "..") &&
  !/\.(?:mjs|json|node)$/i.test(raw);

function verifyOriginal() {
  const { original, package: spec } = report;
  if (report.owner !== "DragonCord.NativeAddOn" || report.schema !== 1 || report.payloadRevision !== 1 || !safeEntry(spec?.main) ||
      !Number.isSafeInteger(original?.bytes) || original.bytes <= 0 || original.bytes > 256 * 1024 * 1024 ||
      !/^[a-f0-9]{64}$/.test(original.sha256)) {
    throw new Error("DragonCord: registro nativo no válido. Usa Retirar en el gestor; los archivos se conservan.");
  }
  const stat = fs.lstatSync(backup, { bigint: true });
  if (!stat.isFile() || stat.isSymbolicLink() || BigInt(original.bytes) !== stat.size) {
    throw new Error("DragonCord: archivo original ausente o cambiado. No se realizará un arranque no verificado.");
  }
  const stream = fs.openSync(backup, "r");
  try {
    const nativeStat = fs.fstatSync(stream, { bigint: true });
    if (nativeStat.ino !== stat.ino || nativeStat.dev !== stat.dev || nativeStat.mtimeNs !== stat.mtimeNs) {
      throw new Error("DragonCord: el archivo original cambió al abrirlo.");
    }
    const hash = crypto.createHash("sha256");
    const buffer = Buffer.alloc(1024 * 1024);
    let offset = 0;
    while (offset < original.bytes) {
      const n = fs.readSync(stream, buffer, 0, Math.min(buffer.length, original.bytes - offset), offset);
      if (!n) throw new Error("DragonCord: archivo original incompleto.");
      hash.update(buffer.subarray(0, n));
      offset += n;
    }
    if (hash.digest("hex") !== original.sha256 || fs.fstatSync(stream, { bigint: true }).mtimeNs !== stat.mtimeNs) {
      throw new Error("DragonCord: el archivo original cambió. Se conserva sin modificar.");
    }
  } finally { fs.closeSync(stream); }
  const main = path.join(backup, ...spec.main.split("/"));
  if (!archiveFs.statSync(main).isFile()) throw new Error("DragonCord: entrada original no encontrada.");
  return main;
}

const eligible = raw => {
  try {
    const url = new URL(raw);
    return url.protocol === "https:" && !url.username && !url.password && !url.port &&
      (url.hostname === "discord.com" || url.hostname === "canary.discord.com") &&
      /^\/channels\/(?:@me|[1-9]\d{0,24})(?:\/[1-9]\d{0,24}(?:\/[1-9]\d{0,24})?)?\/?$/.test(url.pathname);
  } catch { return false; }
};

function setupPanel() {
  if (process.argv.includes("--dragoncord-native-safe-mode") || app.commandLine.hasSwitch("dragoncord-native-safe-mode")) return;
  const css = fs.readFileSync(path.join(__dirname, "panel.css"), "utf8");
  const code = fs.readFileSync(path.join(__dirname, "panel.js"), "utf8");
  const world = 19041;
  const seen = new WeakSet();
  app.on("browser-window-created", (_event, window) => {
    try {
      const wc = window?.webContents;
      if (!wc || seen.has(wc) || wc.isDestroyed()) return;
      seen.add(wc);
      let cssKey = null;
      let generation = 0;
      let chain = Promise.resolve();
      const scheduled = () => {
        const version = ++generation;
        chain = chain.catch(() => {}).then(async () => {
          if (wc.isDestroyed() || version !== generation) return;
          const previous = cssKey;
          cssKey = null;
          if (previous) await wc.removeInsertedCSS(previous).catch(() => {});
          if (wc.isDestroyed() || version !== generation || !eligible(wc.getURL())) return;
          const key = await wc.insertCSS(css, { cssOrigin: "user" });
          if (wc.isDestroyed()) return;
          if (version !== generation || !eligible(wc.getURL())) { await wc.removeInsertedCSS(key).catch(() => {}); return; }
          try {
            const present = await wc.executeJavaScriptInIsolatedWorld(world, [{ code, url: "dragoncord-native-addon" }], false);
            if (!present || wc.isDestroyed() || version !== generation || !eligible(wc.getURL())) {
              if (!wc.isDestroyed()) await wc.removeInsertedCSS(key).catch(() => {});
              return;
            }
            cssKey = key;
          } catch { if (!wc.isDestroyed()) await wc.removeInsertedCSS(key).catch(() => {}); }
        }).catch(() => { /* An optional panel never changes official startup or navigation. */ });
      };
      wc.on("did-finish-load", scheduled);
      wc.on("did-navigate-in-page", (_event, _url, isMainFrame) => { if (isMainFrame !== false) scheduled(); });
      wc.on("did-start-navigation", (_event, _url, isInPlace, isMainFrame) => {
        if (isMainFrame !== false && !isInPlace) ++generation;
      });
      wc.once("destroyed", () => { ++generation; cssKey = null; });
    } catch { /* Continue official client without optional UI. */ }
  });
}

const originalEntry = verifyOriginal();
try { setupPanel(); } catch { /* Keep official client running if the optional UI can't initialize. */ }
// Preserve the original CommonJS entry and app identity, including relative modules, preload and user-data path.
if (typeof app.setAppPath === "function") app.setAppPath(backup);
module.exports = Module._load(originalEntry, null, true);
