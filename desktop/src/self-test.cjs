"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const { DISCORD_ORIGIN, discordURL, hostDocument, SHELL_URL, PRESETS } = require("./model.cjs");
const pause = ms => new Promise(resolve => setTimeout(resolve, ms));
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
  const evalLocal = script => local.executeJavaScript(script);
  assert.equal(local.getURL(), SHELL_URL);
  await eventually(() => evalLocal("document.readyState === 'complete' && Boolean(window.dragonCord)"), "local shell or preload did not load");
  const checks = [];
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
      const layout = await evalLocal("(() => {const panel=document.querySelector('.panel:not([hidden])');return {width:innerWidth,height:innerHeight,horizontal:panel.scrollWidth,scrollWidth:panel.clientWidth,button:panel.querySelector('.primary-button').getBoundingClientRect().right}})()");
      assert.ok(layout.horizontal <= layout.scrollWidth, "horizontal overflow at "+width+"×"+height);
      assert.ok(layout.button <= layout.width, "primary button clipped at "+width+"×"+height);
      await fs.writeFile(path.join(shots, name + "-" + width + "x" + height + ".png"), photo.toPNG());
    }
  }
  if (verifyHost) {
    // Read only navigation metadata from the actual sandboxed HTTPS session. Never evaluate script in Discord.
    await evalLocal("document.querySelector('.dock-link[data-nav=chat]').click()");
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
    assert.equal(state().cssApplied, false, "login must remain untouched");
    assert.equal(hostDocument(contents().getURL()), "login");
    assert.ok(contents().getURL().startsWith(DISCORD_ORIGIN + "/login"));
    checks.push("official HTTPS login loaded from the packaged entry point without entering credentials",
      "official login unstyled and isolated from the local shell");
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
  await evalLocal("document.querySelector('#save-appearance').click()");
  await eventually(() => evalLocal("document.querySelector('#studio-feedback').textContent === 'Apariencia guardada.'"), "Studio did not save");
  const disk = JSON.parse(await fs.readFile(settingsPath(), "utf8"));
  assert.equal(disk.appearance.accent, PRESETS.glacier.accent);
  assert.equal(state().appearance.accent, PRESETS.glacier.accent);
  assert.deepEqual(Object.keys(disk).sort(), ["appearance", "favorites", "recentEnabled"]);
  checks.push("DragonUI Studio palette changed in UI and saved to isolated profile");
  await evalLocal("document.querySelector('.dock-link[data-nav=chat]').click()");
  const hosted = await eventually(() => contents() && state().hostStatus === "workspace" && state().cssApplied && contents(), "isolated host view or CSS did not become ready");
  assert.notEqual(hosted.session, local.session);
  assert.equal(hosted.getURL(), "dragoncord-test://fixture/index.html");
  assert.equal(await hosted.executeJavaScript("typeof require + ':' + typeof window.dragonCord"), "undefined:undefined");
  assert.notEqual(await hosted.executeJavaScript("getComputedStyle(document.documentElement).getPropertyValue('--background-primary').trim()"), "");
  await assert.rejects(() => hosted.executeJavaScript("window.dragonCord.state()"));
  checks.push("child view renders styled content, without the local bridge or Node");
  await evalLocal("document.querySelector('.dock-link[data-nav=voice]').click()");
  await eventually(() => state().active === "voice", "DragonVoice tab did not open");
  await evalLocal("document.querySelector('.dock-link[data-nav=profiles]').click()");
  await eventually(() => state().active === "profiles", "DragonProfiles tab did not open");
  assert.equal(contents(), hosted);
  await evalLocal("document.querySelector('.dock-link[data-nav=studio]').click()");
  await eventually(() => evalLocal("!document.querySelector('#studio-panel').hidden"), "could not return to Studio");
  await evalLocal("document.querySelector('#safe-setting').click()");
  await eventually(() => state().safeMode && !state().cssApplied, "Safe Mode did not remove the hosted theme");
  assert.equal(await hosted.executeJavaScript("getComputedStyle(document.documentElement).getPropertyValue('--background-primary').trim()"), "");
  checks.push("Dock changes sections on a single session; Safe Mode removes the host theme");
  return checks;
};
