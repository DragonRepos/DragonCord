"use strict";

// Disposable, synthetic fixtures only. No configuration or data from real Discord.
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const crypto = require("node:crypto");
const assert = require("node:assert/strict");

const CHANNEL_DIR = Object.freeze({ stable: "Discord", canary: "DiscordCanary" });
const CHANNEL_EXE = Object.freeze({ stable: "Discord.exe", canary: "DiscordCanary.exe" });
const FUSE_SENTINEL = Buffer.from("dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX", "ascii");

function fixtureExecutable({ integrity = false, onlyAsar = false, wireVersion = 1, duplicate = false, unknown = false } = {}) {
    // MZ/PE32+ marker and a read-only fuse-wire fixture. It is not an executable.
    const binary = Buffer.alloc(4096, 0);
    binary.write("MZ");
    binary.writeUInt32LE(128, 0x3c);
    binary.write("PE\0\0", 128, "ascii");
    binary.writeUInt16LE(0x8664, 132);
    binary.writeUInt16LE(1, 134);
    binary.writeUInt16LE(0xf0, 148);
    binary.writeUInt16LE(0x22, 150);
    binary.writeUInt16LE(0x20b, 152);
    if (!unknown) {
        const wire = Buffer.concat([FUSE_SENTINEL, Buffer.from([wireVersion, 8]), Buffer.from([49, 48, 49, 49, integrity ? 49 : 48, onlyAsar ? 49 : 48, 48, 49])]);
        wire.copy(binary, 768);
        if (duplicate) wire.copy(binary, 1536);
    }
    return binary;
}

function packASAR(files, { unpacked = [] } = {}) {
    const header = { files: {} };
    const data = [];
    let offset = 0;
    for (const [name, raw] of Object.entries(files)) {
        const bytes = Buffer.isBuffer(raw) ? raw : Buffer.from(raw);
        let cursor = header;
        const parts = name.split("/");
        for (const folder of parts.slice(0, -1)) cursor = cursor.files[folder] ??= {files:{}};
        if (unpacked.includes(name)) {
            cursor.files[parts.at(-1)] = { size: bytes.length, unpacked: true };
        } else {
            cursor.files[parts.at(-1)] = { size: bytes.length, offset: String(offset) };
            data.push(bytes);
            offset += bytes.length;
        }
    }
    const headerText = Buffer.from(JSON.stringify(header), "utf8");
    const alignedLength = (headerText.length + 3) & ~3;
    const pickle = Buffer.alloc(8 + alignedLength);
    pickle.writeUInt32LE(4 + alignedLength, 0);
    pickle.writeUInt32LE(headerText.length, 4);
    headerText.copy(pickle, 8);
    const prefix = Buffer.alloc(8);
    prefix.writeUInt32LE(4, 0);
    prefix.writeUInt32LE(pickle.length, 4);
    return Buffer.concat([prefix, pickle, ...data]);
}

async function makeHost(root, {
    channel = "stable", version = "1.0.9009", fuse, metadata, files, unpacked = [], incomplete = false, existingDir, existingBackup = false,
} = {}) {
    assert(Object.hasOwn(CHANNEL_DIR, channel), "Unknown fixture channel");
    assert(/^\d+\.\d+\.\d+$/.test(version), "Unsafe fixture version");
    const installDir = path.join(root.localAppData, CHANNEL_DIR[channel]);
    const versionDir = path.join(installDir, `app-${version}`);
    const resources = path.join(versionDir, "resources");
    await fs.mkdir(resources, { recursive: true });
    const executable = path.join(versionDir, CHANNEL_EXE[channel]);
    const archive = path.join(resources, "app.asar");
    const originalMetadata = {
        name: channel === "canary" ? "discordcanary" : "discord",
        productName: channel === "canary" ? "Discord Canary" : "Discord",
        version,
        main: "app_bootstrap/index.js",
        ...metadata,
    };
    const archiveFiles = {
        "package.json": JSON.stringify(originalMetadata),
        "app_bootstrap/index.js": 'globalThis.fixtureOriginalMain = true; require("./sibling");',
        "app_bootstrap/sibling.js": 'module.exports = "original relative module";',
        ...files,
    };
    await fs.writeFile(path.join(installDir, "Update.exe"), "synthetic Squirrel marker");
    await fs.writeFile(executable, fixtureExecutable(fuse));
    await fs.writeFile(archive, incomplete ? "incomplete download" : packASAR(archiveFiles, { unpacked }));
    for (const name of unpacked) {
        const dest = path.resolve(archive + ".unpacked", name);
        assert(dest.startsWith(archive + ".unpacked" + path.sep));
        await fs.mkdir(path.dirname(dest), { recursive: true });
        await fs.writeFile(dest, archiveFiles[name]);
    }
    if (existingDir) {
        const target = path.join(resources, "app");
        await fs.mkdir(target);
        await fs.writeFile(path.join(target, "other-mod.json"), JSON.stringify(existingDir));
    }
    if (existingBackup) await fs.writeFile(path.join(resources, "app.dragoncord-original.asar"), "not owned by fixture installer");
    return { channel, version, installDir, versionDir, resources, executable, archive, originalMetadata };
}

async function createFixture(t) {
    const root = await fs.mkdtemp(path.join(await fs.realpath(os.tmpdir()), "dc-native-qa-"));
    t.after(() => fs.rm(root, { recursive: true, force: true }));
    const localAppData = path.join(root, "local");
    const roamingAppData = path.join(root, "roaming");
    await fs.mkdir(localAppData);
    await fs.mkdir(roamingAppData);
    for (const name of ["discord", "discordcanary"]) {
        await fs.mkdir(path.join(roamingAppData, name));
        await fs.writeFile(path.join(roamingAppData, name, "synthetic-profile.txt"), `do not touch ${name} data`);
    }
    const paths = { root, localAppData, roamingAppData };
    const trustedArchiveHashes = new Set();
    return { ...paths, trustedArchiveHashes, async host(opts) {
        const h = await makeHost(paths, opts);
        if (!opts?.incomplete) trustedArchiveHashes.add(await fileHash(h.archive));
        return h;
    } };
}

async function fileHash(file) {
    const data = await fs.readFile(file);
    return crypto.createHash("sha256").update(data).digest("hex");
}

async function snapshotPathTree(root) {
    const result = {};
    async function visit(relative = "") {
        for (const name of (await fs.readdir(path.join(root, relative))).sort()) {
            const child = path.join(relative, name);
            const target = path.join(root, child);
            const info = await fs.lstat(target);
            if (info.isSymbolicLink()) result[child] = "link:" + await fs.readlink(target);
            else if (info.isDirectory()) { result[child] = "dir"; await visit(child); }
            else if (info.isFile()) result[child] = "sha256:" + await fileHash(target);
        }
    }
    await visit();
    return result;
}

// Exact Alpha 5 (a89f1a2f) and Alpha 6 (7239bcff) payloads, test-only and not packaged.
async function installPriorFixture(host, { prepared = false, revision } = {}) {
    if (![1, 2].includes(revision)) throw new Error("Unrecognized prior fixture revision");
    const { readDiscordPackage } = require("../src/native-patch.cjs");
    const { channel, version, resources, archive } = host;
    const folder = path.join(resources, "app");
    const backup = path.join(resources, "app.dragoncord-original.asar");
    const spec = await readDiscordPackage(archive);
    const original = { bytes: (await fs.stat(archive)).size, sha256: await fileHash(archive) };
    await fs.mkdir(folder);
    for (const name of ["bootstrap.cjs", "panel.js", "panel.css"]) {
        await fs.copyFile(path.join(__dirname, "fixtures", "native-rev" + revision, name), path.join(folder, name));
    }
    await fs.writeFile(path.join(folder, "package.json"), JSON.stringify({
        name: spec.name, ...(spec.productName ? { productName: spec.productName } : {}),
        ...(spec.version ? { version: spec.version } : {}), main: "bootstrap.cjs", private: true,
    }) + "\n");
    await fs.writeFile(path.join(folder, "dragoncord-native.json"), JSON.stringify({
        owner: "DragonCord.NativeAddOn", schema: 1, payloadRevision: revision, channel, version, package: spec, original,
    }) + "\n");
    await fs.link(archive, backup);
    if (!prepared) await fs.unlink(archive);
    return { folder, backup };
}

const installAlpha5Fixture = (host, opts) => installPriorFixture(host, { ...opts, revision: 1 });
const installAlpha6Fixture = (host, opts) => installPriorFixture(host, { ...opts, revision: 2 });
module.exports = { createFixture, makeHost, fixtureExecutable, fileHash, snapshotPathTree, packASAR, installAlpha5Fixture, installAlpha6Fixture };
