"use strict";

const path = require("node:path");
const crypto = require("node:crypto");
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const { verifyDiscordPublisher } = require("./windows-authenticode.cjs");
// Electron's normal fs interprets the archive as a directory. Only raw file I/O belongs here.
const fs = process.versions.electron ? require("original-fs") : require("node:fs");
const fsp = fs.promises;
const runFile = promisify(execFile);

const CHANNELS = Object.freeze({
  stable: Object.freeze({ label: "Discord", folder: "Discord", exe: "Discord.exe", identity: "discord" }),
  canary: Object.freeze({ label: "Discord Canary", folder: "DiscordCanary", exe: "DiscordCanary.exe", identity: "discordcanary" }),
});
const VERSION = /^(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})\.(0|[1-9]\d{0,6})$/;
const SHA = /^[a-f0-9]{64}$/;
const FUSE_MARK = Buffer.from("dL7pKGdnNz796PbbjQWNKmHXBZaB9tsX", "ascii");
// Verified stock resources/app.asar from the published Windows x64 Stable 1.0.9275
// and Canary 1.0.1445 installers. The executable's Authenticode signature does not sign this file.
const STOCK_ARCHIVES = Object.freeze(["f63872f24e127074ab56efbbae83274181f8401a9eeacfccd7a39f6323a7f760"]);
const ARCHIVE_CAP = 256 * 1024 * 1024;
const BINARY_CAP = 512 * 1024 * 1024;
const HEADER_CAP = 8 * 1024 * 1024;
const MARKER = "dragoncord-native.json";
const OWNER = "DragonCord.NativeAddOn";
const PAYLOAD_REVISION = 3;
// Exact v2.2.0-alpha.5 shipped bytes. Verification only: never write the legacy payload.
const LEGACY_REV1 = Object.freeze({
  "bootstrap.cjs": Object.freeze({ bytes: 5776, sha256: "07c79e42366fa6d332446ef9e5a46d4101a1748a91fe6dcfd4b096e3f2fab891" }),
  "panel.js": Object.freeze({ bytes: 7112, sha256: "c94950fca05be426edbb787e5d4d0c3e58245291609972f4ffbe08f826e3ec17" }),
  "panel.css": Object.freeze({ bytes: 5461, sha256: "697e58964d96889737fec7f98f1c38b12b762b300ecd5e0f4d9515b87c3eb9bf" }),
});
// Exact v2.2.0-alpha.6 shipped bytes. Verification only: never write the legacy payload.
const LEGACY_REV2 = Object.freeze({
  "bootstrap.cjs": Object.freeze({ bytes: 5776, sha256: "e1c3b859f164485d54d293679e6093a8ddd8c38b801c3f6a6d0ff1017f3acadf" }),
  "panel.js": Object.freeze({ bytes: 21197, sha256: "88aeb4210d314df268e94666ca10a439af9106f4a215b04f0c3a3e22b76bfdc4" }),
  "panel.css": Object.freeze({ bytes: 11736, sha256: "b6be038a6f2007c96c52697d044534601ca35eea9be6ae5a4d8f1763408bd00c" }),
});
const LEGACY_PAYLOADS = new Map([[1, LEGACY_REV1], [2, LEGACY_REV2]]);
const ORIGINAL = "app.dragoncord-original.asar";
const PAYLOAD = Object.freeze(["bootstrap.cjs", "panel.js", "panel.css"]);
const PATCH_FILES = Object.freeze(["package.json", ...PAYLOAD, MARKER]);
const CONFLICT_NAMES = Object.freeze(["_app.asar", "app.asar.backup", "app.asar.original", "app.asar.bak", "app_orig.asar"]);
const WIN_UNSUPPORTED = "La integración nativa solo está disponible en Windows.";

class PatchError extends Error {
  constructor(code, message) { super(message); this.code = code; }
}
const conflict = message => new PatchError("conflict", message);
const unsupported = message => new PatchError("unsupported", message);
const digest = value => crypto.createHash("sha256").update(value).digest("hex");
const samePath = (a, b) => process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;

async function lstat(file) {
  try { return await fsp.lstat(file, { bigint: true }); }
  catch (error) { if (error?.code === "ENOENT") return null; throw error; }
}
function sameFile(a, b) {
  return !!a && !!b && a.dev === b.dev && a.ino === b.ino && a.size === b.size && a.mtimeNs === b.mtimeNs;
}
async function checked(file, type) {
  const stat = await lstat(file);
  if (!stat || stat.isSymbolicLink() || !stat[type]() || !samePath(await fsp.realpath(file), path.resolve(file))) {
    throw conflict("Hay una ruta inesperada o un enlace. No se modificará esa instalación.");
  }
  return stat;
}
async function fileDigest(file, cap = ARCHIVE_CAP) {
  const info = await checked(file, "isFile");
  if (info.size <= 0n || info.size > BigInt(cap)) throw unsupported("Tamaño del archivo fuera del rango reconocido.");
  const hash = crypto.createHash("sha256");
  let bytes = 0;
  for await (const chunk of fs.createReadStream(file)) {
    bytes += chunk.length;
    if (bytes > cap) throw conflict("El archivo cambió durante la comprobación.");
    hash.update(chunk);
  }
  if (BigInt(bytes) !== info.size || !sameFile(info, await checked(file, "isFile"))) {
    throw conflict("El archivo cambió durante la comprobación.");
  }
  return { bytes, sha256: hash.digest("hex"), stat: info };
}

function fuseWire(bytes) {
  if (bytes.length < 8 || bytes[0] !== 1 || bytes[1] < 6 || bytes.length < 2 + bytes[1]) {
    throw unsupported("No se reconoce la configuración de seguridad de este ejecutable Electron.");
  }
  return { integrity: bytes[6], asarOnly: bytes[7], supported: bytes[6] === 0x30 && bytes[7] === 0x30 };
}
function parseFuseWire(binary) {
  const first = binary.indexOf(FUSE_MARK);
  if (first < 0 || binary.indexOf(FUSE_MARK, first + 1) >= 0) {
    throw unsupported("No se reconoce la configuración de seguridad de este ejecutable Electron.");
  }
  return fuseWire(binary.subarray(first + FUSE_MARK.length));
}
async function readExactly(handle, size, offset) {
  const buffer = Buffer.alloc(size);
  let done = 0;
  while (done < size) {
    const { bytesRead } = await handle.read(buffer, done, size - done, offset + done);
    if (!bytesRead) throw unsupported("El archivo de la aplicación está incompleto.");
    done += bytesRead;
  }
  return buffer;
}
async function inspectBinary(exe) {
  const stat = await checked(exe, "isFile");
  if (stat.size < 64n || stat.size > BigInt(BINARY_CAP)) throw unsupported("Ejecutable de Discord no reconocido.");
  const handle = await fsp.open(exe, "r");
  try {
    const dos = await readExactly(handle, 64, 0);
    const peOffset = dos.readUInt32LE(60);
    if (dos.readUInt16LE(0) !== 0x5a4d || peOffset < 64 || peOffset > 1024 * 1024 ||
        BigInt(peOffset + 26) > stat.size) throw unsupported("Ejecutable de Discord no reconocido.");
    const pe = await readExactly(handle, 26, peOffset);
    if (pe.readUInt32LE(0) !== 0x4550 || ![0x8664, 0x14c, 0xaa64].includes(pe.readUInt16LE(4)) ||
        ![0x10b, 0x20b].includes(pe.readUInt16LE(24))) throw unsupported("Ejecutable de Discord no reconocido.");
    const blockSize = 1024 * 1024;
    const block = Buffer.alloc(blockSize + FUSE_MARK.length - 1);
    let at = -1;
    for (let position = 0; position < Number(stat.size); position += blockSize) {
      const length = Math.min(block.length, Number(stat.size) - position);
      const { bytesRead } = await handle.read(block, 0, length, position);
      if (bytesRead !== length) throw conflict("El ejecutable cambió durante la comprobación.");
      const window = block.subarray(0, length);
      let found = window.indexOf(FUSE_MARK);
      while (found >= 0 && found < blockSize) {
        if (at >= 0) throw unsupported("El ejecutable contiene una configuración Electron no reconocida.");
        at = position + found + FUSE_MARK.length;
        found = window.indexOf(FUSE_MARK, found + 1);
      }
    }
    if (at < 0 || at + 2 > Number(stat.size)) throw unsupported("No se pudo verificar la configuración Electron.");
    const head = await readExactly(handle, 2, at);
    const wire = fuseWire(await readExactly(handle, head[1] + 2, at));
    if (!sameFile(stat, await checked(exe, "isFile"))) throw conflict("El ejecutable cambió durante la comprobación.");
    if (!wire.supported) throw unsupported("Este Discord exige integridad ASAR o arranque exclusivo desde ASAR. DragonCord no altera esa protección.");
    return stat;
  } finally { await handle.close(); }
}

function packedFile(header, relative) {
  let directory = header;
  for (const piece of relative.split("/")) {
    if (!directory?.files || !Object.hasOwn(directory.files, piece)) return null;
    directory = directory.files[piece];
  }
  if (directory?.files || directory?.unpacked || directory?.link || !Number.isSafeInteger(directory?.size) ||
      directory.size <= 0 || !/^\d{1,12}$/.test(String(directory.offset))) return null;
  return { size: directory.size, offset: Number(directory.offset) };
}

async function readDiscordPackage(archive) {
  const stat = await checked(archive, "isFile");
  if (stat.size < 24n || stat.size > BigInt(ARCHIVE_CAP)) throw unsupported("Archivo principal de Discord no reconocido.");
  const handle = await fsp.open(archive, "r");
  try {
    const prefix = await readExactly(handle, 16, 0);
    const headerSize = prefix.readUInt32LE(4);
    const jsonBytes = prefix.readUInt32LE(12);
    const dataStart = 8 + headerSize;
    if (prefix.readUInt32LE(0) !== 4 || headerSize < 8 || headerSize > HEADER_CAP || jsonBytes < 2 ||
        jsonBytes > headerSize - 8 || BigInt(dataStart) >= stat.size ||
        prefix.readUInt32LE(8) !== headerSize - 4) throw unsupported("El encabezado ASAR no es compatible.");
    let header, original;
    try { header = JSON.parse((await readExactly(handle, jsonBytes, 16)).toString("utf8")); }
    catch { throw unsupported("El encabezado ASAR no se pudo leer."); }
    // A relocated archive would resolve native unpacked resources against a new basename.
    if (!(header && typeof header.files === "object")) throw unsupported("Índice ASAR no reconocido.");
    const stack = [header];
    let entries = 0;
    while (stack.length) {
      const node = stack.pop();
      if (++entries > 100000) throw unsupported("Índice ASAR fuera del rango reconocido.");
      if (node?.unpacked) throw unsupported("Este Discord utiliza recursos ASAR externos; se conserva intacto.");
      if (node?.files && typeof node.files === "object") {
        for (const child of Object.values(node.files)) {
          if (stack.length > 100000) throw unsupported("Índice ASAR fuera del rango reconocido.");
          stack.push(child);
        }
      }
    }
    const meta = packedFile(header, "package.json");
    if (!meta || meta.size > 64 * 1024 || BigInt(dataStart + meta.offset + meta.size) > stat.size) {
      throw unsupported("No se reconoció el paquete original de Discord.");
    }
    try { original = JSON.parse((await readExactly(handle, meta.size, dataStart + meta.offset)).toString("utf8")); }
    catch { throw unsupported("No se reconoció el paquete original de Discord."); }
    const main = typeof original?.main === "string" ? original.main.replace(/^\.\//, "") : "";
    if (!original || Array.isArray(original) || original.type === "module" ||
        typeof original.name !== "string" || !/^[a-zA-Z0-9 _-]{1,48}$/.test(original.name) ||
        (original.version !== undefined && (typeof original.version !== "string" || !VERSION.test(original.version))) ||
        !/^[a-zA-Z0-9_.\/-]{1,140}$/.test(main) || main.startsWith("/") || main.split("/").some(part => part === "." || part === ".." || !part) ||
        /\.(?:mjs|json|node)$/i.test(main)) {
      throw unsupported("La entrada original de Discord no es un paquete CommonJS reconocido.");
    }
    const candidates = /\.[cm]?js$/i.test(main) ? [main] : [main, main + ".js", main + ".cjs", main + "/index.js"];
    const entry = candidates.find(name => {
      const info = packedFile(header, name);
      return info && BigInt(dataStart + info.offset + info.size) <= stat.size;
    });
    if (!entry || !sameFile(stat, await checked(archive, "isFile"))) throw unsupported("No se pudo verificar la entrada original de Discord.");
    return { name: original.name, version: original.version ?? null, main: entry,
      productName: typeof original.productName === "string" && /^[a-zA-Z0-9 _-]{1,48}$/.test(original.productName) ? original.productName : null };
  } finally { await handle.close(); }
}

function checkIdentity(spec, channel, version) {
  const expected = CHANNELS[channel].identity;
  const identities = [spec.name, spec.productName].filter(Boolean).map(s => s.toLowerCase().replace(/[-_ ]/g, ""));
  if (!(identities.includes(expected) || identities.includes("discord")) || (spec.version !== null && spec.version !== version)) {
    throw unsupported("La identidad o la versión del paquete original no coincide con este canal de Discord.");
  }
}
function shellSpec(spec) {
  return JSON.stringify({ name: spec.name, ...(spec.productName ? { productName: spec.productName } : {}),
    ...(spec.version ? { version: spec.version } : {}), main: "bootstrap.cjs", private: true }) + "\n";
}
const knownFiles = async spec => new Map([
  ["package.json", Buffer.from(shellSpec(spec))],
  ...await Promise.all(PAYLOAD.map(async name => [name, await require("node:fs/promises").readFile(path.join(__dirname, "native-payload", name))])),
]);
const fingerprint = bytes => ({ bytes: bytes.length, sha256: digest(bytes) });
const knownFingerprints = async (spec, revision) => {
  const prior = LEGACY_PAYLOADS.get(revision);
  return prior
    ? new Map([["package.json", fingerprint(Buffer.from(shellSpec(spec)))], ...Object.entries(prior)])
    : new Map(Array.from(await knownFiles(spec), ([name, bytes]) => [name, fingerprint(bytes)]));
};

function pathsAt(root, version, channel) {
  const versionDir = path.join(root, "app-" + version);
  const resources = path.join(versionDir, "resources");
  const addOn = path.join(resources, "app");
  return { root, versionDir, resources, addOn, exe: path.join(versionDir, CHANNELS[channel].exe),
    archive: path.join(resources, "app.asar"), backup: path.join(resources, ORIGINAL) };
}
async function verifyResources(info) {
  for (const dir of [info.root, info.versionDir, info.resources]) await checked(dir, "isDirectory");
}
async function verifiedJournal(info, version, channel) {
  await checked(info.addOn, "isDirectory");
  const names = await fsp.readdir(info.addOn);
  if (names.length !== PATCH_FILES.length || !PATCH_FILES.every(name => names.includes(name))) {
    throw conflict("Ya existe una carpeta de arranque ajena o modificada. No se sobrescribirá.");
  }
  const markerFile = path.join(info.addOn, MARKER);
  const markerStat = await checked(markerFile, "isFile");
  if (markerStat.size > 8192n) throw conflict("El registro existente de DragonCord no es reconocible.");
  let marker;
  try { marker = JSON.parse(await fsp.readFile(markerFile, "utf8")); }
  catch { throw conflict("El registro existente de DragonCord no es reconocible."); }
  if (marker?.owner !== OWNER || marker.schema !== 1 || (marker.payloadRevision !== PAYLOAD_REVISION && !LEGACY_PAYLOADS.has(marker.payloadRevision)) || marker.channel !== channel || marker.version !== version ||
      !marker.original || !Number.isSafeInteger(marker.original.bytes) || marker.original.bytes <= 0 ||
      marker.original.bytes > ARCHIVE_CAP || !SHA.test(marker.original.sha256) || !marker.package) {
    throw conflict("Ya existe una carpeta de arranque ajena o modificada. No se sobrescribirá.");
  }
  const archive = await lstat(info.archive);
  const backup = await lstat(info.backup);
  if (!archive && !backup) throw conflict("Falta el archivo original. No se realizará ninguna sustitución.");
  if (archive && backup && !sameFile(archive, backup)) throw conflict("Hay dos archivos originales distintos. No se sobrescribirá ninguno.");
  const active = archive ? info.archive : info.backup;
  const spec = await readDiscordPackage(active);
  checkIdentity(spec, channel, version);
  if (JSON.stringify(marker.package) !== JSON.stringify(spec)) throw conflict("El registro de este complemento no coincide con el paquete original.");
  const known = await knownFingerprints(spec, marker.payloadRevision);
  for (const [file, expected] of known) {
    const candidate = await fileDigest(path.join(info.addOn, file), 256 * 1024);
    if (candidate.bytes !== expected.bytes || candidate.sha256 !== expected.sha256) {
      throw conflict("La instalación del complemento ha cambiado. No se borrarán archivos ajenos.");
    }
  }
  const rawArchive = await fileDigest(active);
  if (rawArchive.bytes !== marker.original.bytes || rawArchive.sha256 !== marker.original.sha256) {
    throw conflict("El archivo original ha cambiado. No se sobrescribirá ni se ejecutará una reparación automática.");
  }
  return { marker, known, rawArchive, archive, backup, status: archive ? "prepared" : "patched" };
}
async function scanConflicts(info) {
  for (const name of CONFLICT_NAMES) {
    if (await lstat(path.join(info.resources, name))) throw conflict("Se encontró otro parche o respaldo. Retíralo con su instalador antes de continuar.");
  }
  if (await lstat(info.archive + ".unpacked") || await lstat(info.backup + ".unpacked")) {
    throw unsupported("Este Discord utiliza recursos ASAR externos y no se modificará.");
  }
  // Common pre-existing modifications to the native desktop-core entry are not stacked.
  const modules = path.join(info.versionDir, "modules");
  if (!(await lstat(modules))) return;
  await checked(modules, "isDirectory");
  const names = (await fsp.readdir(modules)).filter(name => /^discord_desktop_core(?:-\d{1,6})?$/.test(name));
  if (names.length > 16) throw conflict("Hay módulos internos no reconocidos; no se superpondrá el complemento.");
  for (const name of names) {
    const base = path.join(modules, name);
    await checked(base, "isDirectory");
    for (const folder of [base, path.join(base, "discord_desktop_core")]) {
      if (!(await lstat(folder))) continue;
      await checked(folder, "isDirectory");
      const entry = path.join(folder, "index.js");
      if (!(await lstat(entry))) continue;
      const stat = await checked(entry, "isFile");
      if (stat.size > 64n * 1024n || /betterdiscord|vencord|equicord|goosemod|openasar|shelter|replugged/i.test(await fsp.readFile(entry, "utf8"))) {
        throw conflict("El arranque de Discord ya contiene otra modificación. DragonCord no la reemplazará.");
      }
    }
  }
}
async function removeVerifiedPayload(info, journal) {
  const temp = await fsp.mkdtemp(path.join(info.resources, ".dragoncord-cleanup-"));
  await checked(temp, "isDirectory");
  const moved = path.join(temp, "app");
  let detached = false;
  try {
    await fsp.rename(info.addOn, moved);
    detached = true;
    await checked(moved, "isDirectory");
    for (const name of PATCH_FILES) {
      const filename = path.join(moved, name);
      await checked(filename, "isFile");
      if (name !== MARKER) {
        const expected = journal.known.get(name);
        const actual = await fileDigest(filename, 256 * 1024);
        if (!expected || actual.bytes !== expected.bytes || actual.sha256 !== expected.sha256) {
          throw conflict("No se borrarán archivos que hayan cambiado.");
        }
      } else {
        const stored = JSON.parse(await fsp.readFile(filename, "utf8"));
        if (JSON.stringify(stored) !== JSON.stringify(journal.marker)) throw conflict("No se borrará un registro modificado.");
      }
      await fsp.unlink(filename);
    }
    await fsp.rmdir(moved);
  } finally {
    // Cleanup is intentionally non-recursive and never follows an unknown directory.
    try { await fsp.rmdir(temp); } catch { if (!detached) { /* original is already restored */ } }
  }
}
async function preparePayload(info, spec, rawArchive, channel, version) {
  const known = await knownFiles(spec);
  const marker = { owner: OWNER, schema: 1, payloadRevision: PAYLOAD_REVISION, channel, version, package: spec,
    original: { bytes: rawArchive.bytes, sha256: rawArchive.sha256 } };
  const expected = new Map(known);
  expected.set(MARKER, Buffer.from(JSON.stringify(marker) + "\n"));
  // Never rename over a foreign directory. Any interruption here leaves vanilla app.asar in place.
  await fsp.mkdir(info.addOn, { mode: 0o700 });
  const dirStat = await checked(info.addOn, "isDirectory");
  const owned = [];
  try {
    for (const [file, bytes] of expected) {
      const item = path.join(info.addOn, file);
      const handle = await fsp.open(item, "wx", 0o600);
      try {
        owned.push([item, await handle.stat({ bigint: true })]);
        await handle.writeFile(bytes);
        await handle.sync();
      } finally { await handle.close(); }
    }
  } catch (error) {
    try {
      const now = await checked(info.addOn, "isDirectory");
      if (now.ino === dirStat.ino && now.dev === dirStat.dev) {
        for (const [name, stat] of owned) {
          const candidate = await checked(name, "isFile");
          if (candidate.ino === stat.ino && candidate.dev === stat.dev) await fsp.unlink(name);
        }
        await fsp.rmdir(info.addOn);
      }
    } catch { /* Safely keep unexpected files instead of coercing rollback. */ }
    throw error;
  }
}
const windowsPath = (...pieces) => {
  const dir = process.env.SystemRoot;
  if (typeof dir !== "string" || !/^[A-Za-z]:[\\/]/.test(dir)) throw unsupported("No se pudo verificar el sistema de Windows.");
  return path.join(dir, "System32", ...pieces);
};
async function windowsClosed({ exeName }) {
  const { stdout } = await runFile(windowsPath("tasklist.exe"), ["/FI", `IMAGENAME eq ${exeName}`, "/FO", "CSV", "/NH"],
    { windowsHide: true, timeout: 5000, maxBuffer: 128 * 1024 });
  return !stdout.split(/\r?\n/).some(line => line.trimStart().toLowerCase().startsWith(`"${exeName.toLowerCase()}",`));
}
async function windowsPublisher({ executable }) {
  return verifyDiscordPublisher(executable);
}

function createNativePatchManager({ localAppData = process.env.LOCALAPPDATA, platform = process.platform,
  checkClosed = windowsClosed, verifyPublisher = windowsPublisher, trustedArchiveHashes = STOCK_ARCHIVES } = {}) {
  const trusted = new Set([...trustedArchiveHashes].filter(value => typeof value === "string" && SHA.test(value)));
  const requireStock = raw => {
    if (!trusted.has(raw.sha256)) throw unsupported("Esta compilación de Discord tiene un archivo de arranque aún no verificado. Se conserva intacta.");
    return raw;
  };
  let queue = Promise.resolve();
  const supported = platform === "win32" && typeof localAppData === "string" && path.isAbsolute(localAppData) &&
    (process.platform !== "win32" || /^[A-Za-z]:[\\/]/.test(localAppData));
  const rootFor = channel => path.resolve(localAppData, CHANNELS[channel].folder);
  const selection = value => {
    if (!supported) throw unsupported(WIN_UNSUPPORTED);
    if (!value || typeof value !== "object" || typeof value.channel !== "string" ||
        !Object.hasOwn(CHANNELS, value.channel) || typeof value.version !== "string" || !VERSION.test(value.version)) {
      throw conflict("Selecciona un canal y una versión detectados.");
    }
    return { channel: value.channel, version: value.version, info: pathsAt(rootFor(value.channel), value.version, value.channel) };
  };
  async function launcherMode(root) {
    if (!(await lstat(root))) return "classic";
    await checked(root, "isDirectory");
    const filename = path.join(root, "launcher_settings.toml");
    if (!(await lstat(filename))) return "classic";
    const stat = await checked(filename, "isFile");
    if (stat.size > 64n * 1024n) throw unsupported("No se pudo verificar el formato del lanzador de Discord.");
    // Inspect only the root distribution field. Never rewrite Discord's launcher settings.
    for (const line of (await fsp.readFile(filename, "utf8")).split(/\r?\n/)) {
      if (/^\s*\[/.test(line)) break;
      const match = /^\s*distribution\s*=\s*(?:"([^"]+)"|'([^']+)')\s*(?:#.*)?$/.exec(line);
      if (match) {
        const mode = match[1] ?? match[2];
        if (mode === "app" || mode === "classic") return "classic";
        if (mode === "phoenix") return "phoenix";
        throw unsupported("La distribución seleccionada por el lanzador no es compatible.");
      }
      if (/^\s*distribution\s*=/.test(line)) throw unsupported("No se pudo verificar la distribución del lanzador de Discord.");
    }
    return "classic";
  }
  async function versionFolders(channel) {
    const root = rootFor(channel);
    if (!(await lstat(root))) return [];
    await checked(path.resolve(localAppData), "isDirectory");
    await checked(root, "isDirectory");
    const names = await fsp.readdir(root);
    const versions = names.map(name => name.startsWith("app-") ? name.slice(4) : "").filter(name => VERSION.test(name));
    if (versions.length > 64) throw conflict("Hay demasiadas carpetas de versiones no depuradas.");
    return versions.sort((a, b) => {
      const left = a.split(".").map(Number), right = b.split(".").map(Number);
      return right[0] - left[0] || right[1] - left[1] || right[2] - left[2];
    });
  }
  async function inspect({ info, channel, version }) {
    await verifyResources(info);
    await scanConflicts(info);
    if (await lstat(info.addOn)) return verifiedJournal(info, version, channel);
    if (await lstat(info.backup)) throw conflict("Hay un respaldo sin su registro. No se sobrescribirá.");
    const spec = await readDiscordPackage(info.archive);
    checkIdentity(spec, channel, version);
    const exe = await verifyInstallBinary(info, channel, version);
    return { status: "ready", spec, exe, original: requireStock(await fileDigest(info.archive)) };
  }
  async function requireClosed(channel) {
    let closed = false;
    try { closed = await checkClosed({ exeName: CHANNELS[channel].exe, channel }); } catch { /* fail closed */ }
    if (!closed) throw new PatchError("running", "Cierra Discord por completo, también desde la bandeja del sistema, y vuelve a intentar.");
  }
  async function restoreOriginal({ info, channel }, journal) {
    await requireClosed(channel);
    await verifyResources(info);
    // Restore stock first: the original keeps boot priority if later cleanup fails.
    if (!journal.archive) {
      if (!sameFile(journal.backup, await checked(info.backup, "isFile"))) throw conflict("El original cambió durante la restauración.");
      await fsp.link(info.backup, info.archive);
    }
    const restored = await checked(info.archive, "isFile");
    if (!sameFile(restored, journal.rawArchive.stat)) throw conflict("La restauración no coincide con el archivo original.");
    if (journal.backup) {
      if (!sameFile(restored, await checked(info.backup, "isFile"))) throw conflict("Hay dos respaldos distintos; se conservan ambos.");
      await fsp.unlink(info.backup);
    }
    await removeVerifiedPayload(info, journal);
  }
  async function verifyInstallBinary(info, channel, version) {
    const exe = await inspectBinary(info.exe);
    let signed = false;
    try { signed = await verifyPublisher({ executable: info.exe, channel, version }); } catch { /* fail closed */ }
    if (!signed || !sameFile(exe, await checked(info.exe, "isFile"))) throw unsupported("No se pudo confirmar la firma oficial de Discord.");
    return exe;
  }
  const enqueue = task => {
    const operation = queue.then(task);
    queue = operation.catch(() => {});
    return operation;
  };
  const installCurrent = (value, upgrade) => enqueue(async () => {
    const selected = selection(value);
    const { info, channel, version } = selected;
    await requireCurrent(selected);
    await requireClosed(channel);
    let state = await inspect(selected);
    const legacy = LEGACY_PAYLOADS.has(state.marker?.payloadRevision);
    if (upgrade && !legacy) throw conflict("El parche anterior ya no está presente. Vuelve a detectar la versión activa.");
    if (legacy) {
      if (!upgrade) throw conflict("Usa Actualizar parche para sustituir la revisión anterior.");
      // Revalidate the stock binary before changing any legacy installation. Restore the
      // verified original first, and then use the same gated path as a fresh application.
      requireStock(state.rawArchive);
      await verifyInstallBinary(info, channel, version);
      await requireCurrent(selected);
      await restoreOriginal(selected, state);
      await requireCurrent(selected);
      await requireClosed(channel);
      state = await inspect(selected);
      if (state.status !== "ready") throw conflict("Discord cambió después de restaurar su arranque original. Vuelve a detectar.");
    }
    if (state.status === "patched") return { changed: false, status: "patched", channel, version };
    if (state.status === "ready") {
      const original = state.original;
      if (!sameFile(original.stat, await checked(info.archive, "isFile"))) throw conflict("El original cambió durante la preparación.");
      if (!sameFile(state.exe, await checked(info.exe, "isFile"))) throw conflict("Discord cambió durante la preparación.");
      await requireClosed(channel);
      await verifyResources(info);
      await preparePayload(info, state.spec, original, channel, version);
      state = await verifiedJournal(info, version, channel);
      requireStock(state.rawArchive);
    } else {
      // A prepared record is recoverable, but applying it still checks current security and publisher.
      requireStock(state.rawArchive);
      await verifyInstallBinary(info, channel, version);
    }
    // The ASAR still wins up to this point. Exclusive links never replace a file made by an updater.
    let backedUp = !!state.backup;
    try {
      await requireClosed(channel);
      await verifyResources(info);
      if (await launcherMode(info.root) === "phoenix") throw unsupported("Discord cambió a Phoenix. Se conserva intacto.");
      if (!sameFile(state.archive, await checked(info.archive, "isFile"))) throw conflict("Discord cambió durante la preparación.");
      if (!backedUp) { await fsp.link(info.archive, info.backup); backedUp = true; }
      if (!sameFile(state.archive, await checked(info.backup, "isFile")) ||
          !sameFile(state.archive, await checked(info.archive, "isFile"))) throw conflict("No se pudo verificar el respaldo original.");
      await fsp.unlink(info.archive);
    } catch (error) {
      if (backedUp) {
        const source = await lstat(info.archive);
        const backup = await lstat(info.backup);
        if (source && sameFile(source, backup) && sameFile(source, state.archive)) await fsp.unlink(info.backup).catch(() => {});
      }
      // If cleanup is interrupted, the original still boots and a prepared record can be removed.
      throw error;
    }
    return { changed: true, status: "patched", channel, version };
  });
  async function requireCurrent({ info, channel, version }) {
    const versions = await versionFolders(channel);
    if (await launcherMode(info.root) === "phoenix") throw unsupported("Discord usa Phoenix. DragonCord no cambia el lanzador.");
    const live = (await Promise.all(versions.map(async candidate => {
      const folder = pathsAt(info.root, candidate, channel);
      return await lstat(folder.exe) && await lstat(folder.resources) ? candidate : null;
    }))).find(Boolean);
    if (version !== live) throw conflict("Discord se actualizó o cambió. Vuelve a detectar la versión activa.");
  }
  return Object.freeze({
    async scan() {
      return Promise.all(Object.entries(CHANNELS).map(async ([channel, { label }]) => {
        const result = { channel, label, version: null, status: supported ? "missing" : "unsupported",
          reason: supported ? "No se encontró una instalación de este canal en el perfil de Windows." : WIN_UNSUPPORTED, recovery: [] };
        if (!supported) return result;
        try {
          const versions = await versionFolders(channel);
          const mode = await launcherMode(rootFor(channel));
          for (const version of versions) {
            const info = pathsAt(rootFor(channel), version, channel);
            // Old update stubs lacking either component do not identify themselves as installed apps.
            if (!result.version && (await lstat(info.exe)) && (await lstat(info.resources))) {
              result.version = version;
              try {
                const details = await inspect({ info, channel, version });
                result.status = details.status;
                result.reason = "";
                if (details.marker) {
                  result.payloadRevision = details.marker.payloadRevision;
                  if (LEGACY_PAYLOADS.has(result.payloadRevision)) result.updateAvailable = true;
                }
              } catch (error) {
                result.status = error instanceof PatchError ? error.code : "conflict";
                result.reason = error instanceof PatchError ? error.message : "No se pudo verificar la instalación.";
              }
              continue;
            }
            if (!result.version || !(await lstat(path.join(info.addOn, MARKER)))) continue;
            try {
              await verifyResources(info);
              const owned = await verifiedJournal(info, version, channel);
              result.recovery.push({ version, status: owned.status, payloadRevision: owned.marker.payloadRevision });
            } catch { /* Never offer to remove an unverified old installation. */ }
          }
          if (mode === "phoenix") {
            if (["patched", "prepared"].includes(result.status)) result.recovery.unshift({ version: result.version,
              status: result.status, payloadRevision: result.payloadRevision });
            result.status = "unsupported";
            delete result.updateAvailable;
            result.reason = "Discord usa el lanzador Phoenix. Este complemento solo admite el cliente Electron clásico y no cambiará tu lanzador.";
          }
        } catch (error) {
          result.status = error instanceof PatchError ? error.code : "conflict";
          result.reason = error instanceof PatchError ? error.message : "No se pudo comprobar el directorio de instalación.";
        }
        return result;
      }));
    },
    apply: value => installCurrent(value, false),
    upgrade: value => installCurrent(value, true),
    remove: value => enqueue(async () => {
      const selected = selection(value);
      const { info, channel, version } = selected;
      await requireClosed(channel);
      await verifyResources(info);
      if (!(await lstat(info.addOn)) && !(await lstat(info.backup)) && await lstat(info.archive)) {
        return { changed: false, status: "ready", channel, version };
      }
      const journal = await verifiedJournal(info, version, channel);
      await restoreOriginal(selected, journal);
      return { changed: true, status: "ready", channel, version };
    }),
  });
}

module.exports = { createNativePatchManager, parseFuseWire, readDiscordPackage, CHANNELS };
