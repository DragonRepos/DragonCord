"use strict";
const assert = require("node:assert/strict");
const test = require("node:test");
const { MODULE_IDS: P, LIMITS, MAX_BYTES, canonicalRoute, canonicalZone, normalizeOrganizer, changeOrganizer,
  organizerView, organizerText, viewClock } = require("../src/plugin-organizer.cjs");
const mobile = require("../src/mobile-catalog.json");
const base = Date.UTC(2026, 11, 26, 22, 7);
const dm = "/channels/@me/175928847299117063";
const group = "/channels/175928847299117064/175928847299117065";
const message = group + "/175928847299117066";
const id = n => "00000000-0000-4000-8000-" + n.toString(16).padStart(12, "0");
const empty = () => normalizeOrganizer();
const all = Object.values(P);
const ctx = (now = base, n = 1, enabled = all) => ({ now, enabled, safeMode: false, idFactory: () => id(n) });
const change = (state, action, context = ctx()) => changeOrganizer(state, action, context);
const reopen = state => normalizeOrganizer(JSON.parse(JSON.stringify(state)));
test("all seven milestone plugin identities are genuine Android catalog entries, not newly advertised as implemented", () => {
  const ids = new Set(mobile.map(row => row.id));
  for (const module of all) assert(ids.has(module));
  assert.equal(new Set(all).size, 7);
});
test("route validation confines all links to canonical Discord channels and messages", () => {
  assert.equal(canonicalRoute("https://discord.com" + message + "?a=private#section", "message"), message);
  assert.equal(canonicalRoute(message, "channel"), group);
  assert.equal(canonicalRoute(dm + "/", "channel"), dm);
  assert.equal(canonicalRoute(group, "message"), null);
  for (const input of ["https://discord.com.evil.example" + message, "https://someone@discord.com" + message,
    "//evil.example"+message, "file:///etc/passwd", "https://discord.com/users/175928847299117063",
    "https://discord.com/channels/175928847299117064", "https://discord.com/channels/@me/abc",
    "https://discord.com" + message + "/175928847299117067", "https://discord.com:444" + message]) {
    assert.equal(canonicalRoute(input, "message"), null);
    assert.equal(canonicalRoute(input, "channel"), null);
  }
});
test("DraftList persists only explicit bounded, user-entered drafts and resolves exact canonical channels on restart", () => {
  let state = change(empty(), { type: "draft-save", route: "https://discord.com" + dm + "?s=ignored",
    title: "Personal", text: "Borrador personal\nSegunda línea 🐉" });
  assert.equal(state.drafts[0].route, dm);
  assert.equal(state.drafts[0].updatedAt, base);
  assert.equal(organizerText(reopen(state), { type: "draft", route: dm }, ctx()), "Borrador personal\nSegunda línea 🐉");
  const original = JSON.stringify(state);
  state = change(state, { type: "draft-save", route: dm, title: "Personal", text: "Actualizado" }, ctx(base + 10));
  assert.equal(state.drafts.length, 1);
  assert.equal(state.drafts[0].text, "Actualizado");
  assert.notEqual(JSON.stringify(state), original);
  assert.equal(change(state, { type: "draft-remove", route: dm }).drafts.length, 0);
  assert.throws(() => change(empty(), { type: "draft-save", route: "https://example.com", title: "No", text: "No" }));
  assert.throws(() => change(empty(), { type: "draft-save", route: dm, title: "X", text: "A".repeat(4001) }));
});
test("MessageTags stores user-provided private tags on full message routes, not channels", () => {
  let state = change(empty(), { type: "tag-save", route: message, title: "Tarea",
    tags: ["Trabajo", "pendiente", "trabajo"] });
  state = reopen(state);
  assert.deepEqual(organizerView(state, ctx()).tags, [{ route: message, title: "Tarea", tags: ["Trabajo", "pendiente"] }]);
  assert.throws(() => change(state, { type: "tag-save", route: group, title: "No", tags: ["X"] }));
  assert.throws(() => change(state, { type: "tag-save", route: message, title: "No", tags: [""] }));
  assert.deepEqual(change(state, { type: "tag-remove", route: message }).tags, []);
});
test("MessageReminders and RemindMe persist due times, catch up after app restart and distinguish seen/done", () => {
  const textDue = base + 3000;
  const messageDue = base + 5000;
  let state = change(empty(), { type: "reminder-add", kind: "message", route: message, text: "Leer mensaje", dueAt: messageDue }, ctx(base, 1));
  state = change(state, { type: "reminder-add", kind: "text", text: "Descanso", dueAt: textDue }, ctx(base, 2));
  assert.equal(organizerView(state, ctx(base)).nextDueAt, textDue);
  const reopened = reopen(state);
  const missed = organizerView(reopened, ctx(base + 6000));
  assert.deepEqual(missed.due.map(row => row.id), [id(2), id(1)]);
  assert.equal(missed.unseen, 2);
  assert.equal(missed.nextDueAt, null);
  state = change(reopened, { type: "reminder-seen", id: id(2) }, ctx(base + 7000));
  assert.equal(organizerView(reopen(state), ctx(base + 8000)).unseen, 1);
  assert.equal(organizerView(state, ctx(base + 8000)).due.length, 2);
  state = change(state, { type: "reminder-done", id: id(2) }, ctx(base + 9000));
  assert.deepEqual(organizerView(reopen(state), ctx(base + 10000)).due.map(row => row.id), [id(1)]);
  state = change(state, { type: "reminder-remove", id: id(1) }, ctx(base + 10000));
  assert.deepEqual(organizerView(state, ctx(base + 12000)).due, []);
  assert.throws(() => change(empty(), { type: "reminder-add", kind: "text", text: "No", dueAt: base - 5 }));
  assert.throws(() => change(empty(), { type: "reminder-add", kind: "message", route: group, text: "No", dueAt: messageDue }));
  assert.throws(() => change(empty(), { type: "reminder-add", kind: "text", text: "No", dueAt: base + 367*86400000 }));
  assert.throws(() => change(reopened, { type: "reminder-done", id: id(1) }, ctx(base)));
});
test("reminders only surface when their own plugin is active: no cross-plugin or Safe Mode leakage", () => {
  let state = change(empty(), { type: "reminder-add", kind: "text", text: "T", dueAt: base + 1000 }, ctx(base, 1));
  state = change(state, { type: "reminder-add", kind: "message", route: message, text: "M", dueAt: base + 1000 }, ctx(base, 2));
  const mask = ctx(base + 2000, 3, [P.reminders]);
  assert.deepEqual(organizerView(state, mask).due.map(x => x.text), ["T"]);
  assert.throws(() => change(state, { type: "reminder-seen", id: id(2) }, mask));
  assert.equal(organizerView(state, { ...ctx(base + 2000), safeMode: true }).due.length, 0);
});
test("CustomCommands is a local literal snippet template, not command execution or slash registration", () => {
  let state = change(empty(), { type: "command-save", name: "saludo", template: "Hola {1} {2}. ({args}) y {otro}." });
  const result = organizerText(reopen(state), { type: "command", name: "saludo", args: ["Dragon", "🐉"] }, ctx());
  assert.equal(result, "Hola Dragon 🐉. (Dragon 🐉) y {otro}.");
  state = change(state, { type: "command-save", name: "manual", template: "Texto: {1}" });
  assert.equal(organizerText(state, { type: "command", name: "manual", args: ["process.exit()"] }, ctx()), "Texto: process.exit()");
  assert.throws(() => change(state, { type: "command-save", name: "__proto__", template: "No" }));
  assert.throws(() => organizerText(state, { type: "command", name: "manual", args: [{ text: "No" }] }, ctx()));
  assert(!JSON.stringify(state).includes("process.exit()"));
});
test("StatusPresets keeps and previews only locally entered single-line status text, including emoji sequences", () => {
  let state = change(empty(), { type: "status-add", title: "Noche", text: "👨‍👩‍👧🐉 modo noche" });
  assert.equal(organizerText(reopen(state), { type: "status", id: id(1) }, ctx()), "👨‍👩‍👧🐉 modo noche");
  state = change(state, { type: "status-edit", id: id(1), title: "Día", text: "En clase" });
  assert.equal(organizerText(state, { type: "status", id: id(1) }, ctx()), "En clase");
  assert.throws(() => change(state, { type: "status-add", title: "Malo", text: "primera\nsegunda" }, ctx(base, 2)));
  assert.equal(change(state, { type: "status-remove", id: id(1) }).statuses.length, 0);
});
test("Timezones validates explicit IANA zones and formats clocks with actual DST, not guessed offsets", () => {
  let state = change(empty(), { type: "timezone-add", name: "Madrid", zone: "Europe/Madrid" });
  state = change(state, { type: "timezone-add", name: "Tokio", zone: "Asia/Tokyo" }, ctx(base, 2));
  const winter = Date.UTC(2026, 0, 1, 12, 0);
  const summer = Date.UTC(2026, 6, 1, 12, 0);
  assert.match(viewClock("Europe/Madrid",winter), /13:00/);
  assert.match(viewClock("Europe/Madrid",summer), /14:00/);
  assert.match(viewClock("Asia/Tokyo",winter), /21:00/);
  assert.equal(organizerView(reopen(state), ctx(winter)).timezones.length, 2);
  assert(!canonicalZone("not a zone"));
  assert.throws(() => change(state, { type: "timezone-add", name: "No", zone: "Untrue/Zone" }, ctx(base, 3)));
});
test("all actions and preview operations fail closed in Safe Mode or with a disabled plugin", () => {
  const state = change(empty(), { type: "draft-save", route: dm, title: "Privado", text: "No copiar" });
  assert.deepEqual(organizerView(state, ctx(base, 1, [])).drafts, []);
  assert.throws(() => organizerText(state, { type: "draft", route: dm }, ctx(base, 1, [])));
  assert.throws(() => change(state, { type: "draft-remove", route: dm }, { ...ctx(), safeMode: true }));
  assert.throws(() => change(state, { type: "draft-save", route: dm, title: "X", text: "X" }, {}));
});
test("untrusted JSON is bounded and cannot introduce unknown paths, properties or hidden organizer fields", () => {
  const state = normalizeOrganizer(JSON.parse(JSON.stringify({
    version: 1, tokens: ["opaque"], drafts: [{ route: "https://evil.example", title: "M", text: "M", updatedAt: base }],
    commands: [{ name: "valid", template: "{1}", rawCode: "must-not-persist" }],
    timezones: [{ id: id(7), name: "Opaque", zone: "Bogus/Zone" }],
    reminders: [{ id: id(8), kind: "text", text: "M", createdAt: base + 5000, dueAt: base }],
  })));
  assert.deepEqual(state.drafts, []);
  assert.deepEqual(state.reminders, []);
  assert.deepEqual(state.timezones, []);
  assert.deepEqual(state.commands, [{ name: "valid", template: "{1}" }]);
  assert(!JSON.stringify(state).includes("must-not-persist"));
  assert(!JSON.stringify(state).includes("opaque"));
  assert.equal({}.tokens, undefined);
});
test("capacity guards reject additions without evicting valid private entries or mutating prior state", () => {
  let state = empty();
  for (let n = 0; n < LIMITS.commands; n++) state = change(state, { type: "command-save", name: "plantilla" + n, template: "Hello" });
  assert.throws(() => change(state, { type: "command-save", name: "overflow", template: "No" }));
  assert.equal(state.commands.length, LIMITS.commands);
  const bigDrafts = { ...empty(), drafts: Array.from({ length: LIMITS.drafts }, (_, n) => ({
    route: "/channels/@me/" + (175928847299117063n + BigInt(n)).toString(), title: "Local", text: "中".repeat(4000), updatedAt: base,
  })) };
  const clean = normalizeOrganizer(bigDrafts);
  assert(Buffer.byteLength(JSON.stringify(clean)) <= MAX_BYTES);
  assert(clean.drafts.length > 0 && clean.drafts.length < LIMITS.drafts);
  const previous = JSON.stringify(clean);
  assert.throws(() => change(clean, { type: "draft-save", route: dm + "9", title: "Nueva", text: "中".repeat(4000) }));
  assert.equal(JSON.stringify(clean), previous);
});
