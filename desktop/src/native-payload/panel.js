(() => {
  "use strict";
  // This script runs in a separate world with no Node or privileged bridge. Never touch host account storage.
  if (typeof require !== "undefined" || typeof process !== "undefined" ||
      !["https://discord.com", "https://canary.discord.com"].includes(location.origin) ||
      !/^\/channels\/(?:@me|[1-9]\d{0,24})(?:\/[1-9]\d{0,24}(?:\/[1-9]\d{0,24})?)?\/?$/.test(location.pathname)) return false;
  const root = document.documentElement;
  if (!root || !document.body) return false;
  if (document.getElementById("dragoncord-native-addon")) return globalThis.dragonCordNativePanel === true;
  const preferenceKey = "dragoncord.native.appearance.v1";
  const defaults = Object.freeze({ palette: "genesis", smooth: false, quiet: false, media: false, promo: false });
  const skins = Object.freeze({ genesis: "Genesis · azul eléctrico", glacier: "Glacier · azul hielo", eclipse: "Eclipse · violeta", original: "Discord · original" });
  const names = Object.freeze([
    ["smooth", "SmoothType", "Aplica un cursor y una selección del color Genesis al editor visible."],
    ["quiet", "Declutter", "Oculta adornos y efectos de perfil compatibles en este dispositivo."],
    ["media", "HideMedia", "Oculta la vista de adjuntos y embeds compatibles, sin borrar mensajes."],
    ["promo", "NoNitroUpsell · Questify", "Reduce tarjetas promocionales compatibles; no modifica recompensas."],
  ]);
  let saved = { ...defaults };
  try {
    const value = JSON.parse(localStorage.getItem(preferenceKey) ?? "null");
    if (value && typeof value === "object") {
      if (Object.hasOwn(skins, value.palette)) saved.palette = value.palette;
      for (const [key] of names) if (typeof value[key] === "boolean") saved[key] = value[key];
    }
  } catch { /* Fresh, local appearance defaults only. */ }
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
  const wrap = el("div", "dc-native-frame");
  wrap.id = "dragoncord-native-addon";
  const trigger = button("dc-native-trigger", "DragonCord");
  trigger.setAttribute("data-dc-native-trigger", "");
  trigger.setAttribute("aria-expanded", "false");
  trigger.setAttribute("aria-controls", "dc-native-panel");
  trigger.setAttribute("aria-keyshortcuts", "Alt+Shift+D");
  const emblem = el("span", "dc-native-emblem", "◆");
  emblem.setAttribute("aria-hidden", "true");
  trigger.prepend(emblem);
  const panel = el("section", "dc-native-panel");
  panel.id = "dc-native-panel";
  panel.hidden = true;
  panel.setAttribute("aria-labelledby", "dc-native-title");
  const header = el("div", "dc-native-layout");
  const titleWrap = el("div");
  titleWrap.append(el("small", "dc-native-tag", "GENESIS / NATIVO"));
  const title = el("h2", "", "DragonCord");
  title.id = "dc-native-title";
  titleWrap.append(title);
  const close = button("dc-native-close", "✕");
  close.setAttribute("aria-label", "Cerrar panel DragonCord");
  header.append(titleWrap, close);
  const banner = el("p", "dc-native-sub", "Complemento local en Discord de escritorio. Los chats, voz y sesión siguen siendo de Discord.");
  const paletteLabel = el("label", "dc-native-setting");
  paletteLabel.append(el("span", "dc-native-label", "Paleta DragonThemes"));
  const select = el("select", "dc-native-select");
  select.setAttribute("data-dc-native-option", "palette");
  for (const [key, name] of Object.entries(skins)) {
    const option = el("option", "", name);
    option.value = key;
    select.append(option);
  }
  paletteLabel.append(select);
  const controls = new Map();
  const options = el("div", "dc-native-options");
  options.append(el("h3", "dc-native-heading", "Ajustes visuales"));
  for (const [key, name, desc] of names) {
    const label = el("label", "dc-native-option");
    const text = el("div");
    text.append(el("span", "dc-native-label", name), el("small", "", desc));
    const checkbox = el("input");
    checkbox.type = "checkbox";
    checkbox.setAttribute("data-dc-native-option", key);
    controls.set(key, checkbox);
    label.append(text, checkbox);
    options.append(label);
  }
  const bottom = el("div", "dc-native-layout dc-native-footer");
  const reset = button("dc-native-reset", "Restaurar visuales");
  const status = el("small", "dc-native-status", "Solo en este equipo.");
  status.setAttribute("role", "status");
  bottom.append(reset, status);
  panel.append(header, banner, paletteLabel, options, bottom);
  wrap.append(trigger, panel);
  document.body.append(wrap);
  globalThis.dragonCordNativePanel = true;

  let pulse;
  const eligible = () => ["https://discord.com", "https://canary.discord.com"].includes(location.origin) &&
    /^\/channels\/(?:@me|[1-9]\d{0,24})(?:\/[1-9]\d{0,24}(?:\/[1-9]\d{0,24})?)?\/?$/.test(location.pathname);
  const refresh = (store = false) => {
    root.dataset.dcNativePalette = saved.palette;
    select.value = saved.palette;
    for (const [key] of names) {
      root.toggleAttribute("data-dc-native-" + key, saved[key]);
      controls.get(key).checked = saved[key];
    }
    if (store) {
      try { localStorage.setItem(preferenceKey, JSON.stringify(saved)); status.textContent = "Guardado en este equipo."; }
      catch { status.textContent = "Cambio aplicado durante esta sesión."; }
    }
  };
  const open = value => {
    panel.hidden = !value;
    trigger.setAttribute("aria-expanded", value ? "true" : "false");
    (value ? close : trigger).focus();
  };
  const onKey = event => {
    if (event.isComposing || event.repeat) return;
    if (event.altKey && event.shiftKey && !event.ctrlKey && !event.metaKey && event.code === "KeyD") {
      if (event.defaultPrevented) return;
      event.preventDefault();
      open(panel.hidden);
    } else if (event.key === "Escape" && !panel.hidden && wrap.contains(document.activeElement)) {
      event.preventDefault();
      open(false);
    }
  };
  const cleanup = () => {
    clearInterval(pulse);
    document.removeEventListener("keydown", onKey);
    delete root.dataset.dcNativePalette;
    for (const [key] of names) root.removeAttribute("data-dc-native-" + key);
    wrap.remove();
    delete globalThis.dragonCordNativePanel;
  };
  trigger.addEventListener("click", () => open(panel.hidden));
  close.addEventListener("click", () => open(false));
  select.addEventListener("change", () => { if (Object.hasOwn(skins, select.value)) { saved.palette = select.value; refresh(true); } });
  for (const [key, box] of controls) box.addEventListener("change", () => { saved[key] = box.checked; refresh(true); });
  reset.addEventListener("click", () => { saved = { ...defaults, palette: "original" }; refresh(true); });
  document.addEventListener("keydown", onKey);
  addEventListener("pagehide", cleanup, { once: true });
  pulse = setInterval(() => { if (!eligible() || !wrap.isConnected) cleanup(); }, 500);
  refresh();
  return true;
})();
