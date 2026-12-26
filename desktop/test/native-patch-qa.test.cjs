"use strict";

const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { createFixture, fixtureExecutable, fileHash, snapshotPathTree } = require("./native-patch-fixture.cjs");
const { createNativePatchManager, parseFuseWire, readDiscordPackage } = require("../src/native-patch.cjs");

const backupName = "app.dragoncord-original.asar";
const byChannel = (result, channel) => result.find(candidate => candidate.channel === channel);
const options = Object.freeze({ checkClosed: async () => true, verifyPublisher: async () => true });

function manager(fixture, overrides = {}) {
    return createNativePatchManager({ localAppData: fixture.localAppData, platform: "win32", trustedArchiveHashes: fixture.trustedArchiveHashes, ...options, ...overrides });
}

const selection = host => ({ channel: host.channel, version: host.version });
const status = async (m, channel) => byChannel(await m.scan(), channel)?.status;

async function expectRefusal(m, action, selected) {
    // All rejected operations must report either an exception or an explicit failure, never a successful mutation.
    const result = await m[action](selected).catch(error => ({ ok: false, error }));
    assert(result && (result.ok === false || result.success === false), `${action} unexpectedly accepted invalid or unsafe input`);
    return result;
}

test("detects stable/Canary independently, compares numeric versions, never selects incomplete update", async t => {
    const f = await createFixture(t);
    const old = await f.host({ channel: "stable", version: "1.0.9" });
    const stable = await f.host({ channel: "stable", version: "1.0.10" });
    const canary = await f.host({ channel: "canary", version: "1.0.51" });
    const incomplete = await f.host({ channel: "stable", version: "1.0.100", incomplete: true });
    await fs.unlink(incomplete.executable);
    const m = manager(f);
    const scanned = await m.scan();
    assert.equal(byChannel(scanned, "stable").version, stable.version);
    assert.equal(byChannel(scanned, "stable").status, "ready");
    assert.equal(byChannel(scanned, "canary").version, canary.version);
    assert.equal(byChannel(scanned, "canary").status, "ready");
    const untouched = await snapshotPathTree(old.resources);
    await expectRefusal(m, "apply", selection(old));
    assert.deepEqual(await snapshotPathTree(old.resources), untouched);
});

test("explicit Stable apply/re-apply/remove is idempotent and restores byte-identical ASAR, EXE, data, and Canary", async t => {
    const f = await createFixture(t);
    const stable = await f.host({ channel: "stable", version: "1.0.18" });
    const canary = await f.host({ channel: "canary", version: "1.0.19" });
    const m = manager(f);
    const stableOriginal = await snapshotPathTree(stable.installDir);
    const canaryOriginal = await snapshotPathTree(canary.installDir);
    const profileOriginal = await snapshotPathTree(f.roamingAppData);
    const originalHash = await fileHash(stable.archive);
    await m.apply(selection(stable));
    assert.equal(await status(m, "stable"), "patched");
    assert.equal(await status(m, "canary"), "ready");
    const backup = path.join(stable.resources, backupName);
    assert.equal(await fileHash(backup), originalHash);
    await assert.rejects(fs.lstat(stable.archive), { code: "ENOENT" });
    assert.equal(await fileHash(stable.executable), stableOriginal[path.join(`app-${stable.version}`, "Discord.exe")].slice(7));
    const once = await snapshotPathTree(stable.installDir);
    await m.apply(selection(stable));
    assert.deepEqual(await snapshotPathTree(stable.installDir), once);
    assert.deepEqual(await snapshotPathTree(canary.installDir), canaryOriginal);
    assert.deepEqual(await snapshotPathTree(f.roamingAppData), profileOriginal);
    await m.remove(selection(stable));
    assert.equal(await status(m, "stable"), "ready");
    await m.remove(selection(stable));
    assert.deepEqual(await snapshotPathTree(stable.installDir), stableOriginal);
    assert.deepEqual(await snapshotPathTree(canary.installDir), canaryOriginal);
    assert.deepEqual(await snapshotPathTree(f.roamingAppData), profileOriginal);
});

test("Canary channel selection never mutates Stable and checked running status is fail-closed", async t => {
    const f = await createFixture(t);
    const stable = await f.host({ channel: "stable", version: "1.0.18" });
    const canary = await f.host({ channel: "canary", version: "1.0.19" });
    let closed = false;
    const m = manager(f, { checkClosed: async () => closed });
    const before = await snapshotPathTree(f.root);
    await expectRefusal(m, "apply", selection(canary));
    assert.deepEqual(await snapshotPathTree(f.root), before);
    closed = true;
    await m.apply(selection(canary));
    assert.equal(await status(m, "canary"), "patched");
    assert.equal(await status(m, "stable"), "ready");
    const patched = await snapshotPathTree(f.root);
    closed = false;
    await expectRefusal(m, "remove", selection(canary));
    assert.deepEqual(await snapshotPathTree(f.root), patched);
    closed = true;
    await m.remove(selection(canary));
    assert.deepEqual(await snapshotPathTree(f.root), before);
    assert.equal(await status(m, "stable"), "ready");
});

test("refuses fake publisher and unexpected ASAR package identity or untrusted entry path", async t => {
    const f = await createFixture(t);
    const stable = await f.host({ channel: "stable" });
    const canary = await f.host({ channel: "canary", metadata: { name: "unrelated", main: "../outside.js" } });
    const before = await snapshotPathTree(f.root);
    const m = manager(f, { verifyPublisher: async () => false });
    await expectRefusal(m, "apply", selection(stable));
    await expectRefusal(manager(f), "apply", selection(canary));
    assert.deepEqual(await snapshotPathTree(f.root), before);
    const pkg = await readDiscordPackage(stable.archive);
    assert(pkg, "valid packed fixture metadata should be readable");
});

test("refuses a pre-existing non-DragonCord patch and orphan/unknown backup without modifying either", async t => {
    const f = await createFixture(t);
    const stable = await f.host({ channel: "stable", existingDir: { who: "third party" } });
    const canary = await f.host({ channel: "canary", existingBackup: true });
    const before = await snapshotPathTree(f.root);
    const m = manager(f);
    for (const host of [stable, canary]) {
        assert.equal(await status(m, host.channel), "conflict");
        await expectRefusal(m, "apply", selection(host));
        await expectRefusal(m, "remove", selection(host));
    }
    assert.deepEqual(await snapshotPathTree(f.root), before);
});

test("refuses unknown, protected or ambiguous fuse policy and fully preserves archive", async t => {
    assert(parseFuseWire(fixtureExecutable()), "readable fixture fuse policy");
    for (const [label, fuse] of Object.entries({ integrity: { integrity: true }, asarOnly: { onlyAsar: true }, unknown: { unknown: true }, future: { wireVersion: 17 }, duplicate: { duplicate: true } })) {
        await t.test(label, async st => {
            const f = await createFixture(st);
            const stable = await f.host({ fuse });
            const before = await snapshotPathTree(f.root);
            const m = manager(f);
            assert.equal(await status(m, "stable"), "unsupported");
            await expectRefusal(m, "apply", selection(stable));
            assert.deepEqual(await snapshotPathTree(f.root), before);
        });
    }
});

test("refuses unpacked app.asar companions without disturbing them", async t => {
    const f = await createFixture(t);
    const stable = await f.host({ files: { "native/module.dat": "genuine saved original native data" }, unpacked: ["native/module.dat"] });
    const before = await snapshotPathTree(f.root);
    const m = manager(f);
    assert.equal(await status(m, "stable"), "unsupported");
    await expectRefusal(m, "apply", selection(stable));
    assert.deepEqual(await snapshotPathTree(f.root), before);
});

test("unsafe explicit channel/version, junction or redirected resources never modify fixture files outside target", async t => {
    const f = await createFixture(t);
    const stable = await f.host({});
    const canary = await f.host({ channel: "canary" });
    const before = await snapshotPathTree(f.root);
    const m = manager(f);
    await expectRefusal(m, "apply", { channel: "../Canary", version: stable.version });
    await expectRefusal(m, "apply", { channel: "stable", version: "../app-1.0.9009" });
    await expectRefusal(m, "remove", { channel: "stable", version: "1.0.0" });
    assert.deepEqual(await snapshotPathTree(f.root), before);

    // Directory junction on Windows does not require the symlink privilege.
    const displaced = stable.resources + ".before";
    await fs.rename(stable.resources, displaced);
    await fs.symlink(canary.resources, stable.resources, process.platform === "win32" ? "junction" : "dir");
    const reparseSetup = await snapshotPathTree(f.root);
    assert.notEqual(await status(m, "stable"), "ready");
    await expectRefusal(m, "apply", selection(stable));
    assert.deepEqual(await snapshotPathTree(f.root), reparseSetup);
});

test("a later complete Discord version is reported without silently patching it; owned stale patch remains removable", async t => {
    const f = await createFixture(t);
    const first = await f.host({ version: "1.0.18", metadata: { version: undefined } });
    const m = manager(f);
    const firstOriginal = await snapshotPathTree(first.versionDir);
    await m.apply(selection(first));
    const next = await f.host({ version: "1.0.19", metadata: { version: undefined } });
    const unmodifiedNew = await snapshotPathTree(next.versionDir);
    const record = byChannel(await m.scan(), "stable");
    assert.equal(record.version, next.version);
    assert.equal(record.status, "ready");
    assert(record.recovery.some(owned => owned.version === first.version && owned.status === "patched"), "old owned patch should be recoverable");
    assert.deepEqual(await snapshotPathTree(next.versionDir), unmodifiedNew);
    await expectRefusal(m, "apply", selection(first));
    await m.remove(selection(first));
    assert.deepEqual(await snapshotPathTree(first.versionDir), firstOriginal);
    assert.deepEqual(await snapshotPathTree(next.versionDir), unmodifiedNew);
});

test("uninstall refuses altered patch contents and does not erase unknown files", async t => {
    const f = await createFixture(t);
    const stable = await f.host({});
    const m = manager(f);
    await m.apply(selection(stable));
    await fs.writeFile(path.join(stable.resources, "app", "unexpected.txt"), "not created by DragonCord");
    const before = await snapshotPathTree(f.root);
    await expectRefusal(m, "remove", selection(stable));
    assert.deepEqual(await snapshotPathTree(f.root), before);
});

test("a newer malformed complete-looking installation refuses both the newer and older version", async t => {
    const f = await createFixture(t);
    const old = await f.host({ version: "1.0.101" });
    const newBad = await f.host({ version: "1.0.102", incomplete: true });
    const before = await snapshotPathTree(f.root);
    const m = manager(f);
    const stable = byChannel(await m.scan(), "stable");
    assert.equal(stable.version, newBad.version);
    assert.notEqual(stable.status, "ready");
    await expectRefusal(m, "apply", selection(old));
    await expectRefusal(m, "apply", selection(newBad));
    assert.deepEqual(await snapshotPathTree(f.root), before);
});

test("interrupted final activation retains original boot and can be reverted", async t => {
    const f = await createFixture(t);
    const stable = await f.host({});
    const before = await snapshotPathTree(f.root);
    const hash = await fileHash(stable.archive);
    const m = manager(f);
    const unlink = fs.unlink;
    let rolled = false;
    fs.unlink = async (target, ...args) => {
        if (target === stable.archive && !rolled) { rolled = true; throw Object.assign(new Error("synthetic busy fixture"), { code: "EBUSY" }); }
        return unlink.call(fs, target, ...args);
    };
    try {
        await expectRefusal(m, "apply", selection(stable));
    } finally { fs.unlink = unlink; }
    assert.equal(rolled, true);
    assert.equal(await fileHash(stable.archive), hash);
    assert.equal(await status(m, "stable"), "prepared");
    await m.remove(selection(stable));
    assert.deepEqual(await snapshotPathTree(f.root), before);
});

test("existing desktop-core mod is detected even if original app.asar is otherwise valid", async t => {
    const f = await createFixture(t);
    const stable = await f.host({});
    const modDir = path.join(stable.versionDir, "modules", "discord_desktop_core-1", "discord_desktop_core");
    await fs.mkdir(modDir, { recursive: true });
    await fs.writeFile(path.join(modDir, "index.js"), "// known Vencord marker in inert test fixture");
    const m = manager(f);
    const before = await snapshotPathTree(f.root);
    assert.equal(await status(m, "stable"), "conflict");
    await expectRefusal(m, "apply", selection(stable));
    assert.deepEqual(await snapshotPathTree(f.root), before);
});

test("an unsigned altered/unrecognized ASAR remains unsupported despite the executable publisher check", async t => {
    const f = await createFixture(t);
    const stable = await f.host({});
    // Harmless appended bytes preserve the archive's package structure but invalidate the known-stock hash.
    await fs.appendFile(stable.archive, "changed-fixture-bytes");
    const m = manager(f);
    const before = await snapshotPathTree(f.root);
    assert.equal(await status(m, "stable"), "unsupported");
    await expectRefusal(m, "apply", selection(stable));
    assert.deepEqual(await snapshotPathTree(f.root), before);
});
