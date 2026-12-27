"use strict";

// Real stock Electron, synthetic product/profile data. Never starts an actual Discord install.
const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const path = require("node:path");
const { spawn } = require("node:child_process");
const { createFixture, snapshotPathTree, fileHash, installAlpha5Fixture, installAlpha6Fixture } = require("../test/native-patch-fixture.cjs");

const ELECTRON_VERSION = require("../package.json").devDependencies.electron;
const HOST_PRELOAD = 'require("electron").contextBridge.exposeInMainWorld("fixtureOriginalPreloader", { marker: "original-sandboxed-preload" });';
const HOST_SIBLING = 'module.exports = "original-relative-main";';
function fixtureSettings(kind) {
    const user = kind !== "guild";
    const close = '<button type="button" class="closeButton_fixture" data-fixture-close>Cerrar</button>';
    const tabs = `<button type="button" aria-controls="${user ? 'my-account' : 'overview'}-tab" data-fixture-tab>Native tab</button><button type="button" aria-controls="display-tab" data-fixture-tab>Appearance</button>`;
    const content = '<div id="fixture-native-content"><button type="button">Host form control</button><p>Unchanged native settings.</p></div>';
    if (kind.startsWith("modern")) {
        const title = `<div class="contentHeader_3Rvb29">Native title ${close}</div>`;
        const header = `<div class="fixture-header-wrapper">${title}<div class="fixture-header-toolbar"><button type="button">Native header action</button></div></div>`;
        const pane = kind === "modern-sibling" ? `${title}<div class="content_3Rvb29">${content}</div>` : `<div class="content_3Rvb29">${header}${content}</div>`;
        const navSuffix = kind === "modern-unknown" ? "unrelated" : "cR4ic2";
        return `<div class="outerContainer__F9ieB" data-fixture-settings><div role="dialog" class="modal__F9ieB"><div class="modalContent__F9ieB"><div class="modalContentInner__F9ieB"><div class="sidebar_cR4ic2"><div class="fixedContent_cR4ic2"><input aria-label="Buscar ajustes"></div><nav class="nav_${navSuffix}"><div class="section_cR4ic2">${tabs}</div></nav></div><div class="contentContainer_fixture">${pane}</div></div></div></div></div>`;
    }
    return `<div class="standardSidebarView_jnk11m" data-fixture-settings><aside class="sidebarRegion_jnk11m"><div class="sidebarRegionScroller_jnk11m"><nav class="sidebar_jnk11m" ${user ? 'id="user-settings" aria-label="USER_SETTINGS"' : 'aria-label="GUILD_SETTINGS"'}>${tabs}</nav></div></aside><div class="contentRegion_jnk11m"><div class="contentRegionScroller_jnk11m"><div class="contentColumn_jnk11m">${content}</div>${close}</div></div></div>`;
}
function fixtureHost() {
const { app, BrowserWindow, session } = require("electron");
const fs = require("node:fs"), path = require("node:path");
const report = process.env.DRAGONCORD_TEST_FIXTURE_REPORT;
const root = path.dirname(report);
const profile = process.env.DRAGONCORD_TEST_FIXTURE_USER_DATA || path.join(root, "userData");
app.setPath("userData", profile);
const relativeMain = require("./sibling.cjs");
const mainMetadata = { name: app.getName(), version: app.getVersion(), appPath: app.getAppPath(), relativeMain, mainFile: require.main?.filename };
app.whenReady().then(async () => {
    const s = session.defaultSession;
    // Test-only HTTPS interception. The test pages have their intended origins, but cannot go to the network.
    await s.protocol.handle("https", () => new Response("<!doctype html><meta charset=utf-8><title>Offline fixture</title><main id=host-fixture>Unmodified native host<div class=channelTextArea_fixture><div id=fixture-input contenteditable=true>Fixture editor</div></div></main>", {
        headers: { "content-type": "text/html; charset=utf-8", "content-security-policy": "default-src 'none'; script-src 'none'; object-src 'none'; style-src 'none'; connect-src 'none'" }
    }));
    const win = new BrowserWindow({ show: false, width: 1000, height: 780, webPreferences: {
        session: s, sandbox: true, contextIsolation: true, nodeIntegration: false, webSecurity: true,
        preload: path.join(__dirname, "fixture-preload.cjs")
    }});
    const mode = process.env.DRAGONCORD_TEST_FIXTURE_PATCH;
    const persisted = process.env.DRAGONCORD_TEST_FIXTURE_PERSISTED || "genesis";
    const expectedPatch = mode !== "none";
    const channel = process.env.DRAGONCORD_TEST_FIXTURE_CHANNEL;
    const origin = channel === "canary" ? "https://canary.discord.com" : "https://discord.com";
    const checks = [];
    const exec = js => win.webContents.executeJavaScript(js);
    async function eventually(check, label) {
        let value;
        for (let attempt = 0; attempt < 75; attempt++) {
            value = await exec(check);
            if (value) return;
            await new Promise(resolve => setTimeout(resolve, 64));
        }
        throw new Error("Unmet fixture condition: " + label);
    }
    const uiAbsent = `!document.querySelector('#dragoncord-native-addon,#dc-native-settings-button,[data-dc-native-trigger],[data-dc-native-hide-host-settings]')`;
    const settingsAbsent = uiAbsent + ` && !document.documentElement.hasAttribute('data-dc-native-palette')`;
    const addLayout = kind => exec(`document.body.insertAdjacentHTML('beforeend', ${JSON.stringify(fixtureSettings(kind))})`);
    const removeLayout = () => exec(`document.querySelector('[data-fixture-settings]')?.remove()`);
    const openCenter = () => exec(`document.getElementById('dc-native-settings-button').click()`);
    const nativeVisible = `document.querySelector('#fixture-native-content')?.getClientRects().length > 0`;
    const hostCSS = '#host-fixture{height:150px} [data-fixture-settings]{display:flex;align-items:flex-start;height:640px} .modalContentInner__F9ieB{display:flex;height:640px} .sidebar_jnk11m,.sidebar_cR4ic2{width:190px} .contentRegion_jnk11m,.contentContainer_fixture{min-width:0;width:min(650px,calc(100vw - 210px))}.contentRegionScroller_jnk11m{max-height:640px;overflow:auto}';
    async function verifyIsolation(url) {
        await win.loadURL(url);
        const snap = await exec(`({source:!!document.querySelector('#host-fixture'),preload: window.fixtureOriginalPreloader?.marker,node: typeof window.require !== 'undefined' || !!window.process})`);
        if (!snap.source || snap.preload !== "original-sandboxed-preload" || snap.node) throw new Error("Original preload or sandbox changed: " + JSON.stringify(snap));
    }
    await verifyIsolation(origin + "/channels/@me");
    // Background-window runners can report a 1px compositor size on first load.
    win.setContentSize(1000, 780);
    await eventually('innerWidth >= 900 && innerHeight >= 600', 'desktop-sized Electron viewport');
    await win.webContents.insertCSS(hostCSS);
    if (mode === "alpha5") {
        await eventually(`!!document.querySelector('[data-dc-native-trigger]')`, "Alpha 5 starts with original floating entry");
        const old = await exec(`(() => {
            document.querySelector('[data-dc-native-trigger]').click();
            const select = document.querySelector('[data-dc-native-option="palette"]');
            select.value = 'eclipse'; select.dispatchEvent(new Event('change', {bubbles:true}));
            document.querySelector('[data-dc-native-option="smooth"]').click();
            return JSON.parse(localStorage.getItem('dragoncord.native.appearance.v1'));
        })()`);
        if (old?.palette !== "eclipse" || old?.smooth !== true) throw new Error("Could not save legacy Alpha 5 visual preferences");
        checks.push("exact Alpha 5 payload saved local settings");
    } else if (mode === "alpha6") {
        await addLayout("modern");
        await eventually(`!!document.querySelector('#dc-native-settings-button')`, "Alpha 6 native settings entry");
        await openCenter();
        const old = await exec(`(() => {
            document.querySelector('[data-dc-native-option="palette"][value="eclipse"]').click();
            document.querySelector('[data-dc-native-option="smooth"]').click();
            return JSON.parse(localStorage.getItem('dragoncord.native.appearance.v1'));
        })()`);
        if (old?.palette !== "eclipse" || old?.smooth !== true) throw new Error("Could not save legacy Alpha 6 preferences");
        checks.push("exact Alpha 6 payload saved local settings");
    } else if (mode === "current") {
        await eventually(`document.documentElement.dataset.dcNativePalette === ${JSON.stringify(persisted)}`, "isolated saved/latest preference active");
        if (!(await exec(uiAbsent))) throw new Error("A floating entry was rendered in channels");
        await exec(`document.dispatchEvent(new KeyboardEvent('keydown',{code:'KeyD',altKey:true,shiftKey:true,bubbles:true}))`);
        if (!(await exec(uiAbsent))) throw new Error("Shortcut opened a floating panel outside user settings");
        for (const foreign of ["guild", "modern-unknown"]) {
            await addLayout(foreign);
            await new Promise(resolve => setTimeout(resolve, 550));
            if (!(await exec(uiAbsent))) throw new Error("Foreign settings accepted: " + foreign);
            await removeLayout();
        }
        // Both independently recognized settings layouts, both tested in the patched official-origin fixture.
        for (const kind of ["legacy", "modern", "modern-sibling"]) {
            await addLayout(kind);
            await eventually(`document.querySelectorAll('#dc-native-settings-button').length === 1`, kind + " sidebar entry");
            if (!(await exec(`document.querySelector('#dc-native-settings-button').closest('[data-fixture-settings]') && ${nativeVisible}`))) throw new Error("Entry outside settings or host content changed before clicking");
            await openCenter();
            const shown = await exec(`(() => {
                const panel = document.querySelector('#dragoncord-native-addon');
                const nav = document.querySelector('#dc-native-settings-button');
                const active = panel.querySelector('[data-dc-native-option="palette"]:checked');
                const hero = panel.querySelector('.dc-native-hero').getBoundingClientRect();
                const restore = getComputedStyle(panel.querySelector('.dc-native-restore'));
                return {heroVisible: hero.top >= -3 && hero.bottom <= innerHeight + 3, buttonAppearance: restore.appearance,
                  shown: !panel.hidden && !!panel.getClientRects().length, inSettings: !!panel.closest('[data-fixture-settings]'),
                  title: document.activeElement?.id, expanded: nav.getAttribute('aria-expanded'), nativeHidden: !(${nativeVisible}),
                  closeVisible: !!document.querySelector('[data-fixture-close]').getClientRects().length,
                  neutralLabel: panel.querySelector('h1')?.textContent, hasMark: !!panel.querySelector('.dc-native-logo svg path'),
                  controls: panel.querySelectorAll('[data-dc-native-option][role=switch]').length, palette: active?.value };
            })()`);
            if (!shown.shown || !shown.inSettings || shown.title !== 'dc-native-title' || shown.expanded !== 'true' ||
                !shown.nativeHidden || !shown.closeVisible || !shown.heroVisible || shown.buttonAppearance !== 'none' || !shown.hasMark || shown.neutralLabel !== 'DragonCord' || shown.controls !== 4) {
                throw new Error('Bad ' + kind + ' settings integration ' + JSON.stringify(shown));
            }
            if (kind === "legacy" && shown.palette !== persisted) throw new Error("Appearance preference lost after patch update/restart");
            if (kind === "modern") {
                const tab = key => exec(`document.querySelector('[data-dc-native-route="${key}"]').click()`);
                const activePage = key => `document.querySelector('[data-dc-native-route="${key}"]').getAttribute('aria-current') === 'page' &&
                  document.querySelector('[data-dc-native-page="${key}"]').getClientRects().length > 0`;
                await exec(`document.querySelector('.dc-native-primary').click()`);
                await eventually(activePage("studio") + " && document.activeElement?.textContent === 'DragonUI Studio'", "home opens and focuses DragonUI");
                const readGrid = `getComputedStyle(document.querySelector('.dc-native-grid')).gridTemplateColumns.split(' ').length`;
                win.setContentSize(1000, 780);
                await eventually(readGrid + " === 2", "native studio has two columns at desktop width");
                win.setContentSize(565, 760);
                await eventually(readGrid + " === 1 && document.getElementById('dragoncord-native-addon').scrollWidth <= document.getElementById('dragoncord-native-addon').clientWidth + 1", "native studio reflows without horizontal overflow");
                win.setContentSize(1000, 780);
                await eventually(readGrid + " === 2", "native studio restores two columns");
                await exec(`document.querySelector('[data-dc-native-option="palette"][value="eclipse"]').click();
                    const motion = document.querySelector('input[data-dc-native-motion]'); if (motion.checked) motion.click()`);
                await eventually(`document.getElementById('dragoncord-native-addon').dataset.dcNativeSkin === 'eclipse'
                  && document.documentElement.dataset.dcNativePalette === 'eclipse'
                  && document.getElementById('dragoncord-native-addon').dataset.dcNativeMotion === 'off'
                  && getComputedStyle(document.querySelector('[data-dc-native-page="studio"]')).animationName === 'none'`, "live theme mock and motion preference");
                await tab("home");
                await exec(`document.querySelector('[data-dc-native-profile="focus"]').click()`);
                await eventually(`document.querySelector('[data-dc-native-profile="focus"]').getAttribute('aria-pressed') === 'true'
                    && document.documentElement.dataset.dcNativePalette === 'glacier'
                    && !document.documentElement.hasAttribute('data-dc-native-media')`, "focus preset and no hidden attachments");
                const snapshot = await exec(`localStorage.getItem('dragoncord.native.appearance.v1')`);
                await tab("effects");
                await exec(`const search = document.querySelector('#dragoncord-native-addon input[type=search]');
                    search.value = 'nitro'; search.dispatchEvent(new Event('input',{bubbles:true}));`);
                const visibleEffects = `[...document.querySelectorAll('.dc-native-effect-tile')].filter(row => row.getClientRects().length).length`;
                await eventually(`document.querySelector('.dc-native-filter-count').textContent === '1 efecto visible'
                    && ${visibleEffects} === 1
                    && document.querySelector('[data-dc-native-option="promo"]').closest('label').getClientRects().length > 0`, "effects filter by plugin name");
                await exec(`document.querySelector('.dc-native-filter-toggle').click();
                    document.querySelector('[data-dc-native-option="promo"]').click()`);
                await eventually(`document.querySelector('.dc-native-empty').getClientRects().length > 0
                    && ${visibleEffects} === 0 && !document.documentElement.hasAttribute('data-dc-native-promo')`, "active-only filter and empty state after disabling");
                await tab("recovery");
                await exec(`document.querySelector('.dc-native-undo').click()`);
                await eventually(`localStorage.getItem('dragoncord.native.appearance.v1') === ${JSON.stringify(snapshot)}`, "undo restores only the previous preferences");
                await exec(`document.querySelector('.dc-native-restore').click()`);
                await eventually(`document.documentElement.dataset.dcNativePalette === 'original' && !document.documentElement.hasAttribute('data-dc-native-smooth')`, "restore stock visuals");
                await exec(`document.querySelector('.dc-native-undo').click()`);
                await eventually(`localStorage.getItem('dragoncord.native.appearance.v1') === ${JSON.stringify(snapshot)}`, "restore is reversible");
                await exec(`document.querySelector('.dc-native-back').click()`);
                await eventually(`document.getElementById('dragoncord-native-addon').hidden && ${nativeVisible}
                    && document.activeElement?.id === 'dc-native-settings-button'`, "back restores pane and focus");
                await openCenter();
                await eventually(activePage("home"), "closing and reopening returns to the dashboard");
            }
            await exec(`document.querySelector('[data-fixture-tab]').click()`);
            if (!(await exec(`document.querySelector('#dragoncord-native-addon').hidden && ${nativeVisible}`))) throw new Error("Host settings not restored by native nav click");
            await openCenter();
            await exec(`document.dispatchEvent(new KeyboardEvent('keydown',{key:'Escape',bubbles:true}))`);
            if (!(await exec(`document.querySelector('#dragoncord-native-addon').hidden && ${nativeVisible}`))) throw new Error("Escape did not restore host settings");
            await openCenter();
            const controls = await exec(`(() => {
                const select = document.querySelector('[data-dc-native-option="palette"][value="glacier"]');
                const smooth = document.querySelector('[data-dc-native-option="smooth"]');
                const editor = document.querySelector('#fixture-input');
                if (smooth.checked) smooth.click();
                const caretBefore = getComputedStyle(editor).caretColor;
                select.click(); smooth.click();
                return {scopedPref:document.documentElement.hasAttribute('data-dc-native-smooth'),
                    palette:document.documentElement.dataset.dcNativePalette, caretBefore, caretAfter:getComputedStyle(editor).caretColor,
                    persisted:JSON.parse(localStorage.getItem('dragoncord.native.appearance.v1'))};
            })()`);
            if (!controls.scopedPref || controls.palette !== "glacier" || controls.caretBefore === controls.caretAfter ||
                controls.persisted?.palette !== "glacier" || controls.persisted?.smooth !== true) throw new Error("Visual preferences failed: " + JSON.stringify(controls));
            await removeLayout();
            await eventually(uiAbsent, "settings close unmounts only addon DOM");
        }
        await addLayout("modern");
        await eventually(`!!document.querySelector('#dc-native-settings-button')`, "reopening settings restores one entry");
        await addLayout("modern");
        await eventually(uiAbsent, "ambiguous duplicate settings modals are not modified");
        await removeLayout();
        await eventually(`document.querySelectorAll('#dc-native-settings-button').length === 1`, "only the remaining settings modal receives one entry");
        await openCenter();
        await exec(`(() => {
            const previous = document.querySelector('.content_3Rvb29');
            const replacement = previous.cloneNode(true);
            replacement.querySelector('#dragoncord-native-addon')?.remove();
            replacement.querySelector('[data-dc-native-hide-host-settings]')?.removeAttribute('data-dc-native-hide-host-settings');
            previous.replaceWith(replacement);
        })()`);
        await eventually(`document.querySelectorAll('#dc-native-settings-button').length === 1 && document.getElementById('dragoncord-native-addon')?.hidden && ${nativeVisible}`, "native settings rerender restores host view without duplicate entries");
        await openCenter();
        checks.push("settings only: dashboard, studio preview, profiles, filter, reversible visuals, keyboard focus, legacy and modern, persisted palette");
    } else {
        await addLayout("modern");
        await new Promise(resolve => setTimeout(resolve, 550));
        if (!(await exec(settingsAbsent))) throw new Error("Unmodified or safe-mode fixture shows DragonCord UI");
        checks.push("no addon in vanilla or safe mode");
    }
    await exec("history.pushState({}, '', '/login')");
    await eventually(settingsAbsent, "same-document login navigation cleanup");
    checks.push("same-document login navigation cleaned up");
    for (const [url, label] of [[origin + "/login", "login view is untouched"], ["https://discord.com.invalid/channels/@me", "lookalike origin untouched"]]) {
        await verifyIsolation(url);
        await addLayout("modern");
        await new Promise(resolve => setTimeout(resolve, 550));
        if (!(await exec(settingsAbsent))) throw new Error("Addon mounted on forbidden route: " + label);
        checks.push(label);
    }
    const wk = win.webContents.getLastWebPreferences();
    if (wk.sandbox !== true || wk.contextIsolation !== true || wk.nodeIntegration !== false || wk.webSecurity !== true) {
        throw new Error("Unexpected native host security flags");
    }
    s.flushStorageData();
    fs.writeFileSync(report, JSON.stringify({ ok: true, checks, mainMetadata, expectedPatch, channel, electron: process.versions.electron, packaged: app.isPackaged }));
    app.exit(0);
}).catch(error => {
    fs.writeFileSync(report, JSON.stringify({ ok: false, error: String(error.message), mainMetadata }));
    app.exit(1);
});
}
const HOST_MAIN = fixtureSettings.toString() + "\n(" + fixtureHost.toString() + ")();";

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

async function launchFixture(exe, scratch, name, channel, mode, { safeMode = false, profile, persisted } = {}) {
    const data = path.join(scratch, name);
    await fs.mkdir(data);
    const report = path.join(data, "report.json");
    const args = process.platform === "linux" ? ["--ozone-platform=headless", "--disable-gpu"] : ["--disable-gpu"];
    if (safeMode) args.push("--dragoncord-native-safe-mode");
    const env = {
        ...safeEnv(process.env), HOME: data, USERPROFILE: data, APPDATA: data, LOCALAPPDATA: data, TEMP: data, TMP: data, TMPDIR: data,
        DRAGONCORD_TEST_FIXTURE_REPORT: report, DRAGONCORD_TEST_FIXTURE_PATCH: mode, DRAGONCORD_TEST_FIXTURE_CHANNEL: channel,
        DRAGONCORD_TEST_FIXTURE_USER_DATA: profile ?? "", DRAGONCORD_TEST_FIXTURE_PERSISTED: persisted ?? "",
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
    assert.equal(outcome.checks.length, 4);
    assert.deepEqual(outcome.checks.slice(1), ["same-document login navigation cleaned up", "login view is untouched", "lookalike origin untouched"]);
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
            const profile = path.join(f.root, channel + "-migration-profile");
            const vanilla = await launchFixture(exe, f.root, channel + "-before", channel, "none");
            const candidate = (await manager.scan()).find(item => item.channel === channel);
            assert.equal(candidate.status, "ready", `${channel} fixture missing: ${JSON.stringify(candidate)}`);
            assert.equal(candidate.version, version);
            const prior = channel === "stable" ? "alpha6" : "alpha5";
            await (prior === "alpha6" ? installAlpha6Fixture : installAlpha5Fixture)(host);
            assert.equal((await manager.scan()).find(item => item.channel === channel).updateAvailable, true);
            await launchFixture(exe, f.root, channel + "-" + prior, channel, prior, { profile });
            await manager.upgrade({ channel, version });
            assert.equal((await manager.scan()).find(item => item.channel === channel).payloadRevision, 3);
            const patched = await launchFixture(exe, f.root, channel + "-patched", channel, "current", { profile, persisted: "eclipse" });
            await launchFixture(exe, f.root, channel + "-restarted", channel, "current", { profile, persisted: "glacier" });
            assert.equal(patched.mainMetadata.name, vanilla.mainMetadata.name);
            assert.equal(patched.mainMetadata.version, vanilla.mainMetadata.version);
            await launchFixture(exe, f.root, channel + "-safe-mode", channel, "none", { safeMode: true });
            await manager.remove({ channel, version });
            assert.equal(await fileHash(host.archive), hash);
            assert.deepEqual(await snapshotPathTree(host.installDir), before);
            await launchFixture(exe, f.root, channel + "-reverted", channel, "none");
            console.log("Native fixture OK: " + channel + " / stock Electron " + patched.electron + " / premium settings, saved " + prior + " preferences and restart, existing preload and restored ASAR");
        }
        assert.deepEqual(await snapshotPathTree(f.roamingAppData), oldData);
    } finally { for (const fn of cleanup.reverse()) await fn(); }
}

module.exports = { HOST_MAIN, HOST_PRELOAD, HOST_SIBLING, launchFixture, fixtureSettings };
if (require.main === module) main().catch(error => { console.error(error); process.exitCode = 1; });
