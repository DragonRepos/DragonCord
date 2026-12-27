(() => {
  "use strict";
  // Isolated renderer world: only our DOM and one local appearance preference, no Node bridge or host account storage.
  const allowed = url => ["https://discord.com", "https://canary.discord.com"].includes(url.origin) &&
    /^\/channels\/(?:@me|[1-9]\d{0,24})(?:\/[1-9]\d{0,24}(?:\/[1-9]\d{0,24})?)?\/?$/.test(url.pathname);
  const eligible = () => allowed(location);
  if (typeof require !== "undefined" || typeof process !== "undefined" || !eligible()) return false;
  const root = document.documentElement;
  if (!root || !document.body) return false;
  if (globalThis.dragonCordNativePanel === true) return true;
  const preferenceKey = "dragoncord.native.appearance.v1"; // Keep existing Alpha 5 settings.
  const defaults = Object.freeze({ palette: "genesis", smooth: false, quiet: false, media: false, promo: false });
  const skins = Object.freeze({
    genesis: ["Genesis", "Azul eléctrico"], glacier: ["Glacier", "Azul hielo"],
    eclipse: ["Eclipse", "Violeta"], original: ["Discord", "Aspecto original"],
  });
  const names = Object.freeze([
    ["smooth", "SmoothType", "Cursor y selección con el color de la paleta en el editor de chat."],
    ["quiet", "Declutter", "Reduce los adornos y efectos de perfil compatibles en este equipo."],
    ["media", "HideMedia", "Oculta la vista de adjuntos y embeds compatibles, sin borrar mensajes."],
    ["promo", "NoNitroUpsell · Questify", "Reduce las tarjetas promocionales compatibles; no modifica recompensas."],
  ]);
  let saved = { ...defaults };
  try {
    const value = JSON.parse(localStorage.getItem(preferenceKey) ?? "null");
    if (value && typeof value === "object") {
      if (Object.hasOwn(skins, value.palette)) saved.palette = value.palette;
      for (const [key] of names) if (typeof value[key] === "boolean") saved[key] = value[key];
    }
  } catch { /* Local defaults when storage is unavailable. */ }

  const el = (tag, cls, label) => {
    const node = document.createElement(tag);
    if (cls) node.className = cls;
    if (label) node.textContent = label;
    return node;
  };
  const button = (cls, label) => {
    const node = el("button", cls, label);
    node.type = "button";
    return node;
  };
  function dragonMark() {
    const ns = "http://www.w3.org/2000/svg";
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", "0 0 192 192");
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    const paths = [
      ["#397bff", "M75 15 L98 38 L111 37 L118 21 L132 52 L153 63 L174 82 L165 98 L146 99 L151 109 Q134 113 121 103 L112 96 C105 104 101 117 111 129 C122 144 142 145 160 133 C151 153 129 163 106 159 C77 157 61 142 61 120 C61 103 75 83 88 72 C65 76 49 90 40 112 C29 138 40 159 56 174 C26 161 15 138 19 111 C23 84 44 66 66 52 L48 39 L70 41 Z M130 67 L141 75 L126 76 Z M154 83 L164 85 L159 88 Z"],
      ["#9ccbff", "M75 15 L98 38 L111 37 L118 21 L132 52 L153 63 L174 82 L153 75 L138 62 L123 58 L119 48 L100 54 L82 48 Z M24 119 C25 95 43 75 68 64 L85 59 C60 75 35 91 24 119 Z M112 131 C122 144 142 145 160 133 C148 149 126 152 114 143 Z"],
    ];
    for (const [fill, d] of paths) {
      const shape = document.createElementNS(ns, "path");
      shape.setAttribute("d", d);
      shape.setAttribute("fill", fill);
      shape.setAttribute("fill-rule", "evenodd");
      svg.append(shape);
    }
    return svg;
  }
  const nav = button("dc-native-nav");
  nav.id = "dc-native-settings-button";
  nav.setAttribute("data-dc-native-settings-entry", "");
  nav.setAttribute("aria-controls", "dragoncord-native-addon");
  nav.setAttribute("aria-expanded", "false");
  nav.setAttribute("aria-keyshortcuts", "Alt+Shift+D");
  nav.append(dragonMark(), el("span", "", "DragonCord"));
  const panel = el("section", "dc-native-center");
  panel.id = "dragoncord-native-addon";
  panel.hidden = true;
  panel.setAttribute("aria-labelledby", "dc-native-title");
  const hero = el("header", "dc-native-hero");
  const light = el("div", "dc-native-lights");
  light.setAttribute("aria-hidden", "true");
  light.append(el("span"), el("span"), el("span"));
  const heroRow = el("div", "dc-native-hero-row");
  const logo = el("div", "dc-native-logo");
  logo.append(dragonMark());
  const headline = el("div");
  headline.append(el("span", "dc-native-eyebrow", "GENESIS / NATIVO"));
  const title = el("h1", "", "DragonCord");
  title.id = "dc-native-title";
  title.tabIndex = -1;
  headline.append(title, el("p", "dc-native-hero-sub", "Centro de control"));
  heroRow.append(logo, headline);
  const tags = el("div", "dc-native-tags");
  const activeTag = el("span", "dc-native-tag dc-native-active-tag", "Integración activa");
  const dot = el("span", "dc-native-dot");
  dot.setAttribute("aria-hidden", "true");
  activeTag.prepend(dot);
  tags.append(activeTag, el("span", "dc-native-tag", "2.2.0 Alpha 6"),
    el("span", "dc-native-tag", location.hostname === "canary.discord.com" ? "Discord Canary" : "Discord"));
  hero.append(light, heroRow, tags);
  const summary = el("div", "dc-native-summary");
  const metric = (label, caption) => {
    const card = el("div", "dc-native-metric");
    const value = el("strong", "dc-native-value");
    card.append(el("span", "dc-native-label", label), value, el("small", "dc-native-muted", caption));
    summary.append(card);
    return value;
  };
  const paletteValue = metric("Paleta actual", "DragonThemes");
  const enabledValue = metric("Efectos activos", "Solo complementos visuales nativos");
  const palette = el("section", "dc-native-block");
  const paletteTitle = el("h2", "", "DragonThemes");
  paletteTitle.id = "dc-native-themes";
  palette.setAttribute("aria-labelledby", paletteTitle.id);
  palette.append(paletteTitle, el("p", "dc-native-muted", "Elige la paleta de Discord en este equipo."));
  const paletteList = el("div", "dc-native-grid");
  const radioRows = new Map();
  for (const [key, [name, detail]] of Object.entries(skins)) {
    const label = el("label", "dc-native-tile dc-native-palette-tile");
    label.setAttribute("data-dc-native-skin", key);
    const dial = el("input");
    dial.type = "radio";
    dial.name = "dc-native-palette";
    dial.value = key;
    dial.setAttribute("data-dc-native-option", "palette");
    const preview = el("span", "dc-native-swatch");
    preview.setAttribute("aria-hidden", "true");
    const text = el("span", "dc-native-tile-text");
    text.append(el("strong", "", name), el("small", "dc-native-muted", detail));
    label.append(preview, text, dial);
    paletteList.append(label);
    radioRows.set(key, dial);
  }
  palette.append(paletteList);
  const effects = el("section", "dc-native-block");
  const effectsTitle = el("h2", "", "Ajustes visuales");
  effectsTitle.id = "dc-native-effects";
  effects.setAttribute("aria-labelledby", effectsTitle.id);
  effects.append(effectsTitle, el("p", "dc-native-muted", "Personaliza la vista sin cambiar tu cuenta ni tus mensajes."));
  const effectsList = el("div", "dc-native-grid");
  const controls = new Map();
  for (const [key, name, desc] of names) {
    const label = el("label", "dc-native-tile dc-native-effect-tile");
    const text = el("span", "dc-native-tile-text");
    text.append(el("strong", "", name), el("small", "dc-native-muted", desc));
    const checkbox = el("input");
    checkbox.type = "checkbox";
    checkbox.setAttribute("role", "switch");
    checkbox.setAttribute("data-dc-native-option", key);
    controls.set(key, checkbox);
    label.append(text, checkbox);
    effectsList.append(label);
  }
  effects.append(effectsList);
  const footer = el("footer", "dc-native-block dc-native-footer");
  const status = el("small", "dc-native-muted", "Los ajustes se guardan en este equipo.");
  status.setAttribute("role", "status");
  const restore = button("dc-native-restore", "Restaurar visuales");
  const back = button("dc-native-back", "Volver a ajustes de Discord");
  footer.append(el("h2", "", "Recuperación"), status, el("div", "dc-native-buttons"));
  footer.lastElementChild.append(restore, back);
  panel.append(hero, summary, palette, effects, footer);

  function refresh(store = false) {
    root.dataset.dcNativePalette = saved.palette;
    paletteValue.textContent = skins[saved.palette][0];
    for (const [key, dial] of radioRows) dial.checked = key === saved.palette;
    let enabled = 0;
    for (const [key, box] of controls) {
      root.toggleAttribute("data-dc-native-" + key, saved[key]);
      box.checked = saved[key];
      if (saved[key]) enabled++;
    }
    enabledValue.textContent = `${enabled} de ${controls.size}`;
    if (store) {
      try { localStorage.setItem(preferenceKey, JSON.stringify(saved)); status.textContent = "Guardado en este equipo."; }
      catch { status.textContent = "Cambio aplicado durante esta sesión."; }
    }
  }
  for (const [key, dial] of radioRows) dial.addEventListener("change", () => { if (dial.checked) { saved.palette = key; refresh(true); } });
  for (const [key, box] of controls) box.addEventListener("change", () => { saved[key] = box.checked; refresh(true); });
  restore.addEventListener("click", () => { saved = { ...defaults, palette: "original" }; refresh(true); });

  const cssClass = name => `[class^="${name}_"],[class*=" ${name}_"]`;
  const oldShell = cssClass("standardSidebarView");
  const modernShell = cssClass("modalContentInner");
  const candidates = [oldShell, modernShell].join(",");
  const userRoot = '#user-settings,[aria-label="USER_SETTINGS"],[data-settings-root="user"]';
  const userTab = '[aria-controls="my-account-tab" i],[aria-controls="streamer-mode-tab" i],[aria-controls="overlay-tab" i],[aria-controls="logout-tab" i],[data-tab-id="My Account"]';
  const foreignRoot = '[aria-label="GUILD_SETTINGS"],[aria-label="CHANNEL_SETTINGS"],#guild-settings,#channel-settings';
  const legacyPane = [cssClass("contentColumn"), cssClass("contentColumnDefault"), cssClass("customColumn"), cssClass("contentTransitionWrap")].join(",");
  // Discord CSS modules use independently hashed suffixes. Match related roles from the same
  // module within an established settings layout, not arbitrary '.sidebar' or dialog elements.
  const moduleSuffix = (node, name) => Array.from(node.classList)
    .find(value => value.startsWith(name + "_"))?.slice(name.length).replace(/^_+/, "");
  const sameModule = (node, a, other, b) => !!moduleSuffix(node, a) && moduleSuffix(node, a) === moduleSuffix(other, b);
  const hiddenAttribute = "data-dc-native-hide-host-settings";
  const isVisible = node => !!node && !node.closest('[hidden],[aria-hidden="true"],[inert]') &&
    node.getClientRects().length > 0 && getComputedStyle(node).visibility === "visible";
  function one(scope, selector, filter = () => true) {
    const matches = Array.from(scope.querySelectorAll(selector)).filter(filter);
    return matches.length === 1 ? matches[0] : null;
  }
  function outermost(nodes) {
    return nodes.filter(node => !nodes.some(other => other !== node && other.contains(node)));
  }
  const hostClose = [cssClass("closeButton"), cssClass("modalCloseButton"), "[data-settings-close]"].join(",");
  function pickBody(content, header) {
    if (!content.contains(header)) return content;
    // Some releases place the native title and Close in the content container. When the
    // header is nested, preserve that entire branch and swap only a single page body beside it.
    const headerPath = [];
    for (let branch = header; branch !== content; branch = branch.parentElement) headerPath.push(branch);
    // Prefer the body next to the outermost header branch; inner siblings can be header tools.
    for (const branch of headerPath.reverse()) {
      const area = branch.parentElement;
      const siblings = Array.from(area.children).filter(node => node !== branch && node !== panel &&
        (/^(?:DIV|MAIN|SECTION|ARTICLE)$/.test(node.tagName) || node.getAttribute("role") === "tabpanel") &&
        (node.hasAttribute(hiddenAttribute) || isVisible(node)) && node.childElementCount > 0);
      if (siblings.length === 0) continue;
      if (siblings.length !== 1 || siblings[0].matches(hostClose) || siblings[0].querySelector(hostClose)) return null;
      return siblings[0];
    }
    return null;
  }
  let mount = null, frame = 0, pulse = 0, destroyed = false;
  function discover() {
    const shells = Array.from(document.querySelectorAll(candidates)).filter(isVisible);
    const views = [];
    for (const view of shells.slice(0, 20)) {
      if (view.closest(foreignRoot)) continue;
      const legacy = view.matches(oldShell);
      let rail, hostNav, zone, prior;
      if (legacy) {
        const scroll = one(view, cssClass("sidebarRegionScroller"), isVisible);
        rail = scroll && (one(scroll, cssClass("sidebar"), isVisible) ?? one(scroll, 'nav,[role="tablist"]', isVisible));
        hostNav = scroll;
        zone = one(view, cssClass("contentRegionScroller"), isVisible);
        prior = zone && Array.from(zone.children).filter(node => node.matches(legacyPane));
        if (!rail || !(view.closest(userRoot) || rail.matches(userRoot) || rail.querySelector(userRoot) || rail.querySelector(userTab))) continue;
        if (rail.matches(foreignRoot) || rail.querySelector(foreignRoot)) continue;
      } else {
        // Current User Settings: outerContainer/modal/modalContent/modalContentInner share the
        // same CSS module (verified in both official clients' public stylesheet). Server and
        // channel settings use the distinct legacy layout; never upgrade an ambiguous dialog.
        const modalContent = view.closest(cssClass("modalContent"));
        const modal = modalContent?.closest(cssClass("modal"));
        const outer = modal?.closest(cssClass("outerContainer"));
        if (!modalContent || !modal || !outer ||
            !sameModule(view, "modalContentInner", modalContent, "modalContent") ||
            !sameModule(view, "modalContentInner", modal, "modal") ||
            !sameModule(view, "modalContentInner", outer, "outerContainer")) continue;
        const sidebars = Array.from(view.querySelectorAll(cssClass("sidebar"))).filter(sidebar => isVisible(sidebar) &&
          Array.from(sidebar.querySelectorAll(cssClass("fixedContent"))).some(item => sameModule(sidebar, "sidebar", item, "fixedContent")));
        if (sidebars.length !== 1) continue;
        const sidebar = sidebars[0];
        hostNav = sidebar;
        rail = one(sidebar, cssClass("nav"), item => isVisible(item) && sameModule(sidebar, "sidebar", item, "nav"));
        const headers = Array.from(view.querySelectorAll(cssClass("contentHeader"))).filter(header => !sidebar.contains(header));
        const relatedHeaders = node => headers.filter(header => sameModule(node, "content", header, "contentHeader"));
        const panes = outermost(Array.from(view.querySelectorAll(cssClass("content"))).filter(node => !sidebar.contains(node) &&
          (node.hasAttribute(hiddenAttribute) || isVisible(node)) && relatedHeaders(node).length === 1));
        const hostBody = panes.length === 1 ? pickBody(panes[0], relatedHeaders(panes[0])[0]) : null;
        prior = hostBody ? [hostBody] : null;
        zone = hostBody?.parentElement;
      }
      if (!rail || !zone || !view.contains(zone) || zone.contains(rail) || rail.contains(zone) || !prior || prior.length !== 1) continue;
      // Do not hide a host close control along with the page; leave unmatched layouts alone.
      if (prior[0].matches(hostClose) || prior[0].querySelector(hostClose)) continue;
      views.push({ view, rail, hostNav, zone, prior: prior[0] });
    }
    // Equivalent nested legacy/modern candidates can appear during a host rollout. Prefer exact
    // evidence and never append in two distinct dialogs or unexpectedly similar settings shells.
    const unique = views.filter((entry, i) => views.findIndex(other => other.rail === entry.rail && other.prior === entry.prior) === i);
    return unique.length === 1 ? unique[0] : null;
  }
  function hidePanel(returnFocus = false) {
    if (!mount?.active) return;
    mount.prior.removeAttribute(hiddenAttribute);
    mount.active = false;
    panel.hidden = true;
    nav.setAttribute("aria-expanded", "false");
    if (returnFocus && nav.isConnected) nav.focus();
  }
  function resetMount() {
    hidePanel(false);
    nav.remove();
    panel.remove();
    mount = null;
  }
  function reconcile() {
    if (destroyed) return;
    if (!eligible()) return cleanup();
    const next = discover();
    if (!next) { if (mount) resetMount(); return; }
    const same = mount && mount.view === next.view && mount.rail === next.rail && mount.zone === next.zone && mount.prior === next.prior;
    if (same && nav.isConnected && panel.isConnected) return;
    resetMount();
    const officialNav = next.rail.matches('[role="tablist"]') ? next.rail.parentElement : next.rail;
    if (!officialNav || !next.view.contains(officialNav) || officialNav.contains(next.zone)) return;
    mount = { ...next, active: false };
    // Insert sibling of the host-managed pane, never move, overwrite or unmount host settings.
    officialNav.prepend(nav);
    next.prior.before(panel);
  }
  function openPanel() {
    reconcile();
    if (!mount || mount.active || !isVisible(nav)) return;
    // Don't cover a save-changes prompt from a native settings editor.
    if (Array.from(mount.view.querySelectorAll([cssClass("noticeRegion"), "[data-settings-unsaved]"].join(","))).some(isVisible)) return;
    mount.prior.setAttribute(hiddenAttribute, "true");
    mount.active = true;
    panel.hidden = false;
    nav.setAttribute("aria-expanded", "true");
    // Reveal the hero, not the whole scrolling page (which may be taller than the viewport).
    panel.scrollTop = 0;
    hero.scrollIntoView({ block: "nearest", inline: "nearest" });
    title.focus({ preventScroll: true });
  }
  nav.addEventListener("click", openPanel);
  back.addEventListener("click", () => hidePanel(true));
  function schedule() {
    if (!frame && !destroyed) frame = requestAnimationFrame(() => { frame = 0; reconcile(); });
  }
  function onClick(event) {
    if (!(event.target instanceof Element) || !eligible()) return;
    if (mount?.active && mount.hostNav.contains(event.target) && !nav.contains(event.target)) hidePanel(false);
  }
  function onFocus(event) {
    if (mount?.active && event.target instanceof Element && mount.hostNav.contains(event.target) &&
        event.target.matches('input:not([type="button"]),textarea,[contenteditable="true"]')) hidePanel(false);
  }
  function onKey(event) {
    if (event.defaultPrevented || event.isComposing || event.repeat || !eligible()) return;
    if (event.key === "Escape" && mount?.active) { hidePanel(false); return; } // Leave Escape to Discord.
    if (!event.altKey || !event.shiftKey || event.ctrlKey || event.metaKey || event.code !== "KeyD" || !mount || !isVisible(nav)) return;
    const target = event.target;
    if (target instanceof Element && target.closest('input,textarea,select,[contenteditable="true"]')) return;
    event.preventDefault();
    if (mount.active) hidePanel(true); else openPanel();
  }
  const observer = new MutationObserver(records => {
    for (const record of records) {
      if (mount?.view.contains(record.target)) { schedule(); return; }
      for (const node of record.addedNodes) {
        if (node instanceof Element && (node.matches(candidates) || node.querySelector(candidates))) { schedule(); return; }
      }
      if (mount && !mount.view.isConnected) { schedule(); return; }
    }
  });
  function onNavigation(event) {
    // Wait for the same-document navigation to commit; a cancelled navigation must not remove settings.
    if (event.destination.sameDocument && !allowed(new URL(event.destination.url))) {
      queueMicrotask(() => { if (!eligible()) cleanup(); });
    }
  }
  function cleanup() {
    if (destroyed) return;
    destroyed = true;
    observer.disconnect();
    clearInterval(pulse);
    if (frame) cancelAnimationFrame(frame);
    document.removeEventListener("click", onClick, true);
    document.removeEventListener("keydown", onKey);
    document.removeEventListener("focusin", onFocus);
    removeEventListener("pagehide", cleanup);
    removeEventListener("popstate", schedule);
    window.navigation?.removeEventListener("navigate", onNavigation);
    resetMount();
    delete root.dataset.dcNativePalette;
    for (const [key] of names) root.removeAttribute("data-dc-native-" + key);
    delete globalThis.dragonCordNativePanel;
  }
  globalThis.dragonCordNativePanel = true;
  document.addEventListener("click", onClick, true);
  document.addEventListener("keydown", onKey);
  document.addEventListener("focusin", onFocus);
  addEventListener("pagehide", cleanup, { once: true });
  addEventListener("popstate", schedule);
  window.navigation?.addEventListener("navigate", onNavigation);
  observer.observe(document.body, { childList: true, subtree: true });
  pulse = setInterval(() => { if (!eligible()) cleanup(); else if (mount || document.querySelector(candidates)) schedule(); }, 400);
  refresh();
  reconcile();
  return true;
})();
