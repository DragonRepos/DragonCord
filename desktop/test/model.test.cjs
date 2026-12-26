"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const {
  DISCORD_ORIGIN, discordURL, bookmarkRoute, hostDocument, appearance, preferences, label,
  recentVisit, navigateSection, palette, contrast, discordCSS, resolveSelfTestReport,
} = require("../src/model.cjs");

const DM = "/channels/@me/127123456789012345";
const SERVER = "/channels/127123456789012345/128123456789012345";
const ACTION_ATTEMPTS = [
  "http://discord.com/login", "https://discord.com.example.org", "https://discord.com.evil.test",
  "https://discord.com@other.example", "https://x:pass@discord.com/login", "https://discord.com:444/",
  "javascript:alert(1)", "data:text/html,test", "file:///C:/Windows/win.ini", "discord://login",
  "blob:https://discord.com/auth", "wss://discord.com",
];
test("remote HTTPS origin allowlist is exact and rejects unsupported schemes or credentials", () => {
  assert.equal(discordURL(DISCORD_ORIGIN + "/login")?.origin, DISCORD_ORIGIN);
  for (const raw of ACTION_ATTEMPTS) assert.equal(discordURL(raw), null, raw);
});
test("bookmark and navigation adapters store only canonical channel routes", () => {
  assert.equal(bookmarkRoute(DISCORD_ORIGIN + DM + "?anything=private#fragment"), DM);
  assert.equal(bookmarkRoute(SERVER + "/94123456789012345"), SERVER);
  for (const raw of [null, 999, "/login?redirect=x", "/channels/@me", "/channels/../login", "//discord.com" + DM, "https://example.net" + DM, DM + "x"]) assert.equal(bookmarkRoute(raw), null);
  assert.equal(navigateSection("chat"), "chat");
  assert.equal(navigateSection("https://discord.com"), null);
  assert.equal(navigateSection({ section: "chat" }), null);
});
test("eligibility for injected theme excludes login, registration and unknown pages", () => {
  for (const route of ["/login", "/register", "/verify", "/mfa"]) assert.equal(hostDocument(DISCORD_ORIGIN + route), "login");
  assert.equal(hostDocument(DISCORD_ORIGIN + DM), "workspace");
  assert.equal(hostDocument(DISCORD_ORIGIN + "/channels/@me"), "workspace");
  assert.equal(hostDocument(DISCORD_ORIGIN + "/oauth2/authorize"), "loading");
  assert.equal(hostDocument("https://example.com" + DM), "blocked");
});
test("Studio accepts only bounded colors, accessibility values and font enum", () => {
  const x = appearance({ accent: "#ABCDEF", background: "#x", border: "url(file:///temp)", radius: 300, typeface: "mono", motion: false });
  assert.equal(x.accent, "#abcdef");
  assert.equal(x.radius, 28);
  assert.equal(x.typeface, "mono");
  assert.equal(x.motion, false);
  assert.equal(appearance({ radius: -10 }).radius, 6);
  assert.equal(appearance({ typeface: { toString() { throw new Error("no coercion"); } } }).typeface, "system");
  assert.equal(appearance({ radius: NaN }).radius, 16);
  assert.ok(/^#[0-9a-f]{6}$/.test(x.border));
});
test("generated CSS strips injected inputs, keeps body dark and maintains readable contrast", () => {
  const p = palette({ accent: "#000000", background: "#ffffff", surface: "#fffabc", border: "url(https://attacker.invalid/)" });
  assert.ok(contrast(p.text, p.surface) >= 4.5);
  assert.ok(contrast(p.accent, p.surfaceHigh) >= 4.5);
  assert.ok(contrast(p.muted, p.surfaceHigh) >= 4.5);
  assert.ok(contrast(p.onAccent, p.accent) >= 4.5);
  const css = discordCSS({ accent: "#abc;url(https://attacker.invalid/x)", typeface: "system;display:none" });
  assert.match(css, /--background-primary:/);
  assert.doesNotMatch(css, /url\(|attacker|display:none/i);
});
test("preferences cannot import credentials or embed paths; labels are bounded and textual", () => {
  const p = preferences({
    cookies: "no", token: "no", recents: [DM], recentEnabled: true,
    favorites: [{ route: DM, name: "  Dragon \u202e " }, { route: SERVER, name: "<not html>" }, { route: "https://example.com" + SERVER, name: "bad" }, { route: DM, name: "duplicate" }],
  });
  assert.deepEqual(Object.keys(p).sort(), ["appearance", "favorites", "plugins", "recentEnabled", "updateAutomatic"]);
  assert.deepEqual(p.favorites, [{ route: DM, name: "Dragon" }, { route: SERVER, name: "<not html>" }]);
  assert.equal(label("b".repeat(90)).length, 56);
  assert.equal(label(null), "");
  assert.equal(preferences({ recentEnabled: "yes" }).recentEnabled, false);
});
test("recent session routes are bounded, unique and ignore non-channel events", () => {
  assert.deepEqual(recentVisit([DM, SERVER], SERVER), [SERVER, DM]);
  assert.deepEqual(recentVisit([DM], DISCORD_ORIGIN + "/login"), [DM]);
  let items = [];
  for (let i = 1; i < 40; i++) items = recentVisit(items, "/channels/@me/1281234567890123" + String(i).padStart(2, "0"));
  assert.equal(items.length, 12);
  assert.equal(new Set(items).size, items.length);
});

test("self-test report accepts equivalent temp paths and blocks traversal or symlink escape", () => {
  const path = require("node:path");
  const os = require("node:os");
  const base = path.resolve(os.tmpdir());
  const alias = path.join(base, "SHORT~1");
  const real = path.join(base, "Long Temporary Folder");
  const outside = path.join(base, "Outside");
  const canonicalize = value => {
    if (value === alias || value === real) return real;
    if (value === path.join(alias, "escape")) return outside;
    return value;
  };
  assert.equal(resolveSelfTestReport(path.join(alias, "result.json"), real, canonicalize), path.join(real, "result.json"));
  assert.equal(resolveSelfTestReport(path.join(real, "second.json"), alias, canonicalize), path.join(real, "second.json"));
  assert.throws(() => resolveSelfTestReport(path.join(alias, "escape", "result.json"), real, canonicalize), /temporary directory/);
  assert.throws(() => resolveSelfTestReport(path.join(base, "other.json"), alias, canonicalize), /temporary directory/);
  assert.throws(() => resolveSelfTestReport(path.join(alias, "wrong.exe"), real, canonicalize), /temporary directory/);
  assert.throws(() => resolveSelfTestReport("relative.json", real, canonicalize), /temporary directory/);
});
