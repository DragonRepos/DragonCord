"use strict";

const path = require("node:path");
const fs = require("node:fs");
const { pluginPrefs } = require("./plugins.cjs");

const DISCORD_ORIGIN = "https://discord.com";
const DISCORD_HOME = "/channels/@me";
const SHELL_URL = "dragoncord://app/index.html";
const ACCOUNT_HREF = DISCORD_ORIGIN + DISCORD_HOME;
const SNOWFLAKE = "[1-9][0-9]{14,21}";
const directPattern = new RegExp("^/channels/@me/" + SNOWFLAKE + "(?:/" + SNOWFLAKE + ")?/?$");
const channelPattern = new RegExp("^/channels/" + SNOWFLAKE + "(?:/" + SNOWFLAKE + "){0,2}/?$");
const NAV_ENTRIES = new Set(["home", "chat", "voice", "profiles", "studio", "plugins", "system", "organizer"]);
const FONTS = Object.freeze({
  system: "system-ui, 'Segoe UI', sans-serif",
  compact: "'Bahnschrift', 'Segoe UI Semibold', system-ui, sans-serif",
  mono: "'Cascadia Mono', Consolas, monospace",
  readable: "Verdana, 'Segoe UI', sans-serif",
  editorial: "Georgia, 'Cambria', serif",
  humanist: "'Trebuchet MS', 'Segoe UI', sans-serif",
});
const TYPEFACES = Object.freeze([
  ["system", "Sistema"], ["compact", "Condensada"], ["mono", "Monoespaciada"],
  ["readable", "Lectura amplia"], ["editorial", "Editorial"], ["humanist", "Humanista"],
]);

const DEFAULT_APPEARANCE = Object.freeze({
  accent: "#6da5ff", background: "#080f1b", surface: "#101e33", border: "#315581",
  radius: 16, density: "airy", typeface: "system", motion: true, wallpaper: true, hostTheme: true,
});
const PRESETS = Object.freeze({
  genesis: DEFAULT_APPEARANCE,
  glacier: Object.freeze({ ...DEFAULT_APPEARANCE, accent: "#7ee6ff", background: "#071522", surface: "#102a3b", border: "#3a788c" }),
  eclipse: Object.freeze({ ...DEFAULT_APPEARANCE, accent: "#b69cff", background: "#120e23", surface: "#211b38", border: "#614b8e" }),
  ember: Object.freeze({ ...DEFAULT_APPEARANCE, accent: "#ffb17a", background: "#190d0c", surface: "#2b1919", border: "#885247" }),
  "neon-evolution": preset("#397bff", "#080d18", "#121c30", "#365786"),
  obsidian: preset("#619bff", "#090a0d", "#191d29", "#394a68"),
  dragoncord: preset("#4b8dff", "#0a1020", "#101e33", "#406aa1"),
  midnight: preset("#7aa2ff", "#0d1424", "#1a2540", "#425a87"),
  ocean: preset("#4fc3f7", "#0b1a24", "#102938", "#2f6077"),
  forest: preset("#74d49a", "#102018", "#182d21", "#3a644d"),
  soft: preset("#c4a7e7", "#232136", "#30283f", "#69567b"),
  rose: preset("#f38ba8", "#1e1e2e", "#322633", "#7d4a64"),
  sunset: preset("#ff8a5c", "#1f1418", "#342025", "#844f43"),
  neon: preset("#ff3d9a", "#140b1f", "#291333", "#714173"),
  mono: preset("#d8d8d8", "#121212", "#242424", "#555555"),
});
function preset(accent, background, surface, border) {
  return Object.freeze({ ...DEFAULT_APPEARANCE, accent, background, surface, border });
}
const THEME_NAMES = Object.freeze({
  genesis: "Genesis", glacier: "Glacier", eclipse: "Eclipse", ember: "Ember",
  "neon-evolution": "Neon Evolution", obsidian: "Obsidian", dragoncord: "DragonCord",
  midnight: "Midnight", ocean: "Ocean", forest: "Forest", soft: "Soft", rose: "Rose", sunset: "Sunset", neon: "Neon", mono: "Mono",
});

function discordURL(raw) {
  if (typeof raw !== "string" || raw.length > 4096) return null;
  try {
    const url = new URL(raw);
    return url.origin === DISCORD_ORIGIN && url.protocol === "https:" &&
      !url.username && !url.password ? url : null;
  } catch { return null; }
}

function bookmarkRoute(raw) {
  if (typeof raw !== "string") return null;
  const url = discordURL(raw.startsWith("/") && !raw.startsWith("//") ? DISCORD_ORIGIN + raw : raw);
  if (!url) return null;
  const pathname = url.pathname.endsWith("/") ? url.pathname.slice(0, -1) : url.pathname;
  if (directPattern.test(pathname) || channelPattern.test(pathname)) {
    return pathname.split("/").slice(0, 4).join("/");
  }
  return null;
}

function messageBookmarkRoute(raw) {
  if (typeof raw !== "string") return null;
  const url = discordURL(raw.startsWith("/") && !raw.startsWith("//") ? DISCORD_ORIGIN + raw : raw);
  if (!url) return null;
  const pathname = url.pathname.endsWith("/") ? url.pathname.slice(0, -1) : url.pathname;
  return pathname.split("/").length === 5 && (directPattern.test(pathname) || channelPattern.test(pathname)) ? pathname : null;
}

function hostDocument(raw) {
  const url = discordURL(raw);
  if (!url) return "blocked";
  if (/^\/(?:login|register|verify|forgot|reset|mfa|activate-device)(?:\/|$)/.test(url.pathname)) return "login";
  if (url.pathname === DISCORD_HOME || url.pathname === DISCORD_HOME + "/" || bookmarkRoute(url.href)) return "workspace";
  return "loading";
}

function routeLabel(pathname) {
  return pathname?.startsWith("/channels/@me/") ? "Mensaje directo" : "Canal de servidor";
}

function safeExternalURL(raw) {
  if (typeof raw !== "string" || raw.length > 4096) return null;
  try {
    const url = new URL(raw);
    if (url.protocol !== "https:" || url.port || url.username || url.password || !url.hostname.includes(".")) return null;
    // Do not hand loopback, IP literals or internal hostnames to an OS protocol or the default browser.
    if (/^\d+(?:\.\d+){3}$|^\[|(?:^|\.)(?:localhost|local|internal|test|invalid)$/.test(url.hostname)) return null;
    return url.href;
  } catch { return null; }
}

function appearance(input) {
  const source = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  const out = {};
  for (const key of ["accent", "background", "surface", "border"]) {
    out[key] = typeof source[key] === "string" && /^#[\da-f]{6}$/i.test(source[key]) ? source[key].toLowerCase() : DEFAULT_APPEARANCE[key];
  }
  out.radius = typeof source.radius === "number" && Number.isFinite(source.radius) ? Math.min(28, Math.max(6, Math.round(source.radius))) : DEFAULT_APPEARANCE.radius;
  out.density = source.density === "compact" ? "compact" : "airy";
  out.typeface = typeof source.typeface === "string" && Object.hasOwn(FONTS, source.typeface) ? source.typeface : "system";
  for (const key of ["motion", "wallpaper", "hostTheme"]) out[key] = typeof source[key] === "boolean" ? source[key] : DEFAULT_APPEARANCE[key];
  return out;
}

function label(value) {
  if (typeof value !== "string") return "";
  return value.normalize("NFC").replace(/[\p{Cc}\p{Cf}]/gu, "").trim().slice(0, 56);
}

function preferences(input) {
  const source = input && typeof input === "object" ? input : {};
  const favorites = [];
  if (Array.isArray(source.favorites)) {
    for (const item of source.favorites.slice(0, 128)) {
      const route = bookmarkRoute(item?.route);
      const name = label(item?.name);
      if (route && name && !favorites.some(x => x.route === route)) favorites.push({ route, name });
      if (favorites.length === 24) break;
    }
  }
  return { appearance: appearance(source.appearance), favorites, recentEnabled: source.recentEnabled === true, updateAutomatic: source.updateAutomatic !== false, plugins: pluginPrefs(source.plugins, bookmarkRoute, messageBookmarkRoute) };
}
function desktopSettingsBackup(prefs) {
  const validated = preferences(prefs);
  return JSON.stringify({
    format: "dragoncord-desktop", version: 1, appearance: validated.appearance,
    plugins: { enabled: validated.plugins.enabled, options: validated.plugins.options },
  }, null, 2);
}
function restoreDesktopSettings(raw, current) {
  if (typeof raw !== "string" || raw.length > 24000) return null;
  let backup;
  try { backup = JSON.parse(raw); } catch { return null; }
  const record = value => Boolean(value && typeof value === "object" && !Array.isArray(value));
  if (!record(backup) || backup.format !== "dragoncord-desktop" || backup.version !== 1 ||
      !record(backup.appearance) || !record(backup.plugins) || !Array.isArray(backup.plugins.enabled) || !record(backup.plugins.options)) return null;
  if (Object.keys(backup).some(key => !["format","version","appearance","plugins"].includes(key)) ||
      Object.keys(backup.plugins).some(key => !["enabled","options"].includes(key)) ||
      Object.keys(backup.appearance).some(key => !Object.hasOwn(DEFAULT_APPEARANCE, key))) return null;
  const previous = preferences(current);
  return preferences({
    ...previous, appearance: backup.appearance,
    plugins: { ...previous.plugins, enabled: backup.plugins.enabled, options: backup.plugins.options },
  });
}
function recentVisit(recent, path) {
  const route = bookmarkRoute(path);
  return route ? [route, ...recent.filter(x => x !== route)].slice(0, 12) : recent;
}
function navigateSection(value) { return typeof value === "string" && NAV_ENTRIES.has(value) ? value : null; }

function rgb(hex) { return hex.slice(1).match(/.{2}/g).map(x => parseInt(x, 16)); }
function mix(a, b, t) {
  const rhs = rgb(b);
  return "#" + rgb(a).map((x, i) => Math.round(x + (rhs[i] - x) * t).toString(16).padStart(2, "0")).join("");
}
function luminance(hex) {
  const [r, g, b] = rgb(hex).map(x => x / 255).map(x => x <= 0.04045 ? x / 12.92 : ((x + 0.055) / 1.055) ** 2.4);
  return r * 0.2126 + g * 0.7152 + b * 0.0722;
}
function contrast(a, b) { const lum = [luminance(a), luminance(b)].sort((x, y) => y - x); return (lum[0] + .05) / (lum[1] + .05); }
function darken(hex, max = 0.13) {
  for (let i = 0; i < 10 && luminance(hex) > max; i++) hex = mix(hex, "#080d19", .25);
  return hex;
}
function clarify(hex, against, limit) {
  if (contrast(hex, against) >= limit) return hex;
  for (let i = 0; i < 12 && contrast(hex, against) < limit; i++) hex = mix(hex, "#ffffff", .22);
  return hex;
}
function palette(input) {
  const a = appearance(input);
  const background = darken(a.background, .075);
  const surface = darken(a.surface, .098);
  const surfaceHigh = darken(mix(surface, a.accent, .10), .12);
  const contrastBase = [background, surface, surfaceHigh].sort((x, y) => luminance(y) - luminance(x))[0];
  return {
    ...a, background, surface, surfaceHigh,
    accent: clarify(a.accent, contrastBase, 4.5),
    border: clarify(a.border, contrastBase, 1.9),
    text: "#f0f5ff", muted: clarify("#a4b9d1", contrastBase, 4.5),
    onAccent: contrast("#080d19", clarify(a.accent, contrastBase, 4.5)) >= 4.5 ? "#080d19" : "#ffffff",
    font: FONTS[a.typeface],
  };
}

/** Bundled CSS for official channel documents only; settings are reduced to bounded hex, number and enum tokens. */
function discordCSS(input) {
  const p = palette(input);
  const canvas = mix(p.background, "#000000", .20);
  const pane = mix(p.background, p.surface, .52);
  const glass = mix(p.surface, p.background, .42);
  const tokens = {
    "--background-primary": p.background, "--background-secondary": p.surface, "--background-secondary-alt": pane, "--background-tertiary": canvas,
    "--background-base-lowest": canvas, "--background-base-lower": pane, "--background-base-low": p.background,
    "--background-surface-high": p.surface, "--background-surface-higher": p.surfaceHigh, "--background-surface-highest": p.surfaceHigh,
    "--background-floating": p.surface, "--background-modifier-hover": mix(p.surface, p.accent, .13),
    "--background-modifier-selected": mix(p.surface, p.accent, .20),
    "--bg-base-primary": p.background, "--bg-base-secondary": pane, "--bg-base-tertiary": canvas,
    "--bg-surface-raised": p.surface, "--bg-surface-overlay": p.surfaceHigh,
    "--border-subtle": p.border, "--border-normal": p.border, "--interactive-active": p.text,
    "--text-normal": p.text, "--text-default": p.text, "--text-muted": p.muted, "--text-subtle": p.muted, "--text-link": p.accent,
    "--channeltextarea-background": glass, "--brand-500": p.accent, "--brand-560": mix(p.accent, p.background, .24),
    "--focus-primary": p.accent, "--font-primary": p.font, "--dc-radius": p.radius + "px",
  };
  const rows = Object.entries(tokens).map(([k, v]) => k + ":" + v + " !important").join(";");
  const inset = p.density === "compact" ? "8px" : "12px";
  return [
    ":root, body, .theme-dark, .theme-darker, .theme-midnight, .theme-light {color-scheme:dark;" + rows + "}",
    "[class^=channelTextArea]>[class^=scrollableContainer],[class*=' channelTextArea']>[class^=scrollableContainer]{border-radius:var(--dc-radius);box-shadow:inset 0 0 0 1px " + p.border + ";background-color:" + glass + "}",
    "main [class^=messageListItem] [class^=messageContent]{overflow-wrap:anywhere}",
    "main [class^=messageListItem]:is(:focus-within,:hover) [class^=messageContent]{border-radius:calc(var(--dc-radius)*.55)}",
    "[class^=layerContainer] [class^=userPopoutOuter],[class^=layerContainer] [class^=userProfileOuter]{border-radius:var(--dc-radius);outline:1px solid " + p.border + "}",
    "[class^=chatContent] [class^=channelTextArea]{scroll-margin-bottom:" + inset + "}",
  ].join("\n");
}

/** Test-only report destination, canonicalizing the existing parent and OS temp directory.
 * Windows can expose the same location via a DOS 8.3 alias or a long path.
 * Never grant permission to write outside that temp directory or overwrite an existing report.
 */
function resolveSelfTestReport(address, temporaryRoot, canonicalize = fs.realpathSync.native) {
  const fail = () => { throw new Error("Expected a new .json self-test result under the temporary directory"); };
  if (typeof address !== "string" || !path.isAbsolute(address) || path.extname(address) !== ".json") return fail();
  let temporary, parent;
  try {
    temporary = canonicalize(temporaryRoot);
    parent = canonicalize(path.dirname(address));
  } catch { return fail(); }
  const destination = path.join(parent, path.basename(address));
  const relative = path.relative(temporary, destination);
  if (!relative || relative === ".." || relative.startsWith(".." + path.sep) || path.isAbsolute(relative)) return fail();
  return destination;
}

module.exports = {
  DISCORD_ORIGIN, DISCORD_HOME, SHELL_URL, ACCOUNT_HREF, DEFAULT_APPEARANCE, PRESETS, THEME_NAMES, TYPEFACES,
  discordURL, bookmarkRoute, messageBookmarkRoute, hostDocument, routeLabel, safeExternalURL, appearance, preferences,
  label, recentVisit, navigateSection, desktopSettingsBackup, restoreDesktopSettings, palette, contrast, discordCSS, resolveSelfTestReport,
};
