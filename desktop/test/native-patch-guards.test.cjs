"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const { createHash } = require("node:crypto");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { createNativePatchManager, parseFuseWire, readDiscordPackage } = require("../src/native-patch.cjs");

const { installAlpha5Fixture, installAlpha6Fixture, snapshotPathTree } = require("./native-patch-fixture.cjs");

const fuseMarker = Buffer.from("dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX");
function fuseWire(bits = "001000011") { return Buffer.concat([fuseMarker, Buffer.from([1, bits.length]), Buffer.from(bits)]); }
function pe(bits = "001000011") {
  const b = Buffer.alloc(512);
  b.writeUInt16LE(0x5a4d, 0); b.writeUInt32LE(64, 60); b.writeUInt32LE(0x4550, 64);
  b.writeUInt16LE(0x8664, 68); b.writeUInt16LE(0x20b, 88);
  fuseWire(bits).copy(b, 198);
  return b;
}
function asar({ name = "discord", main = "bundle.js", unpacked = false } = {}) {
  const meta = Buffer.from(JSON.stringify({ name, main }));
  const mainBytes = Buffer.from("module.exports = true;\n");
  const dictionary = { files: { "package.json": { size: meta.length, offset: "0" },
    "bundle.js": { size: mainBytes.length, offset: String(meta.length), ...(unpacked ? { unpacked: true } : {}) } } };
  const json = Buffer.from(JSON.stringify(dictionary));
  const aligned = Math.ceil(json.length / 4) * 4;
  const header = Buffer.alloc(16 + aligned);
  header.writeUInt32LE(4, 0); header.writeUInt32LE(8 + aligned, 4);
  header.writeUInt32LE(4 + aligned, 8); header.writeUInt32LE(json.length, 12); json.copy(header, 16);
  return Buffer.concat([header, meta, mainBytes]);
}
async function fixture(t, options = {}) {
  const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), "dragoncord-native-unit-"));
  t.after(() => fs.rm(root, { recursive: true, force: true }));
  const channel = options.channel ?? "stable";
  const name = channel === "stable" ? "Discord" : "DiscordCanary";
  const version = options.version ?? "1.0.9275";
  const base = path.join(root, name);
  const app = path.join(base, "app-" + version);
  const resources = path.join(app, "resources");
  const archive = path.join(resources, "app.asar");
  const backup = path.join(resources, "app.dragoncord-original.asar");
  const overlay = path.join(resources, "app");
  const buffer = asar(options);
  await fs.mkdir(resources, { recursive: true });
  await fs.writeFile(archive, buffer);
  await fs.writeFile(path.join(app, name + ".exe"), pe(options.fuses));
  const manager = createNativePatchManager({ localAppData: root, platform: "win32",
    checkClosed: async () => options.closed !== false, verifyPublisher: async () => options.official !== false,
    trustedArchiveHashes: options.untrusted ? [] : [createHash("sha256").update(buffer).digest("hex")] });
  const selected = { channel, version };
  const scan = async () => (await manager.scan()).find(row => row.channel === channel);
  return { root, base, app, resources, archive, backup, overlay, buffer, manager, selected, scan, channel, version };
}
const exists = file => fs.lstat(file).then(() => true, error => { if (error.code === "ENOENT") return false; throw error; });

test("read-only fuse decoding refuses unrecognized/protected markers", () => {
  assert.deepEqual(parseFuseWire(fuseWire()), { integrity: 48, asarOnly: 48, supported: true });
  assert.equal(parseFuseWire(fuseWire("001010011")).supported, false);
  assert.equal(parseFuseWire(fuseWire("001001011")).supported, false);
  assert.equal(parseFuseWire(fuseWire("0010r0011")).supported, false);
  assert.throws(() => parseFuseWire(Buffer.concat([fuseWire(), fuseWire()])), /configuración/);
  assert.throws(() => parseFuseWire(Buffer.from("malformed")), /configuración/);
});
test("genuine ASAR metadata without version/product name and distinct Canary path works", async t => {
  const f = await fixture(t, { channel: "canary", version: "1.0.1445" });
  assert.deepEqual(await readDiscordPackage(f.archive), { name: "discord", version: null, main: "bundle.js", productName: null });
  assert.equal((await f.scan()).status, "ready");
  assert.equal((await f.manager.scan())[0].status, "missing");
});
test("exclusive backup preserves original bytes; exact remove and repeat are idempotent", async t => {
  const f = await fixture(t);
  assert.equal((await f.manager.apply(f.selected)).changed, true);
  assert.equal(await exists(f.archive), false);
  assert.deepEqual(await fs.readFile(f.backup), f.buffer);
  assert.equal((await f.scan()).payloadRevision, 3);
  assert.equal((await f.manager.apply(f.selected)).changed, false);
  assert.equal((await f.manager.remove(f.selected)).changed, true);
  assert.deepEqual(await fs.readFile(f.archive), f.buffer);
  assert.equal(await exists(f.overlay), false);
  assert.equal(await exists(f.backup), false);
  assert.equal((await f.manager.remove(f.selected)).changed, false);
});
test("stage interrupted before boot switch remains restorable", async t => {
  const f = await fixture(t);
  await f.manager.apply(f.selected);
  await fs.link(f.backup, f.archive);
  assert.equal((await f.scan()).status, "prepared");
  await f.manager.remove(f.selected);
  assert.deepEqual(await fs.readFile(f.archive), f.buffer);
  assert.equal(await exists(f.overlay), false);
  assert.equal(await exists(f.backup), false);
});
test("live processes, invalid signatures, protected fuses, and unpacked content are refused", async t => {
  for (const options of [{ closed: false }, { official: false }, { fuses: "001011011" }, { unpacked: true }, { untrusted: true }]) {
    const f = await fixture(t, options);
    await assert.rejects(() => f.manager.apply(f.selected), { code: options.closed === false ? "running" : "unsupported" });
    assert.deepEqual(await fs.readFile(f.archive), f.buffer);
    assert.equal(await exists(f.backup), false);
    assert.equal(await exists(f.overlay), false);
  }
  const f = await fixture(t);
  await fs.mkdir(f.archive + ".unpacked");
  await assert.rejects(() => f.manager.apply(f.selected), { code: "unsupported" });
  assert.deepEqual(await fs.readFile(f.archive), f.buffer);
});
test("Phoenix is read only and existing third-party app layouts are kept intact", async t => {
  const f = await fixture(t);
  const launcher = path.join(f.base, "launcher_settings.toml");
  await fs.writeFile(launcher, 'distribution = "phoenix"\n[other]\ndistribution = "app"\n');
  assert.equal((await f.scan()).status, "unsupported");
  await assert.rejects(() => f.manager.apply(f.selected), /Phoenix/);
  assert.match(await fs.readFile(launcher, "utf8"), /^distribution = "phoenix"/);
  assert.equal(await exists(f.backup), false);
  await fs.writeFile(launcher, 'distribution = "app"\n[other]\ndistribution = "phoenix"\n');
  await fs.mkdir(f.overlay);
  const foreign = path.join(f.overlay, "index.js");
  await fs.writeFile(foreign, "other add-on!");
  assert.equal((await f.scan()).status, "conflict");
  await assert.rejects(() => f.manager.apply(f.selected), { code: "conflict" });
  assert.equal(await fs.readFile(foreign, "utf8"), "other add-on!");
  assert.deepEqual(await fs.readFile(f.archive), f.buffer);
});
test("no restoration over a different file installed by Discord or ownership tampering", async t => {
  const f = await fixture(t);
  await f.manager.apply(f.selected);
  await fs.writeFile(f.archive, "new owner bytes");
  await assert.rejects(() => f.manager.remove(f.selected), { code: "conflict" });
  assert.equal(await fs.readFile(f.archive, "utf8"), "new owner bytes");
  assert.deepEqual(await fs.readFile(f.backup), f.buffer);
  await fs.unlink(f.archive);
  const patch = path.join(f.overlay, "panel.js");
  await fs.appendFile(patch, "/* unexpected change */");
  await assert.rejects(() => f.manager.remove(f.selected), { code: "conflict" });
  assert.deepEqual(await fs.readFile(f.backup), f.buffer);
  assert.equal(await exists(f.archive), false);
});
test("the newest Discord update requires an explicit reapply; verified older restore is retained", async t => {
  const f = await fixture(t);
  await f.manager.apply(f.selected);
  const next = path.join(f.base, "app-1.0.9276");
  await fs.mkdir(path.join(next, "resources"), { recursive: true });
  await fs.writeFile(path.join(next, "Discord.exe"), pe());
  await fs.writeFile(path.join(next, "resources", "app.asar"), f.buffer);
  const detected = await f.scan();
  assert.equal(detected.version, "1.0.9276");
  assert.equal(detected.status, "ready");
  assert.equal(detected.recovery[0].version, f.selected.version);
  await assert.rejects(() => f.manager.apply(f.selected), /actualizó/);
  await f.manager.remove(f.selected);
  assert.deepEqual(await fs.readFile(path.join(next, "resources", "app.asar")), f.buffer);
});
test("directory links never cause writes outside the expected channel layout", { skip: process.platform === "win32" }, async t => {
  const f = await fixture(t);
  const external = path.join(f.root, "not-resources");
  await fs.rename(f.resources, external);
  await fs.symlink(external, f.resources, "dir");
  assert.equal((await f.scan()).status, "conflict");
  await assert.rejects(() => f.manager.apply(f.selected), { code: "conflict" });
  assert.deepEqual(await fs.readFile(path.join(external, "app.asar")), f.buffer);
  assert.equal(await exists(path.join(external, "app")), false);
});


test("explicitly upgrades exact Alpha 5 files and restores stock byte for byte", async t => {
  const f = await fixture(t);
  const before = await snapshotPathTree(f.base);
  await installAlpha5Fixture(f);
  const older = await f.scan();
  assert.equal(older.status, "patched");
  assert.equal(older.payloadRevision, 1);
  assert.equal(older.updateAvailable, true);
  await assert.rejects(() => f.manager.apply(f.selected), /Actualizar parche/);
  assert.equal((await f.manager.upgrade(f.selected)).changed, true);
  const updated = await f.scan();
  assert.equal(updated.status, "patched");
  assert.equal(updated.payloadRevision, 3);
  assert.equal(updated.updateAvailable, undefined);
  assert.deepEqual(await fs.readFile(f.backup), f.buffer);
  await assert.rejects(() => f.manager.upgrade(f.selected), { code: "conflict" });
  await f.manager.remove(f.selected);
  assert.deepEqual(await snapshotPathTree(f.base), before);
});
test("prepared Alpha 5 record upgrades only explicitly, and authentic legacy removal remains possible", async t => {
  const f = await fixture(t, { channel: "canary" });
  await installAlpha5Fixture(f, { prepared: true });
  assert.equal((await f.scan()).status, "prepared");
  assert.equal((await f.scan()).updateAvailable, true);
  await f.manager.upgrade(f.selected);
  assert.equal((await f.scan()).payloadRevision, 3);
  await f.manager.remove(f.selected);
  await installAlpha5Fixture(f);
  await f.manager.remove(f.selected);
  assert.deepEqual(await fs.readFile(f.archive), f.buffer);
  assert.equal(await exists(f.backup), false);
});
test("rejects authorizing an altered or incomplete legacy payload for upgrade or removal", async t => {
  for (const tamper of [
    dir => fs.appendFile(path.join(dir, "panel.css"), "/* changed */"),
    dir => fs.unlink(path.join(dir, "bootstrap.cjs")),
  ]) {
    const f = await fixture(t);
    const { folder } = await installAlpha5Fixture(f);
    await tamper(folder);
    const snapshot = await snapshotPathTree(f.base);
    assert.equal((await f.scan()).status, "conflict");
    await assert.rejects(() => f.manager.upgrade(f.selected), { code: "conflict" });
    await assert.rejects(() => f.manager.remove(f.selected), { code: "conflict" });
    assert.deepEqual(await snapshotPathTree(f.base), snapshot);
  }
});
test("live Discord, wrong publisher and unknown original are rejected before touching Alpha 5", async t => {
  for (const [options, code] of [[{ closed: false }, "running"], [{ official: false }, "unsupported"], [{ untrusted: true }, "unsupported"]]) {
    const f = await fixture(t, options);
    await installAlpha5Fixture(f);
    const snapshot = await snapshotPathTree(f.base);
    await assert.rejects(() => f.manager.upgrade(f.selected), { code });
    assert.deepEqual(await snapshotPathTree(f.base), snapshot);
  }
});

test("Alpha 6 rev. 2 is recognized, upgraded explicitly and reversibly", async t => {
  const f = await fixture(t);
  await installAlpha6Fixture(f);
  assert.equal((await f.scan()).payloadRevision, 2);
  assert.equal((await f.scan()).updateAvailable, true);
  await assert.rejects(() => f.manager.apply(f.selected), { code: "conflict" });
  assert.equal(await exists(f.archive), false);
  assert.deepEqual(await fs.readFile(f.backup), f.buffer);
  assert.equal((await f.manager.upgrade(f.selected)).changed, true);
  assert.equal((await f.scan()).payloadRevision, 3);
  assert.equal((await f.scan()).updateAvailable, undefined);
  assert.deepEqual(await fs.readFile(f.backup), f.buffer);
  await f.manager.remove(f.selected);
  assert.deepEqual(await fs.readFile(f.archive), f.buffer);
  assert.equal(await exists(f.overlay), false);
  assert.equal(await exists(f.backup), false);
});

test("genuine Alpha 6 can be removed, but edited rev. 2 bytes cannot be replaced or removed", async t => {
  const left = await fixture(t);
  await installAlpha6Fixture(left, { prepared: true });
  assert.equal((await left.scan()).status, "prepared");
  assert.equal((await left.scan()).updateAvailable, true);
  await left.manager.remove(left.selected);
  assert.deepEqual(await fs.readFile(left.archive), left.buffer);
  assert.equal(await exists(left.overlay), false);
  const tampered = await fixture(t);
  const { folder } = await installAlpha6Fixture(tampered);
  const leaf = path.join(folder, "panel.css");
  await fs.appendFile(leaf, "/* locally edited */");
  const content = await fs.readFile(leaf);
  assert.equal((await tampered.scan()).status, "conflict");
  await assert.rejects(() => tampered.manager.upgrade(tampered.selected), { code: "conflict" });
  await assert.rejects(() => tampered.manager.remove(tampered.selected), { code: "conflict" });
  assert.deepEqual(await fs.readFile(leaf), content);
  assert.deepEqual(await fs.readFile(tampered.backup), tampered.buffer);
});
