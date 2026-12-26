"use strict";

(() => {
  const element = id => document.getElementById(id);
  const api = window.dragonCord;
  const mib = value => (Math.max(0, Number(value) || 0) / 1048576).toFixed(1);
  let dispatch;
  let notice = "";
  const strings = {
    unavailable: "El actualizador integrado está disponible en DragonCord para Windows x64.",
    idle: "Aún no se han buscado actualizaciones en esta sesión.",
    checking: "Buscando una versión firmada…",
    current: "No hay una versión Alpha nueva con firma verificada.",
    available: "Hay una actualización firmada: ",
    ready: "Actualización verificada y lista: ",
    error: "No se pudo completar la comprobación.",
  };
  function render(state, run) {
    dispatch = run;
    const update = state.updates;
    if (!update) return;
    const active = ["checking", "downloading"].includes(update.status) || update.handoffBusy;
    element("update-version").textContent = update.version;
    element("update-automatic").checked = update.automatic === true;
    element("update-automatic").disabled = !update.supported || update.handoffBusy || update.preferenceBusy;
    element("update-check").disabled = !update.supported || active;
    element("update-download").hidden = !update.supported || update.ready || !update.nextVersion || active;
    element("update-cancel").hidden = !["checking", "downloading"].includes(update.status);
    element("update-handoff").hidden = !update.supported || !update.ready;
    element("update-handoff").disabled = active;
    element("update-handoff").textContent = update.kind === "portable" ? "Guardar nueva copia portátil" : "Abrir instalador";
    element("update-method").textContent = update.kind === "portable"
      ? "La copia portátil nueva se guarda por separado. Cierra DragonCord antes de abrirla."
      : "El instalador conserva tu perfil; Windows confirma la instalación. No se ejecuta en segundo plano.";
    const progress = element("update-progress");
    progress.hidden = update.status !== "downloading";
    progress.value = update.bytes > 0 ? Math.min(100, Math.round(100 * update.received / update.bytes)) : 0;
    const summary = update.status === "downloading"
      ? "Descargando: " + mib(update.received) + " / " + mib(update.bytes) + " MiB"
      : (strings[update.status] ?? "") + (["available", "ready"].includes(update.status) ? update.nextVersion : "");
    const text = update.feedback || update.message || (update.handoffBusy ? "Preparando la actualización verificada…" : summary);
    if (notice !== text) { notice = text; element("update-status").textContent = text; }
    element("update-badge").hidden = !update.supported || (!update.ready && update.status !== "available");
    element("update-badge").textContent = update.ready ? "Actualización lista" : "Nueva versión";
  }
  for (const [id, action] of [
    ["update-check", "check"], ["update-download", "download"], ["update-cancel", "cancel"],
    ["update-handoff", "handoff"], ["update-releases", "releases"],
  ]) element(id).addEventListener("click", () => { if (dispatch) void dispatch(api.updateAction({ action })); });
  element("update-automatic").addEventListener("change", event => {
    if (dispatch) void dispatch(api.updateAction({ action: "automatic", value: event.target.checked }));
  });
  element("update-badge").addEventListener("click", async () => {
    if (!dispatch) return;
    await dispatch(api.navigate("system"));
    element("updates-card").focus();
    element("updates-card").scrollIntoView({ block: "nearest" });
  });
  window.dragonUpdates = Object.freeze({ render });
})();
