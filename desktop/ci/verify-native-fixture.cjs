"use strict";

// Real stock Electron, synthetic product/profile data. Never starts an actual Discord install.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { createFixture, snapshotPathTree, fileHash } = require("../test/native-patch-fixture.cjs");

const ELECTRON_VERSION = require("../package.json").devDependencies.electron;
const HOST_PRELOAD = 'require("electron").contextBridge.exposeInMainWorld("fixtureOriginalPreloader", { marker: "original-sandboxed-preload" });';
const HOST_SIBLING = 'module.exports = "original-relative-main";';
function fixtureHost() {
const { app, BrowserWindow, session } = require("electron");
const fs = require("node:fs"), path = require("node:path");
const report = process.env.DRAGONCORD_TEST_FIXTURE_REPORT;
const root = path.dirname(report);
app.setPath("userData", path.join(root,"userData"));
const relativeMain = require("./sibling.cjs");
const mainMetadata = { name: app.getName(), version: app.getVersion(), appPath: app.getAppPath(), relativeMain, mainFile: require.main?.filename };
app.whenReady().then(async () => {
    const s = session.defaultSession;
    // Test-only HTTPS interception. The test pages have their intended origins, but cannot go to the network.
    await s.protocol.handle("https", () => new Response("<!doctype html><meta charset=utf-8><title>Offline fixture</title><main id=host-fixture>Unmodified native host<div class=channelTextArea_fixture><div id=fixture-input contenteditable=true>Fixture editor</div></div></main>", {
        headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'none'; script-src 'none'; object-src 'none'; style-src 'none'; connect-src 'none'" }
    }));
    const win = new BrowserWindow({ show: false, webPreferences: {
        session: s, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true,
        preload: path.join(__dirname, "fixture-preload.cjs")
    }});
    const expectedPatch = process.env.DRAGONCORD_TEST_FIXTURE_PATCH === "true";
    const channel = process.env.DRAGONCORD_TEST_FIXTURE_CHANNEL;
    const origin = channel === "canary" ? "https://canary.discord.com" : "https://discord.com";
    const checks = [];
    async function probe(url, expected, label) {
        await win.loadURL(url);
        let snap;
        for (let attempt=0;attempt<(expected?60:8);attempt++) {
            await new Promise(resolve => setTimeout(resolve,80));
            snap = await win.webContents.executeJavaScript(`(() => {
                const addon = document.querySelector("#dragoncord-native-addon");
                const trigger = addon?.shadowRoot?.querySelector("[data-dc-native-trigger]") || addon?.querySelector("[data-dc-native-trigger]") || document.querySelector("[data-dc-native-trigger]");
                return { attached: !!addon, trigger: !!trigger, source: !!document.querySelector("#host-fixture"),
                    preload: window.fixtureOriginalPreloader?.marker, node: typeof window.require !== "undefined" || !!window.process }
            })()`);
            if (expected && snap.attached && snap.trigger) break;
        }
        if (!snap || snap.attached !== expected || !snap.source || snap.preload !== "original-sandboxed-preload" || snap.node) {
            throw new Error("Unexpected native fixture state " + label + ": " + JSON.stringify(snap));
        }
        if (expected) {
            if (!snap.trigger) throw new Error("Native panel trigger unavailable");
            const toggled = await win.webContents.executeJavaScript(`(() => {
                const addon = document.querySelector("#dragoncord-native-addon");
                const base = addon.shadowRoot || addon;
                const button = base.querySelector("[data-dc-native-trigger]") || document.querySelector("[data-dc-native-trigger]");
                const before = button.getAttribute("aria-expanded");
                button.click();
                const after = button.getAttribute("aria-expanded");
                const settings = Array.from(base.querySelectorAll("[data-dc-native-option]"));
                const editor = document.querySelector("#fixture-input");
                const caretBefore = getComputedStyle(editor).caretColor;
                const checkbox = base.querySelector('[data-dc-native-option="smooth"]');
                if (checkbox && !checkbox.checked) checkbox.click();
                const caretAfter = getComputedStyle(editor).caretColor;
                return { before, after, options: settings.length, caretBefore, caretAfter,
                    scopedPref: document.documentElement.hasAttribute("data-dc-native-smooth") };
            })()`);
            if (!toggled.options || toggled.after === toggled.before || !toggled.scopedPref ||
                toggled.caretBefore === toggled.caretAfter) throw new Error("Native controls did not apply exact scoped CSS: " + JSON.stringify(toggled));
        }
        checks.push(label);
    }
    await probe(origin + "/channels/@me", expectedPatch, "trusted channels view + existing native preload");
    await win.webContents.executeJavaScript("history.pushState({}, '', '/login')");
    await new Promise(resolve => setTimeout(resolve, 750));
    const onSpaLogin = await win.webContents.executeJavaScript("!!document.querySelector('#dragoncord-native-addon') || document.documentElement.hasAttribute('data-dc-native-smooth')");
    if (onSpaLogin) throw new Error("Native panel or style remained after transition to same-document login");
    checks.push("same-document login navigation cleaned up");
    await probe(origin + "/login", false, "login view is untouched");
    await probe("https://discord.com.invalid/channels/@me", false, "lookalike origin untouched");
    const wk = win.webContents.getLastWebPreferences();
    if (wk.sandbox !== true || wk.contextIsolation !== true || wk.nodeIntegration !== false || wk.webSecurity !== true) {
        throw new Error("Unexpected native host security flags");
    }
    fs.writeFileSync(report, JSON.stringify({ ok: true, checks, mainMetadata, expectedPatch, channel, electron: process.versions.electron, packaged: app.isPackaged }));
    app.exit(0);
}).catch(error => {
    fs.writeFileSync(report, JSON.stringify({ ok: false, error: String(error.message), mainMetadata }));
    app.exit(1);
});
}
const HOST_MAIN = "(" + fixtureHost.toString() + ")();";

async function obtainStockDistribution(scratch, supplied) {
    if (supplied) {
        const dir = await fs.realpath(supplied);
        const v = (await fs.readFile(path.join(dir, "version"), "utf8")).trim();
        assert.equal(v, ELECTRON_VERSION, "local test Electron version differs from lock");
        return dir;
    }
    // @electron/get's normal SHA-256 verification is enabled; exact Electron package version comes from app lock.
    const { downloadArtifact } = require("@electron/get");
    const { default: extract } = await import("@electron-internal/extract-zip");
    const zip = await downloadArtifact({ version: ELECTRON_VERSION, artifactName: "electron", platform: process.platform, arch: process.arch });
    const target = path.join(scratch, "stock-electron");
    await fs.mkdir(target);
    await extract(zip, { dir: target });
    const v = (await fs.readFile(path.join(target, "version"), "utf8")).trim();
    assert.equal(v, ELECTRON_VERSION, "downloaded Electron version differs from lock");
    return target;
}

function safeEnv(env) {
    // Whitelist only system and display values; isolate fixture configuration/data. No cloud, repo or account credentials.
    const allowed = /^(PATH|SystemRoot|WINDIR|COMSPEC|DISPLAY|WAYLAND_DISPLAY|XDG_RUNTIME_DIR|LD_LIBRARY_PATH|LANG|LC_ALL|APPIMAGE)$/i;
    return Object.fromEntries(Object.entries(env).filter(([key]) => allowed.test(key)));
}

async function launchFixture(exe, scratch, name, channel, patch, { safeMode = false } = {}) {
    const data = path.join(scratch, name);
    await fs.mkdir(data);
    const report = path.join(data, "report.json");
    const args = process.platform === "linux" ? ["--ozone-platform=headless", "--disable-gpu"] : ["--disable-gpu"];
    if (safeMode) args.push("--dragoncord-native-safe-mode");
    const env = {
        ...safeEnv(process.env), HOME: data, USERPROFILE: data, APPDATA: data, LOCALAPPDATA: data, TEMP: data, TMP: data, TMPDIR: data,
        DRAGONCORD_TEST_FIXTURE_REPORT: report, DRAGONCORD_TEST_FIXTURE_PATCH: String(patch), DRAGONCORD_TEST_FIXTURE_CHANNEL: channel,
    };
    const log = [];
    const result = await new Promise((resolve, reject) => {
        const child = spawn(exe, args, { cwd: path.dirname(exe), env, windowsHide: true });
        const timer = setTimeout(() => {
            child.kill(); // Only this disposable child, never detects or closes actual installed Discord.
            reject(new Error("Stock Electron native fixture did not finish in 35 seconds"));
        }, 35000);
        const add = chunk => { if (log.length < 20) log.push(String(chunk).slice(0,2000)); };
        child.stdout.on("data", add); child.stderr.on("data", add);
        child.once("error", err => { clearTimeout(timer); reject(err); });
        child.once("close", code => { clearTimeout(timer); resolve(code); });
    });
    let outcome;
    try { outcome = JSON.parse(await fs.readFile(report, "utf8")); }
    catch { throw new Error(`Fixture ${name} exit ${result} without report. ${log.join("\n")}`); }
    assert.equal(result, 0, `Fixture ${name}: ${outcome.error || "launch failed"}`);
    assert.equal(outcome.ok, true);
    assert.deepEqual(outcome.checks, ["trusted channels view + existing native preload", "same-document login navigation cleaned up", "login view is untouched", "lookalike origin untouched"]);
    assert.equal(outcome.electron, ELECTRON_VERSION);
    assert.equal(outcome.packaged, true);
    assert(path.normalize(outcome.mainMetadata.mainFile).endsWith(path.sep + "bundle.js"));
    assert.equal(outcome.mainMetadata.relativeMain, "original-relative-main");
    return outcome;
}

async function main() {
    const { createNativePatchManager } = require("../src/native-patch.cjs");
    const cleanup = [];
    try {
        const f = await createFixture({ after: callback => cleanup.push(callback) });
        const supplied = process.argv[2] || undefined;
        const stock = await obtainStockDistribution(f.root, supplied);
        const oldData = await snapshotPathTree(f.roamingAppData);
        for (const [channel, version] of [["stable", "1.0.9009"], ["canary", "1.0.9010"]]) {
            const host = await f.host({
                channel, version, metadata: { name: "discord", productName: undefined, version: undefined, main: "bundle.js" },
                files: { "bundle.js": HOST_MAIN, "fixture-preload.cjs": HOST_PRELOAD, "sibling.cjs": HOST_SIBLING },
            });
            await fs.cp(stock, host.versionDir, { recursive: true, force: false });
            // Keep the scanner's synthetic test PE separate from the actual stock Electron runtime.
            const stockExe = path.join(host.versionDir, process.platform === "win32" ? "electron.exe" : "electron");
            const exe = path.join(host.versionDir, process.platform === "win32" ? "dc-fixture.exe" : "dc-fixture");
            await fs.rename(stockExe, exe);

            const manager = createNativePatchManager({
                localAppData: f.localAppData, platform: "win32", trustedArchiveHashes: f.trustedArchiveHashes,
                // Synthetic exact hash, no genuine Discord signatures or actual user processes involved.
                verifyPublisher: async () => true, checkClosed: async () => true
            });
            const before = await snapshotPathTree(host.installDir);
            const hash = await fileHash(host.archive);
            const vanilla = await launchFixture(exe, f.root, channel + "-before", channel, false);
            const candidate = (await manager.scan()).find(item => item.channel === channel);
            assert.equal(candidate.status, "ready", `${channel} fixture missing: ${JSON.stringify(candidate)}`);
            assert.equal(candidate.version, version);
            await manager.apply({ channel, version });
            assert.equal((await manager.scan()).find(item => item.channel === channel).status, "patched");
            const patched = await launchFixture(exe, f.root, channel + "-patched", channel, true);
            assert.equal(patched.mainMetadata.name, vanilla.mainMetadata.name);
            assert.equal(patched.mainMetadata.version, vanilla.mainMetadata.version);
            await launchFixture(exe, f.root, channel + "-safe-mode", channel, false, { safeMode: true });
            await manager.remove({ channel, version });
            assert.equal(await fileHash(host.archive), hash);
            assert.deepEqual(await snapshotPathTree(host.installDir), before);
            await launchFixture(exe, f.root, channel + "-reverted", channel, false);
            console.log("Native fixture OK: " + channel + " / stock Electron " + patched.electron + " / original app, isolated UI, no change to protected origin and restored ASAR");
        }
        assert.deepEqual(await snapshotPathTree(f.roamingAppData), oldData);
    } finally { for (const fn of cleanup.reverse()) await fn(); }
}

module.exports = { HOST_MAIN, HOST_PRELOAD, HOST_SIBLING, launchFixture };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
