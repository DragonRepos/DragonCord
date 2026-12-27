"use strict";

const api = window.dragonCord;
const byId = id => document.getElementById(id);
const form = byId("appearance-form");
const editable = ["accent", "background", "surface", "border", "radius", "density", "typeface", "motion", "wallpaper", "hostTheme"];
const titles = {
  home: ["DRAGONHOME / INICIO", "Centro de mando"],
  chat: ["DRAGONCHAT / MENSAJES", "Chats y servidores"],
  voice: ["DRAGONVOICE / COMUNICACIÓN", "Canales de voz y llamadas"],
  profiles: ["DRAGONPROFILES / COMUNIDAD", "Personas y perfiles"],
  studio: ["DRAGONUI / PERSONALIZACIÓN", "Apariencia del espacio"],
  plugins: ["DRAGONSTORE / COMPLEMENTOS", "Plugins para PC"],
  system: ["GENESIS / CONFIGURACIÓN", "Centro de DragonCord"],
  organizer: ["GENESIS / ORGANIZADOR", "Mis borradores, avisos y plantillas"],
};
const native = new Set(["chat", "voice", "profiles"]);
let current;
let draft;
let draftDirty = false;
let previewSequence = 0;
let listSignature = "";
let addBookmark = false;

function svg(symbol) {
  const item = document.createElementNS("http://www.w3.org/2000/svg", "svg");
  const use = document.createElementNS("http://www.w3.org/2000/svg", "use");
  item.setAttribute("aria-hidden", "true");
  use.setAttribute("href", "#" + symbol);
  item.append(use);
  return item;
}

function applyPalette(el, p) {
  if (!p) return;
  for (const key of ["accent", "background", "surface", "surfaceHigh", "border", "text", "muted", "onAccent"]) {
    if (typeof p[key] !== "string" || !/^#[a-f\d]{6}$/i.test(p[key])) continue;
    el.style.setProperty("--" + key.replace(/[A-Z]/g, c => "-" + c.toLowerCase()), p[key]);
  }
  if (Number.isFinite(p.radius)) el.style.setProperty("--radius", p.radius + "px");
  if (typeof p.font === "string") el.style.setProperty("--display-font", p.font);
  el.dataset.motion = p.motion ? "on" : "off";
  el.dataset.wallpaper = p.wallpaper ? "on" : "off";
  el.dataset.density = p.density;
}

function populateForm(x) {
  for (const key of editable) {
    const field = form.elements.namedItem(key);
    if (field.type === "checkbox") field.checked = x[key] === true;
    else field.value = x[key];
  }
  byId("radius-value").textContent = x.radius + " px";
  reflectPresets(x);
}

function reflectPresets(x) {
  for (const el of document.querySelectorAll("[data-preset]")) {
    const p = current?.presets?.[el.dataset.preset];
    el.setAttribute("aria-pressed", p && ["accent", "background", "surface", "border"].every(key => p[key] === x[key]) ? "true" : "false");
  }
}

function collect() {
  const out = {};
  for (const key of editable) {
    const field = form.elements.namedItem(key);
    out[key] = field.type === "checkbox" ? field.checked : field.type === "range" ? Number(field.value) : field.value;
  }
  return out;
}

async function preview(x) {
  const token = ++previewSequence;
  try {
    const p = await api.previewAppearance(x);
    if (token === previewSequence) applyPalette(byId("preview"), p);
  } catch {
    byId("studio-feedback").textContent = "No se pudo actualizar la vista previa.";
  }
}

function renderList(id, entries, canRemove) {
  const list = byId(id);
  const items = entries.map(({ route, name }) => {
    const row = document.createElement("li");
    const open = document.createElement("button");
    const value = document.createElement("span");
    open.type = "button";
    open.className = "route-button";
    value.textContent = name;
    open.append(svg(canRemove ? "i-star" : "i-clock"), value, svg("i-arrow"));
    open.addEventListener("click", () => void run(api.openRoute(route)));
    row.append(open);
    if (canRemove) {
      const remove = document.createElement("button");
      remove.type = "button";
      remove.className = "icon-button";
      remove.title = "Quitar favorito";
      remove.setAttribute("aria-label", "Quitar favorito: " + name);
      remove.append(svg("i-cross"));
      remove.addEventListener("click", () => void run(api.favoriteRemove(route)));
      row.append(remove);
    }
    return row;
  });
  list.replaceChildren(...items);
}

function render(state) {
  if (!state?.active || !titles[state.active]) return;
  current = state;
  const isHost = native.has(state.active);
  document.body.dataset.page = state.active;
  applyPalette(document.documentElement, state.palette);
  byId("kicker").textContent = titles[state.active][0];
  byId("active-title").textContent = titles[state.active][1];
  byId("home-panel").hidden = state.active !== "home";
  byId("studio-panel").hidden = state.active !== "studio";
  byId("host-panel").hidden = !isHost;
  byId("host-toolbar").hidden = !isHost;
  byId("friends-btn").hidden = state.active !== "profiles";
  byId("back-btn").disabled = !state.history.back;
  byId("forward-btn").disabled = !state.history.forward;
  byId("favorite-btn").disabled = !state.route;
  byId("favorite-form").hidden = !addBookmark || state.active !== "home" || !state.route;
  byId("host-error").hidden = state.hostStatus !== "error";
  byId("host-error-note").textContent = state.hostNotice || "Comprueba tu conexión y vuelve a intentar.";
  for (const button of document.querySelectorAll("#dock-links [data-nav]")) {
    if (button.dataset.nav === state.active) button.setAttribute("aria-current", "page");
    else button.removeAttribute("aria-current");
  }
  const status = state.hostStatus === "login" ? "INICIO DE SESIÓN OFICIAL" : state.hostStatus === "workspace" ? "DISCORD WEB" : state.hostStatus === "error" ? "NO DISPONIBLE" : "CARGANDO DISCORD";
  byId("status-label").textContent = isHost ? status : "ESPACIO LOCAL";
  byId("origin-label").textContent = isHost ? "https://discord.com" : "DragonCord";
  byId("version-text").textContent = "GENESIS / " + state.version;
  byId("recent-setting").checked = state.recentEnabled;
  byId("safe-setting").checked = state.safeMode;
  const baseFooter = !isHost ? "Preferencias y favoritos en este equipo"
    : state.active === "voice" ? "Usa los controles de Discord. Compartir pantalla no está incluido."
    : state.active === "profiles" ? "Pulsa Amigos o abre un perfil en Discord Web."
    : "Tus mensajes y archivos se gestionan en Discord Web.";
  byId("bottom-note").textContent = (isHost && state.hostNotice) || baseFooter;
  byId("permissions-note").hidden = state.active !== "voice";
  byId("permissions-note").textContent = "Mic " + (state.allowedMedia.audio ? "permitido" : "sin permiso") + " · Cámara " + (state.allowedMedia.video ? "permitida" : "sin permiso");
  byId("clear-permissions").hidden = state.active !== "voice" || !(state.allowedMedia.audio || state.allowedMedia.video);

  const signature = JSON.stringify([state.favorites, state.recents, state.recentEnabled]);
  if (signature !== listSignature) {
    listSignature = signature;
    renderList("favorites-list", state.favorites, true);
    renderList("recents-list", state.recents, false);
    byId("favorites-empty").hidden = state.favorites.length > 0;
    byId("recents-empty").hidden = state.recents.length > 0;
    byId("recents-empty").textContent = state.recentEnabled ? "Los canales que abras aparecerán aquí hasta que cierres DragonCord." : "Opcional. No guarda mensajes ni historial en disco.";
  }
  if (!draftDirty) {
    draft = state.appearance;
    populateForm(draft);
    applyPalette(byId("preview"), state.palette);
  }
  if (state.persistError) byId("studio-feedback").textContent = "No se pudo escribir el archivo local. Los cambios se mantienen solo en esta sesión.";
  window.dragonPlugins?.render(state, run);
  window.dragonOrganizer?.render(state, run);
  window.dragonUpdates?.render(state, run);
}

async function run(action) {
  try {
    const state = await action;
    render(state);
    return state;
  } catch {
    byId("bottom-note").textContent = "No se pudo completar esa acción.";
    return null;
  }
}

for (const el of document.querySelectorAll("[data-nav]")) {
  el.addEventListener("click", async () => {
    addBookmark = false;
    const state = await run(api.navigate(el.dataset.nav));
    if (state?.active === el.dataset.nav && el.dataset.navTarget) byId(el.dataset.navTarget)?.focus();
  });
}
window.addEventListener("keydown", event => {
  const keys = ["home", "chat", "voice", "profiles", "studio", "plugins", "system", "organizer"];
  if (!event.altKey || event.ctrlKey || event.shiftKey || event.metaKey || !/^[1-8]$/.test(event.key)) return;
  event.preventDefault();
  addBookmark = false;
  void run(api.navigate(keys[Number(event.key) - 1]));
});
for (const [id, action] of [["back-btn", "back"], ["forward-btn", "forward"], ["reload-btn", "reload"], ["friends-btn", "friends"], ["browser-btn", "browser"], ["retry-btn", "reload"], ["fallback-browser-btn", "browser"], ["clear-permissions", "clear-grants"]]) {
  byId(id).addEventListener("click", () => void run(api.host(action)));
}
byId("favorite-btn").addEventListener("click", async () => {
  addBookmark = true;
  await run(api.navigate("home"));
  byId("favorite-name").value = "";
  byId("favorite-name").focus();
});
byId("favorite-cancel").addEventListener("click", () => {
  addBookmark = false;
  if (current) render(current);
});
byId("favorite-form").addEventListener("submit", async event => {
  event.preventDefault();
  const result = await run(api.favoriteAdd(byId("favorite-name").value));
  if (result) {
    addBookmark = false;
    render(result);
  }
});
byId("recent-setting").addEventListener("change", event => void run(api.settingRecent(event.target.checked)));
byId("safe-setting").addEventListener("change", event => void run(api.safeMode(event.target.checked)));

function changed() {
  draft = collect();
  draftDirty = true;
  byId("radius-value").textContent = draft.radius + " px";
  byId("studio-feedback").textContent = "Cambios sin guardar.";
  reflectPresets(draft);
  void preview(draft);
}
form.addEventListener("input", changed);
for (const button of document.querySelectorAll("[data-preset]")) {
  button.addEventListener("click", () => {
    const choice = current?.presets?.[button.dataset.preset];
    if (!choice) return;
    const value = { ...choice, motion: form.elements.motion.checked, wallpaper: form.elements.wallpaper.checked, hostTheme: form.elements.hostTheme.checked };
    populateForm(value);
    changed();
  });
}
form.addEventListener("submit", async event => {
  event.preventDefault();
  const button = byId("save-appearance");
  button.disabled = true;
  const result = await run(api.saveAppearance(collect()));
  button.disabled = false;
  if (!result) return;
  draftDirty = false;
  ++previewSequence;
  render(result);
  byId("studio-feedback").textContent = result.persistError ? "No se pudo guardar en el equipo." : "Apariencia guardada.";
});
byId("reset-appearance").addEventListener("click", async () => {
  draftDirty = false;
  ++previewSequence;
  const result = await run(api.resetAppearance());
  if (result) byId("studio-feedback").textContent = result.persistError ? "No se pudo guardar en el equipo." : "Apariencia original restaurada.";
});

if (api) {
  api.onState(render);
  void run(api.state());
} else {
  byId("bottom-note").textContent = "La conexión local con DragonCord no está disponible.";
}
setTimeout(() => byId("boot").remove(), 850);
