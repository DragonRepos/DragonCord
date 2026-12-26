"use strict";

(() => {
  const api = window.dragonCord;
  const $ = id => document.getElementById(id);
  const panels = {
    "draft-list": ["draft-card", "draft-form"],
    "remind-me": ["reminder-card", "reminder-form"],
    "message-reminders": ["message-reminder-card", "message-reminder-form"],
    "message-tags": ["message-tag-card", "message-tag-form"],
    "custom-commands": ["command-card", "command-form"],
    "status-presets": ["status-preset-card", "status-preset-form"],
    "timezones": ["timezone-card", "timezone-form"],
  };
  let snapshot;
  let call;
  let previewModule = "";
  let previewGeneration = 0;
  let pendingRemoval;
  let editingStatusId;
  let editingTimezoneId;
  const signature = new Map();
  const values = ids => ids.map(id => $(id).value);
  const has = (id, x = snapshot) => x?.plugins.active.includes("dragoncord." + id) === true;
  const show = (id, enabled) => { $(id).hidden = !enabled; };
  const displayDate = ms => new Date(ms).toLocaleString("es-ES", { dateStyle: "medium", timeStyle: "short" });

  function node(tag, value, cls) {
    const element = document.createElement(tag);
    if (value !== undefined) element.textContent = value;
    if (cls) element.className = cls;
    return element;
  }
  function feedback(text) { $("organizer-feedback").textContent = text; }
  function action(label, key, handler) {
    const element = node("button", label, "outline-button organizer-row-action");
    element.type = "button";
    element.dataset.orgAction = key;
    element.addEventListener("click", handler);
    return element;
  }
  function routeButton(request) {
    return action("Abrir Discord", "open", () => void call(api.organizerOpen(request)));
  }
  function removeButton(request) {
    const element = action("Quitar", "remove", () => {
      pendingRemoval = request;
      $("organizer-delete-confirm").returnValue = "cancel";
      $("organizer-delete-confirm").showModal();
    });
    element.disabled = snapshot?.organizer.blocked === true;
    return element;
  }
  function row(title, key, detail, actions, kind) {
    const li = node("li", undefined, "organizer-item");
    li.dataset.organizerKey = key;
    const heading = node("div", undefined, "organizer-item-heading");
    heading.append(node("strong", title));
    if (kind) {
      const badge = node("span", { due: "Vencido", pending: "Pendiente", seen: "Visto", done: "Completado" }[kind], "organizer-kind");
      badge.dataset.kind = kind;
      heading.append(badge);
    }
    li.append(heading);
    if (detail) li.append(node("p", detail, "organizer-item-detail"));
    if (actions.length) {
      const box = node("div", undefined, "organizer-actions");
      box.append(...actions);
      li.append(box);
    }
    return li;
  }

  async function mutate(payload, success, form = undefined) {
    const result = await call(api.organizerAction(payload));
    if (!result) { feedback("No se pudo completar la acción."); return false; }
    if (result.organizer.error) { feedback(result.organizer.error); return false; }
    feedback(success);
    if (form) form.reset();
    return true;
  }
  function confirmDelete(event) {
    const request = pendingRemoval;
    pendingRemoval = undefined;
    if (event.target.returnValue === "remove" && request) void mutate(request, "Elemento local quitado.");
  }
  $("organizer-delete-confirm").addEventListener("close", confirmDelete);

  function previewClear() {
    ++previewGeneration;
    previewModule = "";
    $("organizer-preview").value = "";
    show("organizer-preview-wrap", false);
  }
  async function preview(id, request) {
    if (!has(id)) return;
    const generation = ++previewGeneration;
    try {
      const result = await api.organizerText(request);
      if (generation !== previewGeneration || snapshot?.active !== "organizer" || !has(id)) return;
      if (!result.ok) { feedback(result.text); return; }
      previewModule = id;
      $("organizer-preview").value = result.text;
      show("organizer-preview-wrap", true);
      $("organizer-preview").focus();
      $("organizer-preview").select();
      feedback("Texto preparado. Puedes copiarlo manualmente.");
    } catch { if (generation === previewGeneration) feedback("No se pudo preparar el texto."); }
  }
  $("organizer-preview-close").addEventListener("click", previewClear);
  $("organizer-preview-select").addEventListener("click", () => {
    $("organizer-preview").focus();
    $("organizer-preview").select();
  });

  function renderList(id, entries, produce, signatureExtra = undefined) {
    const key = JSON.stringify([entries, signatureExtra, snapshot.organizer.blocked]);
    if (signature.get(id) === key) return;
    signature.set(id, key);
    const target = $(id + "-list");
    const focus = document.activeElement?.closest?.(".organizer-item");
    const focusKey = focus?.dataset.organizerKey;
    const focusAction = document.activeElement?.dataset.orgAction;
    target.replaceChildren(...entries.map(produce));
    show(id + "-empty", entries.length === 0);
    if (focusKey && focusAction) {
      [...target.children].find(el => el.dataset.organizerKey === focusKey)?.querySelector('[data-org-action="' + focusAction + '"]')?.focus({ preventScroll: true });
    }
  }

  function renderDrafts(view) {
    renderList("draft", view.drafts, item => row(item.title, item.route, item.text, [
      action("Preparar texto", "preview", () => preview("draft-list", { type: "draft", route: item.route })),
      action("Editar", "edit", () => {
        $("draft-url").value = item.route; $("draft-title").value = item.title; $("draft-text").value = item.text; $("draft-text").focus();
      }),
      routeButton({ type: "draft", route: item.route }),
      removeButton({ type: "draft-remove", route: item.route }),
    ]));
  }
  $("draft-form").addEventListener("submit", event => {
    event.preventDefault();
    const [route, title, text] = values(["draft-url", "draft-title", "draft-text"]);
    void mutate({ type: "draft-save", route, title, text }, "Borrador guardado en este equipo.", event.target);
  });

  function reminders(view, kind, id) {
    const items = view.reminders.filter(item => item.kind === kind);
    const dueIds = new Set(view.due.map(item => item.id));
    renderList(id, items, item => {
      const due = dueIds.has(item.id);
      const status = item.doneAt !== null ? "done" : due ? item.seenAt === null ? "due" : "seen" : "pending";
      const actions = [];
      if (kind === "message") actions.push(routeButton({ type: "reminder", id: item.id }));
      if (due && item.seenAt === null) actions.push(action("Marcar visto", "seen", () => void mutate({ type: "reminder-seen", id: item.id }, "Aviso marcado como visto.")));
      if (due) actions.push(action("Completar", "done", () => void mutate({ type: "reminder-done", id: item.id }, "Aviso completado.")));
      actions.push(removeButton({ type: "reminder-remove", id: item.id }));
      for (const control of actions) {
        if (snapshot.organizer.blocked && ["seen", "done"].includes(control.dataset.orgAction)) control.disabled = true;
      }
      return row(item.text, item.id, displayDate(item.dueAt) + " (hora local)", actions, status);
    }, [...dueIds]);
  }
  for (const [prefix, kind] of [["reminder", "text"], ["message-reminder", "message"]]) {
    $(prefix + "-form").addEventListener("submit", event => {
      event.preventDefault();
      const text = $(prefix + "-title").value;
      const dueAt = new Date($(prefix + "-time").value).getTime();
      if (!Number.isFinite(dueAt)) return feedback("Elige una fecha y hora.");
      const route = kind === "message" ? $("message-reminder-url").value : undefined;
      void mutate({ type: "reminder-add", kind, dueAt, text, route }, "Aviso guardado. Se mostrará aquí a su hora o al volver a abrir DragonCord.", event.target);
    });
  }

  function normalizedText(value) { return value.normalize("NFD").replace(/\p{M}/gu, "").toLowerCase(); }
  function tags(view) {
    const search = normalizedText($("message-tag-search").value.trim());
    const rows = view.tags.filter(item => !search || normalizedText(item.title + " " + item.tags.join(" ")).includes(search));
    renderList("message-tag", rows, item => row(item.title, item.route, item.tags.join(" · "), [
      action("Editar", "edit", () => {
        $("message-tag-url").value = item.route; $("message-tag-title").value = item.title; $("message-tag-label").value = item.tags.join(", "); $("message-tag-label").focus();
      }),
      routeButton({ type: "tag", route: item.route }),
      removeButton({ type: "tag-remove", route: item.route }),
    ]));
  }
  $("message-tag-search").addEventListener("input", () => { if (snapshot) tags(snapshot.organizer); });
  $("message-tag-form").addEventListener("submit", event => {
    event.preventDefault();
    const [route, title, rawTags] = values(["message-tag-url", "message-tag-title", "message-tag-label"]);
    void mutate({ type: "tag-save", route, title, tags: rawTags.split(",").map(value => value.trim()).filter(Boolean) }, "Etiquetas locales guardadas.", event.target);
  });

  function commands(view) {
    renderList("command", view.commands, item => row("/" + item.name, item.name, item.template, [
      action("Preparar texto", "preview", () => {
        const input = $("command-args").value;
        void preview("custom-commands", { type: "command", name: item.name, args: input ? input.split(/\r?\n/) : [] });
      }),
      action("Editar", "edit", () => {
        $("command-name").value = item.name; $("command-text").value = item.template; $("command-text").focus();
      }),
      removeButton({ type: "command-remove", name: item.name }),
    ]));
  }
  $("command-form").addEventListener("submit", event => {
    event.preventDefault();
    const [name, template] = values(["command-name", "command-text"]);
    void mutate({ type: "command-save", name, template }, "Plantilla guardada. No se ha registrado un comando en Discord.", event.target);
  });

  function statuses(view) {
    renderList("status-preset", view.statuses, item => row(item.title, item.id, item.text, [
      action("Preparar texto", "preview", () => preview("status-presets", { type: "status", id: item.id })),
      action("Editar", "edit", () => {
        editingStatusId = item.id; $("status-preset-title").value = item.title; $("status-preset-text").value = item.text; $("status-preset-text").focus();
      }),
      removeButton({ type: "status-remove", id: item.id }),
    ]));
  }
  $("status-preset-form").addEventListener("reset", () => { editingStatusId = undefined; });
  $("status-preset-form").addEventListener("submit", event => {
    event.preventDefault();
    const [title, text] = values(["status-preset-title", "status-preset-text"]);
    const payload = { type: editingStatusId ? "status-edit" : "status-add", title, text };
    if (editingStatusId) payload.id = editingStatusId;
    void mutate(payload, "Estado local guardado. El estado de tu cuenta no se ha cambiado.", event.target);
  });

  function timezones(view) {
    renderList("timezone", view.timezones, item => row(item.name, item.id, item.clock + " · " + item.zone, [
      action("Editar", "edit", () => {
        editingTimezoneId = item.id; $("timezone-name").value = item.name; $("timezone-zone").value = item.zone; $("timezone-zone").focus();
      }),
      removeButton({ type: "timezone-remove", id: item.id }),
    ]));
  }
  $("timezone-form").addEventListener("reset", () => { editingTimezoneId = undefined; });
  $("timezone-form").addEventListener("submit", event => {
    event.preventDefault();
    const [name, zone] = values(["timezone-name", "timezone-zone"]);
    const payload = { type: editingTimezoneId ? "timezone-edit" : "timezone-add", name, zone };
    if (editingTimezoneId) payload.id = editingTimezoneId;
    void mutate(payload, "Reloj local guardado.", event.target);
  });

  $("organizer-due").addEventListener("click", () => void call(api.navigate("organizer")));

  window.dragonOrganizer = Object.freeze({
    render(next, runner) {
      const leaving = snapshot?.active === "organizer" && next.active !== "organizer";
      const previous = snapshot;
      snapshot = next;
      call = runner;
      const view = next.organizer;
      if (!view) return;
      show("organizer-panel", next.active === "organizer");
      show("organizer-safe-banner", next.safeMode);
      show("organizer-blocked", view.blocked);
      const activeModules = Object.keys(panels).filter(id => has(id));
      show("organizer-empty", activeModules.length === 0);
      show("organizer-grid", activeModules.length > 0);
      $("organizer-active-count").textContent = activeModules.length + (activeModules.length === 1 ? " plugin activo" : " plugins activos");
      const badge = view.dueCount + (view.dueCount === 1 ? " aviso pendiente" : " avisos pendientes");
      $("organizer-due-count").textContent = badge;
      $("organizer-due").textContent = view.dueCount + (view.dueCount === 1 ? " aviso" : " avisos");
      $("organizer-due").title = badge;
      show("organizer-due", view.dueCount > 0 && !next.safeMode);
      for (const [id, [panel, form]] of Object.entries(panels)) {
        const enabled = has(id);
        show(panel, enabled);
        if (!enabled && has(id, previous)) $(form).reset();
        $(form).querySelector('button[type="submit"]').disabled = view.blocked;
      }
      if (leaving || next.safeMode || (previewModule && !has(previewModule))) previewClear();
      if (leaving || next.safeMode) {
        $("command-args").value = "";
        feedback("");
      }
      if ((leaving || next.safeMode) && $("organizer-delete-confirm").open) {
        pendingRemoval = undefined;
        $("organizer-delete-confirm").close("cancel");
      }
      renderDrafts(view); reminders(view, "text", "reminder"); reminders(view, "message", "message-reminder");
      tags(view); commands(view); statuses(view); timezones(view);
    },
  });
})();
