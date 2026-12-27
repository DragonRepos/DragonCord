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
    if (!request || !["apply", "upgrade", "remove"].includes(request.action) ||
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
      const canApply = current && !current.updateAvailable && ["ready", "prepared"].includes(current.status);
      const canUpgrade = current?.updateAvailable === true && ["patched", "prepared"].includes(current.status);
      const canRemove = current && ["patched", "prepared"].includes(current.status) ||
        row?.recovery.some(item => item.version === request.version);
      const upgrading = request.action === "upgrade";
      const removing = request.action === "remove";
      if (!(removing ? canRemove : upgrading ? canUpgrade : canApply)) {
        return { ok: false, message: "La instalación cambió o no es compatible. Actualiza la detección antes de continuar.", rows: await scan() };
      }
      const { response } = await dialog.showMessageBox(owner, {
        type: "warning", title: removing ? "Retirar complemento nativo DragonCord" : upgrading
          ? "Actualizar complemento nativo DragonCord" : "Aplicar complemento nativo DragonCord",
        message: `${CHANNELS[request.channel].label} · versión ${request.version}`,
        detail: removing
          ? "Cierra Discord también desde la bandeja del sistema. Se restaurará el arranque original de este canal verificando sus archivos. Se conservarán tu sesión y tus datos."
          : (upgrading ? "Se sustituirá únicamente el complemento anterior de DragonCord verificado y se conservarán sus preferencias visuales. " : "") +
            "Cierra Discord también desde la bandeja del sistema. DragonCord no es oficial: Discord restringe las modificaciones de su cliente y pueden existir riesgos para tu cuenta o de compatibilidad. Se preservarán el archivo original y tu perfil. No se modificarán otras instalaciones.",
        buttons: ["Cancelar", removing ? "Retirar y restaurar" : upgrading ? "Actualizar parche" : "Aplicar parche"],
        defaultId: 0, cancelId: 0, noLink: true,
      });
      if (response !== 1) return { ok: true, message: "No se modificó Discord.", rows: await scan() };
      const target = { channel: request.channel, version: request.version };
      await manager[request.action](target);
      return { ok: true, message: removing
        ? "Arranque original restaurado. Puedes volver a abrir Discord."
        : `${upgrading ? "Parche actualizado" : "Parche aplicado"}. Abre esa instalación de Discord y entra en Ajustes de usuario (⚙) → DragonCord.`, rows: await scan() };
    } catch (error) {
      // Only our curated messages cross the local renderer boundary, never shell commands or profile paths.
      const message = ["running", "unsupported", "conflict"].includes(error?.code) && typeof error.message === "string"
        ? error.message : "No se pudo terminar el cambio. Cierra Discord, vuelve a detectar y revisa el estado antes de reintentar.";
      return { ok: false, message, rows: await scan().catch(() => undefined) };
    } finally { busy = false; }
  });
}

module.exports = { installNativePatchActions };
