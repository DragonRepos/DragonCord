"use strict";

(() => {
  const section = document.getElementById("native-patch-card");
  const list = document.getElementById("native-patch-list");
  const feedback = document.getElementById("native-patch-feedback");
  const refresh = document.getElementById("native-patch-scan");
  const api = window.dragonCord;
  if (!section || !list || !feedback || !refresh || !api?.nativePatchScan) return;
  let busy = false;
  let initialized = false;
  let rows = [];
  const statuses = {
    ready: "Detectado · sin parche", prepared: "Arranque original · preparación pendiente",
    patched: "Parche DragonCord aplicado", missing: "No detectado",
    unsupported: "No compatible", conflict: "Requiere revisión",
  };
  const labels = { stable: "Discord normal", canary: "Discord Canary" };
  const create = (tag, cls, text) => {
    const item = document.createElement(tag);
    if (cls) item.className = cls;
    if (typeof text === "string") item.textContent = text;
    return item;
  };
  const action = (label, kind, row) => {
    const button = create("button", kind !== "remove" ? "primary-button" : "outline-button", label);
    button.type = "button";
    button.disabled = busy;
    button.addEventListener("click", async () => {
      if (busy) return;
      busy = true;
      render();
      feedback.textContent = "Comprobando el canal y el archivo original…";
      try {
        const response = await api.nativePatchAction({ action: kind, channel: row.channel, version: row.version });
        if (Array.isArray(response?.rows)) rows = response.rows;
        feedback.textContent = response?.message ?? "No se pudo completar la comprobación.";
      } catch { feedback.textContent = "No se pudo completar el cambio. Vuelve a detectar primero."; }
      finally { busy = false; render(); refresh.focus(); }
    });
    return button;
  };
  function render() {
    refresh.disabled = busy;
    section.setAttribute("aria-busy", busy ? "true" : "false");
    list.replaceChildren();
    for (const row of rows) {
      if (!Object.hasOwn(labels, row?.channel)) continue;
      const item = create("article", "local-card native-channel");
      const heading = create("header", "native-channel-head");
      const name = create("h3", "", labels[row.channel]);
      heading.append(name);
      if (row.version) heading.append(create("span", "native-version", row.version));
      const tag = create("p", "native-channel-status", statuses[row.status] ?? "Estado no reconocido");
      tag.dataset.nativeStatus = Object.hasOwn(statuses, row.status) ? row.status : "unknown";
      item.append(heading, tag);
      if (row.payloadRevision && row.status === "patched") item.append(create("p", "system-copy", "Complemento rev. " + row.payloadRevision));
      if (row.reason) item.append(create("p", "system-copy", row.reason));
      if (row.updateAvailable) item.append(create("p", "system-copy", "El nuevo centro se abre en Ajustes de usuario → DragonCord. Actualiza el parche para obtenerlo sin perder tus preferencias."));
      const buttons = create("div", "field-row");
      if (row.updateAvailable) buttons.append(action("Actualizar parche", "upgrade", row));
      else if (row.status === "ready" || row.status === "prepared") buttons.append(action(
        row.status === "prepared" ? "Completar parche" : row.recovery?.length ? "Aplicar a la nueva versión" : "Aplicar parche", "apply", row));
      if (row.status === "patched" || row.status === "prepared") buttons.append(action("Retirar parche", "remove", row));
      if (buttons.childElementCount) item.append(buttons);
      if (row.recovery?.length) {
        item.append(create("p", "system-copy", "También se detectó un complemento propio en otra instalación de este canal. No se modifica automáticamente."));
        const recovery = create("div", "field-row");
        for (const old of row.recovery) recovery.append(action("Restaurar " + old.version, "remove", { channel: row.channel, version: old.version }));
        item.append(recovery);
      }
      list.append(item);
    }
  }
  async function scan() {
    if (busy) return;
    busy = true;
    initialized = true;
    render();
    feedback.textContent = "Detectando Discord normal y Canary…";
    try {
      const response = await api.nativePatchScan();
      if (Array.isArray(response)) rows = response;
      feedback.textContent = "Detección completada. No se ha modificado Discord.";
    } catch { feedback.textContent = "No se pudieron comprobar las instalaciones."; }
    finally { busy = false; render(); }
  }
  refresh.addEventListener("click", scan);
  api.onState(state => { if (!initialized && state?.active === "system") void scan(); });
})();
