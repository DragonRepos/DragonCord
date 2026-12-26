"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs");
const path = require("node:path");
const test = require("node:test");
const { catalog } = require("../src/plugins.cjs");
const { preferences } = require("../src/model.cjs");

const manifestPath = path.resolve(__dirname, "../../bundle/src/plugins/manifest.ts");
const quoted = '("(?:[^"\\\\]|\\\\.)*")';
const manifestEntries = [...fs.readFileSync(manifestPath, "utf8").matchAll(
  new RegExp("^ {4}\\{ id: " + quoted + ", name: " + quoted, "gm")
)].map(([, id, name]) => [JSON.parse(id), JSON.parse(name)]);

test("DragonStore accounts for every Android manifest entry with an exact id and name, without duplicate cards", () => {
  const { entries } = catalog();
  assert.ok(manifestEntries.length > 300, "manifest extraction unexpectedly missed most plugins");
  const source = new Map(manifestEntries);
  assert.equal(source.size, manifestEntries.length, "duplicate id in source manifest");
  const ids = new Set(entries.map(entry => entry.id));
  assert.equal(ids.size, entries.length);
  const corresponding = entries.filter(entry => source.has(entry.id)).map(entry => [entry.id, entry.name]);
  assert.deepEqual(corresponding.sort(), manifestEntries.slice().sort(), "desktop compatibility inventory diverged from the mobile manifest");
  for (const entry of entries) {
    assert.ok(["available", "pending", "unsupported"].includes(entry.status), "unclassified plugin: " + entry.id);
    assert.ok(typeof entry.description === "string" && entry.description.trim(), "missing compatibility description: " + entry.id);
    if (entry.status === "available") assert.ok(["host", "shell", "tool"].includes(entry.scope), "available plugin is missing a real desktop effect category: " + entry.id);
  }
  assert.ok(entries.some(entry => entry.status === "available"), "no usable plugins were listed");
  assert.ok(entries.some(entry => entry.status !== "available"), "no unavailable Android entries were marked");
});

test("persistent plugin preferences never activate missing or incompatible IDs", () => {
  const { entries } = catalog();
  const available = entries.find(entry => entry.status === "available");
  const incompatible = entries.find(entry => entry.status === "unsupported");
  const pending = entries.find(entry => entry.status === "pending");
  assert.ok(available && incompatible && pending, "compatibility states are missing");
  const input = {
    plugins: {
      enabled: [available.id, available.id, incompatible.id, pending.id, "dragoncord.plugin-does-not-exist", "__proto__"],
      downloadURL: "https://example.invalid/plugin.js",
      apiKey: "fixture-throwaway-value, not an actual credential",
      cookies: { value: "not-an-authentication-cookie" },
    },
  };
  const clean = preferences(input).plugins;
  assert.equal(clean.enabled.filter(id => id === available.id).length, 1, "valid plugin wasn't deduplicated");
  assert.ok(clean.enabled.every(id => entries.some(entry => entry.id === id && entry.status === "available")),
    "preferences retained a disabled, unknown, or incompatible ID");
  assert.equal(Object.hasOwn(clean, "downloadURL"), false, "preferences allowed a remote plugin loader");
  assert.equal(Object.hasOwn(clean, "apiKey"), false);
  assert.equal(Object.hasOwn(clean, "cookies"), false);
  assert.deepEqual(preferences({ plugins: clean }).plugins, clean, "plugin preferences fail a stored-settings round trip");
});
