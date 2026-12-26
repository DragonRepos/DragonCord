"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const crypto = require("node:crypto");
const fs = require("node:fs/promises");
const path = require("node:path");
const os = require("node:os");
const { preferences, desktopSettingsBackup } = require("../src/model.cjs");
const { createUpdater } = require("../src/desktop-updater.cjs");
const {
  RELEASES_API, MANIFEST_NAME, SIGNATURE_NAME, PUBLIC_KEY_DER, PUBLIC_KEY_SHA256,
  parseVersion, compareVersions, selectRelease, verifyManifest, signedBytes, assetName, downloadUrl, allowedAssetRedirect,
} = require("../src/update-protocol.cjs");

const current = "2.2.0-alpha.4";
const next = "2.2.0-alpha.5";
const later = "2.2.0-alpha.6";
const commit = "a".repeat(40);
const packageBytes = Buffer.from("safe fixture bytes, not an executable");
const cdn = "https://release-assets.githubusercontent.com/github-production-release-asset/1477262177/mock?sig=abc";
const { privateKey, publicKey } = crypto.generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const keyDer = publicKey.export({ type: "spki", format: "der" });
const sha = bytes => crypto.createHash("sha256").update(bytes).digest("hex");

function signed(version, change = () => {}) {
  const descriptor = kind => ({ name: assetName(version, kind), bytes: packageBytes.length, sha256: sha(packageBytes) });
  const manifest = { schema: 1, product: "dragoncord-desktop", channel: "alpha", platform: "win32", arch: "x64", version, commit,
    files: { setup: descriptor("setup"), portable: descriptor("portable") } };
  change(manifest);
  const raw = Buffer.from(JSON.stringify(manifest) + "\n");
  const sig = crypto.sign("sha256", signedBytes(raw), privateKey);
  return { manifest, raw, sig };
}
function listing(version, change = {}) {
  return { tag_name: "v" + version, draft: false, prerelease: true, assets: [
    { name: MANIFEST_NAME }, { name: SIGNATURE_NAME }, { name: assetName(version, "setup") }, { name: assetName(version, "portable") },
  ], ...change };
}
function network({ versions = [next], tamperManifest = false, corruptFile = false, redirect = true, offline = false } = {}) {
  const calls = [];
  const packages = new Map(versions.map(v => [v, signed(v)]));
  const fetchImpl = async (url, opts) => {
    calls.push(url);
    assert.equal(opts.redirect, "manual");
    assert.equal(opts.credentials, "omit");
    assert.equal(opts.headers.Authorization, undefined);
    assert.equal(opts.headers.Cookie, undefined);
    if (offline) throw new Error("offline");
    if (url === RELEASES_API) return Response.json(versions.map(v => listing(v)));
    for (const [v, release] of packages) {
      if (url === downloadUrl(v, MANIFEST_NAME)) return new Response(tamperManifest ? Buffer.concat([release.raw, Buffer.from(" ")]) : release.raw);
      if (url === downloadUrl(v, SIGNATURE_NAME)) return new Response(release.sig);
      if (url === downloadUrl(v, assetName(v, "setup")) || url === downloadUrl(v, assetName(v, "portable"))) {
        if (redirect) return new Response(null, { status: 302, headers: { location: cdn } });
        return new Response(corruptFile ? Buffer.alloc(packageBytes.length, 2) : packageBytes);
      }
    }
    if (url === cdn) return new Response(corruptFile ? Buffer.alloc(packageBytes.length, 2) : packageBytes);
    throw new Error("unexpected request");
  };
  return { fetchImpl, calls };
}
async function fixture(t, options = {}) {
  const parent = await fs.mkdtemp(path.join(os.tmpdir(), "dc-updater-test-"));
  const root = path.join(parent, "updates");
  const n = options.net ?? network();
  const states = [];
  const marks = [];
  t.after(() => fs.rm(parent, { recursive: true, force: true }));
  const make = extra => createUpdater({
    root, version: current, kind: "setup", enabled: true, publicKeyDer: keyDer,
    fetchImpl: n.fetchImpl, markZone: async p => { marks.push(path.basename(p)); },
    onState: state => states.push(state), ...options.override, ...extra,
  });
  return { root, parent, updater: make(), make, n, states, marks };
}

test("pinned key and strictly increasing alpha channel", () => {
  assert.equal(sha(PUBLIC_KEY_DER), PUBLIC_KEY_SHA256);
  assert.deepEqual(parseVersion(current), [2, 2, 0, 4]);
  for (const invalid of ["2.2.0-alpha.04", "2.2.0-alpha.0", "2.2.0-alpha.4\n", "v2.2.0-alpha.4", "2.2.0", "2.2.0-beta.4", "2.2.0-alpha.4+dev"]) assert.equal(parseVersion(invalid), null);
  assert.equal(compareVersions("2.2.0-alpha.10", next), 1);
  assert.equal(compareVersions("2.3.0-alpha.1", later), 1);
  assert.equal(selectRelease([listing(later, { draft: true }), listing(current), listing(next)], current), next);
  assert.equal(selectRelease([listing(next)], current, later), null);
  assert.equal(selectRelease([listing(next, { assets: [{ name: MANIFEST_NAME }] })], current), null);
});

test("signature, exact bytes, artifact binding and anti-cross-protocol", () => {
  const { raw, sig } = signed(next);
  assert.equal(verifyManifest(raw, sig, next, keyDer).version, next);
  assert.throws(() => verifyManifest(raw, sig, later, keyDer));
  assert.throws(() => verifyManifest(raw, sig, next)); // Test key cannot authorize a production release.
  assert.throws(() => verifyManifest(Buffer.concat([raw, Buffer.from(" ")]), sig, next, keyDer));
  assert.throws(() => verifyManifest(raw, crypto.sign("sha256", raw, privateKey), next, keyDer));
  for (const change of [
    m => { m.files.setup.name = "../malicious.exe"; }, m => { m.files.setup.bytes = 3e9; },
    m => { m.files.setup.sha256 += "\n"; }, m => { m.commit += "\n"; },
    m => { m.channel = "stable"; }, m => { m.url = "https://evil.invalid"; },
  ]) {
    const bad = signed(next, change);
    assert.throws(() => verifyManifest(bad.raw, bad.sig, next, keyDer));
  }
});

test("fixed endpoints and narrow CDN redirects", () => {
  assert.ok(allowedAssetRedirect(cdn));
  assert.ok(allowedAssetRedirect(cdn.replace("release-asset/", "release-asset-2e65be/")));
  assert.equal(allowedAssetRedirect(cdn.replace("1477262177", "1477262178")), false);
  assert.throws(() => downloadUrl(next, "arbitrary.exe"));
  for (const value of [
    cdn.replace("https:", "http:"), cdn.replace(".com/", ".com.example/"), cdn.replace(".com/", ".com:443/"),
    cdn.replace("//release", "//name@release"), cdn + "#end", "file:///C:/Users/Example/test.exe",
    "https://objects.githubusercontent.com/github-production-release-asset/1477262177/mock", cdn.replace("/github-production", "/%0a/github-production"),
  ]) assert.equal(allowedAssetRedirect(value), false);
});

test("verified background download stages bytes and handoff re-verifies without executing", async t => {
  const { updater, root, n, states, marks } = await fixture(t);
  const checked = updater.check({ autoDownload: true });
  const overlap = updater.check();
  assert.equal((await checked).status, "ready");
  assert.equal((await overlap).status, "ready");
  assert.equal(n.calls.filter(url => url === RELEASES_API).length, 1);
  assert.ok(states.some(state => state.status === "downloading"));
  assert.deepEqual(await fs.readFile(path.join(root, assetName(next, "setup"))), packageBytes);
  assert.ok(marks.some(name => name.endsWith(".part")));
  assert.equal((await updater.prepareHandoff()).entry.sha256, sha(packageBytes));
  assert.equal(marks.at(-1), assetName(next, "setup"));
  updater.close();
});

test("offline boot can recover an authenticated staged update; tampering blocks handoff", async t => {
  const { updater, make, root } = await fixture(t);
  assert.equal((await updater.check({ autoDownload: true })).ready, true);
  const offlineNetwork = network({ offline: true });
  const offline = make({ fetchImpl: offlineNetwork.fetchImpl, enabled: false });
  assert.equal((await offline.restoreCached()).ready, true);
  assert.equal(offlineNetwork.calls.length, 0);
  assert.equal((await offline.check()).ready, true);
  const prepared = await offline.prepareHandoff();
  await fs.writeFile(prepared.file, Buffer.alloc(packageBytes.length, 9));
  await assert.rejects(offline.prepareHandoff(), /integrity/);
  assert.equal(offline.getState().ready, false);
  assert.ok((await fs.readdir(root)).includes("verified-update.json"));
});

test("opt-out blocks background transfers; verified newer manifest pins floor across restart without a binary", async t => {
  const { updater, make, n } = await fixture(t, { net: network({ versions: [later] }), override: { enabled: false } });
  assert.equal((await updater.check({ autoDownload: true })).status, "available");
  assert.equal(n.calls.filter(url => url.endsWith(".exe")).length, 0);
  const replay = network({ versions: [next] });
  const restarted = make({ fetchImpl: replay.fetchImpl });
  assert.equal((await restarted.check({ autoDownload: true })).nextVersion, later);
  assert.equal(replay.calls.filter(url => url.endsWith(".exe")).length, 0);
  assert.equal(preferences({ updateAutomatic: false }).updateAutomatic, false);
  assert.equal(JSON.parse(desktopSettingsBackup(preferences({ updateAutomatic: false }))).updateAutomatic, undefined);
});

test("corrupt bytes and bad signatures cannot create launchable downloads", async t => {
  const corrupt = await fixture(t, { net: network({ corruptFile: true }) });
  assert.equal((await corrupt.updater.check({ autoDownload: true })).ready, false);
  assert.deepEqual((await fs.readdir(corrupt.root)).filter(n => n.endsWith(".part") || n.endsWith(".exe")), []);
  const bad = await fixture(t, { net: network({ tamperManifest: true }) });
  const state = await bad.updater.check({ autoDownload: true });
  assert.match(state.message, /firma/);
  assert.equal(bad.n.calls.filter(url => url.endsWith(".exe")).length, 0);
});

test("portable saves separately, never overwrites an existing launcher", async t => {
  const { updater, parent, marks } = await fixture(t, { override: { kind: "portable" } });
  assert.equal((await updater.check({ autoDownload: true })).ready, true);
  const old = path.join(parent, "DragonCord-old.exe");
  await fs.writeFile(old, "old launcher");
  await assert.rejects(updater.savePortable(old), /exists/);
  assert.equal(await fs.readFile(old, "utf8"), "old launcher");
  const destination = path.join(parent, "DragonCord-new.exe");
  assert.equal(await updater.savePortable(destination), await fs.realpath(destination));
  assert.deepEqual(await fs.readFile(destination), packageBytes);
  assert.equal(marks.at(-1), path.basename(destination));
});

test("cancel aborts before staging, safely returns idle", async t => {
  const fetchImpl = (_url, { signal }) => new Promise((resolve, reject) => {
    if (signal.aborted) reject(signal.reason);
    else signal.addEventListener("abort", () => reject(signal.reason), { once: true });
  });
  const { updater, root } = await fixture(t, { override: { fetchImpl } });
  const checking = updater.check({ autoDownload: true });
  await new Promise(resolve => setImmediate(resolve));
  updater.cancel();
  assert.equal((await checking).status, "idle");
  assert.deepEqual(await fs.readdir(root), []);
});

test("Windows fixture exercises the real Internet-zone ADS and portable copy", { skip: process.platform !== "win32" }, async t => {
  // Synthetic bytes and test signing key, never execute the files.
  const { updater, parent, root } = await fixture(t, { override: { kind: "portable", markZone: undefined } });
  assert.equal((await updater.check({ autoDownload: true })).ready, true);
  const zone = "[ZoneTransfer]\r\nZoneId=3\r\n";
  assert.equal(await fs.readFile(path.join(root, assetName(next, "portable")) + ":Zone.Identifier", "utf8"), zone);
  const proof = await updater.prepareHandoff();
  assert.equal(await fs.readFile(proof.file + ":Zone.Identifier", "utf8"), zone);
  const copy = await updater.savePortable(path.join(parent, assetName(next, "portable")));
  assert.equal(await fs.readFile(copy + ":Zone.Identifier", "utf8"), zone);
  assert.deepEqual(await fs.readFile(copy), packageBytes);
});
