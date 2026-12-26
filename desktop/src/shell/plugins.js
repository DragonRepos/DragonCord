"use strict";

(() => {
  const api = window.dragonCord;
  const $ = id => document.getElementById(id);
  const P = id => "dragoncord." + id;
  const messages = {
    available: "Para PC", pending: "Pendiente", unsupported: "No compatible",
    host: "Discord Web", shell: "Escritorio", tool: "Herramienta local",
  };
  const labels = {
    Appearance: "Apariencia", Customisation: "Personalización", Utility: "Utilidad", Chat: "Chat",
    Fun: "Diversión", Privacy: "Privacidad", Media: "Multimedia", Voice: "Voz",
    Servers: "Servidores", Friends: "Amigos", Emotes: "Emojis", Notifications: "Notificaciones",
  };
  const n = new Intl.NumberFormat("es", { maximumFractionDigits: 1 });
  const basePalettes = new Set(["genesis","glacier","eclipse","ember"]);
  let state;
  let call;
  let catalog;
  let catalogRequest;
  let displayLimit = 36;
  let renderedCards = "";
  let renderedTools = "";
  let renderedRoutes = "";
  let renderedThemes = "";
  let noteSignature = "";
  let toolRequest = 0;
  let toolMetadata;
  let themeControls = false;
  const store = $("plugins-panel");
  const cards = $("plugin-cards");
  const search = $("plugin-search");
  const category = $("plugin-category");
  const status = $("plugin-status");
  const pluginEffects = $("plugin-effects");
  const reduceMotion = matchMedia("(prefers-reduced-motion: reduce)");

  function el(tag, text, cls) {
    const node = document.createElement(tag);
    if (text !== undefined) node.textContent = text;
    if (cls) node.className = cls;
    return node;
  }
  function button(text, onClick, cls = "outline-button") {
    const node = el("button", text, cls);
    node.type = "button";
    node.addEventListener("click", onClick);
    return node;
  }
  function selectOption(value, text) {
    const node = el("option", text);
    node.value = value;
    return node;
  }
  function active(id) { return state?.plugins.active.includes(P(id)) === true; }
  function show(id, visible) { $(id).hidden = !visible; }
  function feedback(id, text) { $(id).textContent = text; }
  function translated(key) { return labels[key] ?? key; }
  function norm(value) {
    return String(value ?? "").normalize("NFD").replace(/\p{M}/gu, "").toLowerCase();
  }
  function tokenText(tokens, entry) {
    const hay = norm([entry.name, entry.id, entry.description, ...(entry.tags ?? []).flatMap(tag => [tag, translated(tag)])].join(" "));
    return tokens.every(token => hay.includes(token));
  }
  function unavailableReason(item) {
    if (item.status === "pending") return item.reason || "La adaptación a PC aún no existe. No se puede activar aquí.";
    return item.reason || "No disponible en este escritorio sin cambiar la arquitectura de Discord Web.";
  }
  async function loadCatalog() {
    if (!api || catalogRequest) return;
    catalogRequest = api.pluginCatalog();
    try {
      catalog = await catalogRequest;
      category.replaceChildren(selectOption("", "Todas"), ...catalog.categories.map(key => selectOption(key, translated(key))));
      $("catalog-total").textContent = String(catalog.entries.length);
      $("catalog-available").textContent = String(catalog.counts.available);
      refreshCards();
      refreshTools();
    } catch {
      feedback("plugin-result-count", "No se pudo abrir el catálogo local.");
      catalogRequest = null;
    }
  }
  function refreshCards() {
    if (!catalog || !state) return;
    const tokens = norm(search.value.trim()).split(/\s+/).filter(Boolean);
    const enabled = new Set(state.plugins.enabled);
    const filter = status.value;
    const group = category.value;
    const signature = JSON.stringify([tokens, filter, group, state.plugins.enabled, state.plugins.options, state.safeMode, displayLimit]);
    if (renderedCards === signature) return;
    renderedCards = signature;
    const focused = document.activeElement?.closest?.(".plugin-card");
    const focusID = focused?.dataset.pluginId;
    const focusRole = document.activeElement?.matches?.("[data-plugin-option]") ? "option" : "toggle";
    const matches = catalog.entries.filter(entry =>
      (filter === "all" || (filter === "enabled" ? enabled.has(entry.id) : filter === entry.status)) &&
      (!group || entry.tags?.includes(group)) && tokenText(tokens, entry));
    feedback("plugin-result-count", matches.length ? (matches.length > displayLimit ? displayLimit + " de " : "") + matches.length + (matches.length === 1 ? " complemento" : " complementos") : "No coincide ningún complemento. Prueba otra búsqueda o filtro.");
    const nodes = matches.slice(0, displayLimit).map(entry => buildCard(entry, enabled.has(entry.id)));
    cards.replaceChildren(...nodes);
    show("plugin-more", matches.length > displayLimit);
    if (focusID) {
      const replacement = nodes.find(node => node.dataset.pluginId === focusID);
      replacement?.querySelector("[data-plugin-" + focusRole + "]")?.focus({ preventScroll: true });
    }
  }
  function buildCard(entry, enabled) {
    const node = el("article", undefined, "plugin-card");
    node.dataset.pluginId = entry.id;
    node.dataset.pluginStatus = entry.status;
    node.dataset.enabled = String(enabled);
    const header = el("div", undefined, "plugin-card-header");
    header.append(el("h3", entry.name));
    const badge = el("span", messages[entry.status], "plugin-badge");
    if (entry.status === "available") badge.dataset.available = "true";
    header.append(badge);
    node.append(header, el("p", entry.description));
    const meta = el("small", [messages[entry.scope], ...(entry.tags ?? []).map(translated)].filter(Boolean).join(" · "), "plugin-meta");
    node.append(meta);
    if (entry.status !== "available") {
      node.append(el("p", unavailableReason(entry), "plugin-reason"));
      return node;
    }
    const row = el("div", undefined, "plugin-actions");
    const label = el("label", undefined, "plugin-switch-row");
    const toggle = el("input");
    toggle.type = "checkbox";
    toggle.checked = enabled;
    toggle.dataset.pluginToggle = entry.id;
    toggle.disabled = state.safeMode && !enabled;
    toggle.setAttribute("aria-label", "Activar " + entry.name);
    label.append(toggle, el("span", undefined, "plugin-switch"), el("span", state.safeMode && enabled ? "Pausado" : enabled ? "Activo" : "Activar"));
    toggle.addEventListener("change", async () => {
      const desired = toggle.checked;
      toggle.disabled = true;
      const next = await call(api.pluginToggle({ id: entry.id, enabled: desired }));
      if (toggle.isConnected) {
        toggle.disabled = false;
        toggle.checked = next ? next.plugins.enabled.includes(entry.id) : enabled;
      }
    });
    row.append(label);
    if (entry.setting && enabled) {
      const setting = el("select");
      setting.dataset.pluginOption = entry.id;
      setting.setAttribute("aria-label", entry.name + ": " + entry.setting.label);
      for (const [value, name] of entry.setting.choices) setting.append(selectOption(value, name));
      setting.value = state.plugins.options[entry.id] ?? entry.setting.default;
      setting.disabled = state.safeMode;
      setting.addEventListener("change", () => void call(api.pluginOption({ id: entry.id, value: setting.value })));
      row.append(setting);
    }
    if (enabled && !state.safeMode && ["draft-list","remind-me","message-reminders","message-tags","custom-commands","status-presets","timezones"].some(id => entry.id === P(id))) {
      row.append(button("Abrir organizador", () => void call(api.navigate("organizer")), "text-button"));
    }
    node.append(row);
    return node;
  }
  function resetFilter() { displayLimit = 36; refreshCards(); }
  search.addEventListener("input", resetFilter);
  category.addEventListener("change", resetFilter);
  status.addEventListener("change", resetFilter);
  $("plugin-more").addEventListener("click", () => { displayLimit += 36; refreshCards(); });

  function configureTool() {
    const id = $("tool-select").value;
    toolMetadata = catalog?.entries.find(entry => entry.id === id)?.tool;
    if (!toolMetadata) return;
    ++toolRequest;
    feedback("tool-input-label", toolMetadata.inputLabel ?? "Entrada");
    feedback("tool-aux-label", toolMetadata.auxLabel ?? "Opción");
    $("tool-input").placeholder = toolMetadata.placeholder ?? "";
    $("tool-input").required = !toolMetadata.optionalInput;
    $("tool-aux").placeholder = toolMetadata.auxPlaceholder ?? "";
    $("tool-input").value = "";
    $("tool-aux").value = "";
    $("tool-output").value = "";
    show("tool-aux-label", toolMetadata.supportsAux === true);
    show("tool-aux", toolMetadata.supportsAux === true);
    show("tool-output-label", false);
    show("tool-output", false);
    feedback("tool-feedback", "");
  }
  function refreshTools() {
    if (!catalog || !state) return;
    const ids = new Set(state.plugins.active);
    const available = catalog.entries.filter(entry => entry.tool && ids.has(entry.id));
    const signature = available.map(entry => entry.id).join(",");
    show("tool-empty", available.length === 0);
    show("tool-form", available.length > 0);
    if (signature === renderedTools) return;
    renderedTools = signature;
    const select = $("tool-select");
    const previous = select.value;
    select.replaceChildren(...available.map(entry => selectOption(entry.id, entry.name)));
    if (available.some(entry => entry.id === previous)) select.value = previous;
    if (!available.length) {
      ++toolRequest;
      toolMetadata = undefined;
      for (const key of ["tool-input", "tool-aux", "tool-output"]) $(key).value = "";
      feedback("tool-feedback", "");
    } else if (select.value !== previous || !toolMetadata) configureTool();
  }
  $("tool-select").addEventListener("change", configureTool);
  $("tool-form").addEventListener("submit", async event => {
    event.preventDefault();
    const id = $("tool-select").value;
    if (!state?.plugins.active.includes(id)) return;
    const seq = ++toolRequest;
    try {
      const result = await api.pluginTool({ id, input: $("tool-input").value, aux: $("tool-aux").value });
      if (seq !== toolRequest || $("plugins-panel").hidden) return;
      $("tool-output").value = result.ok ? result.text : "";
      show("tool-output", result.ok);
      show("tool-output-label", result.ok);
      feedback("tool-feedback", result.ok ? "Resultado solo local." : result.text);
    } catch {
      if (seq === toolRequest) feedback("tool-feedback", "No se pudo ejecutar la herramienta.");
    }
  });

  function refreshWork() {
    show("note-card", active("channel-notes"));
    show("quick-note", active("channel-notes") && Boolean(state.route));
    show("bookmarks-card", active("bookmarks"));
    show("plugin-recents-card", active("recent-channel-switcher") || active("recent-dm-switcher"));
    show("plugin-recent-channels", active("recent-channel-switcher"));
    show("plugin-recent-dms", active("recent-dm-switcher"));
    const noteAllowed = active("channel-notes") && Boolean(state.route);
    $("work-note").disabled = !noteAllowed;
    $("note-save").disabled = !noteAllowed;
    const nextNote = JSON.stringify([state.route, state.plugins.currentNote, noteAllowed]);
    if (noteSignature !== nextNote) {
      noteSignature = nextNote;
      $("work-note").value = noteAllowed ? state.plugins.currentNote : "";
    }
    const routes = [state.plugins.bookmarks, state.plugins.recentChannels, state.plugins.recentDms];
    const signature = JSON.stringify(routes);
    if (renderedRoutes === signature) return;
    renderedRoutes = signature;
    ["message-bookmark-list", "recent-channels-list", "recent-dms-list"].forEach((list, index) => {
      $(list).replaceChildren(...routes[index].map((item, position) => {
        const row = el("li");
        const title = index === 0 ? item.name : item.name + " " + (position + 1);
        row.append(button(title, () => void call(index === 0 ?
          api.pluginBookmark({ action: "open", route: item.route }) : api.openRoute(item.route)), "route-button"));
        if (index === 0) {
          const remove = button("Quitar", () => void call(api.pluginBookmark({ action: "remove", route: item.route })), "text-button");
          remove.setAttribute("aria-label", "Quitar " + title);
          row.append(remove);
        }
        return row;
      }));
    });
    show("recent-channels-empty", !routes[1].length);
    show("recent-dms-empty", !routes[2].length);
  }
  $("quick-note").addEventListener("click", async () => {
    if (await call(api.navigate("plugins"))) $("work-note").focus();
  });
  $("note-save").addEventListener("click", async () => {
    if (!state?.route) return;
    const result = await call(api.pluginNote({ route: state.route, text: $("work-note").value }));
    if (result) feedback("work-feedback", result.persistError ? "No se pudo guardar en el equipo." : "Nota actualizada.");
  });
  $("message-bookmark-form").addEventListener("submit", async event => {
    event.preventDefault();
    const route = $("message-bookmark-url").value.trim();
    const name = $("message-bookmark-name").value.trim();
    const result = await call(api.pluginBookmark({ action: "add", route, name }));
    try {
      const url = new URL(route, result?.nativeOrigin);
      const saved = result?.plugins.bookmarks.some(item => item.route === url.pathname.replace(/\/$/, "") && item.name === name);
      feedback("work-feedback", saved ? (result.persistError ? "Solo se guardó en esta sesión." : "Enlace guardado.") : "Añade un enlace oficial que apunte a un mensaje, no solo a un canal.");
      if (saved) event.target.reset();
    } catch { feedback("work-feedback", "El enlace no es válido."); }
  });

  function buildCenter() {
    if (themeControls) return;
    themeControls = true;
    const themeOptions = Object.entries(state.themeNames);
    const quick = $("quick-theme");
    quick.replaceChildren(selectOption("", "Personalizado"), ...themeOptions.map(([id, name]) => selectOption(id, name)));
    $("font-select").replaceChildren(...state.typefaces.map(([id, name]) => selectOption(id, name)));
    const list = $("theme-list");
    for (const [id, name] of themeOptions) {
      const tile = button(name, async () => {
        const result = await call(api.selectTheme(id));
        if (result) feedback("system-feedback", result.persistError ? "La paleta se aplicó solo en esta sesión." : "Paleta " + name + " aplicada.");
      }, "theme-tile");
      tile.dataset.themeSelect = id;
      const swatch = el("span", undefined, "theme-swatch");
      swatch.setAttribute("aria-hidden", "true");
      for (const [i, key] of ["background", "surface", "accent"].entries()) {
        const value = state.presets[id]?.[key];
        if (/^#[0-9a-f]{6}$/i.test(value)) swatch.style.setProperty("--swatch-" + i, value);
      }
      tile.prepend(swatch);
      list.append(tile);
    }
  }
  function refreshCenter() {
    buildCenter();
    const metric = value => Number.isFinite(value) ? n.format(value) + " ms" : "Sin medición";
    feedback("metric-startup", metric(state.plugins.metrics.startupMs));
    feedback("metric-host", metric(state.plugins.metrics.hostLoadMs));
    feedback("metric-plugins", String(state.plugins.active.length));
    feedback("security-sandbox", state.guard.sandbox && !state.guard.nodeIntegration ? "Activo" : "No verificado");
    feedback("security-isolated", state.guard.contextIsolation && state.guard.isolatedSession ? "Sí" : "No verificado");
    feedback("security-media", (state.allowedMedia.audio ? "Mic permitido" : "Mic sin permiso") + " · " + (state.allowedMedia.video ? "Cámara permitida" : "Cámara sin permiso"));
    $("guard-clear-permissions").disabled = !(state.allowedMedia.audio || state.allowedMedia.video);
    $("recovery-safe").checked = state.safeMode;
    $("plugin-reset").disabled = !state.plugins.enabled.length && !Object.keys(state.plugins.options).length;
    show("quick-theme-label", active("quick-theme-switcher") && state.hostStatus !== "login");
    show("quick-toolbox", active("dragoncord-toolbox"));
    show("quick-timing", active("startup-timings"));
    feedback("quick-timing", "Arranque: " + metric(state.plugins.metrics.startupMs));
    const library = active("theme-library");
    show("theme-library-note", !library);
    for (const tile of $("theme-list").children) tile.hidden = !library && !basePalettes.has(tile.dataset.themeSelect);
    for (const item of $("quick-theme").options) item.disabled = Boolean(item.value) && !library && !basePalettes.has(item.value);
    const chosen = Object.keys(state.presets).find(id => ["accent", "background", "surface", "border"].every(key => state.presets[id][key] === state.appearance[key])) ?? "";
    $("quick-theme").value = chosen;
    $("font-select").value = state.appearance.typeface;
    const signature = chosen + "/" + state.appearance.typeface;
    if (renderedThemes === signature) return;
    renderedThemes = signature;
    if (typeof state.palette.font === "string") $("font-preview").style.fontFamily = state.palette.font;
    for (const tile of $("theme-list").children) tile.setAttribute("aria-pressed", String(tile.dataset.themeSelect === chosen));
  }
  for (const jump of document.querySelectorAll("[data-center-jump]")) {
    jump.addEventListener("click", () => $(jump.dataset.centerJump)?.focus());
  }
  $("quick-theme").addEventListener("change", event => {
    if (event.target.value) void call(api.selectTheme(event.target.value));
  });
  $("font-select").addEventListener("change", async event => {
    const result = await call(api.selectFont(event.target.value));
    if (result) feedback("system-feedback", result.persistError ? "La fuente se aplicó solo en esta sesión." : "Fuente aplicada.");
  });
  $("quick-toolbox").addEventListener("click", () => void call(api.navigate("system")));
  $("quick-timing").addEventListener("click", async () => {
    if (await call(api.navigate("system"))) $("boost-card").focus();
  });
  $("guard-clear-permissions").addEventListener("click", async () => {
    if (await call(api.host("clear-grants"))) feedback("system-feedback", "Permisos futuros restablecidos; para detener una llamada, usa Discord.");
  });
  $("recovery-safe").addEventListener("change", event => void call(api.safeMode(event.target.checked)));
  $("plugin-reset").addEventListener("click", () => {
    $("plugin-reset-confirm").returnValue = "cancel";
    $("plugin-reset-confirm").showModal();
  });
  $("plugin-reset-confirm").addEventListener("close", async event => {
    if (event.target.returnValue !== "reset") return;
    const result = await call(api.pluginReset());
    if (result) feedback("system-feedback", result.persistError ? "Solo se restableció esta sesión." : "Activaciones y opciones restablecidas.");
  });

  $("settings-export").addEventListener("click", async () => {
    try {
      $("settings-backup").value = await api.settingsExport();
      $("settings-backup").focus();
      $("settings-backup").select();
      feedback("system-feedback", "Copia generada. Puedes seleccionarla y copiarla.");
    } catch { feedback("system-feedback", "No se pudo generar la copia."); }
  });
  $("settings-restore").addEventListener("click", () => {
    if (!$("settings-backup").value.trim()) return feedback("system-feedback", "Pega una copia de DragonCord Desktop.");
    $("settings-restore-confirm").returnValue = "cancel";
    $("settings-restore-confirm").showModal();
  });
  $("settings-restore-confirm").addEventListener("close", async event => {
    if (event.target.returnValue !== "restore") return;
    try {
      const result = await api.settingsRestore($("settings-backup").value);
      feedback("system-feedback", result.ok ?
        (result.persisted ? "Copia aplicada y guardada." : "Copia aplicada solo en esta sesión.") :
        "Formato no compatible. No se cambió ningún ajuste.");
    } catch { feedback("system-feedback", "No se pudo aplicar la copia."); }
  });
  const allowEffects = () => state && state.palette.motion && !reduceMotion.matches && !["chat", "voice", "profiles"].includes(state.active);
  let snowIntensity = "";
  let catFrame = 0;
  let pointerX = 0, pointerY = 0;
  document.addEventListener("pointermove", event => {
    if (!allowEffects() || !active("oneko")) return;
    pointerX = event.clientX;
    pointerY = event.clientY;
    if (catFrame) return;
    catFrame = requestAnimationFrame(() => {
      catFrame = 0;
      if (!allowEffects() || !active("oneko")) return;
      $("plugin-cat").style.transform = "translate(" + Math.max(0, Math.min(innerWidth - 28, pointerX - 25)) +
        "px," + Math.max(0, Math.min(innerHeight - 28, pointerY + 13)) + "px)";
    });
  }, { passive: true });
  function effects() {
    show("plugin-cat", allowEffects() && active("oneko"));
    const showSnow = allowEffects() && active("snowfall");
    show("plugin-snow", showSnow);
    const intensity = showSnow ? state.plugins.options[P("snowfall")] ?? "light" : "";
    if (intensity === snowIntensity) return;
    snowIntensity = intensity;
    $("plugin-snow").replaceChildren(...Array.from({ length: intensity === "dense" ? 22 : intensity ? 11 : 0 }, (_, i) => {
      const flake = el("i");
      flake.style.setProperty("--x", i * 31 % 100 + "vw");
      flake.style.setProperty("--duration", 7 + (i % 5) * 2 + "s");
      flake.style.setProperty("--delay", -i / 2 + "s");
      return flake;
    }));
  }
  reduceMotion.addEventListener("change", effects);
  document.addEventListener("pointerdown", event => {
    if (!allowEffects() || !active("click-sparkles") || event.button !== 0 || !Number.isFinite(event.clientX) || !Number.isFinite(event.clientY)) return;
    const sparks = pluginEffects.querySelectorAll(".plugin-spark");
    if (sparks.length >= 12) sparks[0].remove();
    const spark = el("span", "✦", "plugin-spark");
    spark.style.setProperty("--x", event.clientX + "px");
    spark.style.setProperty("--y", event.clientY + "px");
    pluginEffects.append(spark);
    setTimeout(() => spark.remove(), 600);
  }, { passive: true });

  window.dragonPlugins = Object.freeze({
    render(next, runner) {
      const leaving = state?.active === "plugins" && next.active !== "plugins";
      state = next;
      call = runner;
      if (leaving) {
        ++toolRequest;
        for (const id of ["tool-input", "tool-aux", "tool-output"]) $(id).value = "";
        show("tool-output", false);
        show("tool-output-label", false);
        feedback("tool-feedback", "");
      }
      store.hidden = next.active !== "plugins";
      show("system-panel", next.active === "system");
      show("privacy-mask", next.plugins.curtain);
      show("plugin-safe-banner", next.safeMode);
      feedback("catalog-active", String(next.plugins.active.length));
      if (next.active === "plugins") void loadCatalog();
      refreshCards();
      refreshTools();
      refreshWork();
      refreshCenter();
      effects();
    },
  });
})();
