"use strict";

// A second, independent transport and signing fixture. It never uses network,
// production signing material, the real profile, or the OS shell.
const assert = require("node:assert/strict");
const { createHash, generateKeyPairSync, sign } = require("node:crypto");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");

const protocol = require("../src/update-protocol.cjs");
const { createUpdater, markInternetZone } = require("../src/desktop-updater.cjs");
const VERSION = "2.2.0-alpha.6";
const CURRENT = "2.2.0-alpha.4";
const REPO = "DragonRepos/DragonCord";
const GH = "https://github.com/" + REPO + "/releases/download/";
const API = "https://api.github.com/repos/" + REPO + "/releases";
const CDN = "https://release-assets.githubusercontent.com/github-production-release-asset/1477262177/official?fixture=1";
const PREFIX = Buffer.from("DragonCord Desktop Update Manifest v1\0", "utf8");
const MANIFEST = "desktop-update.json";
const SIGNATURE = "desktop-update.sig";
const keys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const otherKeys = generateKeyPairSync("ec", { namedCurve: "prime256v1" });
const publicKeyDer = keys.publicKey.export({ type: "spki", format: "der" });
const bytesFor = kind => Buffer.concat([Buffer.from("MZ"), Buffer.alloc(512, kind === "setup" ? 0x31 : 0x57)]);
const digest = bytes => createHash("sha256").update(bytes).digest("hex");
const fileName = (kind, version) => "DragonCord-Desktop-" + (kind === "setup" ? "Setup" : "Portable") + "-" + version + "-x64.exe";

function fixture(version = VERSION, transform) {
  const metadata = {
    schema: 1, product: "dragoncord-desktop", channel: "alpha", platform: "win32", arch: "x64", version,
    commit: "1234567890abcdef1234567890abcdef12345678",
    files: Object.fromEntries(["setup", "portable"].map(kind => [kind, { name: fileName(kind, version), bytes: bytesFor(kind).length, sha256: digest(bytesFor(kind)) }])),
  };
  if (transform) transform(metadata);
  const raw = Buffer.from(JSON.stringify(metadata, null, 2) + "\n", "utf8");
  const signature = sign("sha256", Buffer.concat([PREFIX, raw]), keys.privateKey);
  const tag = "v" + version;
  const names = [MANIFEST, SIGNATURE, fileName("setup", version), fileName("portable", version)];
  const release = {
    tag_name: tag, draft: false, prerelease: true, published_at: "2026-12-27T00:00:00Z",
    assets: names.map(name => ({ name, browser_download_url: GH + tag + "/" + name, size: name.endsWith(".exe") ? bytesFor("setup").length : 100 })),
  };
  return { metadata, raw, signature, release };
}

function response(bytes, status = 200, headers = {}) {
  return new Response(bytes, { status, headers });
}

function fixtureTransport({ item = fixture(), binary, release, manifestSignature, redirect, fault } = {}) {
  const calls = [];
  const fetchImpl = async (value, options = {}) => {
    const url = String(value);
    calls.push({ url, options });
    if (fault) {
      const answer = await fault(url, options);
      if (answer !== undefined) return answer;
    }
    if (url === API || url.startsWith(API + "?")) return response(JSON.stringify(release || [item.release]));
    const base = GH + item.release.tag_name + "/";
    if (url === base + MANIFEST) return response(item.raw);
    if (url === base + SIGNATURE) return response(manifestSignature || item.signature);
    const assetKind = ["setup", "portable"].find(kind => url === base + item.metadata.files[kind].name);
    if (assetKind && redirect) return response(null, 302, { location: redirect });
    if (assetKind || url === CDN) return response(binary || bytesFor(assetKind || "setup"));
    throw new Error("Unplanned fixture URL: " + url);
  };
  return { calls, fetchImpl };
}

async function isolated(t, fetchImpl, overrides = {}) {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "dc-updater-qa-"));
  const observed = [];
  const updater = createUpdater({ root, fetchImpl, publicKeyDer, kind: "setup", enabled: false, platform: "win32", version: CURRENT,
    onState: state => observed.push(state), markZone: async () => {}, ...overrides });
  t.after(async () => {
    updater.close();
    await fs.rm(root, { force: true, recursive: true });
  });
  return { root, updater, observed };
}

async function filesRecursive(base) {
  const results = [];
  async function inspect(dir) {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const value = path.join(dir, entry.name);
      if (entry.isDirectory()) await inspect(value);
      else results.push(value);
    }
  }
  await inspect(base);
  return results;
}

const stages = async root => (await filesRecursive(root)).filter(name => /\.exe$/i.test(name));
const seesPartial = async root => (await filesRecursive(root)).some(name => /\.(?:part|partial|tmp)$/i.test(name));


function proof(item, version = item.metadata.version, key = publicKeyDer) {
  return protocol.verifyManifest(item.raw, item.signature, version, key);
}

async function until(predicate, seconds = 5) {
  const end = Date.now() + seconds * 1000;
  do {
    if (await predicate()) return;
    await new Promise(resolve => setTimeout(resolve, 10));
  } while (Date.now() < end);
  assert.fail("Timed out waiting for the local fixture state");
}

test("QA: signing verifies exact domain-separated bytes and only the pinned trust root", () => {
  const item = fixture();
  assert.equal(protocol.PUBLIC_KEY_SHA256, "b06b6aa024ac8e1914010e45a2e5be6ebe020e04c15fdbd5b8464f1b9b828587");
  assert.equal(digest(protocol.PUBLIC_KEY_DER), protocol.PUBLIC_KEY_SHA256);
  assert.deepEqual(proof(item), item.metadata);
  assert.throws(() => proof(item, VERSION, otherKeys.publicKey.export({ type: "spki", format: "der" })));
  assert.throws(() => proof({ ...item, raw: Buffer.concat([item.raw, Buffer.from(" ")]) }));
  // Valid proof over another protocol, not a valid Desktop update envelope.
  const nonDesktopProof = sign("sha256", item.raw, keys.privateKey);
  assert.throws(() => proof({ ...item, signature: nonDesktopProof }));
  assert.throws(() => proof(item, "2.2.0-alpha.5"));
  assert.throws(() => proof({ ...item, signature: Buffer.alloc(129, 1) }));
});

test("QA: even independently signed but malformed platform, filename, length, URL and hash are rejected", () => {
  for (const change of [
    v => { v.product = "dragoncord-android"; }, v => { v.channel = "stable"; }, v => { v.platform = "linux"; },
    v => { v.arch = "arm64"; }, v => { v.commit = "tag"; }, v => { v.schema = "1"; },
    v => { v.files.setup.name = "../" + v.files.setup.name; }, v => { v.files.setup.name = v.files.portable.name; },
    v => { v.files.portable.url = "https://unrelated.invalid/asset"; }, v => { v.files.setup.bytes = -1; },
    v => { v.files.portable.bytes = 256 * 1024 * 1024 + 1; }, v => { v.files.portable.sha256 = "f".repeat(63); },
  ]) assert.throws(() => proof(fixture(VERSION, change)));
});

test("QA: alpha selection is numeric and excludes rollback, ambiguous assets, draft and other channels", () => {
  const releases = [fixture("2.2.0-alpha.9").release, fixture("2.2.0-alpha.11").release, fixture("2.2.0-alpha.10").release];
  releases[1].assets.push({ name: MANIFEST });
  assert.equal(protocol.selectRelease(releases, CURRENT), "2.2.0-alpha.10");
  assert.equal(protocol.selectRelease(releases, CURRENT, "2.2.0-alpha.11"), null);
  assert.equal(protocol.selectRelease([fixture(CURRENT).release, fixture("2.2.0-alpha.3").release], CURRENT), null);
  for (const tag of ["2.2.0-alpha.5", "v2.2.0", "v2.2.0-beta.5", "v02.2.0-alpha.5", "v2.2.0-alpha.05", "v2.2.0-alpha.5+local"]) {
    assert.equal(protocol.selectRelease([{ ...fixture().release, tag_name: tag }], CURRENT), null);
  }
  assert.equal(protocol.selectRelease([{ ...fixture().release, draft: true }], CURRENT), null);
  assert.equal(protocol.selectRelease([{ ...fixture().release, prerelease: false }], CURRENT), null);
});

test("QA: known GitHub release URL only; CDN redirect rejects lookalikes, wrong origin, paths and protocols", () => {
  assert.equal(protocol.downloadUrl(VERSION, fileName("setup", VERSION)), GH + "v" + VERSION + "/" + fileName("setup", VERSION));
  assert.throws(() => protocol.downloadUrl(VERSION, "../dragoncord-installer.apk"));
  assert.throws(() => protocol.downloadUrl(VERSION, "https://unrelated.invalid/test.exe"));
  assert.equal(protocol.allowedAssetRedirect(CDN), true);
  assert.equal(protocol.allowedAssetRedirect(CDN.replace("release-asset/", "release-asset-2e65be/")), true);
  for (const target of [
    "http://" + new URL(CDN).host + new URL(CDN).pathname,
    CDN.replace(".com/", ".com.unrelated.invalid/"), CDN.replace("https://", "https://username@"),
    CDN.replace(".com/", ".com:8443/"), CDN.replace("github-production-release-asset", "raw"), CDN.replace("1477262177", "1477262178"),
    "https://api.github.com/repos/DragonRepos/DragonCord", "//release-assets.githubusercontent.com/test",
    CDN + "#fragment", "file:///C:/test.exe", "https://127.0.0.1/test.exe",
  ]) assert.equal(protocol.allowedAssetRedirect(target), false, target);
});

test("QA: real download stream uses canonical URLs, no credentials, only allowed redirects and a marked explicit handoff", async t => {
  const item = fixture();
  item.release.assets.forEach(a => { a.browser_download_url = "https://unrelated.invalid/replacement"; });
  const transport = fixtureTransport({ item, redirect: CDN });
  const marked = [];
  const { root, updater, observed } = await isolated(t, transport.fetchImpl, { markZone: async name => {
    assert.equal(path.dirname(name), await fs.realpath(root));
    marked.push(name);
  } });
  assert.equal(transport.calls.length, 0, "construction cannot cause a network request");
  assert.equal((await updater.check({ autoDownload: true })).status, "available");
  assert.equal(transport.calls.some(x => x.url.endsWith(".exe")), false, "opt-out permits metadata check but not automatic binary download");
  assert.equal((await updater.download()).status, "ready");
  assert.equal((await stages(root)).length, 1);
  assert.equal(await seesPartial(root), false);
  assert.ok(observed.some(x => x.status === "downloading" && x.received > 0));
  assert.equal(marked.length, 1, "only the verified staging file is marked before becoming executable");
  const verified = await updater.prepareHandoff();
  assert.equal(path.basename(verified.file), fileName("setup", VERSION));
  assert.deepEqual(await fs.readFile(verified.file), bytesFor("setup"));
  assert.equal(marked.length, 2, "handoff reasserts the Internet-origin mark");
  assert.ok(transport.calls.some(x => x.url === CDN));
  for (const { url, options } of transport.calls) {
    assert.ok(url.startsWith(API) || url.startsWith(GH) || url === CDN, "must not fetch untrusted GitHub release asset URLs");
    assert.equal(options.credentials, "omit");
    assert.equal(options.redirect, "manual");
    assert.equal(new Headers(options.headers).has("authorization"), false);
    assert.equal(new Headers(options.headers).has("cookie"), false);
  }
});

test("QA: wrong signature, invalid redirects, truncated/same-size wrong/oversized binaries never become ready", async t => {
  for (const [label, opts] of [
    ["wrong detached signature", { manifestSignature: sign("sha256", fixture().raw, otherKeys.privateKey) }],
    ["wrong protocol", { redirect: "http://release-assets.githubusercontent.com/github-production-release-asset-2e65be/fixture" }],
    ["wrong host", { redirect: "https://unrelated.invalid/fixture" }],
    ["short binary", { binary: bytesFor("setup").subarray(0, 100) }],
    ["wrong hash", { binary: bytesFor("portable") }],
    ["too large", { binary: Buffer.concat([bytesFor("setup"), Buffer.from([1])]) }],
  ]) await t.test(label, async sub => {
    const transport = fixtureTransport(opts);
    const { updater, root } = await isolated(sub, transport.fetchImpl);
    await updater.check();
    await updater.download();
    assert.equal(updater.getState().status, "error");
    assert.equal(updater.getState().ready, false);
    assert.equal((await stages(root)).length, 0);
    assert.equal(await seesPartial(root), false);
    await assert.rejects(() => updater.prepareHandoff());
    assert.equal(transport.calls.some(x => x.url.includes("unrelated.invalid") || x.url.startsWith("http:")), false);
  });
});

test("QA: metadata redirects and excessively long release responses short-circuit without any asset fetch", async t => {
  for (const [label, result] of [
    ["redirected API", () => response(null, 302, { location: CDN })],
    ["oversized API header", () => response("[]", 200, { "content-length": "2097153" })],
    ["unexpected encoding", () => response("[]", 200, { "content-encoding": "gzip" })],
  ]) await t.test(label, async sub => {
    const tx = fixtureTransport({ fault: async url => url.startsWith(API) ? result() : undefined });
    const { updater } = await isolated(sub, tx.fetchImpl);
    assert.equal((await updater.check()).status, "error");
    assert.equal(tx.calls.length, 1);
  });
});

test("QA: cancellation aborts the active stream, removes partial files and permits a fresh retry", async t => {
  let first = true;
  let cancelled = false;
  const tx = fixtureTransport({ fault: async (url, opts) => {
    if (!first || !url.endsWith(".exe")) return undefined;
    first = false;
    return response(new ReadableStream({
      start(c) {
        c.enqueue(bytesFor("setup").subarray(0, 128));
        opts.signal.addEventListener("abort", () => {
          cancelled = true;
          c.error(new DOMException("Local fixture cancelled", "AbortError"));
        }, { once: true });
      },
    }));
  } });
  const { updater, root, observed } = await isolated(t, tx.fetchImpl);
  await updater.check();
  const pending = updater.download();
  await until(() => observed.some(s => s.status === "downloading" && s.received > 0));
  updater.cancel();
  assert.equal((await pending).ready, false);
  assert.equal(cancelled, true);
  assert.equal((await stages(root)).length, 0);
  assert.equal(await seesPartial(root), false);
  assert.equal((await updater.download()).ready, true);
});

test("QA: same-size tampering and hardlinks in the private cache fail closed before OS handoff", async t => {
  for (const alter of ["bytes", "link"]) await t.test(alter, async sub => {
    const tx = fixtureTransport();
    const { updater, root } = await isolated(sub, tx.fetchImpl);
    await updater.check();
    assert.equal((await updater.download()).ready, true);
    const [cached] = await stages(root);
    if (alter === "bytes") await fs.writeFile(cached, bytesFor("portable"));
    else {
      await fs.unlink(cached);
      const sameBytesElsewhere = path.join(root, "file-shared-by-hardlink.bin");
      await fs.writeFile(sameBytesElsewhere, bytesFor("setup"), { flag: "wx" });
      await fs.link(sameBytesElsewhere, cached);
      assert.equal((await fs.lstat(cached)).nlink, 2);
    }
    await assert.rejects(() => updater.prepareHandoff());
    assert.equal(updater.getState().ready, false);
  });
});

test("QA: refusing to mark the Internet zone never produces a launchable or ready update", async t => {
  const tx = fixtureTransport();
  const { updater, root } = await isolated(t, tx.fetchImpl, { markZone: async () => { throw new Error("fixture ADS unavailable"); } });
  await updater.check();
  assert.equal((await updater.download()).ready, false);
  assert.equal((await stages(root)).length, 0);
  assert.equal(await seesPartial(root), false);
  await assert.rejects(() => updater.prepareHandoff());
});

test("QA: Portable saves only a verified new file and refuses to overwrite an existing launcher", async t => {
  const tx = fixtureTransport();
  const { updater, root } = await isolated(t, tx.fetchImpl, { kind: "portable" });
  await updater.check();
  assert.equal((await updater.download()).ready, true);
  const old = path.join(root, "my-current-DragonCord.exe");
  const sentinel = Buffer.from("existing launcher must not be overwritten");
  await fs.writeFile(old, sentinel, { flag: "wx" });
  await assert.rejects(() => updater.savePortable(old));
  assert.deepEqual(await fs.readFile(old), sentinel);
  const next = path.join(root, "my-new-DragonCord.exe");
  assert.equal(await updater.savePortable(next), await fs.realpath(next));
  assert.deepEqual(await fs.readFile(next), bytesFor("portable"));
  await assert.rejects(() => updater.savePortable(path.join(root, "not-an-executable.txt")));
});

test("QA: a verified higher manifest already seen is the persisted floor even before downloading", async t => {
  let item = fixture("2.2.0-alpha.8");
  const tx = (url, opts) => fixtureTransport({ item }).fetchImpl(url, opts);
  const { updater, root } = await isolated(t, tx);
  assert.equal((await updater.check()).nextVersion, "2.2.0-alpha.8");
  assert.equal((await stages(root)).length, 0);
  item = fixture("2.2.0-alpha.7");
  assert.equal((await updater.check()).nextVersion, "2.2.0-alpha.8");
  updater.close();
  const restarted = createUpdater({ root, fetchImpl: tx, publicKeyDer, kind: "setup", enabled: false, version: CURRENT, markZone: async () => {} });
  t.after(() => restarted.close());
  assert.equal((await restarted.check()).nextVersion, "2.2.0-alpha.8");
  assert.equal(restarted.getState().ready, false);
  assert.equal((await stages(root)).length, 0);
});

test("QA: offline startup and overlapping checks settle without touching settings or launching anything", async t => {
  const tx = fixtureTransport({ fault: async url => { if (url.startsWith(API)) throw new Error("offline fixture"); } });
  const { updater, root } = await isolated(t, tx.fetchImpl);
  const preserved = path.join(root, "workspace.json");
  const previous = Buffer.from('{"appearance":{"accent":"#6da5ff"}}\n');
  await fs.writeFile(preserved, previous, { flag: "wx" });
  const [a, b] = await Promise.all([updater.check(), updater.check()]);
  assert.equal(tx.calls.length, 1);
  assert.equal(a.status, "error");
  assert.equal(b.status, "error");
  assert.equal(updater.getState().ready, false);
  assert.deepEqual(await fs.readFile(preserved), previous);
  await assert.rejects(() => updater.prepareHandoff());
});


test("QA: on Windows the actual Internet Zone is written and follows the verified staging rename", { skip: process.platform !== "win32" }, async t => {
  const root = await fs.mkdtemp(path.join(os.tmpdir(), "dc-updater-zone-qa-"));
  t.after(() => fs.rm(root, { force: true, recursive: true }));
  const stage = path.join(root, "placeholder.part");
  const output = path.join(root, "placeholder.exe");
  // The dummy bytes are never executed. This tests the real Windows ADS behavior, not a Linux mock.
  await fs.writeFile(stage, bytesFor("setup"), { flag: "wx" });
  await markInternetZone(stage);
  assert.match(await fs.readFile(stage + ":Zone.Identifier", "utf8"), /\bZoneId=3\b/);
  await fs.rename(stage, output);
  assert.match(await fs.readFile(output + ":Zone.Identifier", "utf8"), /\bZoneId=3\b/);
  assert.deepEqual(await fs.readFile(output), bytesFor("setup"));
});

test("QA: local automatic-update opt-out persists in normalized settings but cannot be imported from a theme backup", () => {
  const { preferences, desktopSettingsBackup, restoreDesktopSettings } = require("../src/model.cjs");
  assert.equal(preferences().updateAutomatic, true);
  const optedOut = preferences({ updateAutomatic: false });
  assert.equal(preferences(JSON.parse(JSON.stringify(optedOut))).updateAutomatic, false);
  const backup = desktopSettingsBackup(preferences({ updateAutomatic: true }));
  assert.equal(Object.hasOwn(JSON.parse(backup), "updateAutomatic"), false);
  assert.equal(restoreDesktopSettings(backup, optedOut).updateAutomatic, false);
  const injected = JSON.stringify({ ...JSON.parse(backup), updateAutomatic: true });
  assert.equal(restoreDesktopSettings(injected, optedOut), null);
});


test("QA: a previously complete update is recoverable offline only with the verified receipt and file", async t => {
  const tx = fixtureTransport();
  const { updater, root } = await isolated(t, tx.fetchImpl);
  await updater.check();
  assert.equal((await updater.download()).ready, true);
  updater.close();
  const offline = async () => { throw new Error("local offline fixture"); };
  const make = () => createUpdater({ root, fetchImpl: offline, publicKeyDer, kind: "setup", enabled: false, version: CURRENT, markZone: async () => {} });
  const restored = make();
  t.after(() => restored.close());
  assert.equal((await restored.check()).ready, true);
  const ready = await restored.prepareHandoff();
  assert.deepEqual(await fs.readFile(ready.file), bytesFor("setup"));
  restored.close();
  await fs.writeFile(path.join(root, "verified-update.json"), '{"manifest":"fake","signature":"fake"}');
  const corrupted = make();
  t.after(() => corrupted.close());
  assert.equal((await corrupted.check()).ready, false);
  await assert.rejects(() => corrupted.prepareHandoff());
});
