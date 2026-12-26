"use strict";

const { createNativePatchManager, CHANNELS } = require("./native-patch.cjs");

function installNativePatchActions({ handle, dialog, ownerWindow, enabled }) {
  // The trusted main process chooses the profile. Renderer requests only a channel + detected version.
  const manager = createNativePatchManager({ platform: enabled ? process.platform : "unavailable" });
  let busy = false;
  const scan = () => manager.scan();
  handle("native-patch-scan", scan);
  handle("native-patch-action", async request => {
    if (busy) return { ok: false, message: "Ya hay una comprobación nativa en curso." };
    if (!request || !["apply", "remove"].includes(request.action) ||
        typeof request.channel !== "string" || !Object.hasOwn(CHANNELS, request.channel) ||
        typeof request.version !== "string" || !/^(?:0|[1-9]\d{0,6})(?:\.(?:0|[1-9]\d{0,6})){2}$/.test(request.version)) {
      return { ok: false, message: "Selecciona un canal y una versión detectados." };
    }
    const owner = ownerWindow();
    if (!enabled || process.platform !== "win32" || !owner || owner.isDestroyed()) {
      return { ok: false, message: "La integración nativa solo está disponible en DragonCord para Windows." };
    }
    busy = true;
    try {
      const row = (await scan()).find(item => item.channel === request.channel);
      const current = row?.version === request.version ? row : null;
      const canApply = current && ["ready", "prepared"].includes(current.status);
      const canRemove = current && ["patched", "prepared"].includes(current.status) ||
        row?.recovery.some(item => item.version === request.version);
      const applying = request.action === "apply";
      if ((applying ? !canApply : !canRemove)) {
        return { ok: false, message: "La instalación cambió o no es compatible. Actualiza la detección antes de continuar.", rows: await scan() };
      }
      const { response } = await dialog.showMessageBox(owner, {
        type: "warning", title: applying ? "Aplicar complemento nativo DragonCord" : "Retirar complemento nativo DragonCord",
        message: `${CHANNELS[request.channel].label} · versión ${request.version}`,
        detail: applying
          ? "Cierra Discord también desde la bandeja del sistema. DragonCord no es oficial: Discord restringe las modificaciones de su cliente y pueden existir riesgos para tu cuenta o de compatibilidad. Se preservarán el archivo original y tu perfil. No se modificarán otras instalaciones."
          : "Cierra Discord también desde la bandeja del sistema. Se restaurará el arranque original de este canal verificando sus archivos. Se conservarán tu sesión y tus datos.",
        buttons: ["Cancelar", applying ? "Aplicar parche" : "Retirar y restaurar"],
        defaultId: 0, cancelId: 0, noLink: true,
      });
      if (response !== 1) return { ok: true, message: "No se modificó Discord.", rows: await scan() };
      const target = { channel: request.channel, version: request.version };
      await (applying ? manager.apply(target) : manager.remove(target));
      return { ok: true, message: applying
        ? "Parche aplicado. Abre esa instalación de Discord. Al entrar en un canal, busca DragonCord arriba a la derecha (Alt+Mayús+D)."
        : "Arranque original restaurado. Puedes volver a abrir Discord.", rows: await scan() };
    } catch (error) {
      // Only our curated messages cross the local renderer boundary, never shell commands or profile paths.
      const message = ["running", "unsupported", "conflict"].includes(error?.code) && typeof error.message === "string"
        ? error.message : "No se pudo terminar el cambio. Cierra Discord, vuelve a detectar y revisa el estado antes de reintentar.";
      return { ok: false, message, rows: await scan().catch(() => undefined) };
    } finally { busy = false; }
  });
}

module.exports = { installNativePatchActions };
