"use strict";

// Explicit-input, offline Desktop adaptations. No Discord globals, renderer, file
// access, automatic sending, network, clipboard, or dynamic code evaluation.
const { createHash, randomBytes, randomInt, randomUUID } = require("node:crypto");

const MAX_INPUT = 8192;
const MAX_OUTPUT = 32768;
const BOS = "dragoncord.";
const all = [];
const actions = Object.create(null);
const segmenter = new Intl.Segmenter("es", { granularity: "grapheme" });
const graphemes = text => Array.from(segmenter.segment(text), piece => piece.segment);
const bounded = value => {
  if (typeof value !== "string" || value.length > MAX_INPUT) throw new RangeError("El texto supera el límite de 8192 caracteres.");
  return value;
};
const fail = message => { throw new RangeError(message); };
const round = value => {
  if (!Number.isFinite(value)) return fail("El resultado no es un número finito.");
  return String(Number(value.toPrecision(10)));
};
const words = text => text.trim().split(/\s+/u).filter(Boolean);
const pick = choices => choices[randomInt(choices.length)];
function add(id, name, description, placeholder, action, auxLabel, auxPlaceholder, inputLabel = "Texto de entrada", optionalInput = false) {
  const full = BOS + id;
  if (Object.hasOwn(actions, full)) throw new Error("ID de herramienta repetida");
  actions[full] = action;
  all.push(Object.freeze({ id: full, name, description, inputLabel, placeholder, supportsAux: !!auxLabel,
    ...(auxLabel ? { auxLabel, auxPlaceholder } : {}), ...(optionalInput ? { optionalInput } : {}) }));
}

function calculate(text) {
  const source = text.trim();
  if (!source || source.length > 256 || !/^[\d\s.+\-*/%()eE]+$/.test(source)) return fail("Introduce una expresión numérica de hasta 256 caracteres.");
  let i = 0;
  const skip = () => { while (/\s/.test(source[i] ?? "")) i++; };
  function atom(depth) {
    if (depth > 32) return fail("Demasiados paréntesis o signos.");
    skip();
    if (source[i] === "+" || source[i] === "-") return (source[i++] === "-" ? -1 : 1) * atom(depth + 1);
    if (source[i] === "(") {
      i++;
      const result = sum(depth + 1);
      skip();
      if (source[i++] !== ")") return fail("Falta un paréntesis de cierre.");
      return result;
    }
    const match = /^(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][+-]?\d+)?/.exec(source.slice(i));
    if (!match) return fail("Se esperaba un número.");
    i += match[0].length;
    return Number(match[0]);
  }
  function product(depth) {
    let value = atom(depth);
    skip();
    while (source[i] && "*/%".includes(source[i])) {
      const operator = source[i++];
      const rhs = atom(depth);
      value = operator === "*" ? value * rhs : operator === "/" ? value / rhs : value % rhs;
      skip();
    }
    return value;
  }
  function sum(depth) {
    let value = product(depth);
    skip();
    while (source[i] === "+" || source[i] === "-") {
      const operator = source[i++];
      const rhs = product(depth);
      value = operator === "+" ? value + rhs : value - rhs;
      skip();
    }
    return value;
  }
  const value = sum(0);
  if (i !== source.length) return fail("La expresión tiene caracteres sobrantes.");
  return round(value);
}

const measures = new Map([
  ["mm", ["length", .001, 0, "inch"]], ["cm", ["length", .01, 0, "inch"]],
  ["m", ["length", 1, 0, "ft"]], ["km", ["length", 1000, 0, "mi"]],
  ["inch", ["length", .0254, 0, "cm"]], ["ft", ["length", .3048, 0, "m"]],
  ["yd", ["length", .9144, 0, "m"]], ["mi", ["length", 1609.344, 0, "km"]],
  ["mg", ["mass", .000001, 0, "oz"]], ["g", ["mass", .001, 0, "oz"]],
  ["kg", ["mass", 1, 0, "lb"]], ["lb", ["mass", .45359237, 0, "kg"]],
  ["oz", ["mass", .028349523125, 0, "g"]], ["ml", ["volume", .001, 0, "fl oz"]],
  ["l", ["volume", 1, 0, "gal"]], ["gal", ["volume", 3.785411784, 0, "l"]],
  ["fl oz", ["volume", .0295735295625, 0, "ml"]],
  ["°c", ["temperature", 1, 0, "°f"]], ["°f", ["temperature", 5 / 9, -160 / 9, "°c"]],
  ["k", ["temperature", 1, -273.15, "°c"]],
  ["km/h", ["speed", 1, 0, "mph"]], ["mph", ["speed", 1.609344, 0, "km/h"]],
  ["m/s", ["speed", 3.6, 0, "km/h"]],
]);
const aliases = new Map([["in", "inch"], ["pulg", "inch"], ["pulgadas", "inch"], ["lbs", "lb"], ["litros", "l"], ["c", "°c"], ["f", "°f"]]);
const canonicalUnit = value => {
  const key = value.trim().toLowerCase().replace(/\s+/g, " ");
  return aliases.get(key) ?? key;
};
function units(input, output) {
  const m = /^\s*([+-]?(?:\d+(?:[.,]\d*)?|[.,]\d+))\s*([a-z°/]+(?:\s+[a-z]+)?)\s*$/i.exec(input);
  if (!m) return fail("Introduce una cantidad con unidad, por ejemplo 2.5 km, 70 °F o 4 kg.");
  const from = canonicalUnit(m[2]);
  const a = measures.get(from);
  const to = output.trim() ? canonicalUnit(output) : a?.[3];
  const b = measures.get(to);
  if (!a || !b || a[0] !== b[0]) return fail("Las dos unidades deben pertenecer a la misma magnitud compatible.");
  const value = Number(m[1].replace(",", "."));
  const converted = (value * a[1] + a[2] - b[2]) / b[1];
  return round(value) + " " + from + " = " + round(a[0] === "temperature" && Math.abs(converted) < 1e-12 ? 0 : converted) + " " + to;
}

function color(input) {
  let hex = input.trim().replace(/^#/, "");
  if (!hex) hex = randomBytes(3).toString("hex");
  if (/^[\da-f]{3}$/i.test(hex)) hex = [...hex].map(n => n + n).join("");
  if (!/^[\da-f]{6}$/i.test(hex)) return fail("Introduce un color HEX, por ejemplo #5865F2.");
  const rgb = hex.match(/../g).map(part => parseInt(part, 16));
  const [r, g, b] = rgb.map(n => n / 255);
  const max = Math.max(r, g, b), min = Math.min(r, g, b), delta = max - min, light = (max + min) / 2;
  const saturation = delta ? delta / (1 - Math.abs(2 * light - 1)) : 0;
  let hue = delta ? 60 * (max === r ? (g - b) / delta : max === g ? 2 + (b - r) / delta : 4 + (r - g) / delta) : 0;
  hue = Math.round((hue + 360) % 360) % 360;
  return "#" + hex.toUpperCase() + "\nRGB " + rgb.join(", ") + "\nHSL " + hue + "°, " + Math.round(saturation * 100) + "%, " + Math.round(light * 100) + "%";
}

const DISCORD_EPOCH = 1420070400000n;
function snowflake(input) {
  const id = input.trim();
  if (!/^[1-9]\d{14,19}$/.test(id)) return fail("Introduce un ID decimal de Discord de 15 a 20 dígitos.");
  const value = BigInt(id);
  if (value > 0xffffffffffffffffn) return fail("El ID es demasiado grande.");
  const time = Number((value >> 22n) + DISCORD_EPOCH);
  return id + "\n" + new Date(time).toISOString() + "\n<t:" + Math.floor(time / 1000) + ":F>\nWorker " +
    (value >> 17n & 31n) + " · Proceso " + (value >> 12n & 31n) + " · Incremento " + (value & 4095n);
}

const LEET = Object.freeze({ a: "4", e: "3", i: "1", o: "0", s: "5", t: "7", b: "8", g: "9", l: "1" });
const SMALL = Array.from("ᴀʙᴄᴅᴇꜰɢʜɪᴊᴋʟᴍɴᴏᴘǫʀꜱᴛᴜᴠᴡxʏᴢ");
const FLIP = Array.from("ɐqɔpǝɟƃɥᴉɾʞlɯuodbɹsʇnʌʍxʎz");
const reverse = text => graphemes(text).reverse().join("");
const spaced = text => text.split("\n").map(line => graphemes(line).join(" ")).join("\n");
const bold = text => text.replace(/[a-zA-Z0-9]/g, c => String.fromCodePoint(c >= "a" ? 0x1d41a + c.charCodeAt(0) - 97 :
  c >= "A" ? 0x1d400 + c.charCodeAt(0) - 65 : 0x1d7ce + c.charCodeAt(0) - 48));
const cleanIndent = text => {
  const lines = text.split("\n");
  const indent = lines.filter(line => /\S/.test(line)).reduce((len, line) => Math.min(len, (line.match(/^[\t ]*/) ?? [""])[0].length), Infinity);
  return indent === Infinity || indent === 0 ? text : lines.map(line => line.slice(Math.min(indent, (line.match(/^[\t ]*/) ?? [""])[0].length))).join("\n");
};
const cleanInvisibles = text => text
  .replace(/[\u200B\u200E\u200F\u202A-\u202E\u2060-\u2064\u2066-\u206F\uFEFF\u00AD]/gu, "")
  // Leave joiners/non-joiners intact for grapheme/emoji and writing-system shaping.
  .replace(/\u200D(?!\p{Extended_Pictographic})/gu, (ch, i, full) => /\p{L}$/u.test(full.slice(Math.max(0, i - 2), i)) ? ch : "");
const ONLY_TRACKING = /^(?:utm_[a-z0-9_]+|fbclid|gclid|dclid|igshid|igsh|mc_eid|yclid|_hsenc|_hsmi|mkt_tok|msclkid)$/i;
function mapURLs(text, mapper) {
  return text.replace(/https?:\/\/[^\s<>"\x60]+/gi, candidate => {
    const suffix = candidate.match(/[).,;!\]}]+$/)?.[0] ?? "";
    const body = suffix ? candidate.slice(0, -suffix.length) : candidate;
    try {
      const url = new URL(body);
      if (url.username || url.password) return candidate;
      return mapper(body, url) + suffix;
    } catch { return candidate; }
  });
}
function clearURLs(text) {
  return mapURLs(text, (body, url) => {
    const fragment = body.indexOf("#");
    const plain = fragment === -1 ? body : body.slice(0, fragment);
    const query = plain.indexOf("?");
    if (query === -1) return body;
    const original = plain.slice(query + 1).split("&");
    // Never edit links that contain request signatures, even if they also contain trackers.
    if ([...url.searchParams.keys()].some(key => /^(?:x-amz-|x-goog-|signature$|sig$|token$)/i.test(key))) return body;
    const media = /^(?:[a-z0-9-]+\.)*(?:youtube\.com|youtu\.be|spotify\.com)$/i.test(url.hostname);
    const filtered = original.filter(part => {
      let key = part.split("=")[0];
      try { key = decodeURIComponent(key); } catch { /* Leave nonstandard escapes alone. */ }
      return !ONLY_TRACKING.test(key) && !(media && /^(?:si|feature|pp)$/i.test(key));
    });
    if (filtered.length === original.length) return body;
    return plain.slice(0, query) + (filtered.length ? "?" + filtered.join("&") : "") + (fragment === -1 ? "" : body.slice(fragment));
  });
}
function normalizeLinks(text) {
  return mapURLs(text, (body, url) => /^(?:canary|ptb)\.discord(?:app)?\.com$/i.test(url.hostname) &&
    !url.port && url.protocol === "https:" && url.pathname.startsWith("/channels/") ?
    body.replace(/^https:\/\/[^/]+/i, "https://discord.com") : body);
}

function dateOf(text, allowTimeOnly) {
  const source = text.trim();
  const clock = /^(\d{1,2}):(\d\d)(?:\s*(am|pm))?$/i.exec(source);
  if (allowTimeOnly && clock) {
    let hour = Number(clock[1]);
    const minute = Number(clock[2]);
    if (minute > 59 || hour > 23 || (clock[3] && (hour < 1 || hour > 12))) return fail("La hora no es válida.");
    if (clock[3]) hour = hour % 12 + (clock[3].toLowerCase() === "pm" ? 12 : 0);
    const now = new Date();
    now.setHours(hour, minute, 0, 0);
    if (now.getHours() !== hour || now.getMinutes() !== minute) return fail("La hora no existe hoy en tu zona horaria.");
    return now;
  }
  const exact = /^(\d{4})-(\d\d)-(\d\d)(?:[T ](\d\d):(\d\d)(?::(\d\d))?(Z|[+-]\d\d:\d\d)?)?$/i.exec(source);
  if (!exact) return fail("Usa una fecha ISO, por ejemplo 2027-01-02T18:30+01:00.");
  const year = +exact[1], month = +exact[2], day = +exact[3];
  if (year < 1970 || month < 1 || month > 12 || day < 1 || +exact[4] > 23 || +exact[5] > 59 || +exact[6] > 59 ||
      new Date(Date.UTC(year, month - 1, day)).getUTCMonth() !== month - 1) return fail("La fecha no es válida.");
  const date = new Date(exact[4] ? source.replace(" ", "T") : source + "T00:00:00");
  if (!Number.isFinite(date.getTime())) return fail("La fecha no es válida.");
  return date;
}
function timestamp(text, format) {
  const style = format.trim() || "t";
  if (!["t", "T", "d", "D", "f", "F", "R"].includes(style)) return fail("El formato debe ser t, T, d, D, f, F o R.");
  const date = text.trim() ? dateOf(text, true) : new Date();
  return "<t:" + Math.floor(date.getTime() / 1000) + ":" + style + ">";
}

function decode64(input) {
  const base64 = input.trim().replace(/[\r\n]/g, "").replace(/-/g, "+").replace(/_/g, "/");
  if (!/^[A-Za-z0-9+/]+={0,2}$/.test(base64) || base64.length % 4 === 1 ||
      (base64.includes("=") && base64.length % 4 !== 0)) return fail("El texto Base64 no es válido.");
  const decoded = Buffer.from(base64, "base64");
  if (decoded.toString("base64").replace(/=+$/, "") !== base64.replace(/=+$/, "")) return fail("El texto Base64 no es válido.");
  try { return new TextDecoder("utf-8", { fatal: true }).decode(decoded); }
  catch { return fail("El valor decodificado no es texto UTF-8."); }
}
function replaceLiteral(input, aux) {
  let rules;
  try { rules = JSON.parse(aux); } catch { return fail('Escribe reglas JSON como [["hola","buenas"]].'); }
  if (!Array.isArray(rules) || rules.length < 1 || rules.length > 25) return fail("Introduce 1 a 25 reglas de sustitución.");
  for (const pair of rules) {
    if (!Array.isArray(pair) || pair.length !== 2 || typeof pair[0] !== "string" || typeof pair[1] !== "string" ||
        pair[0].length < 1 || pair[0].length > 128 || pair[1].length > 256) return fail("Cada regla necesita dos cadenas cortas y una búsqueda no vacía.");
    // Bound growth before materializing large output. Literal replacement, never RegExp.
    const fragments = input.split(pair[0]);
    if (input.length - (fragments.length - 1) * pair[0].length + (fragments.length - 1) * pair[1].length > MAX_OUTPUT) return fail("Las sustituciones producen demasiado texto.");
    input = fragments.join(pair[1]);
  }
  return input;
}
function countdown(text) {
  const date = dateOf(text, false);
  let seconds = Math.ceil((date.getTime() - Date.now()) / 1000);
  if (seconds <= 0) return "La fecha ya ha pasado: " + date.toISOString();
  const days = Math.floor(seconds / 86400);
  seconds %= 86400;
  const hours = Math.floor(seconds / 3600);
  const mins = Math.floor(seconds % 3600 / 60);
  return days + " días, " + hours + " h, " + mins + " min, " + seconds % 60 + " s\n" + date.toISOString();
}
function password(length, symbols) {
  const n = length.trim() || "20";
  if (!/^\d{1,3}$/.test(n) || +n < 8 || +n > 128) return fail("La longitud debe estar entre 8 y 128 caracteres.");
  const option = symbols.trim().toLowerCase();
  if (!["", "no", "sí", "si"].includes(option)) return fail("Para símbolos, escribe sí o no.");
  const chars = "ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789" + (option === "no" ? "" : "!@#$%^&*-_=+?");
  return Array.from({ length: Number(n) }, () => chars[randomInt(chars.length)]).join("");
}
function fileName(input) {
  const source = input.trim();
  if (!source || source.length > 255 || /[/\\\p{Cc}]/u.test(source)) return fail("Introduce solo el nombre del archivo, no una ruta.");
  const extension = source.match(/\.[a-z\d]{1,10}$/i)?.[0]?.toLowerCase() ?? "";
  return "archivo-" + randomBytes(8).toString("hex") + extension;
}
function secretGuard(input) {
  const notice = [];
  if (/-----BEGIN (?:[A-Z]+ )?PRIVATE KEY-----/.test(input)) notice.push("bloque de clave privada");
  if (/\b(?:ghp_|github_pat_|sk_(?:live|test)_|xox[baprs]-)[a-zA-Z0-9_-]{12,}\b/.test(input)) notice.push("credencial con prefijo conocido");
  if (/\b(?:password|contrase(?:ñ|n)a|api[_ -]?key|token|secret)\s*[:=]\s*["']?[^\s"']{8,}/iu.test(input)) notice.push("asignación que parece contener un secreto");
  return notice.length ? "Posible información sensible: " + notice.join(", ") + ". Revisa antes de compartir." :
    "No veo patrones reconocidos. Comprueba el texto antes de compartir; no es una garantía.";
}
function linkCheck(input) {
  let count = 0;
  const warnings = new Set();
  mapURLs(input, (_body, url) => {
    count++;
    if (url.protocol !== "https:") warnings.add("Algún enlace no usa HTTPS.");
    if (url.hostname.split(".").some(part => part.startsWith("xn--"))) warnings.add("Algún dominio tiene caracteres internacionales: comprueba que sea el esperado.");
    if (/^\d+(?:\.\d+){3}$|^\[/.test(url.hostname)) warnings.add("Algún enlace apunta a una dirección IP literal.");
    if (/(?:discord|steam|github)/i.test(url.hostname) && !/(?:^|\.)(?:discord\.com|discord\.gg|steampowered\.com|steamcommunity\.com|github\.com)$/i.test(url.hostname)) warnings.add("Algún dominio incluye una marca conocida pero no coincide con su dominio habitual.");
    return _body;
  });
  if (/https?:\/\/[^/\s]+@/i.test(input)) warnings.add("Algún enlace contiene datos antes del dominio que pueden ocultar el destino.");
  if (!count && !warnings.size) return fail("Pega al menos un enlace HTTP o HTTPS.");
  return warnings.size ? Array.from(warnings).join("\n") : "No se detectaron los patrones básicos en " + count + " enlace(s). No es un análisis de seguridad del sitio.";
}


const ANSI_COLORS = new Map([
  ["negro",30], ["rojo",31], ["verde",32], ["amarillo",33], ["azul",34], ["magenta",35], ["cian",36], ["blanco",37],
]);
const ANSI_STYLES = new Map([["normal",0], ["negrita",1], ["subrayado",4]]);
function colorText(text, options) {
  if (!text.trim() || text.includes("\x60\x60\x60")) return fail("Escribe texto sin delimitadores de bloques de código.");
  const parts = options.trim().toLowerCase().split(";").map(item => item.trim());
  const ink = ANSI_COLORS.get(parts[0] || "azul");
  const style = ANSI_STYLES.get(parts[1] || "normal");
  const background = parts[2] ? ANSI_COLORS.get(parts[2]) : undefined;
  if (parts.length > 3 || ink === undefined || style === undefined || (parts[2] && background === undefined)) {
    return fail("Usa color; estilo; fondo. Ejemplo: azul; negrita; negro.");
  }
  const clean = text.replace(/\r\n?/g, "\n").replace(/[\x00-\x08\x0B-\x1F\x7F-\x9F]/g, "");
  const codes = [style, ink, ...(background === undefined ? [] : [background + 10])];
  return "\x60\x60\x60ansi\n\x1b[" + codes.join(";") + "m" + clean + "\x1b[0m\n\x60\x60\x60";
}
const fixedZones = Object.freeze({ UTC: 0, GMT: 0, Z: 0, EST: -300, EDT: -240, PST: -480,
  PDT: -420, CET: 60, CEST: 120, JST: 540, KST: 540 });
function localTime(input, reference) {
  const match = /^(\d{1,2})(?::(\d\d))?\s*(am|pm)?\s+((?:UTC|GMT)[+-]\d{1,2}(?::[0-5]\d)?|[A-Z]{1,6})$/i.exec(input.trim());
  if (!match) return fail("Introduce una hora con un huso inequívoco, por ejemplo 8pm EST o 14:30 UTC+01:00.");
  let hour = +match[1];
  const minute = +(match[2] ?? "0");
  if (minute > 59 || hour > 23 || (match[3] && (hour < 1 || hour > 12))) return fail("La hora no es válida.");
  if (match[3]) hour = hour % 12 + (match[3].toLowerCase() === "pm" ? 12 : 0);
  const zone = match[4].toUpperCase();
  const shift = /^(?:UTC|GMT)([+-])(\d{1,2})(?::(\d\d))?$/.exec(zone);
  let offset = Object.hasOwn(fixedZones, zone) ? fixedZones[zone] : null;
  if (shift) {
    const unit = +shift[2], min = +(shift[3] ?? "0");
    if (unit > 14 || (unit === 14 && min !== 0)) return fail("El desfase UTC debe estar entre −14:00 y +14:00.");
    offset = (shift[1] === "-" ? -1 : 1) * (unit * 60 + min);
  }
  if (offset === null) return fail("Huso ambiguo o no compatible. Usa UTC y un desfase explícito.");
  const day = reference.trim() || new Date(Date.now() + offset * 60000).toISOString().slice(0, 10);
  if (!/^\d{4}-\d\d-\d\d$/.test(day)) return fail("Indica la fecha de origen como AAAA-MM-DD.");
  const midnight = dateOf(day + "T00:00Z", false);
  const instant = new Date(midnight.getTime() + (hour * 60 + minute - offset) * 60000);
  const format = new Intl.DateTimeFormat("es-ES", { dateStyle: "long", timeStyle: "short", hourCycle: "h23" });
  return "En tu zona (" + format.resolvedOptions().timeZone + "): " + format.format(instant) + "\nUTC: " + instant.toISOString();
}
const tones = new Map([
  ["j","broma"], ["hj","medio en broma"], ["s","sarcasmo"], ["srs","en serio"],
  ["lh","sin mala intención"], ["g","genuino"], ["gen","genuino"], ["gq","pregunta genuina"],
  ["pos","positivo"], ["neg","negativo"], ["p","platónico"], ["r","romántico"], ["t","en tono de burla"],
  ["nm","no estoy enfadado"], ["lu","un poco molesto"], ["nbh","no va por nadie de aquí"],
  ["nsrs","no va en serio"], ["rh","retórico"], ["rt","retórico"], ["ref","referencia"],
  ["m","metafóricamente"], ["li","literalmente"], ["hyp","exageración"], ["th","amenaza"],
]);
function toneIndicators(text) {
  const normalized = text.replace(/(^|[\s([{])\/([a-z]{1,5})(?=$|[\s.,!?;)\]}])/gi,
    (match, _gap, indicator) => tones.has(indicator.toLowerCase()) ? match + " (" + tones.get(indicator.toLowerCase()) + ")" : match);
  return normalized === text ? "No se encontraron indicadores de tono conocidos." : normalized;
}
const tableWidth = text => graphemes(text).reduce((sum, char) => sum + (/[\p{Extended_Pictographic}\p{Script=Han}\p{Script=Hangul}\p{Script=Hiragana}\p{Script=Katakana}]/u.test(char) ? 2 : 1), 0);
function tableRow(line) {
  const cells = [];
  let active = "", tick = false, escaped = false;
  const source = line.trim().replace(/^\|/,"").replace(/(?<!\\)\|$/,"");
  for (const char of source) {
    if (escaped) { active += char === "|" || char === "\\" ? char : "\\" + char; escaped = false; }
    else if (char === "\\") escaped = true;
    else if (char === "\x60") { tick = !tick; active += char; }
    else if (char === "|" && !tick) { cells.push(active.trim()); active = ""; }
    else active += char;
  }
  cells.push((active + (escaped ? "\\" : "")).trim());
  return cells;
}
function markdownTable(text) {
  const raw = text.trim().split(/\r?\n/);
  if (raw.length < 2 || raw.length > 42) return fail("Pega solo una tabla Markdown de 2 a 42 líneas.");
  const [header, alignment, ...body] = raw.map(tableRow);
  if (header.length < 2 || header.length > 12 || alignment.length !== header.length ||
      !alignment.every(cell => /^:?-{3,}:?$/.test(cell)) || body.some(row => row.length !== header.length)) {
    return fail("La tabla necesita cabeceras, separadores --- y el mismo número de celdas en cada fila.");
  }
  const widths = header.map((_, col) => Math.max(3, ...[header, ...body].map(row => tableWidth(row[col]))));
  if (widths.some(width => width > 80)) return fail("Una celda supera el ancho máximo de 80 caracteres.");
  const border = (a,b,c) => a + widths.map(width => "─".repeat(width + 2)).join(b) + c;
  const render = row => "│" + row.map((cell, col) => {
    const missing = widths[col] - tableWidth(cell);
    const align = alignment[col];
    const left = align.endsWith(":") ? align.startsWith(":") ? Math.floor(missing / 2) : missing : 0;
    return " " + " ".repeat(left) + cell + " ".repeat(missing - left) + " ";
  }).join("│") + "│";
  return [border("┌","┬","┐"), render(header), border("├","┼","┤"), ...body.map(render), border("└","┴","┘")].join("\n");
}
function mentionOf(input, type) {
  const id = input.trim();
  if (!/^[1-9]\d{14,19}$/.test(id) || BigInt(id) > 0xffffffffffffffffn) return fail("Introduce un ID decimal válido de Discord.");
  const target = type.trim().toLowerCase() || "usuario";
  const prefix = new Map([["usuario","@"], ["canal","#"], ["rol","@&"]]).get(target);
  if (!prefix) return fail("El tipo debe ser usuario, canal o rol.");
  return "<" + prefix + id + ">";
}
function rps(input) {
  const moves = ["🪨 piedra", "📄 papel", "✂️ tijeras"];
  const index = ["piedra", "papel", "tijeras"].indexOf(input.trim().toLowerCase());
  if (index < 0) return fail("Elige piedra, papel o tijeras.");
  const rival = randomInt(3);
  const label = index === rival ? "Empate" : (index - rival + 3) % 3 === 1 ? "Ganas" : "Pierdes";
  return "Tú: " + moves[index] + " · DragonCord: " + moves[rival] + "\n" + label;
}

add("calculator", "Calculator", "Calcula expresiones sin ejecutar código.", "(2 + 3) * 4", calculate, null, null, "Expresión");
add("unit-converter", "UnitConverter", "Convierte medidas métricas e imperiales.", "2.5 km", units, "Unidad de destino (opcional)", "mi", "Medida");
add("color-info", "ColorInfo", "Convierte HEX a RGB y HSL; vacío produce un color local aleatorio.", "#5865F2", color, null, null, "Color HEX", true);
add("snowflake-info", "SnowflakeInfo", "Decodifica la fecha de un ID de Discord, sin consultar cuentas.", "175928847299117063", snowflake, null, null, "ID decimal de Discord");
add("word-count", "WordCount", "Cuenta las palabras separadas por espacios en texto pegado.", "Un mensaje para contar", s => String(words(s).length) + " palabras");
add("character-counter", "CharacterCounter", "Cuenta caracteres visibles, puntos Unicode y bytes UTF-8.", "Hola 👨‍👩‍👧", s => graphemes(s).length + " caracteres visibles · " + [...s].length + " puntos Unicode · " + Buffer.byteLength(s) + " bytes UTF-8");
add("char-info", "CharInfo", "Muestra los puntos Unicode de hasta 128 caracteres.", "Aá🐉", s => [...s].slice(0, 128).map(c => JSON.stringify(c) + " U+" + c.codePointAt(0).toString(16).toUpperCase().padStart(4, "0")).join("\n"));
add("reverse-text", "ReverseText", "Invierte texto sin desarmar emojis compuestos.", "Dragón 🐉", reverse);
add("talk-in-reverse", "TalkInReverse", "Prepara manualmente un mensaje invertido. No cambia el envío.", "Buenos días", reverse);
add("leet-text", "LeetText", "Convierte letras comunes en leetspeak.", "DragonCord", s => Array.from(s, c => LEET[c.toLowerCase()] ?? c).join(""));
add("space-out", "SpaceOut", "Separa los caracteres visibles de cada línea.", "DragonCord", spaced);
add("clap-text", "ClapText", "Añade palmas entre palabras.", "buen trabajo equipo", s => words(s).join(" 👏 "));
add("bold-text", "BoldText", "Transforma letras y números latinos en negrita Unicode.", "Dragon 26", bold);
add("starify", "Starify", "Decora el texto con estrellas.", "DragonCord", s => "｡ﾟ☆ " + s + " ☆ﾟ｡");
add("write-upper-case", "WriteUpperCase", "Pone mayúscula al inicio de cada frase.", "hola. ¿qué tal?", s => s.replace(/(^|[.!?\n]\s*)([¿¡"'(\s]*)(\p{Ll})/gu, (_m, a, b, c) => a + b + c.toUpperCase()));
add("unindent", "Unindent", "Elimina la sangría común de texto o bloques de código.", "  una línea\n    otra línea", s => s.includes("\x60\x60\x60") ? s.replace(/(\x60{3}[^\n]*\n)([\s\S]*?)(\x60{3})/g, (_a, start, body, end) => start + cleanIndent(body) + end) : cleanIndent(s));
add("zero-width-sanitizer", "ZeroWidthSanitizer", "Quita controles invisibles frecuentes, con cuidado de conservar secuencias emoji.", "Pega texto para limpiar", cleanInvisibles);
add("clear-urls", "ClearURLs", "Quita parámetros de seguimiento conocidos de enlaces pegados. No modifica enlaces firmados.", "https://ejemplo.com/?utm_source=feed&id=7", clearURLs);
add("normalize-message-links", "NormalizeMessageLinks", "Normaliza enlaces de canales Canary y PTB a discord.com.", "https://canary.discord.com/channels/123/456", normalizeLinks);
add("send-timestamps", "SendTimestamps", "Prepara un timestamp de Discord que se adapta a la zona horaria del lector.", "14:30", timestamp, "Formato (t, T, d, D, f, F o R)", "t", "Hora o fecha ISO", true);
add("uuid-generator", "UUIDGenerator", "Genera un UUID v4 local.", "", () => randomUUID(), null, null, "Sin entrada", true);
add("text-replace", "TextReplace", "Aplica reglas literales JSON al texto pegado, sin expresiones regulares.", "hola mundo", replaceLiteral, "Reglas JSON", '[["hola","buenas"]]');
add("auto-vaporwave", "AutoVaporwave", "Prepara texto de ancho completo sin activar cambios automáticos al enviar.", "DRAGON 26", s => s.replace(/[!-~]/g, c => String.fromCharCode(c.charCodeAt(0) + 0xfee0)).replace(/ /g, "\u3000"));
add("signature", "Signature", "Prepara un mensaje con la firma que introduzcas; no lo envía.", "Hola equipo", (s, aux) => aux ? s + "\n" + aux : s, "Firma", "Dragon");
add("decode-base64", "DecodeBase64", "Decodifica Base64 o Base64URL a UTF-8 sin abrir ni ejecutar su contenido.", "SG9sYQ==", decode64, null, null, "Texto Base64");
add("hash", "Hash", "Calcula localmente el SHA-256 del texto que introduzcas.", "hola", s => createHash("sha256").update(s).digest("hex"));
add("password-generator", "PasswordGenerator", "Genera una contraseña aleatoria local. No la guarda ni la copia automáticamente.", "20", password, "Símbolos (sí o no)", "sí", "Longitud (8–128)", true);
add("countdown", "Countdown", "Calcula cuánto falta hasta una fecha futura.", "2027-01-02T18:30+01:00", countdown, null, null, "Fecha ISO de destino");
add("google-that", "GoogleThat", "Genera un enlace de búsqueda sin abrirlo ni enviar la consulta.", "cómo usar DragonCord", s => s.trim() ? "https://www.google.com/search?q=" + encodeURIComponent(s.trim()) : fail("Escribe una consulta."), null, null, "Consulta");
add("vibe-check", "VibeCheck", "Elige un ánimo decorativo de una colección local.", "", () => pick(["🌙 Neon de medianoche", "🌆 Atardecer sintético", "💜 Brisa violeta", "🐉 Modo dragón", "✨ Horizonte eléctrico"]), null, null, "Sin entrada", true);
add("lorem-ipsum", "LoremIpsum", "Genera de una a cinco muestras de texto de relleno.", "2", text => {
  const n = text.trim() || "1";
  if (!/^[1-5]$/.test(n)) return fail("Introduce un número del 1 al 5.");
  return Array(Number(n)).fill("Lorem ipsum dolor sit amet, consectetur adipiscing elit. Nunc vitae sem in magna ultrices aliquet. Sed varius nunc at neque vulputate, vel luctus risus blandit.").join("\n\n");
}, null, null, "Número de párrafos", true);
add("ship-calc", "ShipCalc", "Genera un porcentaje de broma para dos apodos introducidos explícitamente.", "Dragon", (a, b) => {
  a = a.trim().slice(0, 60); b = b.trim().slice(0, 60);
  if (!a || !b) return fail("Introduce dos nombres.");
  const pair = [a.toLowerCase(), b.toLowerCase()].sort().join("\x00");
  const score = createHash("sha256").update(pair).digest().readUInt16BE() % 101;
  return a + " + " + b + " = " + score + "% (solo por diversión)";
}, "Segundo nombre", "Cati", "Primer nombre");
add("emojify", "Emojify", "Convierte letras y números en emojis separados para evitar banderas involuntarias.", "DRAGON26", s => [...s].map(c => /[a-z]/i.test(c) ? String.fromCodePoint(0x1f1e6 + c.toUpperCase().charCodeAt(0) - 65) :
  /\d/.test(c) ? c + "\uFE0F\u20E3" : c).join(" "));
add("anonymise-file-names", "AnonymiseFileNames", "Sugiere un nombre aleatorio sin renombrar ni subir archivos.", "documento.pdf", fileName, null, null, "Nombre de archivo");
add("secret-guard", "SecretGuard", "Advierte de patrones sensibles en un borrador local sin repetir su contenido.", "Pega un borrador que quieras revisar", secretGuard);
add("suspicious-links", "SuspiciousLinks", "Revisa señales básicas en enlaces pegados sin visitar las páginas.", "https://example.com", linkCheck, null, null, "Enlaces");
add("translate-plus", "Translate+", "Reescribe texto en estilos visuales locales; no traduce ni envía datos.", "DragonCord", (s, aux) => {
  switch (aux.trim().toLowerCase() || "versalitas") {
    case "versalitas": return s.toLowerCase().replace(/[a-z]/g, c => SMALL[c.charCodeAt(0) - 97]);
    case "invertido": return reverse(s.toLowerCase().replace(/[a-z]/g, c => FLIP[c.charCodeAt(0) - 97]));
    case "espaciado": return spaced(s);
    case "negrita": return bold(s);
    default: return fail("Usa versalitas, invertido, espaciado o negrita.");
  }
}, "Estilo", "versalitas");


add("color-text", "ColorText", "Prepara un bloque ANSI coloreado para copiar voluntariamente. No envía mensajes.", "DragonCord", colorText, "Color; estilo; fondo", "azul; negrita; negro");
add("local-times", "LocalTimes", "Convierte una hora escrita con huso fijo a tu zona local; no lee mensajes.", "8pm EST", localTime, "Fecha de origen (opcional)", "2027-01-02", "Hora con huso");
add("tone-indicators", "ToneIndicators", "Explica indicadores como /gen y /srs en texto que pegues.", "Me alegro mucho /gen", toneIndicators);
add("markdown-tables", "MarkdownTables", "Previsualiza localmente una tabla Markdown en texto monoespaciado.", "| Nombre | Puntos |\n| --- | ---: |\n| Dragón | 15 |", markdownTable, null, null, "Tabla Markdown");
add("id-translater", "ID Translater", "Genera la sintaxis de mención de un ID que indiques, sin enviar nada.", "175928847299117063", mentionOf, "Tipo (usuario, canal o rol)", "usuario", "ID decimal de Discord");
add("rock-paper-scissors", "RockPaperScissors", "Juega una partida de piedra, papel o tijeras localmente.", "piedra", rps, null, null, "Jugada");

const TOOL_DEFINITIONS = Object.freeze(all);
function runTool(id, input = "", aux = "") {
  if (typeof id !== "string" || !Object.hasOwn(actions, id)) throw new RangeError("Herramienta desconocida.");
  const result = actions[id](bounded(input), bounded(aux));
  if (typeof result !== "string" || result.length > MAX_OUTPUT) throw new RangeError("El resultado supera el límite local.");
  return result;
}
module.exports = Object.freeze({ TOOL_DEFINITIONS, runTool });
