"use strict";

const mobile = require("./mobile-catalog.json");
const { TOOL_DEFINITIONS, runTool } = require("./plugin-tools.cjs");
const P = id => "dragoncord." + id;
const own = (value, key) => Object.hasOwn(value, key);
const option = (label, choices, defaultValue = choices[0][0]) => ({ label, choices, default: defaultValue });
const definitions = [
  ["smooth-type", "host", "Personaliza el cursor y la selección del editor de mensajes en Discord Web.", option("Color del cursor", [["accent","Acento del tema"],["white","Blanco"],["cyan","Cian"]])],
  ["declutter", "host", "Oculta efectos animados de perfil y adornos de avatar compatibles, solo en tu pantalla.", option("Qué reducir", [["both","Ambos"],["decorations","Adornos de avatar"],["effects","Efectos de perfil"]])],
  ["no-profile-themes", "host", "Usa un fondo de perfil neutro en superficies web compatibles; no modifica tus datos ni los de otros.", null],
  ["hide-media", "host", "Oculta vistas previas de adjuntos y embeds compatibles en el chat. En PC es un filtro global, no por mensaje.", null],
  ["no-nitro-upsell", "host", "Oculta únicamente tarjetas con marcador visual Nitro Upsell cuando Discord Web lo expone. No altera Nitro ni sus permisos.", null],
  ["questify", "host", "Oculta banners promocionales de misiones compatibles. No completa misiones ni altera recompensas.", null],
  ["quick-theme-switcher", "shell", "Cambia a una paleta local desde la barra superior sin abrir Studio.", null],
  ["theme-library", "shell", "Añade las once paletas de Android adaptadas a DragonThemes. No ejecuta CSS ni descarga temas de terceros.", null],
  ["privacy-curtain", "shell", "Cubre el chat cuando la ventana pierde el foco. No impide capturas ni sustituye el bloqueo de Windows.", null],
  ["channel-notes", "shell", "Guarda notas escritas por ti para el canal abierto. Solo en este perfil de Windows.", null],
  ["bookmarks", "shell", "Guarda manualmente enlaces completos de mensajes autorizados y vuelve a ellos en Discord.", null],
  ["recent-channel-switcher", "shell", "Muestra canales de servidor abiertos durante esta sesión, sin almacenar historial en disco.", null],
  ["recent-dm-switcher", "shell", "Muestra chats directos abiertos durante esta sesión, sin almacenar historial en disco.", null],
  ["startup-timings", "shell", "Muestra el tiempo real de arranque en la barra inferior y da acceso rápido a DragonBoost.", null],
  ["click-sparkles", "shell", "Dibuja destellos en la interfaz local al pulsar, respetando la preferencia de movimiento reducido.", null],
  ["snowfall", "shell", "Añade nieve animada al escritorio Genesis; no se superpone al inicio de sesión ni a Discord Web.", option("Intensidad", [["light","Suave"],["dense","Intensa"]])],
  ["oneko", "shell", "Un gato sigue el puntero por las pantallas locales de Genesis. Respeta el movimiento reducido.", null],
  ["draft-list", "shell", "Guarda borradores manuales vinculados a canales y vuelve a ellos. No lee ni sincroniza el editor de Discord.", null],
  ["message-reminders", "shell", "Agenda un aviso local de un enlace de mensaje. Aparece al llegar la hora o al volver a abrir DragonCord.", null],
  ["remind-me", "shell", "Programa recordatorios de texto locales y persistentes; se muestran en este cliente cuando esté abierto, nunca se envían a Discord.", null],
  ["message-tags", "shell", "Etiqueta enlaces completos de mensajes con hasta seis etiquetas privadas y búscalos en el organizador. No modifica mensajes de Discord.", null],
  ["custom-commands", "shell", "Incluye plantillas con parámetros para copiar manualmente. No registra comandos en Discord, ni ejecuta ni envía texto.", null],
  ["status-presets", "shell", "Guarda estados de texto para elegir y copiar manualmente. No cambia el estado de Discord por ti.", null],
  ["timezones", "shell", "Relojes de las zonas horarias que elijas, con nombres locales. No busca horarios, usuarios ni mensajes de otras cuentas.", null],
  ["dragoncord-toolbox", "shell", "Abre acciones rápidas locales: DragonStore, DragonBoost, DragonGuard y DragonRecovery.", null],
].map(([id, scope, description, setting]) => ({ id: P(id), scope, description, setting }));
const tools = TOOL_DEFINITIONS.map(tool => ({ id: tool.id, scope: "tool", description: tool.description, tool }));
const trusted = new Map([...definitions, ...tools].map(entry => [entry.id, entry]));
const mobileIds = new Set(mobile.map(entry => entry.id));
if (trusted.size !== definitions.length + tools.length || [...trusted.keys()].some(id => !mobileIds.has(id))) {
  throw new Error("Desktop plugin registry must map unique built-ins to Android catalog IDs");
}

const entries = mobile.map(item => {
  const match = trusted.get(item.id);
  if (!match) return {
    id: item.id, name: item.name, tags: item.tags, description: item.description,
    popular: item.popular, status: item.availability === "unsupported" ? "unsupported" : "pending", reason: item.reason, reasonCode: item.reasonCode,
  };
  return {
    id: item.id, name: item.name, tags: item.tags, popular: item.popular, description: match.description,
    status: "available", scope: match.scope, setting: match.setting, tool: match.tool,
  };
});
entries.sort((a, b) => Number(b.status === "available") - Number(a.status === "available") || (a.popular ?? 999) - (b.popular ?? 999) || a.name.localeCompare(b.name, "en"));
const categories = [...new Set(entries.flatMap(item => item.tags ?? []))].sort();
function catalog() {
  const counts = { available: 0, pending: 0, unsupported: 0 };
  for (const entry of entries) counts[entry.status]++;
  return { entries, categories, counts };
}

const empty = () => ({ enabled: [], options: {}, notes: {}, bookmarks: [] });
function cleanText(value, maxLength) {
  return typeof value === "string" ? value.trim().replace(/[\u0000-\u0008\u000b-\u001f\u007f]/g,"").slice(0, maxLength) : "";
}
function pluginPrefs(input, bookmarkRoute, messageRoute) {
  const result = empty();
  const data = input && typeof input === "object" && !Array.isArray(input) ? input : {};
  if (Array.isArray(data.enabled)) result.enabled = [...new Set(data.enabled.slice(0, mobile.length * 2).filter(id => trusted.has(id)))].sort();
  if (data.options && typeof data.options === "object") {
    for (const [id, info] of trusted) {
      const current = own(data.options, id) ? pluginOption(id, data.options[id]) : null;
      if (current && current !== info.setting.default) result.options[id] = current;
    }
  }
  if (data.notes && typeof data.notes === "object") {
    for (const [raw, value] of Object.entries(data.notes).slice(0, 40)) {
      const route = bookmarkRoute(raw);
      const note = cleanText(value, 700);
      if (route && note) result.notes[route] = note;
      if (Object.keys(result.notes).length === 28) break;
    }
  }
  if (Array.isArray(data.bookmarks)) {
    for (const item of data.bookmarks.slice(0, 80)) {
      const route = messageRoute(item?.route);
      const name = cleanText(item?.name, 64).replace(/\s+/g," ");
      if (route && name && !result.bookmarks.some(x => x.route === route)) result.bookmarks.push({ route, name });
      if (result.bookmarks.length === 30) break;
    }
  }
  return result;
}
function pluginOption(id, value) {
  const setting = trusted.get(id)?.setting;
  return setting?.choices.some(([key]) => key === value) ? value : null;
}
function isEnabled(prefs, id) { return prefs.enabled.includes(id); }
function isSupported(id) { return typeof id === "string" && trusted.has(id); }
function activePlugins(prefs, safe) { return safe ? [] : prefs.enabled; }
const selectors = {
  composer: ":is(main [contenteditable=true][role=textbox], [class^=channelTextArea_] [contenteditable=true], [class*=' channelTextArea_'] [contenteditable=true])",
  avatar: ":is(img[class^=avatarDecoration_],img[class*=' avatarDecoration_'],img[class^=avatarDecorationOverlay_],img[class*=' avatarDecorationOverlay_'])",
  profileEffect: ":is([class^=profileEffects_],[class*=' profileEffects_'],[class^=profileEffect_],[class*=' profileEffect_'])",
  profileOuter: ":is([class^=userProfileOuterThemed_],[class*=' userProfileOuterThemed_'],[class^=userPopoutOuter_],[class*=' userPopoutOuter_'])",
  media: "main :is([id^='message-accessories-'],[class^=messageAccessories_],[class*=' messageAccessories_']) :is([class^=imageContainer_],[class^=fileWrapper_],[class^=embedWrapper_])",
  nitro: ":is([class^=nitroUpsellBanner_],[class*=' nitroUpsellBanner_'],[class^=profileUpsellCard_],[class*=' profileUpsellCard_'])",
  quests: ":is([class^=questPromoBanner_],[class*=' questPromoBanner_'],[class^=questBar_],[class*=' questBar_'])",
};
function pluginStyles(prefs, safe, resolvedPalette) {
  const active = new Set(activePlugins(prefs, safe));
  const css = [];
  if (active.has(P("smooth-type"))) {
    const accent = /^#[\da-f]{6}$/i.test(resolvedPalette?.accent ?? "") ? resolvedPalette.accent : "#6da5ff";
    const color = { white: "#ffffff", cyan: "#7ee6ff" }[pluginOption(P("smooth-type"), prefs.options[P("smooth-type")])] ?? accent;
    css.push(selectors.composer + "{caret-color:" + color + " !important}", selectors.composer + "::selection{background:color-mix(in srgb," + color + " 42%,transparent) !important}");
  }
  if (active.has(P("declutter"))) {
    const mode = pluginOption(P("declutter"), prefs.options[P("declutter")]);
    if (mode !== "effects") css.push(selectors.avatar + "{visibility:hidden !important}");
    if (mode !== "decorations") css.push(selectors.profileEffect + "{visibility:hidden !important}");
  }
  if (active.has(P("no-profile-themes"))) {
    css.push(selectors.profileOuter + "{--profile-gradient-primary-color:var(--background-surface-high,var(--background-secondary)) !important;--profile-gradient-secondary-color:var(--background-surface-high,var(--background-secondary)) !important}");
  }
  if (active.has(P("hide-media"))) css.push(selectors.media + "{display:none !important}");
  if (active.has(P("no-nitro-upsell"))) css.push(selectors.nitro + "{display:none !important}");
  if (active.has(P("questify"))) css.push(selectors.quests + "{display:none !important}");
  return css.join("\n");
}
function invokeTool(id, input, aux, prefs, safe) {
  if (!activePlugins(prefs, safe).includes(id) || trusted.get(id)?.scope !== "tool") throw new Error("Activa la herramienta antes de usarla.");
  if (typeof input !== "string" || input.length > 3000 || (aux !== undefined && (typeof aux !== "string" || aux.length > 1000))) {
    throw new Error("La entrada es demasiado larga.");
  }
  const output = runTool(id, input, aux ?? "");
  if (typeof output !== "string") throw new Error("La herramienta no devolvió texto.");
  return output.length > 10000 ? output.slice(0, 9900) + "\n\n[Resultado recortado al límite del escritorio.]" : output;
}
module.exports = { P, catalog, pluginPrefs, pluginOption, isEnabled, isSupported, activePlugins, cleanText, pluginStyles, invokeTool };
