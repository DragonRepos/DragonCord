"use strict";

// Inert official Windows layout test for disposable GitHub runners ONLY.
// Downloads exact public vendor archives, verifies SHA-256 + Windows Authenticode,
// extracts two explicit filenames, applies/restores and compares bytes. Executes
// neither the installer nor any official Discord program. No personal data.
const assert = require("node:assert/strict");
const fs = require("node:fs");
const fsp = fs.promises;
const path = require("node:path");
const os = require("node:os");
const https = require("node:https");
const crypto = require("node:crypto");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { pipeline } = require("node:stream/promises");
const { Transform } = require("node:stream");
const unzipper = require("unzipper");
const { createNativePatchManager } = require("../src/native-patch.cjs");

const run = promisify(execFile);
const COMMON_ASAR = "f63872f24e127074ab56efbbae83274181f8401a9eeacfccd7a39f6323a7f760";
const FIXTURES = Object.freeze([
    {
        channel: "stable", name: "Discord", version: "1.0.9275", overlayStart: 197260, overlayBytes: 164175257,
        source: "https://stable.dl2.discordapp.net/distro/app/stable/win/x64/1.0.9275/DiscordSetup.exe",
        bytes: 164678072, setup: "03e2179416784ed9b181bec6dbc15ef8e451f2dfa69b2c81ebbb97dae7b892de",
        exe: "5b050701fefa4671331762540dbe76536a6e7c0505f7dac6c780934429cf2813",
    },
    {
        channel: "canary", name: "DiscordCanary", version: "1.0.1445", overlayStart: 197260, overlayBytes: 164220330,
        source: "https://canary.dl2.discordapp.net/distro/app/canary/win/x64/1.0.1445/DiscordCanarySetup.exe",
        bytes: 164723128, setup: "e164b14c01af51edad9b77fe8bcbd80419cbd1c70b9c729210f959e09406e2f2",
        exe: "507b4e2272efcdbd19cb2e2c9523677c00e418202899d332677d677a70353e25",
    },
]);

async function fileDigest(file) {
    const hash = crypto.createHash("sha256");
    for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
    return hash.digest("hex");
}
function exactly(max, expected, hash) {
    let count = 0;
    return new Transform({
        transform(chunk, _encoding, done) {
            count += chunk.length;
            if (count > max) return done(new Error("Fixture length exceeds its fixed bound"));
            hash?.update(chunk);
            done(null, chunk);
        },
        flush(done) {
            done(expected === undefined || count === expected ? null : new Error("Pinned fixture length does not match"));
        },
    });
}
async function download(fixture, dest) {
    const stream = await new Promise((resolve, reject) => {
        const req = https.get(fixture.source, { headers: { "User-Agent": "DragonCord-inert-layout-CI" }, timeout: 15000 }, response => {
            if (response.statusCode !== 200 || (response.headers["content-length"] !== undefined && Number(response.headers["content-length"]) !== fixture.bytes)) {
                response.resume(); reject(new Error("Unexpected status or size from pinned official CDN URL")); return;
            }
            resolve(response);
        });
        req.setTimeout(15000, () => req.destroy(new Error("Timed out reading pinned official fixture")));
        req.on("error", reject);
    });
    const hash = crypto.createHash("sha256");
    await pipeline(stream, exactly(fixture.bytes, fixture.bytes, hash), fs.createWriteStream(dest, { flags: "wx" }), { signal: AbortSignal.timeout(120000) });
    assert.equal(hash.digest("hex"), fixture.setup, "official installer SHA-256 changed");
}
async function assertOfficialCertificate(executable) {
    const ps = path.join(process.env.SystemRoot, "System32", "WindowsPowerShell", "v1.0", "powershell.exe");
    const cmd = [
        "$ErrorActionPreference = 'Stop';",
        "$s = Get-AuthenticodeSignature -LiteralPath $env:DC_NATIVE_VERIFY_FILE;",
        "if ($s.Status -ne 'Valid' -or -not $s.SignerCertificate) { throw 'Expected a Valid Windows Authenticode signature.' };",
        "$s.SignerCertificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName,$false);",
    ].join(" ");
    const { stdout } = await run(ps, ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", cmd], {
        timeout: 20000, maxBuffer: 8192, windowsHide: true, env: { ...process.env, DC_NATIVE_VERIFY_FILE: executable },
    });
    assert.match(stdout.trim(), /^discord,?\s+inc\.?$/i, "unexpected PE signer, fixture rejected");
}
async function sliceOverlay(file, offset, dest, length) {
    // The Setup EXE is a signed PE which embeds a ZIP in DATA/131/1033.
    // These are exact PE resource bounds for the pinned binaries, not a trailing ZIP.
    const { size } = await fsp.stat(file);
    const end = offset + length;
    assert(offset > 0 && length > 24 && end <= size, "official ZIP resource bounds changed");
    const fd = await fsp.open(file, "r");
    try {
        const first = Buffer.alloc(4), endRecord = Buffer.alloc(22);
        assert.equal((await fd.read(first, 0, first.length, offset)).bytesRead, first.length);
        assert.equal((await fd.read(endRecord, 0, endRecord.length, end - 22)).bytesRead, endRecord.length);
        assert.equal(first.readUInt32LE(0), 0x04034b50, "official ZIP resource header changed");
        assert.equal(endRecord.readUInt32LE(0), 0x06054b50, "official ZIP resource footer changed");
        assert.equal(endRecord.readUInt32LE(4), 0, "unexpected multidisk archive");
        assert.equal(endRecord.readUInt16LE(20), 0, "unexpected ZIP comment");
        assert.equal(endRecord.readUInt32LE(12) + endRecord.readUInt32LE(16) + 22, length, "unexpected central ZIP boundary");
    } finally { await fd.close(); }
    await pipeline(fs.createReadStream(file, { start: offset, end: end - 1 }), fs.createWriteStream(dest, { flags: "wx" }));
}

async function extractOnly(archive, wanted, forbidden) {
    // The pinned builder lock already contains unzipper. Never extract full archives or use an entry-derived path.
    const directory = await unzipper.Open.file(archive);
    assert(directory.files.length <= 2048, "Unexpected number of fixture entries");
    const found = new Set();
    for (const entry of directory.files) {
        const name = entry.path;
        if (forbidden?.(name)) throw new Error("Unexpected unpacked archive companion");
        if (!wanted.has(name)) continue;
        if (found.has(name)) throw new Error("Duplicate explicit fixture entry");
        const { file, cap } = wanted.get(name);
        if (entry.type !== "File" || entry.uncompressedSize < 1 || entry.uncompressedSize > cap) {
            throw new Error("Explicit fixture entry is oversized or not a file");
        }
        found.add(name);
        await pipeline(entry.stream(), exactly(cap, entry.uncompressedSize), fs.createWriteStream(file, { flags: "wx" }));
    }
    assert.equal(found.size, wanted.size, "Explicit fixture entries missing");
}

async function prepare(f, localAppData, scratch) {
    const dir = path.join(localAppData, f.name, "app-" + f.version);
    const resources = path.join(dir, "resources");
    await fsp.mkdir(resources, { recursive: true });
    const installer = path.join(scratch, f.name + "Setup.exe");
    await download(f, installer);
    await assertOfficialCertificate(installer);
    const exactPkg = f.name + "-" + f.version + "-full.nupkg";
    const overlay = path.join(scratch, f.name + ".squirrel.zip");
    const nupkg = path.join(scratch, exactPkg + ".zip");
    await sliceOverlay(installer, f.overlayStart, overlay, f.overlayBytes);
    await extractOnly(overlay, new Map([[exactPkg, { file: nupkg, cap: 180_000_000 }]]));
    const executable = path.join(dir, f.name + ".exe"), archive = path.join(resources, "app.asar");
    await extractOnly(nupkg, new Map([
        ["lib/net45/" + f.name + ".exe", { file: executable, cap: 350_000_000 }],
        ["lib/net45/resources/app.asar", { file: archive, cap: 50_000_000 }],
    ]), name => /\/app\.asar\.unpacked(?:\/|$)/i.test(name));
    await assertOfficialCertificate(executable);
    assert.equal(await fileDigest(executable), f.exe);
    assert.equal(await fileDigest(archive), COMMON_ASAR);
    return { executable, archive, resources };
}

async function report() {
    assert.equal(process.platform, "win32", "requires Windows");
    assert.equal(process.env.GITHUB_ACTIONS, "true", "inert official layout test is intentionally CI-only");
    assert.equal(process.env.RUNNER_OS, "Windows", "requires disposable Windows runner");
    const scratch = await fsp.mkdtemp(path.join(await fsp.realpath(os.tmpdir()), "dc-native-official-verified-"));
    const localAppData = path.join(scratch, "fixture-local");
    try {
        const m = createNativePatchManager({ localAppData });
        // Verify each independently to keep disk and download churn bounded.
        for (const f of FIXTURES) {
            const h = await prepare(f, localAppData, scratch);
            const current = (await m.scan()).find(r => r.channel === f.channel);
            assert.equal(current?.version, f.version);
            assert.equal(current?.status, "ready", current?.reason);
            await m.apply({ channel: f.channel, version: f.version });
            assert.equal((await m.scan()).find(r => r.channel === f.channel)?.status, "patched");
            assert.equal(await fileDigest(path.join(h.resources, "app.dragoncord-original.asar")), COMMON_ASAR);
            assert.equal(await fileDigest(h.executable), f.exe);
            await m.remove({ channel: f.channel, version: f.version });
            assert.equal(await fileDigest(h.archive), COMMON_ASAR);
            assert.equal(await fileDigest(h.executable), f.exe);
            assert.deepEqual(await fsp.readdir(h.resources), ["app.asar"], "unpatch left unexpected files");
            console.log("Pinned official " + f.channel + " " + f.version + ": Valid Authenticode, exact bytes and inert patch→restore pass (not executed).");
        }
    } finally { await fsp.rm(scratch, { recursive: true, force: true }); }
}

if (require.main === module) report().catch(error => { console.error(error.message); process.exitCode = 1; });
module.exports = { FIXTURES, sliceOverlay, extractOnly };
