"use strict";

// Future desktop-local organizer. No Discord globals, renderer, file APIs,
// network, automatic clipboard operations, timers, notifications or account actions.
const { randomUUID } = require("node:crypto");

const ORIGIN = "https://discord.com";
const MAX_BYTES = 48 * 1024;
const MAX_DATE = Date.UTC(2101, 0, 1);
const YEAR_MS = 366 * 86400000;
const idPattern = "[1-9][0-9]{14,21}";
const direct = new RegExp("^/channels/@me/" + idPattern + "(?:/(" + idPattern + "))?/?$");
const channel = new RegExp("^/channels/" + idPattern + "/" + idPattern + "(?:/(" + idPattern + "))?/?$");
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const MODULE_IDS = Object.freeze({
  drafts: "dragoncord.draft-list",
  messageTags: "dragoncord.message-tags",
  messageReminders: "dragoncord.message-reminders",
  reminders: "dragoncord.remind-me",
  commands: "dragoncord.custom-commands",
  statuses: "dragoncord.status-presets",
  timezones: "dragoncord.timezones",
});
const LIMITS = Object.freeze({ drafts: 20, tags: 30, reminders: 40, commands: 20, statuses: 20, timezones: 24 });
const empty = () => ({ version: 1, drafts: [], tags: [], reminders: [], commands: [], statuses: [], timezones: [] });
const record = value => Boolean(value && typeof value === "object" && !Array.isArray(value));
const string = (value, limit, required = true, label = false) => {
  if (typeof value !== "string" || value.length > limit || /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F]/.test(value)) return null;
  if (label && /[\p{Cc}\p{Cf}]/u.test(value)) return null;
  const normalized = label ? value.trim().normalize("NFC") : value.replace(/\r\n?/g, "\n");
  return required && !normalized.trim() ? null : normalized;
};
const epoch = value => Number.isSafeInteger(value) && value >= 0 && value <= MAX_DATE;
const validId = value => typeof value === "string" && uuid.test(value);
const fits = state => Buffer.byteLength(JSON.stringify(state), "utf8") <= MAX_BYTES;
const fail = message => { throw new RangeError(message); };

function canonicalRoute(content, mode) {
  if (typeof content !== "string" || content.length > 1024 || !content.trim()) return null;
  const raw = content.trim();
  try {
    const url = new URL(raw.startsWith("/") && !raw.startsWith("//") ? ORIGIN + raw : raw);
    if (url.origin !== ORIGIN || url.protocol !== "https:" || url.username || url.password) return null;
    const match = direct.exec(url.pathname) ?? channel.exec(url.pathname);
    if (!match) return null;
    const route = url.pathname.endsWith("/") ? url.pathname.slice(0, -1) : url.pathname;
    if (mode === "message") return match[1] ? route : null;
    return match[1] ? route.slice(0, -(match[1].length + 1)) : route;
  } catch {
    return null;
  }
}
function canonicalZone(value) {
  const clean = string(value, 80, true, true);
  if (!clean || !/^(?:UTC|GMT|[A-Za-z][A-Za-z0-9_+-]*(?:\/[A-Za-z][A-Za-z0-9_+-]*){1,2})$/i.test(clean)) return null;
  try { return new Intl.DateTimeFormat("es-ES", { timeZone: clean }).resolvedOptions().timeZone; }
  catch { return null; }
}
function strictTags(input) {
  if (!Array.isArray(input) || !input.length || input.length > 6) return null;
  const values = input.map(value => string(value, 32, true, true));
  if (values.some(value => value === null)) return null;
  const seen = new Set();
  return values.filter(value => {
    const key = value.toLocaleLowerCase("es");
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}
function commandName(value) {
  return typeof value === "string" && /^[a-z][a-z0-9_-]{0,31}$/.test(value) ? value : null;
}
function withId(row, values) {
  return validId(row.id) ? { id: row.id.toLowerCase(), ...values } : null;
}

function sanitizeDraft(row) {
  const route = canonicalRoute(row.route, "channel");
  const title = string(row.title, 64, true, true);
  const text = string(row.text, 4000);
  return route && title && text !== null && epoch(row.updatedAt) ? { route, title, text, updatedAt: row.updatedAt } : null;
}
function sanitizeTag(row) {
  const route = canonicalRoute(row.route, "message");
  const title = string(row.title, 64, true, true);
  const tags = strictTags(row.tags);
  return route && title && tags ? { route, title, tags } : null;
}
function sanitizeReminder(row) {
  if (row.kind !== "text" && row.kind !== "message") return null;
  const route = row.kind === "message" ? canonicalRoute(row.route, "message") : null;
  const text = string(row.text, 300);
  if ((row.kind === "message" && !route) || text === null || !epoch(row.createdAt) ||
      !epoch(row.dueAt) || row.dueAt < row.createdAt || row.dueAt - row.createdAt > YEAR_MS) return null;
  const doneAt = epoch(row.doneAt) && row.doneAt >= row.dueAt ? row.doneAt : null;
  const seenAt = epoch(row.seenAt) && row.seenAt >= row.dueAt ? row.seenAt : null;
  return withId(row, { kind: row.kind, route, text, dueAt: row.dueAt, createdAt: row.createdAt, seenAt, doneAt });
}
function sanitizeCommand(row) {
  const name = commandName(row.name);
  const template = string(row.template, 1600);
  return name && template !== null ? { name, template } : null;
}
function sanitizeStatus(row) {
  const title = string(row.title, 50, true, true);
  const text = string(row.text, 128);
  return title && text !== null && !/[\r\n\t]/.test(text) ? withId(row, { title, text }) : null;
}
function sanitizeTimezone(row) {
  const name = string(row.name, 50, true, true);
  const zone = canonicalZone(row.zone);
  return name && zone ? withId(row, { name, zone }) : null;
}
const fields = Object.freeze({
  drafts: { normal: sanitizeDraft, key: "route" },
  tags: { normal: sanitizeTag, key: "route" },
  reminders: { normal: sanitizeReminder, key: "id" },
  commands: { normal: sanitizeCommand, key: "name" },
  statuses: { normal: sanitizeStatus, key: "id" },
  timezones: { normal: sanitizeTimezone, key: "id" },
});

/** Pick only known fields. Unknown keys never become persistent settings. Large or malformed
 * arrays are bounded. The organizer belongs in a dedicated local file, not shared backups. */
function normalizeOrganizer(input) {
  const output = empty();
  if (!record(input) || input.version !== 1) return output;
  for (const [field, { normal, key }] of Object.entries(fields)) {
    if (!Array.isArray(input[field])) continue;
    const seen = new Set();
    for (const row of input[field].slice(0, LIMITS[field] * 2)) {
      if (!record(row)) continue;
      const item = normal(row);
      if (!item || seen.has(item[key])) continue;
      output[field].push(item);
      if (!fits(output)) {
        output[field].pop();
        continue;
      }
      seen.add(item[key]);
      if (output[field].length === LIMITS[field]) break;
    }
  }
  return output;
}
function viewClock(zone, now) {
  if (!epoch(now)) return fail("Hora no válida.");
  const region = canonicalZone(zone);
  if (!region) return fail("Zona horaria no válida.");
  return new Intl.DateTimeFormat("es-ES", { timeZone: region, weekday: "short", hour: "2-digit", minute: "2-digit",
    year: "numeric", month: "short", day: "2-digit", hourCycle: "h23" }).format(new Date(now));
}
function capability(context, required) {
  // The trusted main process constructs context from its actual active registry.
  if (!required || context?.safeMode === true || !Array.isArray(context?.enabled) || !context.enabled.includes(required)) {
    return fail("Activa el complemento para usar esta función.");
  }
}
const moduleForReminder = reminder => reminder?.kind === "message" ? MODULE_IDS.messageReminders : MODULE_IDS.reminders;
function existing(state, field, key) {
  return state[field].find(row => row[fields[field].key] === key) ?? null;
}
function clock(context) {
  const now = context?.now ?? Date.now();
  if (!epoch(now)) return fail("Hora no válida.");
  return now;
}
function freshId(state, context) {
  const id = typeof context?.idFactory === "function" ? context.idFactory() : randomUUID();
  if (!validId(id)) return fail("No se pudo crear el identificador local.");
  const value = id.toLowerCase();
  if (["reminders","statuses","timezones"].some(field => existing(state, field, value))) return fail("Identificador local repetido.");
  return value;
}
const addRow = (state, field, row) => {
  if (!row) return fail("Los campos tienen un formato no válido.");
  const key = fields[field].key;
  const previous = state[field].filter(item => item[key] !== row[key]);
  if (previous.length >= LIMITS[field]) return fail("Se alcanzó el límite de elementos. Elimina uno antes de añadir otro.");
  state[field] = [row, ...previous];
};
const dropRow = (state, field, id) => {
  const row = existing(state, field, id);
  if (!row) return false;
  const key = fields[field].key;
  state[field] = state[field].filter(item => item[key] !== id);
  return true;
};

/** Apply one explicitly requested local mutation after the main process validates the sender
 * and passes its actual plugin state. Returns a new sanitized object. Never performs I/O,
 * opens a channel, displays a notification, calls Discord, sends a message or copies text. */
function changeOrganizer(input, action, context = {}) {
  const state = normalizeOrganizer(input);
  if (!record(action) || typeof action.type !== "string") return fail("Acción local no válida.");
  const now = clock(context);
  const fieldFor = action.type.split("-")[0];
  switch (action.type) {
    case "draft-save": {
      capability(context, MODULE_IDS.drafts);
      const item = sanitizeDraft({ route: action.route, title: action.title, text: action.text, updatedAt: now });
      addRow(state, "drafts", item);
      break;
    }
    case "draft-remove":
      capability(context, MODULE_IDS.drafts);
      if (!dropRow(state, "drafts", canonicalRoute(action.route, "channel"))) return fail("No existe el borrador.");
      break;
    case "tag-save": {
      capability(context, MODULE_IDS.messageTags);
      addRow(state, "tags", sanitizeTag({ route: action.route, title: action.title, tags: action.tags }));
      break;
    }
    case "tag-remove":
      capability(context, MODULE_IDS.messageTags);
      if (!dropRow(state, "tags", canonicalRoute(action.route, "message"))) return fail("No existe el enlace etiquetado.");
      break;
    case "reminder-add": {
      // The selected plugin determines whether a route or a free text item may be created.
      const kind = action.kind;
      if (kind !== "text" && kind !== "message") return fail("Tipo de aviso no válido.");
      capability(context, moduleForReminder({ kind }));
      if (!epoch(action.dueAt) || action.dueAt < now + 1000 || action.dueAt - now > YEAR_MS) return fail("Elige una fecha futura antes de un año.");
      addRow(state, "reminders", sanitizeReminder({ id: freshId(state, context), kind, route: action.route,
        text: action.text, dueAt: action.dueAt, createdAt: now, seenAt: null, doneAt: null }));
      break;
    }
    case "reminder-seen":
    case "reminder-done":
    case "reminder-remove": {
      const row = existing(state, "reminders", action.id);
      if (!row) return fail("No existe el aviso.");
      capability(context, moduleForReminder(row));
      if (action.type === "reminder-remove") dropRow(state, "reminders", row.id);
      else {
        if (row.dueAt > now) return fail("El aviso todavía no ha llegado.");
        const next = { ...row, ...(action.type === "reminder-seen" ? { seenAt: now } : { seenAt: row.seenAt ?? now, doneAt: now }) };
        addRow(state, "reminders", next);
      }
      break;
    }
    case "command-save":
      capability(context, MODULE_IDS.commands);
      addRow(state, "commands", sanitizeCommand({ name: action.name, template: action.template }));
      break;
    case "command-remove":
      capability(context, MODULE_IDS.commands);
      if (!dropRow(state, "commands", commandName(action.name))) return fail("No existe la plantilla.");
      break;
    case "status-add":
      capability(context, MODULE_IDS.statuses);
      addRow(state, "statuses", sanitizeStatus({ id: freshId(state, context), title: action.title, text: action.text }));
      break;
    case "status-edit": {
      capability(context, MODULE_IDS.statuses);
      if (!existing(state, "statuses", action.id)) return fail("No existe el estado.");
      addRow(state, "statuses", sanitizeStatus({ id: action.id, title: action.title, text: action.text }));
      break;
    }
    case "status-remove":
      capability(context, MODULE_IDS.statuses);
      if (!dropRow(state, "statuses", action.id)) return fail("No existe el estado.");
      break;
    case "timezone-add":
      capability(context, MODULE_IDS.timezones);
      addRow(state, "timezones", sanitizeTimezone({ id: freshId(state, context), name: action.name, zone: action.zone }));
      break;
    case "timezone-edit":
      capability(context, MODULE_IDS.timezones);
      if (!existing(state, "timezones", action.id)) return fail("No existe la zona horaria.");
      addRow(state, "timezones", sanitizeTimezone({ id: action.id, name: action.name, zone: action.zone }));
      break;
    case "timezone-remove":
      capability(context, MODULE_IDS.timezones);
      if (!dropRow(state, "timezones", action.id)) return fail("No existe la zona horaria.");
      break;
    default:
      return fail("Acción local no válida: " + (["draft","tag","reminder","command","status","timezone"].includes(fieldFor) ? fieldFor : "desconocida"));
  }
  if (!fits(state)) return fail("El espacio local está lleno. Quita datos antes de guardar más.");
  return state;
}
function active(context, id) {
  return context?.safeMode !== true && Array.isArray(context?.enabled) && context.enabled.includes(id);
}

/** The local panel can compute these on focus or with a throttled interval while the app runs.
 * Due items survive restarts. "unseen" is a badge, not an instruction to contact anyone. */
function organizerView(input, context = {}) {
  const state = normalizeOrganizer(input);
  const now = clock(context);
  const reminders = state.reminders.filter(item => active(context, moduleForReminder(item)))
    .sort((a, b) => a.dueAt - b.dueAt);
  const due = reminders.filter(item => item.doneAt === null && item.dueAt <= now);
  const upcoming = reminders.filter(item => item.doneAt === null && item.dueAt > now);
  return {
    drafts: active(context, MODULE_IDS.drafts) ? state.drafts : [],
    tags: active(context, MODULE_IDS.messageTags) ? state.tags : [],
    reminders,
    due,
    unseen: due.filter(item => item.seenAt === null).length,
    nextDueAt: upcoming[0]?.dueAt ?? null,
    commands: active(context, MODULE_IDS.commands) ? state.commands : [],
    statuses: active(context, MODULE_IDS.statuses) ? state.statuses : [],
    timezones: active(context, MODULE_IDS.timezones) ? state.timezones.map(item => ({ ...item, clock: viewClock(item.zone, now) })) : [],
  };
}

/** Return text for an explicit user preview. The UI can select it, but should not copy,
 * send, log, persist tool inputs/outputs, or modify the official Discord session automatically. */
function organizerText(input, request, context = {}) {
  const state = normalizeOrganizer(input);
  if (!record(request)) return fail("Solicitud no válida.");
  switch (request.type) {
    case "draft": {
      capability(context, MODULE_IDS.drafts);
      const item = existing(state, "drafts", canonicalRoute(request.route, "channel"));
      if (!item) return fail("No existe el borrador.");
      return item.text;
    }
    case "status": {
      capability(context, MODULE_IDS.statuses);
      const item = existing(state, "statuses", request.id);
      if (!item) return fail("No existe el estado.");
      return item.text;
    }
    case "command": {
      capability(context, MODULE_IDS.commands);
      const item = existing(state, "commands", commandName(request.name));
      if (!item) return fail("No existe la plantilla.");
      const raw = request.args ?? [];
      if (!Array.isArray(raw) || raw.length > 9) return fail("Introduce hasta nueve parámetros de texto.");
      const args = raw.map(value => string(value, 300, false));
      if (args.some(value => value === null)) return fail("Los parámetros deben ser cadenas de texto cortas.");
      const output = item.template.replace(/\{(args|[1-9])\}/g, (_match, field) => field === "args" ? args.join(" ") : args[Number(field) - 1] ?? "");
      if (output.length > 6000) return fail("La plantilla expandida es demasiado larga.");
      return output;
    }
    default:
      return fail("Solicitud local no válida.");
  }
}
module.exports = Object.freeze({ MODULE_IDS, LIMITS, MAX_BYTES, canonicalRoute, canonicalZone, normalizeOrganizer,
  changeOrganizer, organizerView, organizerText, viewClock });
