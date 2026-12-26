"use strict";

// Builds factual compatibility metadata, not executable plugin code. Source labels
// and descriptions are attributed to DragonCord for Android (rootpoi and contributors;
// see bundle/src/plugins and UPSTREAM.md). The runtime must only enable reviewed
// desktop registry entries. This file does not create switches or activate anything.
const fs = require("node:fs");
const path = require("node:path");
const root = path.resolve(__dirname, "../..");
const android = path.join(root, "bundle/src/plugins");
const manifest = fs.readFileSync(path.join(android, "manifest.ts"), "utf8");
const descriptions = JSON.parse(fs.readFileSync(path.join(android, "descriptions.json"), "utf8"));
const banRisk = fs.readFileSync(path.join(android, "banRisk.ts"), "utf8");
const risky = new Set(Array.from(banRisk.matchAll(/^    (\w+): tx\(/gm), match => match[1]));
const folders = Object.fromEntries(Array.from(manifest.matchAll(/^    "([\w.-]+)": \(\) => require\("\.\/([^"\n]+)"\),$/gm),
  match => [match[1], match[2]]));
const { TOOL_DEFINITIONS } = require("../src/plugin-tools.cjs");
const tools = new Set(TOOL_DEFINITIONS.map(tool => tool.id));

const groups = {
  "account-or-privacy-risk": [
    "always-trust", "custom-profile", "disable-call-idle", "fake-connections", "fake-dm", "fake-friends", "fake-message",
    "fake-mute", "fake-nitro", "fake-nitro-age", "fake-profile-themes", "fake-request-count", "fake-server", "fake-tag",
    "follow-user", "hop-on", "i-love-spam", "message-logger", "message-logger-enhanced", "message-vault", "event-logs",
    "last-online", "no-push-to-talk", "no-unblock-to-jump", "permission-free-will", "reveal-all-spoilers", "show-hidden-channels",
    "silent-typing", "userpfp", "voice-fake-detector", "voice-rejoin", "voice-stats", "voice-channel-log",
    "voice-join-messages", "auto-dnd-while-playing", "status-while-active", "experiments", "discord-dev-banner",
    "more-jumbo-emoji", "encrypted-message", "invisible-chat", "i-remember-you",
  ],
  "platform-bound": [
    "vibrate-on-ping", "stream-proof", "no-dm-while-streaming", "open-in-app",
  ],
  "local-ui-adapter": [
    "bookmarks", "channel-notes", "click-sparkles", "custom-commands", "custom-user-colors", "custom-sounds",
    "dragoncord-toolbox", "draft-list", "favorite-anything", "fix-file-extensions", "focus-mode", "friend-nicknames", "friend-tags",
    "gif-collections", "hide-dragoncord", "icon-viewer", "idle-auto-restart", "irc-colors", "jumpscare", "markdown-tables",
    "message-reminders", "message-tags", "more-commands", "oneko", "pdf-viewer", "preview-message", "privacy-curtain",
    "profile-sets", "quick-theme-switcher", "recent-channel-switcher", "recent-dm-switcher", "remind-me", "save-favorite-gifs",
    "server-pinner", "pin-dms", "rock-paper-scissors", "snowfall", "startup-timings", "status-presets", "theme-library",
    "timezones", "tone-indicators", "trivia", "wellbeing", "zip-preview",
  ],
  "visible-ui-adapter": [
    "always-animate", "better-gif-load", "block-keywords", "blur-nsfw", "client-side-block", "content-warning",
    "copy-emoji-markdown", "copy-file-contents", "copy-media-link", "copy-profile-colors", "copy-status-urls",
    "copy-sticker-links", "copy-user-mention", "copy-user-urls", "custom-timestamps", "declutter", "disable-cameras",
    "download-all-attachments", "export-messages", "file-viewer", "fix-images-quality", "hide-chat-buttons", "hide-media",
    "hide-messages", "hide-servers", "image-link", "jump-to", "local-times", "mention-colors", "message-colors",
    "no-blocked-messages", "no-nitro-upsell", "no-pending-count", "no-profile-themes", "no-reply-mention", "pin-icon",
    "profile-media", "questify", "quick-mention", "quoter", "realtime-timestamps", "reply-timestamp", "server-search",
    "show-me-your-name", "show-song-name", "smooth-type", "sort-reactions", "sticker-blocker", "tenor-gif-fix", "view-icons",
  ],
  "external-service": [
    "advice", "anime-lookup", "bored-activity", "cat-facts", "chatgpt", "chatgpt-writing", "country-info", "crypto-prices",
    "currency-converter", "dearrow", "decor", "dictionary", "discord-status", "earthquakes", "embedded-urls", "file-upload",
    "gif-provider-switcher", "github-lookup", "github-repos", "global-badges", "holidays", "jokes", "lastfm-rich-presence",
    "message-translate", "minecraft-skin", "minecraft-status", "more-stickers", "music-rich-presence", "npm-lookup",
    "pokedex", "pronoundb", "qr-code", "quotes", "random-facts", "recipe-finder", "reverse-image-search", "review-db",
    "rich-presence", "shorten-url", "song-link", "space-launches", "steam-lookup", "surface-translate", "translate", "trivia-ai",
    "urban-dictionary", "usrbg", "weather", "wiki-lookup", "xkcd",
  ],
};

const states = {
  "manual-tool": ["pending", "La versión de Android usa comandos o menús nativos; cualquier adaptación local se identifica como herramienta manual, sin enviar mensajes."],
  "local-ui-adapter": ["pending", "Se puede adaptar al espacio local de PC con sus propios controles; no usa el código de Android."],
  "visible-ui-adapter": ["pending", "Requiere adaptar y probar la interfaz web visible de Discord; no puede usar los componentes de Android."],
  "external-service": ["pending", "Requiere una alternativa local o una integración revisada con un servicio o permiso externo; no se activa automáticamente."],
  "platform-bound": ["unsupported", "Depende de hardware, permisos o integración de plataforma no disponibles en esta versión de Windows."],
  "account-or-privacy-risk": ["unsupported", "El comportamiento original no está disponible en este cliente: afectaría permisos, seguridad, privacidad o acciones de cuenta."],
  "discord-runtime": ["unsupported", "Usa eventos, datos o acciones internas de Discord que no expone este cliente de escritorio aislado."],
};
const groupsById = new Map();
for (const [reason, ids] of Object.entries(groups)) for (const id of ids) {
  const full = "dragoncord." + id;
  if (groupsById.has(full)) throw new Error("Clasificación duplicada: " + full);
  groupsById.set(full, reason);
}
const rows = Array.from(manifest.matchAll(/^    \{ id: "([\w.-]+)", name: ("(?:[^"\\]|\\.)*")(.*?) \},$/gm), match => {
  const [, id, rawName, rest] = match;
  const name = JSON.parse(rawName);
  const tags = JSON.parse(rest.match(/tags: (\[[^\]]+\])/)?.[1] ?? "[]");
  const popular = rest.match(/popular: (\d+)/)?.[1];
  const folder = folders[id];
  const description = descriptions[id];
  if (!folder || !description || !["index.ts", "index.tsx"].some(file => fs.existsSync(path.join(android, folder, file)))) {
    throw new Error("Definición Android incompleta: " + id);
  }
  const androidBanRisk = risky.has(name);
  const reasonCode = tools.has(id) ? "manual-tool" : androidBanRisk ? "account-or-privacy-risk" : groupsById.get(id) ?? "discord-runtime";
  const [availability, reason] = states[reasonCode];
  return { id, name, tags, description, availability, reasonCode, reason, androidFolder: folder,
    ...(popular ? { popular: Number(popular) } : {}),
    ...(rest.includes("enabledByDefault: true") ? { androidEnabledByDefault: true } : {}),
    ...(rest.includes("sensitive:") ? { androidSensitive: true } : {}),
    ...(androidBanRisk ? { androidBanRisk: true } : {}) };
});

const ids = new Set(rows.map(r => r.id));
const directories = fs.readdirSync(android, { withFileTypes: true })
  .filter(entry => entry.isDirectory() && !["ui", "shared"].includes(entry.name)).map(entry => entry.name);
if (!rows.length || rows.length !== ids.size || rows.length !== Object.keys(folders).length ||
    rows.length !== Object.keys(descriptions).length || rows.length !== directories.length ||
    new Set(rows.map(r => r.androidFolder)).size !== directories.length) {
  throw new Error("Manifest, descripciones, carpetas y loaders de Android no coinciden.");
}
for (const id of [...groupsById.keys(), ...tools]) if (!ids.has(id)) throw new Error("ID Android desconocido: " + id);
for (const name of risky) if (!rows.some(row => row.name === name)) throw new Error("Advertencia sin plugin: " + name);

const output = "[\n" + rows.map(row => "  " + JSON.stringify(row)).join(",\n") + "\n]\n";
const destination = path.join(root, "desktop/src/mobile-catalog.json");
if (process.argv.includes("--check")) {
  if (fs.readFileSync(destination, "utf8").replace(/\r\n/g, "\n") !== output) throw new Error("Regenera el catálogo de Android.");
} else {
  fs.writeFileSync(destination, output);
}
console.log(rows.length + " plugins Android únicos; " + tools.size + " herramientas locales definidas.");
