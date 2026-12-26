"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const path = require("node:path");
const { execFileSync } = require("node:child_process");
const catalog = require("../src/mobile-catalog.json");
const { TOOL_DEFINITIONS } = require("../src/plugin-tools.cjs");

test("complete mobile inventory matches source manifest, descriptions and definitions", () => {
  const summary = execFileSync(process.execPath, [path.join(__dirname, "../scripts/generate-mobile-catalog.cjs"), "--check"], { encoding: "utf8" });
  assert.match(summary, new RegExp("^" + catalog.length + " plugins Android únicos"));
  assert.equal(new Set(catalog.map(row => row.id)).size, catalog.length);
  assert.equal(new Set(catalog.map(row => row.androidFolder)).size, catalog.length);
});
test("no catalog metadata falsely activates a native plugin; all manual tools resolve to original Android IDs", () => {
  const byId = new Map(catalog.map(meta => [meta.id, meta]));
  for (const tool of TOOL_DEFINITIONS) assert.equal(byId.get(tool.id)?.reasonCode, "manual-tool");
  for (const row of catalog) {
    assert(["pending", "unsupported"].includes(row.availability));
    assert(!Object.hasOwn(row, "enabled"));
    if (row.androidBanRisk) assert.equal(row.availability, "unsupported");
  }
  for (const id of ["fake-mute", "show-hidden-channels", "message-logger", "always-trust", "permission-free-will"]) {
    assert.equal(byId.get("dragoncord." + id).reasonCode, "account-or-privacy-risk");
    assert.equal(byId.get("dragoncord." + id).availability, "unsupported");
  }
});
