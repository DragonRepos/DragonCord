"use strict";

const startedAt = performance.now();

const { app, BrowserWindow, WebContentsView, dialog, ipcMain, protocol, session, shell } = require("electron");
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { atomicWriteUtf8 } = require("./atomic-save.cjs");
const { installNativePatchActions } = require("./native-patch-controller.cjs");
const { createUpdater } = require("./desktop-updater.cjs");
const { RELEASES_PAGE, assetName } = require("./update-protocol.cjs");
const {
  DISCORD_ORIGIN, DISCORD_HOME, SHELL_URL, ACCOUNT_HREF, PRESETS, THEME_NAMES, TYPEFACES, DEFAULT_APPEARANCE,
  discordURL, bookmarkRoute, messageBookmarkRoute, hostDocument, routeLabel, appearance, preferences, label,
  recentVisit, navigateSection, desktopSettingsBackup, restoreDesktopSettings, palette, discordCSS, resolveSelfTestReport,
} = require("./model.cjs");
const { P, catalog, pluginPrefs, pluginOption, isEnabled, isSupported, activePlugins, cleanText, pluginStyles, invokeTool } = require("./plugins.cjs");

const { MAX_BYTES: ORGANIZER_CAP, normalizeOrganizer, changeOrganizer, organizerView, organizerText } = require("./plugin-organizer.cjs");

const hasSwitch = name => process.argv.includes("--" + name) || app.commandLine.hasSwitch(name);
const selfTest = hasSwitch("self-test");
const verifyHost = hasSwitch("verify-host") && !selfTest;
const inTest = selfTest || verifyHost;
let smokeFinished = false;
let selfTestDeadline;
const SAFE = Object.freeze({
  nodeIntegration: false,
  nodeIntegrationInWorker: false,
  nodeIntegrationInSubFrames: false,
  contextIsolation: true,
  sandbox: true,
  webSecurity: true,
  allowRunningInsecureContent: false,
  webviewTag: false,
  devTools: false,
});
const SHELL_PARTITION = "dragoncord-local-shell";
const HOST_PARTITION = "persist:dragoncord-official-discord";
const TEST_URL = "dragoncord-test://fixture/index.html";
const SHELL_CSP = "default-src 'none'; script-src 'self'; style-src 'self'; img-src 'self'; base-uri 'none'; form-action 'none'; frame-src 'none'; frame-ancestors 'none'; connect-src 'none'; object-src 'none'";
const MIME = new Map([
  ["/index.html", "text/html; charset=utf-8"], ["/app.js", "text/javascript; charset=utf-8"],
  ["/app.css", "text/css; charset=utf-8"], ["/plugins.js", "text/javascript; charset=utf-8"], ["/plugins.css", "text/css; charset=utf-8"], ["/organizer.js", "text/javascript; charset=utf-8"], ["/organizer.css", "text/css; charset=utf-8"], ["/updates.js", "text/javascript; charset=utf-8"], ["/native-manager.js", "text/javascript; charset=utf-8"], ["/dragoncord.png", "image/png"],
]);
const HOST_TABS = new Set(["chat", "voice", "profiles"]);
const MAX_SETTING_BYTES = 128 * 1024;
const elapsed = start => Math.max(0, Math.round((performance.now() - start) * 10) / 10);

let singleInstance = false;
try {
  protocol.registerSchemesAsPrivileged([
    { scheme: "dragoncord", privileges: { standard: true, secure: true, supportFetchAPI: true, codeCache: false } },
    ...(selfTest ? [{ scheme: "dragoncord-test", privileges: { standard: true, secure: true } }] : []),
  ]);
  app.setName("DragonCord");
  if (process.platform === "win32") app.setAppUserModelId("app.dragoncord.genesis.desktop");
  if (inTest) {
    const temporaryProfile = fs.mkdtempSync(path.join(os.tmpdir(), "dragoncord-desktop-smoke-"));
    app.setPath("userData", temporaryProfile);
    app.setPath("sessionData", temporaryProfile);
  } else {
    app.setPath("userData", path.join(app.getPath("appData"), "DragonCord-Genesis"));
  }
  singleInstance = inTest || app.requestSingleInstanceLock();
  if (!singleInstance) app.quit();
} catch (error) {
  if (inTest) void finishSelfTest(error);
  else throw error;
}
if (inTest) {
  process.on("uncaughtException", error => void finishSelfTest(error));
  process.on("unhandledRejection", error => void finishSelfTest(error));
}

let window;
let view;
let shellSession;
let hostSession;
let page = "home";
let prefs = preferences();
let recents = [];
let permissionPromptPending = false;
let allowedMedia = new Set();
let hostStatus = "idle";
let hostResponseCode = 0;
let lastHostRoute = null;
let hostNotice = "";
let themeDisabled = hasSwitch("safe-mode");
let insertedCssKey = null;
let themeQueue = Promise.resolve();
let saveQueue = Promise.resolve();
let navigationGeneration = 0;
let cssApplied = false;
let pluginsCssApplied = false;
let startupMs = null;
let hostLoadStarted = null;
let hostLoadMs = null;
const active = id => !themeDisabled && isEnabled(prefs.plugins, P(id));
const keepRecents = () => prefs.recentEnabled || active("recent-channel-switcher") || active("recent-dm-switcher");
const curtain = () => active("privacy-curtain") && hostStatus === "workspace" && HOST_TABS.has(page) && !!window && !window.isDestroyed() && !window.isFocused();
const normalizedPlugins = data => pluginPrefs(data, bookmarkRoute, messageBookmarkRoute);
let persistError = false;
let persistErrorCode = null;
let organizer = normalizeOrganizer();
let organizerQueue = Promise.resolve();
let organizerWritable = true;
let organizerError = "";
let organizerErrorCode = null;
const safeErrorCode = error => typeof error?.code === "string" && /^E[A-Z0-9]{2,20}$/.test(error.code) ? error.code : "UNKNOWN";
let organizerTimer;
let updater;
let updateStartTimer;
let updatePeriodicTimer;
let updateHandoffBusy = false;
let updatePreferenceBusy = false;
let updateFeedback = "";
const updateKind = process.env.PORTABLE_EXECUTABLE_FILE ? "portable" : "setup";

function initializeUpdater() {
  const supported = !inTest && app.isPackaged && process.platform === "win32" && process.arch === "x64";
  updater = createUpdater({
    version: app.getVersion(), kind: updateKind, root: path.join(app.getPath("userData"), "desktop-updates-v1"),
    enabled: prefs.updateAutomatic, supported, onState: publishState,
  });
  if (!updater.getState().supported) return;
  void updater.restoreCached(); // Local only; retain a ready download even when automatic checks are off.
  const automatic = () => {
    if (prefs.updateAutomatic && !themeDisabled && !updateHandoffBusy) void updater.check({ autoDownload: true });
  };
  updateStartTimer = setTimeout(automatic, 5000);
  updatePeriodicTimer = setInterval(automatic, 6 * 60 * 60 * 1000);
  updateStartTimer.unref?.();
  updatePeriodicTimer.unref?.();
}
function stopUpdater() {
  clearTimeout(updateStartTimer);
  clearInterval(updatePeriodicTimer);
  updater?.close();
}
async function handoffUpdate() {
  if (updateHandoffBusy || !window || window.isDestroyed() || !updater?.getState().ready) return;
  updateHandoffBusy = true;
  updateFeedback = "";
  publishState();
  try {
    if (updateKind === "portable") {
      const offer = updater.getState();
      const choice = await dialog.showSaveDialog(window, {
        title: "Guardar la nueva versión portátil",
        defaultPath: path.join(app.getPath("downloads"), assetName(offer.nextVersion, "portable")),
        filters: [{ name: "DragonCord para Windows", extensions: ["exe"] }],
        buttonLabel: "Guardar copia verificada",
      });
      if (choice.canceled || !choice.filePath) return;
      const saved = await updater.savePortable(choice.filePath);
      updateFeedback = "Copia guardada. Cierra DragonCord y abre el nuevo archivo. El ejecutable anterior no se reemplaza.";
      shell.showItemInFolder(saved);
      return;
    }
    const choice = await dialog.showMessageBox(window, {
      type: "question", buttons: ["Cancelar", "Abrir instalador y cerrar DragonCord"], defaultId: 0, cancelId: 0, noLink: true,
      title: "Instalar actualización de DragonCord", message: "¿Abrir el instalador verificado?",
      detail: "Se abrirá el asistente de Windows. Tus ajustes y tu sesión se conservan. La edición Alpha no tiene firma Authenticode: no desactives la protección de Windows.",
    });
    if (choice.response !== 1) return;
    // Do not hand over the app while its profile has pending writes.
    await Promise.all([saveQueue, organizerQueue]);
    const verified = await updater.prepareHandoff();
    const result = await shell.openPath(verified.file);
    if (result !== "") throw new Error("Windows could not open the installer");
    app.quit();
  } catch (error) {
    updateFeedback = updater?.userError(error) ?? "No se pudo abrir la actualización.";
  } finally {
    updateHandoffBusy = false;
    publishState();
  }
}
function installUpdaterActions() {
  handle("update-action", async value => {
    if (inTest || !value || typeof value !== "object" || Array.isArray(value) || typeof value.action !== "string") return state();
    if (value.action === "releases") {
      await shell.openExternal(RELEASES_PAGE).catch(() => { updateFeedback = "No se pudo abrir GitHub."; });
      return state();
    }
    if (!updater?.getState().supported || updateHandoffBusy || updatePreferenceBusy) return state();
    updateFeedback = "";
    switch (value.action) {
      case "check":
        void updater.check();
        break;
      case "download":
        void updater.download();
        break;
      case "cancel":
        updater.cancel();
        break;
      case "automatic": {
        if (typeof value.value !== "boolean" || value.value === prefs.updateAutomatic) break;
        updatePreferenceBusy = true;
        const previous = prefs.updateAutomatic;
        const requested = value.value;
        prefs.updateAutomatic = requested;
        if (!requested) updater.setAutomatic(false);
        publishState();
        try {
          if (await saveSettings()) {
            updater.setAutomatic(requested);
            if (requested && !themeDisabled) void updater.check({ autoDownload: true });
          } else {
            prefs.updateAutomatic = previous;
            updater.setAutomatic(previous);
            updateFeedback = "No se pudo guardar la preferencia. No se ha cambiado.";
          }
        } finally { updatePreferenceBusy = false; }
        break;
      }
      case "handoff":
        await handoffUpdate();
        break;
    }
    return state();
  });
}

const organizerContext = () => ({ enabled: prefs.plugins.enabled, safeMode: themeDisabled, now: Date.now() });
const organizerSnapshot = () => {
  const view = organizerView(organizer, organizerContext());
  return { ...view, dueCount: view.due.length, blocked: !organizerWritable, error: organizerError, errorCode: organizerErrorCode };
};

function organizerPath() { return path.join(app.getPath("userData"), "organizer.json"); }
async function readOrganizer() {
  try {
    const file = organizerPath();
    if ((await fsp.stat(file)).size > ORGANIZER_CAP + 1) throw new Error("local organizer exceeds its byte limit");
    const parsed = JSON.parse(await fsp.readFile(file, "utf8"));
    if (!parsed || typeof parsed !== "object" || parsed.version !== 1) throw new Error("local organizer format unknown");
    const normalized = normalizeOrganizer(parsed);
    // Do not write over malformed or unknown data after partial normalization.
    for (const key of ["drafts", "tags", "reminders", "commands", "statuses", "timezones"]) {
      if (!Array.isArray(parsed[key]) || parsed[key].length !== normalized[key].length) throw new Error("local organizer needs recovery");
    }
    organizer = normalized;
  } catch (error) {
    if (error?.code === "ENOENT") return;
    organizerWritable = false;
    organizerErrorCode = safeErrorCode(error);
    organizerError = "No se pudo leer el archivo local. Se conserva sin modificar; no se pueden guardar cambios hasta recuperarlo.";
  }
}
function mutateOrganizer(action) {
  organizerQueue = organizerQueue.catch(() => {}).then(async () => {
    if (!organizerWritable) return;
    let next;
    try {
      // The capability context is from actual local main-process settings, never IPC input.
      next = changeOrganizer(organizer, action, organizerContext());
    } catch (error) {
      organizerErrorCode = null;
      organizerError = cleanText(error instanceof Error ? error.message : "Acción no válida.", 150);
      return;
    }
    const filename = organizerPath();
    const json = JSON.stringify(next) + "\n";
    if (Buffer.byteLength(json) > ORGANIZER_CAP + 1) {
      organizerError = "Se alcanzó el límite local."; organizerErrorCode = "EFBIG"; return;
    }
    try {
      await fsp.mkdir(path.dirname(filename), { recursive: true, mode: 0o700 });
      await atomicWriteUtf8(filename, json);
      organizer = next;
      organizerError = "";
      organizerErrorCode = null;
    } catch (error) {
      organizerErrorCode = safeErrorCode(error);
      organizerError = "No se pudo guardar el organizador. Los datos anteriores se conservan.";
    }
  });
  return organizerQueue;
}
function scheduleOrganizerTick() {
  clearTimeout(organizerTimer);
  organizerTimer = undefined;
  if (!window || window.isDestroyed() || themeDisabled ||
      !["remind-me", "message-reminders", "timezones"].some(active)) return;
  const snapshot = organizerSnapshot();
  // Keep the badge current even after sleep or a clock change, entirely in this process.
  const next = snapshot.nextDueAt === null ? 30000 : Math.max(100, snapshot.nextDueAt - Date.now() + 40);
  organizerTimer = setTimeout(publishState, Math.min(30000, next));
  organizerTimer.unref?.();
}

function settingsPath() { return path.join(app.getPath("userData"), "workspace.json"); }

async function readSettings() {
  try {
    const file = settingsPath();
    if ((await fsp.stat(file)).size > MAX_SETTING_BYTES) return preferences();
    return preferences(JSON.parse(await fsp.readFile(file, "utf8")));
  } catch { return preferences(); }
}

function saveSettings() {
  const snapshot = JSON.stringify(preferences(prefs), null, 2) + "\n";
  saveQueue = saveQueue.catch(() => {}).then(async () => {
    if (Buffer.byteLength(snapshot, "utf8") > MAX_SETTING_BYTES) { persistError = true; persistErrorCode = "EFBIG"; return false; }
    const filename = settingsPath();
    try {
      await fsp.mkdir(path.dirname(filename), { recursive: true, mode: 0o700 });
      await atomicWriteUtf8(filename, snapshot);
      persistError = false;
      persistErrorCode = null;
      return true;
    } catch (error) {
      persistError = true;
      persistErrorCode = safeErrorCode(error);
      return false;
    }
  });
  return saveQueue;
}

function contents() { return view?.webContents; }

function publishState() {
  const wc = window?.webContents;
  if (wc && !wc.isDestroyed() && wc.getURL() === SHELL_URL) wc.send("dragoncord:state", state());
  scheduleOrganizerTick();
}

function state() {
  const wc = contents();
  const live = wc && !wc.isDestroyed();
  const history = live ? wc.navigationHistory : null;
  return {
    active: page, hostStatus, hostResponseCode, hostNotice, nativeOrigin: DISCORD_ORIGIN,
    route: lastHostRoute, routeKind: lastHostRoute ? routeLabel(lastHostRoute) : "",
    favorites: prefs.favorites, recents: prefs.recentEnabled ? recents.map(route => ({ route, name: routeLabel(route) })) : [],
    recentEnabled: prefs.recentEnabled, appearance: prefs.appearance, palette: palette(prefs.appearance),
    presets: PRESETS, themeNames: THEME_NAMES, typefaces: TYPEFACES, safeMode: themeDisabled, cssApplied,
    plugins: {
      enabled: prefs.plugins.enabled, active: activePlugins(prefs.plugins, themeDisabled), options: prefs.plugins.options,
      hostCss: pluginsCssApplied, curtain: curtain(),
      currentNote: lastHostRoute && active("channel-notes") ? prefs.plugins.notes[lastHostRoute] ?? "" : "",
      bookmarks: active("bookmarks") ? prefs.plugins.bookmarks : [],
      recentChannels: active("recent-channel-switcher") ? recents.filter(route => !route.startsWith("/channels/@me/")).map(route => ({ route, name: routeLabel(route) })) : [],
      recentDms: active("recent-dm-switcher") ? recents.filter(route => route.startsWith("/channels/@me/")).map(route => ({ route, name: routeLabel(route) })) : [],
      metrics: { startupMs, hostLoadMs },
    },
    organizer: organizerSnapshot(),
    updates: {
      ...(updater?.getState() ?? { supported: false, version: app.getVersion(), kind: updateKind, automatic: prefs.updateAutomatic, status: "unavailable" }),
      handoffBusy: updateHandoffBusy, preferenceBusy: updatePreferenceBusy, feedback: updateFeedback,
    },
    guard: {
      sandbox: SAFE.sandbox, contextIsolation: SAFE.contextIsolation, nodeIntegration: SAFE.nodeIntegration,
      liveHost: live && discordURL(wc.getURL()) ? DISCORD_ORIGIN : null, screenCaptureAllowed: false,
      isolatedSession: !live || wc.session !== window?.webContents.session,
    },
    allowedMedia: { audio: allowedMedia.has("audio"), video: allowedMedia.has("video") },
    history: { back: history?.canGoBack() ?? false, forward: history?.canGoForward() ?? false },
    version: app.getVersion(), persistError, persistErrorCode,
  };
}

function sameLiveSender(event) {
  const win = window;
  if (!win || win.isDestroyed() || event.sender !== win.webContents) return false;
  const frame = event.senderFrame;
  return !!frame && frame === win.webContents.mainFrame && frame.url === SHELL_URL;
}

function fromLocal(action) {
  return async (event, arg) => {
    if (!sameLiveSender(event)) throw new Error("DragonCord: sender not authorized");
    const result = await action(arg);
    publishState();
    return result;
  };
}

function handle(channel, action) {
  ipcMain.handle("dragoncord:" + channel, fromLocal(action));
}

function restrictTopLevel(wc, allow) {
  const inspect = (event, candidate, _inPlace, legacyMain) => {
    const main = typeof event.isMainFrame === "boolean" ? event.isMainFrame : legacyMain;
    if (main === false) return;
    const url = event.url ?? candidate;
    if (!allow(url)) {
      event.preventDefault();
      if (wc === contents()) {
        hostNotice = "La sesión integrada solo abre páginas de discord.com.";
        publishState();
      }
    }
  };
  wc.on("will-frame-navigate", inspect);
  wc.on("will-navigate", inspect);
  wc.on("will-redirect", inspect);
  wc.setWindowOpenHandler(() => {
    if (wc === contents()) {
      hostNotice = "Ventana externa bloqueada. Puedes abrir Discord en tu navegador.";
      publishState();
    }
    return { action: "deny" };
  });
  wc.on("will-attach-webview", event => event.preventDefault());
}

function permissionRequestOrigin(wc, url, main) {
  // A device request must come from the current real top-level workspace, not login, iframes or another renderer.
  return !inTest && wc === contents() && wc && !wc.isDestroyed() && main === true &&
    !!discordURL(url) && hostDocument(wc.getURL()) === "workspace";
}

function permissions(sess) {
  sess.setPermissionCheckHandler((wc, kind, requestingOrigin, details) => {
    if (kind !== "media" || !permissionRequestOrigin(wc, requestingOrigin, details?.isMainFrame)) return false;
    if (details.mediaType === "audio" || details.mediaType === "video") return allowedMedia.has(details.mediaType);
    return false;
  });
  sess.setPermissionRequestHandler((wc, kind, callback, details) => {
    if (kind !== "media" || !permissionRequestOrigin(wc, details?.requestingUrl, details?.isMainFrame)) {
      callback(false);
      return;
    }
    const requested = Array.isArray(details.mediaTypes) ? [...new Set(details.mediaTypes)] : [];
    if (!requested.length || requested.some(type => type !== "audio" && type !== "video")) {
      callback(false);
      return;
    }
    if (requested.every(type => allowedMedia.has(type))) {
      callback(true);
      return;
    }
    if (permissionPromptPending || !window || window.isDestroyed()) {
      callback(false);
      return;
    }
    permissionPromptPending = true;
    const generation = navigationGeneration;
    const devices = requested.map(type => type === "audio" ? "micrófono" : "cámara").join(" y ");
    void dialog.showMessageBox(window, {
      type: "question", buttons: ["No permitir", "Permitir en esta sesión"], defaultId: 0, cancelId: 0,
      noLink: true, title: "Permiso de Discord", message: "¿Permitir el uso de " + devices + "?",
      detail: "Solicitud de https://discord.com. El permiso caduca cuando cierras DragonCord.",
    }).then(({ response }) => {
      const allow = response === 1 && generation === navigationGeneration &&
        permissionRequestOrigin(wc, details.requestingUrl, details.isMainFrame);
      if (allow) for (const type of requested) allowedMedia.add(type);
      callback(allow);
    }, () => callback(false)).finally(() => {
      permissionPromptPending = false;
      publishState();
    });
  });
  // Desktop screen capture has no implicit source selection. A trusted picker is not part of this version.
  sess.setDisplayMediaRequestHandler((_request, callback) => callback({}));
  sess.on("will-download", (event, _item, wc) => {
    // Limit this first version to the application's official web view; Chromium retains its default native save dialog.
    if (inTest || wc !== contents() || hostDocument(wc.getURL()) !== "workspace") event.preventDefault();
  });
}

function reflow() {
  if (!window || window.isDestroyed() || !view || view.webContents.isDestroyed()) return;
  const bounds = window.getContentBounds();
  const rail = bounds.width < 1020 ? 76 : 226;
  view.setBounds({
    x: rail + 15, y: 82, width: Math.max(100, bounds.width - rail - 30),
    height: Math.max(100, bounds.height - 126),
  });
  view.setVisible(HOST_TABS.has(page) && hostStatus !== "error" && !curtain());
}

function updateDocument(url, remember) {
  const document = selfTest && url === TEST_URL ? "workspace" : hostDocument(url);
  hostStatus = document === "blocked" ? "error" : document;
  lastHostRoute = bookmarkRoute(url);
  if (remember && keepRecents() && lastHostRoute) recents = recentVisit(recents, lastHostRoute);
  if (document === "login") {
    // A login/logout or account-switch flow must not carry device grants into the next session.
    allowedMedia.clear();
    recents = [];
  }
  reflow();
  applyTheme();
  publishState();
}

function applyTheme() {
  themeQueue = themeQueue.catch(() => {}).then(async () => {
    const wc = contents();
    if (!wc || wc.isDestroyed()) return;
    const token = navigationGeneration;
    const url = wc.getURL();
    const key = insertedCssKey;
    cssApplied = false;
    pluginsCssApplied = false;
    insertedCssKey = null;
    if (key) await wc.removeInsertedCSS(key).catch(() => {});
    if (wc.isDestroyed() || token !== navigationGeneration || url !== wc.getURL()) return;
    if (!themeDisabled && (hostDocument(url) === "workspace" || (selfTest && url === TEST_URL))) {
      const base = prefs.appearance.hostTheme ? discordCSS(prefs.appearance) : "";
      const plugins = pluginStyles(prefs.plugins, themeDisabled, palette(prefs.appearance));
      if (!base && !plugins) { publishState(); return; }
      try {
        const handle = await wc.insertCSS([base, plugins].filter(Boolean).join("\n"), { cssOrigin: "user" });
        if (wc.isDestroyed()) return;
        if (token !== navigationGeneration || url !== wc.getURL()) await wc.removeInsertedCSS(handle).catch(() => {});
        else {
          cssApplied = Boolean(base);
          pluginsCssApplied = Boolean(plugins);
          insertedCssKey = handle;
        }
      } catch {
        // Keep the original site usable if its document or renderer changes during styling.
        cssApplied = false;
        pluginsCssApplied = false;
      }
    }
    publishState();
  });
  return themeQueue;
}

function loadHost(route = DISCORD_HOME) {
  const wc = contents();
  if (!wc || wc.isDestroyed()) return;
  const href = selfTest ? TEST_URL : DISCORD_ORIGIN + (messageBookmarkRoute(route) ?? bookmarkRoute(route) ?? DISCORD_HOME);
  hostStatus = "loading";
  hostResponseCode = 0;
  hostNotice = "";
  reflow();
  publishState();
  void wc.loadURL(href).catch(error => {
    if (wc !== contents() || wc.isDestroyed() || error?.code === "ERR_ABORTED" || error?.errno === -3) return;
    hostStatus = "error";
    hostNotice = "Discord no pudo cargar. Comprueba tu conexión o abre el sitio en tu navegador.";
    reflow();
    publishState();
  });
}

function ensureView() {
  const current = contents();
  if (current && !current.isDestroyed()) return false;
  view = new WebContentsView({ webPreferences: { ...SAFE, session: hostSession } });
  view.setBackgroundColor("#090f1a");
  window.contentView.addChildView(view);
  const wc = view.webContents;
  restrictTopLevel(wc, url => selfTest ? url === TEST_URL : !!discordURL(url));
  wc.on("did-start-navigation", (event, _url, isSameDocument, isMainFrame) => {
    const main = event.isMainFrame ?? isMainFrame;
    const same = event.isSameDocument ?? isSameDocument;
    if (main === false || same) return;
    navigationGeneration++;
    hostLoadStarted = performance.now();
    insertedCssKey = null;
    cssApplied = false;
    pluginsCssApplied = false;
    hostNotice = "";
    hostStatus = "loading";
    publishState();
  });
  wc.on("did-navigate", (event, url, code) => {
    hostResponseCode = event.httpResponseCode ?? code ?? 0;
    updateDocument(event.url ?? url, true);
  });
  wc.on("did-navigate-in-page", (event, url, isMainFrame) => {
    if ((event.isMainFrame ?? isMainFrame) !== false) updateDocument(event.url ?? url, true);
  });
  wc.on("dom-ready", () => updateDocument(wc.getURL(), false));
  wc.on("did-finish-load", () => {
    if (hostLoadStarted !== null) hostLoadMs = elapsed(hostLoadStarted);
    hostLoadStarted = null;
    updateDocument(wc.getURL(), false);
  });
  wc.on("did-stop-loading", publishState);
  wc.on("did-fail-load", (_event, code, _description, _url, isMainFrame) => {
    if (!isMainFrame || code === -3) return;
    hostLoadStarted = null;
    hostStatus = "error";
    hostNotice = "Discord no pudo cargar. Comprueba tu conexión o abre el sitio en tu navegador.";
    reflow();
    publishState();
  });
  wc.on("render-process-gone", () => {
    hostStatus = "error";
    hostNotice = "La página se cerró inesperadamente. Puedes volver a cargarla sin perder los ajustes.";
    hostLoadStarted = null;
    cssApplied = false;
    pluginsCssApplied = false;
    reflow();
    publishState();
  });
  wc.on("before-input-event", (event, input) => {
    if (hostStatus !== "workspace" || input.type !== "keyDown" || !input.alt || input.control || input.shift || input.meta) return;
    const target = input.key === "6" ? "plugins" : input.key === "7" ? "system" : input.key === "8" ? "organizer" : null;
    if (!target) return;
    event.preventDefault();
    openSection(target);
    window?.webContents.focus();
    publishState();
  });
  reflow();
  return true;
}

function openSection(key, route) {
  const target = navigateSection(key);
  if (!target) return state();
  page = target;
  if (HOST_TABS.has(page)) {
    const created = ensureView();
    if (created || route) loadHost(route);
  }
  reflow();
  return state();
}

function installActions() {
  installNativePatchActions({ handle, dialog, ownerWindow: () => window, enabled: !inTest && app.isPackaged });
  handle("state", () => state());
  handle("plugin-catalog", catalog);
  handle("navigate", key => openSection(key));
  handle("organizer-action", async action => {
    await mutateOrganizer(action);
    return state();
  });
  handle("organizer-text", request => {
    try {
      return { ok: true, text: organizerText(organizer, request, organizerContext()) };
    } catch (error) {
      return { ok: false, text: cleanText(error instanceof Error ? error.message : "Acción no válida.", 150) };
    }
  });
  handle("organizer-open", request => {
    const view = organizerSnapshot();
    let route;
    if (request?.type === "draft") route = view.drafts.find(row => row.route === request.route)?.route;
    if (request?.type === "tag") route = view.tags.find(row => row.route === request.route)?.route;
    if (request?.type === "reminder") route = view.reminders.find(row => row.id === request.id)?.route;
    return route ? openSection("chat", route) : state();
  });
  handle("plugin-toggle", async value => {
    if (!isSupported(value?.id) || typeof value.enabled !== "boolean" || (value.enabled && themeDisabled)) return state();
    const enabled = prefs.plugins.enabled.filter(id => id !== value.id);
    if (value.enabled) enabled.push(value.id);
    prefs.plugins = normalizedPlugins({ ...prefs.plugins, enabled });
    if (!keepRecents()) recents = [];
    reflow();
    await saveSettings();
    await applyTheme();
    return state();
  });
  handle("plugin-option", async value => {
    const selection = pluginOption(value?.id, value?.value);
    if (!selection || themeDisabled || !isEnabled(prefs.plugins, value.id)) return state();
    prefs.plugins = normalizedPlugins({ ...prefs.plugins, options: { ...prefs.plugins.options, [value.id]: selection } });
    await saveSettings();
    await applyTheme();
    return state();
  });
  handle("settings-export", () => desktopSettingsBackup(prefs));
  handle("settings-restore", async raw => {
    const restored = restoreDesktopSettings(raw, prefs);
    if (!restored) return { ok: false };
    prefs = restored;
    if (!keepRecents()) recents = [];
    reflow();
    await saveSettings();
    await applyTheme();
    return { ok: true, persisted: !persistError };
  });
  handle("plugin-reset", async () => {
    prefs.plugins = normalizedPlugins({ ...prefs.plugins, enabled: [], options: {} });
    if (!keepRecents()) recents = [];
    reflow();
    await saveSettings();
    await applyTheme();
    return state();
  });
  handle("plugin-note", async input => {
    const route = bookmarkRoute(input?.route);
    if (!route || route !== lastHostRoute || !active("channel-notes") || typeof input.text !== "string") return state();
    const notes = { ...prefs.plugins.notes };
    delete notes[route];
    const text = cleanText(input.text, 700);
    prefs.plugins = normalizedPlugins({ ...prefs.plugins, notes: text ? { [route]: text, ...notes } : notes });
    await saveSettings();
    return state();
  });
  handle("plugin-bookmark", async input => {
    const route = messageBookmarkRoute(input?.route);
    if (!route || !active("bookmarks")) return state();
    const found = prefs.plugins.bookmarks.some(item => item.route === route);
    if (input.action === "open" && found) return openSection("chat", route);
    if (input.action !== "remove" && input.action !== "add") return state();
    if (input.action === "remove" && !found) return state();
    const entries = prefs.plugins.bookmarks.filter(item => item.route !== route);
    const name = label(input.name);
    if (input.action === "add" && !name) return state();
    prefs.plugins = normalizedPlugins({ ...prefs.plugins, bookmarks: input.action === "add" ? [{ route, name }, ...entries] : entries });
    await saveSettings();
    return state();
  });
  handle("plugin-tool", value => {
    try {
      return { ok: true, text: invokeTool(value?.id, value?.input, value?.aux, prefs.plugins, themeDisabled) };
    } catch (error) {
      return { ok: false, text: error instanceof Error ? cleanText(error.message, 180) : "No se pudo completar." };
    }
  });
  handle("select-theme", async key => {
    if (typeof key !== "string" || !Object.hasOwn(PRESETS, key)) return state();
    if (!["genesis","glacier","eclipse","ember"].includes(key) && !active("theme-library")) return state();
    const { density, typeface, motion, hostTheme } = prefs.appearance;
    prefs.appearance = appearance({ ...PRESETS[key], density, typeface, motion, hostTheme });
    await saveSettings();
    await applyTheme();
    return state();
  });
  handle("select-font", async typeface => {
    if (!TYPEFACES.some(([key]) => key === typeface)) return state();
    prefs.appearance = appearance({ ...prefs.appearance, typeface });
    await saveSettings();
    await applyTheme();
    return state();
  });
  handle("open-route", route => {
    const value = bookmarkRoute(route);
    return value ? openSection("chat", value) : state();
  });
  handle("host", action => {
    const wc = contents();
    if (action === "browser" && !inTest) {
      // Only a fixed official destination; never forward raw remote href, opaque credential URLs, or external schemes.
      void shell.openExternal(lastHostRoute ? DISCORD_ORIGIN + lastHostRoute : ACCOUNT_HREF).catch(() => {});
      return state();
    }
    if (action === "clear-grants") {
      allowedMedia.clear();
      return state();
    }
    if (!HOST_TABS.has(page) || !wc || wc.isDestroyed()) return state();
    if (action === "back" && wc.navigationHistory.canGoBack()) wc.navigationHistory.goBack();
    if (action === "forward" && wc.navigationHistory.canGoForward()) wc.navigationHistory.goForward();
    if (action === "reload") loadHost(lastHostRoute ?? DISCORD_HOME);
    if (action === "friends") loadHost(DISCORD_HOME);
    return state();
  });
  handle("save-appearance", async input => {
    prefs.appearance = appearance(input);
    await saveSettings();
    await applyTheme();
    return state();
  });
  handle("preview-appearance", input => palette(input));
  handle("reset-appearance", async () => {
    prefs.appearance = appearance(DEFAULT_APPEARANCE);
    await saveSettings();
    await applyTheme();
    return state();
  });
  handle("safe-mode", async value => {
    if (typeof value !== "boolean") return state();
    themeDisabled = value;
    if (value) updater?.cancel();
    if (!keepRecents()) recents = [];
    reflow();
    await applyTheme();
    return state();
  });
  handle("setting-recent", async value => {
    if (typeof value !== "boolean") return state();
    prefs.recentEnabled = value;
    if (!keepRecents()) recents = [];
    await saveSettings();
    return state();
  });
  handle("favorite-add", async text => {
    const route = lastHostRoute;
    const name = label(text);
    if (!route || !name) return state();
    prefs.favorites = [{ route, name }, ...prefs.favorites.filter(item => item.route !== route)].slice(0, 24);
    await saveSettings();
    return state();
  });
  handle("favorite-remove", async raw => {
    const route = bookmarkRoute(raw);
    if (!route) return state();
    prefs.favorites = prefs.favorites.filter(item => item.route !== route);
    await saveSettings();
    return state();
  });
}

function securityHeaders(mime, csp) {
  return { "Content-Type": mime, "Content-Security-Policy": csp, "X-Content-Type-Options": "nosniff", "Cache-Control": "no-store" };
}

function installProtocols() {
  shellSession.protocol.handle("dragoncord", async request => {
    const url = new URL(request.url);
    const mime = MIME.get(url.pathname);
    if (url.hostname !== "app" || url.port || url.search || url.hash || request.method !== "GET" || !mime) return new Response(null, { status: 404 });
    const data = await fsp.readFile(path.join(__dirname, "shell", path.basename(url.pathname)));
    return new Response(data, { headers: securityHeaders(mime, SHELL_CSP) });
  });
  shellSession.setPermissionCheckHandler(() => false);
  shellSession.setPermissionRequestHandler((_wc, _permission, callback) => callback(false));
  if (selfTest) {
    hostSession.protocol.handle("dragoncord-test", request => {
      if (request.url !== TEST_URL || request.method !== "GET") return new Response(null, { status: 404 });
      return new Response("<!doctype html><meta charset=utf-8><title>Offline self-test</title><main id=fixture>DragonCord isolated host test<div id=fixture-caret role=textbox contenteditable=true>Fixture only</div><img id=fixture-avatar-decoration class=avatarDecoration_fixture alt='Decorative fixture'><div id=fixture-profile-effect class=profileEffects_fixture>Profile effect fixture</div><div id=fixture-profile-theme class=userProfileOuterThemed_fixture>Profile theme fixture</div><div id=message-accessories-fixture><div id=fixture-attachment class=imageContainer_fixture>Attachment fixture</div></div><div id=fixture-nitro class=nitroUpsellBanner_fixture>Promotion fixture</div><div id=fixture-quest class=questPromoBanner_fixture>Quest fixture</div></main>",
        { headers: securityHeaders("text/html; charset=utf-8", "default-src 'none'") });
    });
  }
}

async function start() {
  prefs = await readSettings();
  await readOrganizer();
  shellSession = session.fromPartition(SHELL_PARTITION);
  hostSession = session.fromPartition(inTest ? "dragoncord-test-host" : HOST_PARTITION);
  installProtocols();
  permissions(hostSession);
  installActions();
  installUpdaterActions();
  initializeUpdater();
  window = new BrowserWindow({
    title: "DragonCord Genesis", width: 1380, height: 900, minWidth: 850, minHeight: 625,
    backgroundColor: "#080f1b", icon: path.join(__dirname, "shell", "dragoncord.png"), show: false,
    autoHideMenuBar: true,
    webPreferences: { ...SAFE, session: shellSession, preload: path.join(__dirname, "preload.cjs") },
  });
  window.setMenu(null);
  restrictTopLevel(window.webContents, url => url === SHELL_URL);
  window.on("resize", reflow);
  for (const event of ["focus", "blur"]) window.on(event, () => { reflow(); publishState(); });
  window.webContents.once("did-finish-load", () => { startupMs = elapsed(startedAt); publishState(); });
  window.on("closed", () => {
    stopUpdater();
    clearTimeout(organizerTimer);
    organizerTimer = undefined;
    const wc = contents();
    if (wc && !wc.isDestroyed()) wc.close();
    window = undefined;
    view = undefined;
  });
  window.once("ready-to-show", () => window?.show());
  await window.loadURL(SHELL_URL);
  if (inTest) {
    selfTestDeadline = setTimeout(() => finishSelfTest(new Error("self-test timed out")), verifyHost ? 50000 : 60000);
    try {
      const test = require("./self-test.cjs");
      const checks = await test({ window, contents, state, settingsPath, organizerPath }, verifyHost);
      await finishSelfTest(null, checks);
    } catch (error) {
      await finishSelfTest(error);
    }
  }
}

async function finishSelfTest(error, checks = []) {
  if (smokeFinished) return;
  smokeFinished = true;
  clearTimeout(selfTestDeadline);
  const report = {
    ok: !error, checks, version: app.getVersion(),
    runtime: { platform: process.platform, arch: process.arch, electron: process.versions.electron, packaged: app.isPackaged },
  };
  if (error) report.error = error instanceof Error ? error.message : String(error);
  try {
    const address = process.env.DRAGONCORD_SELF_TEST_RESULT;
    if (address) {
      const destination = resolveSelfTestReport(address, os.tmpdir());
      await fsp.writeFile(destination, JSON.stringify(report, null, 2) + "\n", { encoding: "utf8", flag: "wx" });
    }
  } catch (writeError) {
    report.ok = false;
    report.error = writeError.message;
  }
  console[report.ok ? "log" : "error"](JSON.stringify(report));
  app.exit(report.ok ? 0 : 1);
}

if (singleInstance) {
  app.on("second-instance", () => {
    if (window?.isMinimized()) window.restore();
    window?.focus();
  });
  app.on("before-quit", stopUpdater);
  app.on("window-all-closed", () => app.quit());
  void app.whenReady().then(start).catch(error => {
    if (inTest) void finishSelfTest(error);
    else {
      console.error("DragonCord startup failure:", error instanceof Error ? error.message : String(error));
      dialog.showErrorBox("DragonCord Genesis", "No se pudo iniciar DragonCord. La sesión de Discord no se ha modificado.");
      app.exit(1);
    }
  });
}
