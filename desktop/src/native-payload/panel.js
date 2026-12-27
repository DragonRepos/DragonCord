(() => {
  "use strict";
  // This world owns its settings panel and one local appearance record. It does not read host account data.
  const allowed = url => ["https://discord.com", "https://canary.discord.com"].includes(url.origin) &&
    /^\/channels\/(?:@me|[1-9]\d{0,24})(?:\/[1-9]\d{0,24}(?:\/[1-9]\d{0,24})?)?\/?$/.test(url.pathname);
  const eligible = () => allowed(location);
  if (typeof require !== "undefined" || typeof process !== "undefined" || !eligible()) return false;
  const root = document.documentElement;
  if (!root || !document.body) return false;
  if (globalThis.dragonCordNativePanel === true) return true;
  const preferenceKey = "dragoncord.native.appearance.v1"; // Compatible with Alpha 5 and 6.
  const defaults = Object.freeze({ palette: "genesis", smooth: false, quiet: false, media: false, promo: false, motion: true });
  const skins = Object.freeze({
    genesis: ["Genesis", "Azul eléctrico", "01"], glacier: ["Glacier", "Azul hielo", "02"],
    eclipse: ["Eclipse", "Violeta profundo", "03"], original: ["Discord", "Tema del cliente", "04"],
  });
  const names = Object.freeze([
    ["smooth", "Acento al escribir", "Colorea el cursor y la selección en el editor de chat compatible.", "SmoothType", "cursor"],
    ["quiet", "Menos adornos", "Oculta adornos y efectos de perfil compatibles en este equipo.", "Declutter", "layers"],
    ["media", "Menos adjuntos en pantalla", "Oculta adjuntos y embeds compatibles de la vista, sin borrar mensajes.", "HideMedia", "image"],
    ["promo", "Menos promociones", "Reduce tarjetas compatibles sin cambiar Nitro ni las recompensas.", "NoNitroUpsell · Questify", "spark"],
  ]);
  const profiles = Object.freeze([
    ["genesis", "Genesis", "Azul eléctrico y un cursor a juego. Sin ocultar contenido.", "spark",
      { palette: "genesis", smooth: true, quiet: false, media: false, promo: false }],
    ["focus", "Enfoque", "Azul hielo con menos adornos y promociones. Conserva los adjuntos.", "focus",
      { palette: "glacier", smooth: true, quiet: true, media: false, promo: true }],
    ["stock", "Vista original", "El tema de Discord y los efectos del complemento desactivados.", "history",
      { palette: "original", smooth: false, quiet: false, media: false, promo: false }],
  ]);
  let saved = { ...defaults }, previous = null;
  try {
    const value = JSON.parse(localStorage.getItem(preferenceKey) ?? "null");
    if (value && typeof value === "object") {
      if (Object.hasOwn(skins, value.palette)) saved.palette = value.palette;
      for (const [key] of names) if (typeof value[key] === "boolean") saved[key] = value[key];
      if (typeof value.motion === "boolean") saved.motion = value.motion;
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
  const ns = "http://www.w3.org/2000/svg";
  function vector(viewBox, paths) {
    const svg = document.createElementNS(ns, "svg");
    svg.setAttribute("viewBox", viewBox);
    svg.setAttribute("aria-hidden", "true");
    svg.setAttribute("focusable", "false");
    for (const [fill, d] of paths) {
      const shape = document.createElementNS(ns, "path");
      shape.setAttribute("d", d);
      if (fill) { shape.setAttribute("fill", fill); shape.setAttribute("fill-rule", "evenodd"); }
      svg.append(shape);
    }
    return svg;
  }
  function dragonMark() {
    return vector("0 0 192 192", [
      ["#397bff", "M75 15 L98 38 L111 37 L118 21 L132 52 L153 63 L174 82 L165 98 L146 99 L151 109 Q134 113 121 103 L112 96 C105 104 101 117 111 129 C122 144 142 145 160 133 C151 153 129 163 106 159 C77 157 61 142 61 120 C61 103 75 83 88 72 C65 76 49 90 40 112 C29 138 40 159 56 174 C26 161 15 138 19 111 C23 84 44 66 66 52 L48 39 L70 41 Z M130 67 L141 75 L126 76 Z M154 83 L164 85 L159 88 Z"],
      ["#9ccbff", "M75 15 L98 38 L111 37 L118 21 L132 52 L153 63 L174 82 L153 75 L138 62 L123 58 L119 48 L100 54 L82 48 Z M24 119 C25 95 43 75 68 64 L85 59 C60 75 35 91 24 119 Z M112 131 C122 144 142 145 160 133 C148 149 126 152 114 143 Z"],
    ]);
  }
  const glyphs = Object.freeze({
    home: "M3 10.4 12 3l9 7.4V21h-6v-6H9v6H3z",
    studio: "M4 6h5m5 0h6M4 12h10m5 0h1M4 18h3m5 0h8M9 4v4m5 2v4m-7 2v4",
    effects: "M3 12h4l3-7 4 14 3-7h4",
    history: "M5 8a8.6 8.6 0 1 1-1 7m1-7V3m0 5h5m2 0v5l3 2",
    arrow: "M5 12h14m-5-5 5 5-5 5",
    back: "M19 12H5m5 5-5-5 5-5",
    spark: "m12 2 2.5 7.5L22 12l-7.5 2.5L12 22l-2.5-7.5L2 12l7.5-2.5z",
    focus: "M9 3H3v6m12-6h6v6m0 6v6h-6m-6 0H3v-6m9-6v6m-3-3h6",
    shield: "m12 3 8 3v6c0 4-2.8 7-8 9-5.2-2-8-5-8-9V6z m-3.5 9 2.2 2.2 4.8-4.8",
    cursor: "M6 4h3c2 0 3 1 3 3v10c0 2-1 3-3 3H6M18 4h-3c-2 0-3 1-3 3v10c0 2 1 3 3 3h3M8 12h8",
    layers: "m12 3 9 5-9 5-9-5z M3 12l9 5 9-5M3 16l9 5 9-5",
    image: "M3 5h18v14H3z m2 12 5-5 3 3 3-4 3 6M8 9h.01",
    search: "M11 4a7 7 0 1 0 0 14 7 7 0 0 0 0-14zm5 12 4 4",
    monitor: "M3 5h18v12H3z m9 12v4m-4 0h8",
    check: "m5 12 4.5 4.5L19 7",
  });
  function icon(name) {
    const svg = vector("0 0 24 24", [[null, glyphs[name]]]);
    svg.classList.add("dc-native-icon");
    return svg;
  }
  function iconBadge(name) {
    const badge = el("span", "dc-native-iconbox");
    badge.append(icon(name));
    return badge;
  }
  const arrowButton = (cls, label, name = "arrow") => {
    const control = button(cls, label);
    control.append(icon(name));
    return control;
  };
  const nav = button("dc-native-nav");
  nav.id = "dc-native-settings-button";
  nav.setAttribute("data-dc-native-settings-entry", "");
  nav.setAttribute("aria-controls", "dragoncord-native-addon");
  nav.setAttribute("aria-expanded", "false");
  nav.setAttribute("aria-keyshortcuts", "Alt+Shift+D");
  nav.append(dragonMark(), el("span", "", "DragonCord"));
  const panel = el("section", "dc-native-center");
  panel.id = "dragoncord-native-addon";
  panel.lang = "es";
  panel.hidden = true;
  panel.setAttribute("aria-label", "Centro de control de DragonCord");
  const stage = el("div", "dc-native-stage");
  const mast = el("header", "dc-native-mast");
  const signature = el("div", "dc-native-signature");
  signature.append(dragonMark(), el("b", "", "DragonCord"));
  const edition = el("span", "dc-native-edition", "GENESIS / DESKTOP");
  mast.append(signature, edition);
  const rail = el("nav", "dc-native-rail");
  rail.setAttribute("aria-label", "Secciones de DragonCord");
  const pages = new Map(), routeButtons = new Map();
  function addPage(key, label, glyph) {
    const control = button("dc-native-route");
    control.setAttribute("data-dc-native-route", key);
    control.append(icon(glyph), el("span", "", label));
    rail.append(control);
    routeButtons.set(key, control);
    const section = el("section", "dc-native-page");
    section.setAttribute("data-dc-native-page", key);
    section.hidden = key !== "home";
    pages.set(key, section);
    control.addEventListener("click", () => usePage(key));
    return section;
  }
  const home = addPage("home", "Inicio", "home");
  const studio = addPage("studio", "DragonUI", "studio");
  const effects = addPage("effects", "Efectos", "effects");
  const recovery = addPage("recovery", "Recuperación", "history");
  function pageHeading(caption, label, detail) {
    const head = el("header", "dc-native-page-head");
    const heading = el("h2", "", label);
    heading.tabIndex = -1;
    head.append(el("p", "dc-native-eyebrow", caption), heading, el("p", "dc-native-muted", detail));
    return head;
  }
  function sectionHeader(caption, label, detail) {
    const head = el("header", "dc-native-section-head");
    head.append(el("p", "dc-native-eyebrow", caption), el("h2", "", label));
    if (detail) head.append(el("p", "dc-native-muted", detail));
    return head;
  }
  const hero = el("header", "dc-native-hero");
  const heroContent = el("div", "dc-native-hero-copy");
  const title = el("h1", "", "DragonCord");
  title.id = "dc-native-title";
  title.tabIndex = -1;
  const activeTag = el("span", "dc-native-live", "Integración activa");
  const dot = el("span");
  dot.setAttribute("aria-hidden", "true");
  activeTag.prepend(dot);
  const hostName = location.hostname === "canary.discord.com" ? "Discord Canary" : "Discord normal";
  const heroActions = el("div", "dc-native-actions");
  const heroStudio = arrowButton("dc-native-button dc-native-primary", "Abrir DragonUI");
  heroStudio.addEventListener("click", () => usePage("studio"));
  heroActions.append(heroStudio, el("span", "dc-native-build", "2.2.0 ALPHA 7"));
  heroContent.append(el("p", "dc-native-eyebrow", "GENESIS · EDICIÓN NATIVA"), title,
    el("p", "dc-native-hero-sub", "Una identidad propia para tu escritorio."), heroActions);
  const art = el("div", "dc-native-art");
  art.setAttribute("aria-hidden", "true");
  const logo = el("div", "dc-native-logo");
  logo.append(dragonMark());
  art.append(el("i", "dc-native-ring"), el("i", "dc-native-ring"), el("i", "dc-native-ring"), logo,
    el("span", "dc-native-coordinate", "DC / 07"));
  hero.append(heroContent, art);

  const summary = el("div", "dc-native-summary");
  const metric = (label, caption, glyph) => {
    const card = el("div", "dc-native-metric");
    const value = el("strong", "dc-native-value");
    const copy = el("div");
    copy.append(el("span", "dc-native-label", label), value, caption);
    card.append(iconBadge(glyph), copy);
    summary.append(card);
    return value;
  };
  const paletteValue = metric("PALETA ACTUAL", el("small", "dc-native-muted", "DragonUI"), "studio");
  const enabledValue = metric("EFECTOS VISUALES", el("small", "dc-native-muted", "Activos en este equipo"), "effects");
  const channelValue = metric("CANAL DEL CLIENTE", activeTag, "monitor");
  channelValue.textContent = hostName;
  const profileSection = el("section", "dc-native-profiles");
  profileSection.append(sectionHeader("01 / ACCESOS RÁPIDOS", "Perfiles visuales", "Cambia varios ajustes de una vez. Puedes deshacerlo desde Recuperación."));
  const profileList = el("div", "dc-native-profile-list");
  const profileButtons = new Map();
  for (const [key, name, desc, glyph, prefs] of profiles) {
    const card = button("dc-native-profile");
    card.setAttribute("data-dc-native-profile", key);
    const text = el("span", "dc-native-profile-text");
    text.append(el("strong", "", name), el("small", "dc-native-muted", desc));
    const action = el("span", "dc-native-profile-action", "Aplicar");
    action.setAttribute("aria-hidden", "true");
    action.append(icon("arrow"));
    card.append(iconBadge(glyph), text, action);
    card.addEventListener("click", () => commitSettings({ ...saved, ...prefs }, "Perfil " + name + " aplicado."));
    profileButtons.set(key, { card, action });
    profileList.append(card);
  }
  profileSection.append(profileList);
  home.append(hero, summary, profileSection);

  studio.append(pageHeading("02 / IDENTIDAD", "DragonUI Studio", "Cuatro paletas con vista previa en directo. Los colores se aplican al elegirlos en los modos oscuros compatibles."));
  const studioGrid = el("div", "dc-native-studio-grid");
  const palette = el("fieldset", "dc-native-palette");
  palette.append(el("legend", "", "Paleta de color"));
  const paletteList = el("div", "dc-native-grid");
  const radioRows = new Map();
  for (const [key, [name, detail, number]] of Object.entries(skins)) {
    const label = el("label", "dc-native-tile dc-native-palette-tile");
    label.setAttribute("data-dc-native-skin", key);
    const dial = el("input");
    dial.type = "radio";
    dial.name = "dc-native-palette";
    dial.value = key;
    dial.setAttribute("data-dc-native-option", "palette");
    dial.setAttribute("aria-label", name);
    const preview = el("span", "dc-native-swatch");
    preview.setAttribute("aria-hidden", "true");
    preview.append(el("b", "", number), el("i"), el("i"), el("i"));
    const copy = el("span", "dc-native-tile-text");
    copy.append(el("strong", "", name), el("small", "dc-native-muted", detail));
    label.append(preview, copy, dial);
    paletteList.append(label);
    radioRows.set(key, dial);
  }
  palette.append(paletteList);
  const demo = el("section", "dc-native-demo");
  const demoHead = el("header", "dc-native-demo-head");
  demoHead.append(el("h3", "", "Vista previa"), el("span", "dc-native-edition", "MAQUETA LOCAL"));
  const demoWindow = el("div", "dc-native-demo-window");
  demoWindow.setAttribute("aria-hidden", "true");
  const demoRail = el("div", "dc-native-demo-rail");
  demoRail.append(el("i"), el("i"), el("i"), el("i"));
  const demoBody = el("div", "dc-native-demo-body");
  const demoTop = el("div", "dc-native-demo-top");
  demoTop.append(icon("layers"), el("strong", "", "Tu espacio"));
  const transcript = el("div", "dc-native-demo-transcript");
  for (const [sigil, name, sentence] of [["D", "DragonCord", "Así se ve tu paleta."], ["G", "Genesis", "Un color, otra atmósfera."]]) {
    const line = el("div", "dc-native-demo-line");
    const copy = el("span");
    copy.append(el("b", "", name), el("small", "", sentence));
    line.append(el("i", "", sigil), copy);
    transcript.append(line);
  }
  const compose = el("div", "dc-native-demo-compose", "Escribe un mensaje…");
  compose.append(icon("arrow"));
  demoBody.append(demoTop, transcript, compose);
  demoWindow.append(demoRail, demoBody);
  const demoText = el("p", "dc-native-muted");
  demo.append(demoHead, demoWindow, demoText);
  studioGrid.append(palette, demo);
  const motionLabel = el("label", "dc-native-tile dc-native-motion");
  const motionText = el("span", "dc-native-tile-text");
  motionText.append(el("strong", "", "Transiciones suaves"), el("small", "dc-native-muted", "Solo en DragonCord. La preferencia de movimiento reducido de Windows se respeta siempre."));
  const motionControl = el("input");
  motionControl.type = "checkbox";
  motionControl.setAttribute("role", "switch");
  motionControl.setAttribute("data-dc-native-motion", "");
  motionLabel.append(iconBadge("effects"), motionText, motionControl);
  studio.append(studioGrid, motionLabel);

  effects.append(pageHeading("03 / PERSONALIZACIÓN", "Efectos visuales", "Cuatro complementos locales. No cambian tu cuenta ni borran mensajes."));
  const filterRow = el("div", "dc-native-filter-row");
  const filterLabel = el("label", "dc-native-filter");
  const filter = el("input");
  filter.type = "search";
  filter.maxLength = 100;
  filter.placeholder = "Buscar efectos o plugins…";
  filter.setAttribute("aria-label", "Buscar efectos");
  filterLabel.append(icon("search"), filter);
  const onlyActive = button("dc-native-button dc-native-filter-toggle", "Solo activos");
  onlyActive.setAttribute("aria-pressed", "false");
  filterRow.append(filterLabel, onlyActive);
  const effectsList = el("div", "dc-native-effect-list");
  const count = el("p", "dc-native-filter-count dc-native-muted");
  count.setAttribute("role", "status");
  const empty = el("p", "dc-native-empty dc-native-muted", "No hay efectos que coincidan. Borra la búsqueda o desactiva el filtro.");
  empty.hidden = true;
  const controls = new Map(), effectRows = new Map();
  for (const [key, name, desc, source, glyph] of names) {
    const label = el("label", "dc-native-tile dc-native-effect-tile");
    const text = el("span", "dc-native-tile-text");
    text.append(el("strong", "", name), el("small", "dc-native-muted", desc), el("small", "dc-native-effect-source", source));
    const checkbox = el("input");
    checkbox.type = "checkbox";
    checkbox.setAttribute("role", "switch");
    checkbox.setAttribute("aria-label", name);
    checkbox.setAttribute("data-dc-native-option", key);
    controls.set(key, checkbox);
    effectRows.set(key, label);
    label.append(iconBadge(glyph), text, checkbox);
    effectsList.append(label);
  }
  effects.append(filterRow, count, effectsList, empty);

  recovery.append(pageHeading("04 / CONTROL LOCAL", "Recuperación", "Puedes volver al aspecto original sin salir de Discord ni borrar nada."));
  const recoveryCard = el("section", "dc-native-recovery-card");
  recoveryCard.append(iconBadge("shield"));
  const recoveryText = el("div", "dc-native-recovery-copy");
  recoveryText.append(el("h3", "", "Restablecer apariencia"), el("p", "dc-native-muted", "Devuelve la paleta y los efectos a la vista original de Discord. No cambia el parche ni la sesión."));
  const restore = button("dc-native-button dc-native-restore", "Restaurar visuales");
  const undo = arrowButton("dc-native-button dc-native-undo", "Deshacer último cambio", "history");
  const recoveryActions = el("div", "dc-native-actions");
  recoveryActions.append(restore, undo);
  recoveryText.append(recoveryActions);
  recoveryCard.append(recoveryText);
  const recoveryNote = el("p", "dc-native-muted dc-native-recovery-note", "Para desinstalar el parche, cierra este Discord y usa «Retirar parche» en el gestor de DragonCord.");
  recovery.append(recoveryCard, recoveryNote);

  const footer = el("footer", "dc-native-footer");
  const status = el("p", "dc-native-muted", "Preferencias locales · " + hostName);
  status.setAttribute("role", "status");
  const back = arrowButton("dc-native-button dc-native-back", "Volver a Discord", "back");
  footer.append(status, back);
  const content = el("div", "dc-native-content");
  content.append(...pages.values());
  stage.append(mast, rail, content, footer);
  panel.append(stage);

  let pageKey = "";
  function usePage(key, focus = true) {
    if (!pages.has(key) || pageKey === key) return;
    pageKey = key;
    for (const [name, page] of pages) {
      page.hidden = name !== key;
      const control = routeButtons.get(name);
      if (name === key) control.setAttribute("aria-current", "page");
      else control.removeAttribute("aria-current");
    }
    if (focus) {
      panel.scrollTop = 0;
      mast.scrollIntoView({ block: "nearest", inline: "nearest" });
      pages.get(key).querySelector("h1,h2")?.focus({ preventScroll: true });
    }
  }
  function folded(value) {
    return value.toLowerCase().normalize("NFD").replace(/\p{Diacritic}/gu, "");
  }
  function refreshEffects() {
    const query = folded(filter.value.trim()).split(/\s+/);
    const activeOnly = onlyActive.getAttribute("aria-pressed") === "true";
    let visible = 0;
    for (const [key, name, desc, source] of names) {
      const text = folded([name, desc, source].join(" "));
      const match = (!activeOnly || saved[key]) && query.every(term => text.includes(term));
      effectRows.get(key).hidden = !match;
      if (match) visible++;
    }
    count.textContent = visible + (visible === 1 ? " efecto visible" : " efectos visibles");
    empty.hidden = visible !== 0;
  }
  function refresh() {
    root.dataset.dcNativePalette = saved.palette;
    panel.dataset.dcNativeSkin = saved.palette;
    panel.dataset.dcNativeMotion = saved.motion ? "on" : "off";
    paletteValue.textContent = skins[saved.palette][0];
    demoText.textContent = skins[saved.palette][0] + " · Ejemplo sin mensajes de tu cuenta.";
    motionControl.checked = saved.motion;
    for (const [key, dial] of radioRows) dial.checked = key === saved.palette;
    let enabled = 0;
    for (const [key, box] of controls) {
      root.toggleAttribute("data-dc-native-" + key, saved[key]);
      box.checked = saved[key];
      if (saved[key]) enabled++;
    }
    enabledValue.textContent = String(enabled) + " de " + String(controls.size);
    for (const [key, , , , prefs] of profiles) {
      const { card, action } = profileButtons.get(key);
      const active = Object.entries(prefs).every(([name, value]) => saved[name] === value);
      card.setAttribute("aria-pressed", active ? "true" : "false");
      action.firstChild.nodeValue = active ? "Activo" : "Aplicar";
      action.replaceChild(icon(active ? "check" : "arrow"), action.lastChild);
    }
    undo.disabled = !previous;
    refreshEffects();
  }
  function persist(message) {
    try { localStorage.setItem(preferenceKey, JSON.stringify(saved)); status.textContent = message + " Guardado en este equipo."; }
    catch { status.textContent = message + " Solo durante esta sesión."; }
    refresh();
  }
  function commitSettings(next, message) {
    if (Object.keys(defaults).every(key => next[key] === saved[key])) return;
    previous = saved;
    saved = next;
    persist(message);
  }
  for (const [key, dial] of radioRows) dial.addEventListener("change", () => {
    if (dial.checked) commitSettings({ ...saved, palette: key }, "Paleta " + skins[key][0] + " aplicada.");
  });
  for (const [key, box] of controls) box.addEventListener("change", () => {
    const checked = box.checked;
    const hadFocus = document.activeElement === box;
    commitSettings({ ...saved, [key]: checked }, checked ? "Efecto activado." : "Efecto desactivado.");
    // Keep the keyboard in this page when an active-only row just hid itself.
    if (effectRows.get(key).hidden && hadFocus) onlyActive.focus();
  });
  filter.addEventListener("input", refreshEffects);
  onlyActive.addEventListener("click", () => {
    onlyActive.setAttribute("aria-pressed", onlyActive.getAttribute("aria-pressed") === "true" ? "false" : "true");
    refreshEffects();
  });
  motionControl.addEventListener("change", () => commitSettings({ ...saved, motion: motionControl.checked }, "Movimiento actualizado."));
  restore.addEventListener("click", () => commitSettings({ ...saved, ...profiles[2][4] }, "Vista original restaurada."));
  undo.addEventListener("click", () => {
    if (!previous) return;
    saved = previous;
    previous = null;
    persist("Se deshizo el último cambio.");
    restore.focus();
  });
  usePage("home", false);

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
    // Reveal the start of the console without scrolling the host settings rail.
    usePage("home", false);
    panel.scrollTop = 0;
    mast.scrollIntoView({ block: "nearest", inline: "nearest" });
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
