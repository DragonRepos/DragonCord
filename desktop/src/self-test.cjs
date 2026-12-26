"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { DISCORD_ORIGIN, discordURL, hostDocument, SHELL_URL, PRESETS, preferences } = require("./model.cjs");
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
const FIXTURE = "dragoncord-test://fixture/index.html";
const SMOOTH_TYPE = "dragoncord.smooth-type";
const CALCULATOR = "dragoncord.calculator";
const UNAVAILABLE = "dragoncord.fake-nitro";
const select = selector => "document.querySelector(" + JSON.stringify(selector) + ")";
const cardSelector = id => '.plugin-card[data-plugin-id="' + id + '"]';
const toggleSelector = id => cardSelector(id) + " [data-plugin-toggle]";

function assertRendererProtection(wc, shell) {
  const values = wc.getLastWebPreferences();
  assert.ok(values, "renderer preferences missing");
  assert.equal(values.contextIsolation, true, "renderer must use context isolation");
  assert.equal(values.sandbox, true, "renderer must be sandboxed");
  assert.equal(values.webSecurity, true, "renderer must keep normal web security");
  assert.equal(Boolean(values.nodeIntegration), false, "renderer must not expose Node");
  assert.equal(Boolean(values.webviewTag), false, "renderer must not attach untrusted webviews");
  assert.equal(Boolean(values.allowRunningInsecureContent), false, "renderer must block mixed active content");
  if (!shell) assert.equal(Boolean(values.preload), false, "Discord view must not declare a preload");
}
async function eventually(fn, label, deadline = 8000) {
  const end = Date.now() + deadline;
  while (Date.now() < end) {
    const value = await fn();
    if (value) return value;
    await pause(80);
  }
  throw new Error(label);
}

module.exports = async function runSelfTest(env, verifyHost = false) {
  const { window, contents, state, settingsPath } = env;
  const local = window.webContents;
  const evalLocal = script => local.executeJavaScript(script).catch(error => {
    throw new Error("local test script failed: " + script.slice(0, 180) + ": " + error.message);
  });
  assert.equal(local.getURL(), SHELL_URL);
  await eventually(() => evalLocal("document.readyState === 'complete' && Boolean(window.dragonCord)"), "local shell or preload did not load");
  const checks = [];
  assertRendererProtection(local, true);
  async function clickLocal(selector) {
    const clicked = await evalLocal("(() => {const e=" + select(selector) +
      ";if (!e || e.disabled || e.closest('[hidden]')) return false;e.click();return true;})()");
    assert.equal(clicked, true, "visible control is not clickable: " + selector);
  }
  async function changeLocal(selector, value, event = "change") {
    const changed = await evalLocal("(() => {const e=" + select(selector) +
      ";if (!e || e.disabled || e.closest('[hidden]')) return false;e.value=" + JSON.stringify(value) +
      ";if (e.value!==" + JSON.stringify(value) + ") return false;e.dispatchEvent(new Event(" + JSON.stringify(event) + ",{bubbles:true}));return true;})()");
    assert.equal(changed, true, "visible control did not accept the requested value: " + selector);
  }
  async function readPreferences() {
    try { return JSON.parse(await fs.readFile(settingsPath(), "utf8")); }
    catch (error) { if (error.code === "ENOENT") return null; throw error; }
  }
  async function openPlugins() {
    await clickLocal(".dock-link[data-nav=plugins]");
    await eventually(() => evalLocal("!document.querySelector('#plugins-panel').hidden && Boolean(document.querySelector('.plugin-card'))"),
      "DragonStore did not render the catalog");
  }
  async function findPlugin(id, name, status = "available") {
    await changeLocal("#plugin-status", status);
    await changeLocal("#plugin-search", name, "input");
    await eventually(() => evalLocal("Boolean(" + select(cardSelector(id)) + ")"), "DragonStore could not find " + id);
  }
  async function setPlugin(id, name, value) {
    await findPlugin(id, name);
    const toggle = toggleSelector(id);
    const checked = await evalLocal(select(toggle) + "?.checked");
    assert.equal(typeof checked, "boolean", "available plugin has no toggle: " + id);
    if (checked !== value) await clickLocal(toggle);
    await eventually(() => state().plugins.enabled.includes(id) === value, "runtime did not update: " + id);
    await eventually(() => evalLocal(select(toggle) + "?.checked === " + value), "toggle did not reflect the state: " + id);
    await eventually(async () => (await readPreferences())?.plugins?.enabled.includes(id) === value, "workspace file did not persist: " + id);
  }
  const shots = process.env.DRAGONCORD_SMOKE_SCREENSHOTS;
  async function capture(name) {
    if (!shots) return;
    const relative = path.relative(os.tmpdir(), shots);
    if (!path.isAbsolute(shots) || !relative || relative.startsWith("..") || path.isAbsolute(relative)) throw new Error("screenshot directory must be under the temporary directory");
    await fs.mkdir(shots, { recursive: true });
    for (const [width, height] of [[1280,720],[1500,900]]) {
      window.setContentSize(width,height);
      await eventually(() => evalLocal("window.innerWidth===" + width + " && window.innerHeight===" + height), "window did not reach requested size");
      await pause(900);
      const photo = await local.capturePage();
      assert.equal(photo.isEmpty(), false);
      const layout = await evalLocal("(() => {const panel=document.querySelector('.panel:not([hidden])');return {width:innerWidth,height:innerHeight,horizontal:panel.scrollWidth,scrollWidth:panel.clientWidth,button:panel.querySelector('.primary-button')?.getBoundingClientRect().right ?? 0}})()");
      assert.ok(layout.horizontal <= layout.scrollWidth, "horizontal overflow at "+width+"×"+height);
      assert.ok(layout.button <= layout.width, "primary button clipped at "+width+"×"+height);
      await fs.writeFile(path.join(shots, name + "-" + width + "x" + height + ".png"), photo.toPNG());
    }
  }
  if (verifyHost) {
    // Read only navigation metadata from the actual sandboxed HTTPS session. Never evaluate script in Discord.
    await openPlugins();
    await setPlugin(SMOOTH_TYPE, "SmoothType", true);
    await clickLocal(".dock-link[data-nav=chat]");
    const access = await eventually(() => {
      const wc = contents();
      if (!wc) return false;
      const snapshot = state();
      if (snapshot.hostStatus === "error") throw new Error("official Discord failed to load from this runner");
      const url = discordURL(wc.getURL());
      if (!url || wc.isLoadingMainFrame() || !snapshot.hostResponseCode) return false;
      if (snapshot.hostResponseCode >= 400) throw new Error("official Discord HTTP " + snapshot.hostResponseCode);
      if (url.pathname === "/login" && snapshot.hostStatus === "login") return url.pathname;
      return false;
    }, "Discord did not reach the official signed-out login screen", 42000);
    assert.equal(access, "/login");
    assert.equal(contents().session === local.session, false, "local and remote must have different partitions");
    assertRendererProtection(contents(), false);
    assert.equal(state().cssApplied, false, "login must remain untouched by the theme");
    assert.equal(state().plugins.hostCss, false, "login must remain untouched by enabled plugins");
    assert.equal(hostDocument(contents().getURL()), "login");
    assert.ok(contents().getURL().startsWith(DISCORD_ORIGIN + "/login"));
    checks.push("official HTTPS login loaded from the packaged entry point without entering credentials",
      "official login unstyled and isolated from the local shell even with a host plugin enabled");
    return checks;
  }
  assert.equal(await evalLocal("typeof require"), "undefined");
  assert.equal(await evalLocal("document.querySelector('#home-heading').textContent"), "Tu centro de mando.");
  assert.equal(await evalLocal("Boolean(document.querySelector('meta[name=viewport]'))"), true);
  checks.push("local DragonHome visible; sandboxed node API absent");
  await capture("home");
  // Navigate through the same buttons people use, not a bypassed renderer harness.
  await evalLocal("document.querySelector('.dock-link[data-nav=studio]').click()");
  await eventually(() => evalLocal("!document.querySelector('#studio-panel').hidden"), "DragonUI Studio did not open");
  await capture("studio");
  await evalLocal("document.querySelector('#preset-glacier').click()");
  await eventually(() => evalLocal("document.querySelector('#preset-glacier').getAttribute('aria-pressed') === 'true'"), "Glacier preview did not activate");
  await changeLocal("#typeface", "mono", "input");
  await evalLocal("document.querySelector('#save-appearance').click()");
  await eventually(() => evalLocal("document.querySelector('#studio-feedback').textContent === 'Apariencia guardada.'"), "Studio did not save");
  const disk = await readPreferences();
  assert.equal(disk.appearance.accent, PRESETS.glacier.accent);
  assert.equal(state().appearance.accent, PRESETS.glacier.accent);
  assert.equal(disk.appearance.typeface, "mono");
  assert.equal(state().appearance.typeface, "mono");
  assert.deepEqual(Object.keys(disk).sort(), ["appearance", "favorites", "plugins", "recentEnabled"]);
  checks.push("DragonUI Studio palette and system font changed in UI and saved to isolated profile");
  await openPlugins();
  const catalog = await evalLocal("window.dragonCord.pluginCatalog()");
  assert.ok(catalog.entries.length >= 362, "mobile compatibility catalog was truncated");
  assert.equal(Number(await evalLocal(select("#catalog-total") + ".textContent.trim()")), catalog.entries.length,
    "DragonStore misstates the catalog's size");
  assert.equal(Number(await evalLocal(select("#catalog-available") + ".textContent.trim()")), catalog.counts.available,
    "DragonStore misstates the number of real PC ports");
  assert.equal(new Set(catalog.entries.map(entry => entry.id)).size, catalog.entries.length,
    "compatibility catalog repeats a plugin id");
  const unavailable = catalog.entries.find(entry => entry.id === UNAVAILABLE);
  assert.ok(unavailable && unavailable.status !== "available", "incompatible mobile plugin is shown as installable");
  await findPlugin(UNAVAILABLE, unavailable.name, "all");
  assert.notEqual(await evalLocal(select(cardSelector(UNAVAILABLE)) + ".dataset.pluginStatus"), "available");
  assert.equal(await evalLocal("Boolean(" + select(toggleSelector(UNAVAILABLE) + ":not([disabled])") + ")"),
    false, "incompatible mobile plugin offered an active toggle");
  assert.equal(state().plugins.active.includes(UNAVAILABLE), false);
  await evalLocal("window.dragonCord.pluginToggle({id:" + JSON.stringify(UNAVAILABLE) + ",enabled:true})");
  assert.equal(state().plugins.enabled.includes(UNAVAILABLE), false, "direct bridge call activated an incompatible plugin");
  await setPlugin(SMOOTH_TYPE, "SmoothType", true);
  assert.equal(state().plugins.active.includes(SMOOTH_TYPE), true);
  assert.equal(preferences(await readPreferences()).plugins.enabled.includes(SMOOTH_TYPE), true,
    "saved plugin settings did not survive revalidation");
  await changeLocal("#plugin-status", "enabled");
  await eventually(() => evalLocal("Boolean(" + select(cardSelector(SMOOTH_TYPE)) + ")"), "enabled filter hid the enabled plugin");
  await changeLocal("#plugin-search", unavailable.name, "input");
  await eventually(() => evalLocal("!Boolean(" + select(cardSelector(UNAVAILABLE)) + ")"),
    "enabled filter exposed an unavailable plugin");
  const tagFilter = "#plugin-category";
  await changeLocal("#plugin-status", "available");
  await changeLocal("#plugin-search", "SmoothType", "input");
  await changeLocal(tagFilter, "Appearance");
  await eventually(() => evalLocal("Boolean(" + select(cardSelector(SMOOTH_TYPE)) + ")"), "Appearance did not retain the matching plugin");
  await changeLocal(tagFilter, "Utility");
  await eventually(() => evalLocal("!Boolean(" + select(cardSelector(SMOOTH_TYPE)) + ")"), "Utility filter ignored the plugin category");
  await setPlugin(CALCULATOR, "Calculator", true);
  await changeLocal("#tool-select", CALCULATOR);
  await changeLocal("#tool-input", "2 * (3 + 4)", "input");
  await clickLocal("#tool-run");
  await eventually(() => evalLocal(select("#tool-output") + ".value.trim() === '14'"),
    "Calculator did not compute the real expression");
  await changeLocal("#plugin-search", "", "input");
  await changeLocal(tagFilter, await evalLocal(select(tagFilter) + ".options[0].value"));
  await capture("plugins");
  const invalidToolInput = "dragonstore-smoke-invalid-text";
  await changeLocal("#tool-input", invalidToolInput, "input");
  await clickLocal("#tool-run");
  await eventually(() => evalLocal(select("#tool-feedback") + ".textContent.includes('expresión numérica')"),
    "Calculator did not reject nonnumeric input");
  assert.equal((await fs.readFile(settingsPath(), "utf8")).includes(invalidToolInput), false, "tool input leaked into stored settings");
  const metrics = state().plugins.metrics;
  assert.ok(Number.isFinite(metrics.startupMs) && metrics.startupMs > 0, "missing measured desktop startup");
  checks.push("DragonStore searches and filters the mobile catalog, labels unavailable entries, and persists available switches");
  checks.push("enabled Calculator computes locally, rejects invalid input, and keeps text out of stored preferences");
  // Reset the category through its visible default option before other plugin operations.
  const allCategory = await evalLocal(select(tagFilter) + ".options[0].value");
  await changeLocal(tagFilter, allCategory);
  const bookmark = "/channels/100000000000001/100000000000002/100000000000003";
  await setPlugin("dragoncord.bookmarks", "Bookmarks", true);
  await changeLocal("#message-bookmark-url", DISCORD_ORIGIN + bookmark + "?tracking=fixture", "input");
  await changeLocal("#message-bookmark-name", "Local smoke bookmark", "input");
  await clickLocal("#message-bookmark-add");
  await eventually(async () => (await readPreferences())?.plugins.bookmarks.some(x => x.route === bookmark && x.name === "Local smoke bookmark"),
    "manually saved Discord message bookmark was not written as a canonical route");
  await eventually(() => evalLocal(select("#message-bookmark-list") + ".textContent.includes('Local smoke bookmark')"),
    "the saved bookmark did not appear in the visible local list");
  await setPlugin("dragoncord.theme-library", "ThemeLibrary", true);
  await clickLocal(".dock-link[data-nav=system]");
  await eventually(() => evalLocal("!document.querySelector('#system-panel').hidden"), "DragonGuard and DragonThemes did not open");
  await eventually(() => evalLocal("Boolean(" + select("#metric-startup") + ".textContent.match(/\\d.*ms/))"), "DragonBoost does not display its startup sample");
  assert.equal(state().guard.sandbox, true);
  assert.equal(state().guard.contextIsolation, true);
  assert.equal(state().guard.nodeIntegration, false);
  assert.equal(state().guard.screenCaptureAllowed, false);
  assert.ok(await evalLocal(select("#security-sandbox") + ".textContent.trim()"), "DragonGuard did not show a sandbox status");
  assert.ok(await evalLocal(select("#security-isolated") + ".textContent.trim()"), "DragonGuard did not show isolation status");
  await clickLocal("[data-theme-select=obsidian]");
  await eventually(() => state().appearance.accent === PRESETS.obsidian.accent,
    "DragonThemes did not select the Obsidian palette");
  await changeLocal("#font-select", "editorial");
  await eventually(async () => state().appearance.typeface === "editorial" && (await readPreferences())?.appearance.typeface === "editorial",
    "Fonts did not persist the Editorial choice");
  assert.equal((await readPreferences()).appearance.accent, PRESETS.obsidian.accent);
  await capture("system");
  checks.push("DragonBoost displays measured startup, DragonGuard reports actual browser settings, and DragonThemes and Fonts persist choices");
  await evalLocal("document.querySelector('.dock-link[data-nav=chat]').click()");
  const hosted = await eventually(() => contents() && state().hostStatus === "workspace" && state().cssApplied && contents(), "isolated host view or CSS did not become ready");
  assert.notEqual(hosted.session, local.session);
  assert.equal(hosted.getURL(), FIXTURE);
  assertRendererProtection(hosted, false);
  const evalFixture = script => {
    assert.equal(hosted.getURL(), FIXTURE, "fixture checks must never run on the real Discord page");
    return hosted.executeJavaScript(script);
  };
  await eventually(() => state().plugins.hostCss && Number.isFinite(state().plugins.metrics.hostLoadMs),
    "live host plugin CSS or measured load time missing");
  const caretColor = () => evalFixture("getComputedStyle(document.querySelector('#fixture-caret')).caretColor");
  const actualFont = await evalFixture("getComputedStyle(document.documentElement).getPropertyValue('--font-primary').trim()");
  assert.match(actualFont, /Georgia/i, "selected system font was not applied to the hosted view");
  assert.equal(state().guard.isolatedSession, true);
  assert.ok(state().plugins.metrics.hostLoadMs >= 0);
  const originalThemedCaret = await caretColor();
  assert.ok(originalThemedCaret, "SmoothType did not render a caret color");
  await openPlugins();
  await findPlugin(SMOOTH_TYPE, "SmoothType");
  await changeLocal('[data-plugin-option="dragoncord.smooth-type"]', "cyan");
  await eventually(async () => await caretColor() === "rgb(126, 230, 255)",
    "SmoothType setting did not change the actual caret to cyan");
  assert.notEqual(await caretColor(), originalThemedCaret, "changing the SmoothType option had no visible effect");
  await eventually(async () => (await readPreferences())?.plugins.options[SMOOTH_TYPE] === "cyan", "SmoothType option did not persist");
  const styledCaret = await caretColor();
  assert.equal(await hosted.executeJavaScript("typeof require + ':' + typeof window.dragonCord"), "undefined:undefined");
  assert.notEqual(await hosted.executeJavaScript("getComputedStyle(document.documentElement).getPropertyValue('--background-primary').trim()"), "");
  await assert.rejects(() => hosted.executeJavaScript("window.dragonCord.state()"));
  checks.push("child view renders styled content, without the local bridge or Node");
  await setPlugin(SMOOTH_TYPE, "SmoothType", false);
  await eventually(async () => !state().plugins.hostCss && await caretColor() !== styledCaret,
    "disable did not remove the plugin’s applied host CSS");
  const nativeCaret = await caretColor();
  await setPlugin(SMOOTH_TYPE, "SmoothType", true);
  await eventually(async () => state().plugins.hostCss && await caretColor() === styledCaret,
    "re-enabling did not restore the visual change");
  assert.equal(contents(), hosted, "changing a plugin must not recreate or sign out the host view");
  const sampleStyles = elementStyles => evalFixture("(() => " + JSON.stringify(elementStyles) +
    ".map(([selector,property]) => getComputedStyle(document.querySelector(selector)).getPropertyValue(property).trim()))()");
  for (const [id, name, elements, expected] of [
    ["dragoncord.declutter", "Declutter", [["#fixture-avatar-decoration","visibility"],["#fixture-profile-effect","visibility"]], ["hidden","hidden"]],
    ["dragoncord.no-profile-themes", "NoProfileThemes", [["#fixture-profile-theme","--profile-gradient-primary-color"]], [state().palette.surface]],
    ["dragoncord.hide-media", "HideMedia", [["#fixture-attachment","display"]], ["none"]],
    ["dragoncord.no-nitro-upsell", "NoNitroUpsell", [["#fixture-nitro","display"]], ["none"]],
    ["dragoncord.questify", "Questify", [["#fixture-quest","display"]], ["none"]],
  ]) {
    const original = await sampleStyles(elements);
    assert.ok(original.some((value, i) => value !== expected[i]), "fixture never changes: " + name);
    await setPlugin(id, name, true);
    await eventually(async () => (await sampleStyles(elements)).every((value, i) => value === expected[i]),
      "plugin did not visibly affect its exact fixture elements: " + name);
    await setPlugin(id, name, false);
    await eventually(async () => (await sampleStyles(elements)).every((value, i) => value === original[i]),
      "plugin did not restore its exact fixture elements: " + name);
  }
  checks.push("all six bundled appearance plugins make reversible computed-style changes on isolated Discord-like fixtures");
  await evalLocal("document.querySelector('.dock-link[data-nav=voice]').click()");
  await eventually(() => state().active === "voice", "DragonVoice tab did not open");
  await evalLocal("document.querySelector('.dock-link[data-nav=profiles]').click()");
  await eventually(() => state().active === "profiles", "DragonProfiles tab did not open");
  assert.equal(contents(), hosted);
  await clickLocal(".dock-link[data-nav=system]");
  await eventually(() => evalLocal("!document.querySelector('#system-panel').hidden"), "could not return to DragonRecovery");
  await eventually(() => evalLocal("Boolean(" + select("#metric-host") + ".textContent.match(/\\d.*ms/))"), "DragonBoost does not show measured host load");
  await clickLocal("#recovery-safe");
  await eventually(() => state().safeMode && !state().cssApplied, "Safe Mode did not remove the hosted theme");
  assert.equal(await evalFixture("getComputedStyle(document.documentElement).getPropertyValue('--background-primary').trim()"), "");
  await eventually(async () => state().plugins.active.length === 0 && !state().plugins.hostCss && await caretColor() !== styledCaret,
    "Safe Mode did not suspend the loaded plugin and revert its styling");
  const safeCaret = await caretColor();
  const safeColor = await evalFixture("getComputedStyle(document.querySelector('#fixture-caret')).color");
  assert.ok(safeCaret === "auto" || safeCaret === safeColor, "Safe Mode did not restore the browser’s native caret color");
  assert.equal((await readPreferences()).plugins.enabled.includes(SMOOTH_TYPE), true, "Safe Mode discarded the user's enabled preference");
  await clickLocal("#recovery-safe");
  await eventually(async () => !state().safeMode && state().plugins.active.includes(SMOOTH_TYPE) &&
    state().plugins.hostCss && await caretColor() === styledCaret, "leaving Safe Mode did not restore the proven style");
  await clickLocal("#settings-export");
  const savedBackup = await eventually(() => evalLocal(select("#settings-backup") + ".value"), "desktop settings export did not generate JSON");
  const exportedBackup = JSON.parse(savedBackup);
  assert.deepEqual(Object.keys(exportedBackup).sort(), ["appearance", "format", "plugins", "version"]);
  assert.deepEqual(Object.keys(exportedBackup.plugins).sort(), ["enabled","options"]);
  assert.equal(savedBackup.includes(bookmark), false, "clipboard-ready backup included a private route");
  assert.equal(exportedBackup.plugins.options[SMOOTH_TYPE], "cyan");
  await clickLocal("#plugin-reset");
  await eventually(() => evalLocal(select("#plugin-reset-confirm") + ".open"), "reset requires a visible confirmation");
  await clickLocal('#plugin-reset-confirm button[value="cancel"]');
  assert.equal(state().plugins.enabled.includes(SMOOTH_TYPE), true, "cancelling reset removed a plugin");
  await clickLocal("#plugin-reset");
  await eventually(() => evalLocal(select("#plugin-reset-confirm") + ".open"), "reset confirmation did not reopen");
  await clickLocal('#plugin-reset-confirm button[value="reset"]');
  await eventually(async () => !state().plugins.active.length && !(await readPreferences())?.plugins.enabled.length &&
    !state().plugins.hostCss && await caretColor() === nativeCaret, "confirmed reset did not disable all loaded plugins");
  const restored = await readPreferences();
  assert.deepEqual(restored.plugins.options, {}, "confirmed reset retained plugin options");
  assert.deepEqual(restored.plugins.bookmarks, [{ route: bookmark, name: "Local smoke bookmark" }], "confirmed reset discarded a saved message bookmark");
  assert.equal(restored.appearance.typeface, "editorial", "plugin reset discarded appearance");
  assert.equal(contents(), hosted, "plugin reset detached the isolated host view");
  checks.push("Dock shares one session; Safe Mode pauses effects; confirmed reset preserves bookmarks and appearance");
  async function restoreSettings(raw) {
    await changeLocal("#settings-backup", raw, "input");
    await clickLocal("#settings-restore");
    await eventually(() => evalLocal(select("#settings-restore-confirm") + ".open"), "settings restore did not request confirmation");
    await clickLocal('#settings-restore-confirm button[value="restore"]');
  }
  await restoreSettings(JSON.stringify({ ...exportedBackup, account: "test-unsupported-metadata" }));
  await eventually(() => evalLocal(select("#system-feedback") + ".textContent.includes('Formato no compatible')"),
    "restore did not reject unrelated injected metadata");
  assert.equal(state().plugins.enabled.length, 0, "invalid backup silently changed settings");
  await restoreSettings(savedBackup);
  await eventually(async () => state().plugins.active.includes(SMOOTH_TYPE) && await caretColor() === styledCaret,
    "restoring backup did not reactivate the actual local effect");
  const recovered = await readPreferences();
  assert.deepEqual(recovered.plugins.enabled, exportedBackup.plugins.enabled);
  assert.deepEqual(recovered.plugins.options, exportedBackup.plugins.options);
  assert.deepEqual(recovered.plugins.bookmarks, restored.plugins.bookmarks);
  assert.equal(contents(), hosted, "settings restore detached the host view");
  checks.push("confirmed settings-only backup restores real effects without exporting or deleting private bookmarks");
  return checks;
};
