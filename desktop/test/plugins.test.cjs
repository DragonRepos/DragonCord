"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const { catalog, isSupported, pluginStyles, activePlugins, invokeTool } = require("../src/plugins.cjs");
const { preferences, desktopSettingsBackup, restoreDesktopSettings, palette, messageBookmarkRoute } = require("../src/model.cjs");

const smooth = "dragoncord.smooth-type";
const calculator = "dragoncord.calculator";
const unsupported = "dragoncord.fake-mute";
const channel = "/channels/@me/127123456789012345";
const message = channel + "/128123456789012345";

test("each Android entry is listed once; only actual registered desktop adapters can activate", () => {
  const { entries, counts } = catalog();
  assert.equal(entries.length, 362);
  assert.equal(new Set(entries.map(entry => entry.id)).size, entries.length);
  assert.equal(Object.values(counts).reduce((a,b) => a+b, 0), entries.length);
  assert.equal(counts.available, entries.filter(x => isSupported(x.id)).length);
  assert.equal(entries.find(x => x.id === unsupported)?.status, "unsupported");
  assert.ok(entries.some(x => x.status === "pending") && entries.some(x => x.status === "unsupported"));
});

test("valid old profiles migrate without changing appearance, favorites or sessions", () => {
  const profile = preferences({ appearance: { typeface: "mono" }, favorites: [{ route: channel, name: "DM" }] });
  assert.equal(profile.appearance.typeface, "mono");
  assert.deepEqual(profile.favorites, [{ route: channel, name: "DM" }]);
  assert.deepEqual(profile.plugins, { enabled: [], options: {}, notes: {}, bookmarks: [] });
});

test("only bounded, recognized values are persisted; safe mode leaves switches unchanged", () => {
  const input = {
    enabled: [smooth, calculator, calculator, unsupported, "constructor"],
    options: { [smooth]: "cyan", [calculator]: "invalid", [unsupported]: "yes" },
    notes: { [channel]: " note ", "https://not-discord.invalid/": "bad" },
    bookmarks: [{ route: "https://discord.com" + message + "?secret=not-stored", name: "Pinned" }, { route: channel, name: "not a message" }],
    token: "excluded",
  };
  const actual = preferences({ plugins: input }).plugins;
  assert.deepEqual(actual, {
    enabled: [calculator, smooth], options: { [smooth]: "cyan" },
    notes: { [channel]: "note" }, bookmarks: [{ route: message, name: "Pinned" }],
  });
  assert.deepEqual(activePlugins(actual, true), []);
  assert.deepEqual(activePlugins(actual, false), [calculator, smooth]);
  assert.equal(messageBookmarkRoute("https://discord.com.evil.example" + message), null);
  assert.equal(messageBookmarkRoute("https://discord.com/x" + message), null);
  assert.equal(messageBookmarkRoute("https://discord.com" + channel), null);
  assert.equal(messageBookmarkRoute("https://discord.com" + message + "/?utm_source=ignored"), message);
});

test("only static bundled CSS and enum values reach an eligible host theme", () => {
  const p = preferences({ plugins: { enabled: [smooth], options: { [smooth]: "white;url(https://attacker.invalid)" } } });
  assert.equal(pluginStyles(p.plugins, true, palette(p.appearance)), "");
  assert.equal(pluginStyles(preferences().plugins, false, palette({})), "");
  assert.match(pluginStyles(p.plugins, false, palette(p.appearance)), /caret-color:#[0-9a-f]{6}/);
  assert.doesNotMatch(pluginStyles(p.plugins, false, { accent: "#666;url(https://attacker.invalid)" }), /url\(|attacker|https:/i);
});

test("manual tools only work when enabled, and outputs are not written to preferences", () => {
  const p = preferences({ plugins: { enabled: [calculator] } });
  assert.equal(invokeTool(calculator, "2 * (3 + 4)", "", p.plugins, false), "14");
  assert.throws(() => invokeTool(calculator, "42", "", p.plugins, true), /Activa/);
  assert.throws(() => invokeTool(unsupported, "x", "", p.plugins, false), /Activa/);
  assert.throws(() => invokeTool(calculator, {}, undefined, p.plugins, false), /entrada/);
  assert.throws(() => invokeTool(calculator, "1".repeat(3001), undefined, p.plugins, false), /entrada/);
  assert.doesNotMatch(JSON.stringify(p), /2 \* \(3 \+ 4\)/);
});

test("desktop backups round-trip only appearance and switches; invalid imports do not replace data", () => {
  const p = preferences({ appearance: { accent: "#abcdef" }, favorites: [{ route: channel, name: "private" }],
    plugins: { enabled: [smooth], options: { [smooth]: "white" }, notes: { [channel]: "Private note" },
      bookmarks: [{ route: message, name: "Private bookmark" }] } });
  const backup = desktopSettingsBackup(p);
  assert.doesNotMatch(backup, /Private|channels\/|favorites|token/);
  const local = preferences({ plugins: { notes: { [channel]: "Keep me" }, bookmarks: p.plugins.bookmarks } });
  const restored = restoreDesktopSettings(backup, local);
  assert.equal(restored.appearance.accent, "#abcdef");
  assert.deepEqual(restored.plugins.enabled, [smooth]);
  assert.deepEqual(restored.plugins.options, { [smooth]: "white" });
  assert.deepEqual(restored.plugins.notes, local.plugins.notes);
  assert.deepEqual(restored.plugins.bookmarks, local.plugins.bookmarks);
  assert.equal(restoreDesktopSettings("not json", local), null);
  assert.equal(restoreDesktopSettings('{"format":"android","version":1,"appearance":{},"plugins":{}}', local), null);
  const injected = JSON.parse(backup);
  injected.plugins.bookmarks = [{ route: message, name: "Not allowed" }];
  assert.equal(restoreDesktopSettings(JSON.stringify(injected), local), null);
});
