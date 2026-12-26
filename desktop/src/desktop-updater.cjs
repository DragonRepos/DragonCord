"use strict";

const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { randomUUID, createHash } = require("node:crypto");
const { atomicWriteUtf8 } = require("./atomic-save.cjs");
const {
  RELEASES_API, MANIFEST_NAME, SIGNATURE_NAME, MAX_MANIFEST, MAX_SIGNATURE, PUBLIC_KEY_DER,
  parseVersion, compareVersions, selectRelease, verifyManifest, downloadUrl, allowedAssetRedirect,
} = require("./update-protocol.cjs");

const MAX_RELEASES = 2 * 1024 * 1024;
const METADATA_TIMEOUT = 25000;
const DOWNLOAD_TIMEOUT = 8 * 60 * 1000;
const RECEIPT_LIMIT = 32 * 1024;
const RECEIPT = "verified-update.json";

class UpdateError extends Error {
  constructor(code) { super(code); this.code = code; }
}

const MESSAGE = Object.freeze({
  network: "No se pudo conectar con GitHub. Tu versión actual sigue funcionando.",
  authenticity: "No se pudo verificar la firma de la actualización. No se instalará nada.",
  integrity: "La descarga no coincide con la versión firmada. Puedes volver a descargarla.",
  storage: "No se pudo guardar la actualización verificada. Comprueba el espacio y los permisos.",
  zone: "No se pudo conservar la marca de Internet de Windows. Usa la página oficial de GitHub.",
  exists: "El archivo ya existe. Elige otro nombre para conservarlo.",
  cooldown: "GitHub limitó las comprobaciones. Vuelve a intentarlo más tarde.",
  handoff: "Windows no abrió la actualización. Puedes usar la página oficial de GitHub.",
  cancelled: "Operación cancelada. No se ha instalado nada.",
});

const err = code => new UpdateError(code);
const abortCode = signal => signal.reason?.name === "TimeoutError" ? "network" : "cancelled";
const samePath = (a, b) => process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b;
const plainFile = st => st.isFile() && !st.isSymbolicLink() && st.nlink === 1;
const exactBytes = (a, b) => a.bytes === b.bytes && a.sha256 === b.sha256 && a.name === b.name;

function requestSignal(caller, timeout) {
  return AbortSignal.any([caller, AbortSignal.timeout(timeout)]);
}
async function stopBody(response) { await response?.body?.cancel().catch(() => {}); }
async function getResponse(fetchImpl, initial, signal, policy, contentKind) {
  let url = initial;
  for (let hop = 0; hop <= 2; hop++) {
    signal.throwIfAborted();
    let response;
    try {
      response = await fetchImpl(url, {
        method: "GET", signal, redirect: "manual", credentials: "omit", cache: "no-store",
        headers: { "Accept": contentKind, "Accept-Encoding": "identity", "User-Agent": "DragonCord-Desktop-Updater" },
      });
    } catch { throw err(signal.aborted ? abortCode(signal) : "network"); }
    if ([301, 302, 303, 307, 308].includes(response.status)) {
      const location = response.headers.get("location");
      await stopBody(response);
      if (policy !== "asset" || hop === 2 || !allowedAssetRedirect(location)) throw err("authenticity");
      url = location;
      continue;
    }
    if (response.status !== 200 || !response.body) {
      await stopBody(response);
      throw err(response.status === 403 || response.status === 429 ? "cooldown" : "network");
    }
    const encoding = response.headers.get("content-encoding");
    if (encoding && encoding.trim().toLowerCase() !== "identity") {
      await stopBody(response);
      throw err("integrity");
    }
    return response;
  }
  throw err("authenticity");
}

function contentLength(response) {
  const value = response.headers.get("content-length");
  if (value === null) return null;
  if (!/^(0|[1-9]\d{0,10})$/.test(value)) throw err("integrity");
  return Number(value);
}

async function smallBody(response, limit, signal) {
  const chunks = [];
  let size = 0;
  try {
    const claimed = contentLength(response);
    if (claimed !== null && claimed > limit) throw err("integrity");
    for await (const bytes of response.body) {
      signal.throwIfAborted();
      size += bytes.byteLength;
      if (size > limit) throw err("integrity");
      chunks.push(Buffer.from(bytes));
    }
    if (claimed !== null && size !== claimed) throw err("integrity");
    return Buffer.concat(chunks, size);
  } finally { await stopBody(response); }
}

async function ensurePrivateRoot(root) {
  if (!path.isAbsolute(root)) throw err("storage");
  await fsp.mkdir(root, { recursive: true, mode: 0o700 });
  const stat = await fsp.lstat(root);
  if (!stat.isDirectory() || stat.isSymbolicLink()) throw err("storage");
  const [real, parent] = await Promise.all([fsp.realpath(root), fsp.realpath(path.dirname(root))]);
  if (!samePath(real, path.join(parent, path.basename(root)))) throw err("storage");
  return real;
}

async function plainStat(filename) {
  const st = await fsp.lstat(filename);
  if (!plainFile(st)) throw err("storage");
  return st;
}

async function checkFile(filename, expected, signal) {
  try {
    signal.throwIfAborted();
    const before = await plainStat(filename);
    if (before.size !== expected.bytes) return false;
    const file = await fsp.open(filename, fs.constants.O_RDONLY | (fs.constants.O_NOFOLLOW || 0));
    try {
      const opened = await file.stat();
      if (!plainFile(opened) || opened.size !== expected.bytes || opened.ino !== before.ino || opened.dev !== before.dev) return false;
      const hash = createHash("sha256");
      let size = 0;
      const read = file.createReadStream({ autoClose: false, signal });
      for await (const chunk of read) {
        size += chunk.length;
        if (size > expected.bytes) return false;
        hash.update(chunk);
      }
      const after = await plainStat(filename);
      return after.ino === opened.ino && after.dev === opened.dev && after.size === opened.size &&
        after.mtimeMs === opened.mtimeMs && size === expected.bytes && hash.digest("hex") === expected.sha256;
    } finally { await file.close(); }
  } catch (error) {
    if (signal.aborted) throw err("cancelled");
    if (error?.code === "ENOENT") return false;
    throw error;
  }
}

async function markInternetZone(filename) {
  if (process.platform !== "win32") throw err("zone");
  try {
    await plainStat(filename);
    const zone = "[ZoneTransfer]\r\nZoneId=3\r\n";
    await fsp.writeFile(filename + ":Zone.Identifier", zone, "utf8");
    if ((await fsp.readFile(filename + ":Zone.Identifier", "utf8")) !== zone) throw err("zone");
  } catch { throw err("zone"); }
}

function b64(value, cap) {
  if (typeof value !== "string" || !value.length || value.length > Math.ceil(cap / 3) * 4 ||
      !/^[A-Za-z0-9+/]+={0,2}$/.test(value)) throw err("authenticity");
  const bytes = Buffer.from(value, "base64");
  if (bytes.length > cap || bytes.toString("base64") !== value) throw err("authenticity");
  return bytes;
}

function createUpdater({
  version, kind, root, enabled = true, supported = true, fetchImpl = globalThis.fetch,
  publicKeyDer = PUBLIC_KEY_DER, markZone = markInternetZone, onState = () => {},
}) {
  supported = !!supported && !!parseVersion(version) && (kind === "setup" || kind === "portable");
  let automatic = enabled !== false;
  let status = supported ? "idle" : "unavailable";
  let checkedAt = null;
  let operation = null;
  let dispose = false;
  let failure = null;
  let candidate = null;
  let receipt = null;
  let latestFloor = version;
  let done = 0;
  let ready = false;
  let realRoot = null;
  let restored = false;
  let lastProgress = 0;

  function getState() {
    return {
      supported, version, kind, automatic, status, checkedAt,
      nextVersion: candidate?.manifest.version ?? null, bytes: candidate?.manifest.files[kind]?.bytes ?? null,
      received: done, ready, message: failure ? MESSAGE[failure] ?? MESSAGE.network : "",
    };
  }
  function emit() { if (!dispose) onState(getState()); }
  function setStatus(next, reason = null) { status = next; failure = reason; emit(); }
  function assertActive(signal) { if (dispose || signal.aborted) throw err(dispose ? "cancelled" : abortCode(signal)); }
  async function cacheRoot() {
    const dir = await ensurePrivateRoot(root);
    if (realRoot && !samePath(realRoot, dir)) throw err("storage");
    realRoot = dir;
    return dir;
  }
  const fileOf = bundle => bundle.manifest.files[kind];
  const manifestOf = (raw, sig, version) => {
    try { return { manifest: verifyManifest(raw, sig, version, publicKeyDer), raw, sig }; }
    catch { throw err("authenticity"); }
  };

  async function restore(signal) {
    if (restored) return;
    const dir = await cacheRoot();
    const filename = path.join(dir, RECEIPT);
    try {
      if ((await plainStat(filename)).size > RECEIPT_LIMIT) throw err("authenticity");
      const data = JSON.parse(await fsp.readFile(filename, "utf8"));
      const raw = b64(data?.manifest, MAX_MANIFEST), sig = b64(data?.signature, MAX_SIGNATURE);
      const bundle = manifestOf(raw, sig);
      assertActive(signal);
      if (compareVersions(bundle.manifest.version, version) > 0) {
        receipt = bundle;
        latestFloor = bundle.manifest.version;
        candidate = bundle;
        const entry = fileOf(bundle);
        ready = await checkFile(path.join(dir, entry.name), entry, signal);
        done = ready ? entry.bytes : 0;
      }
    } catch (error) {
      if (signal.aborted || error?.code === "cancelled") throw err("cancelled");
      // A missing/untrusted receipt is never executable. A staged package requires new valid metadata.
      if (error?.code !== "ENOENT" && error?.code === "storage") throw error;
    }
    restored = true;
  }

  function run(action) {
    if (!supported || dispose) return Promise.resolve(getState());
    if (operation) return operation.promise;
    const controller = new AbortController();
    const op = { controller, promise: null };
    operation = op;
    op.promise = Promise.resolve().then(() => action(controller.signal)).catch(error => {
      const code = error instanceof UpdateError ? error.code : controller.signal.aborted ? "cancelled" :
        error?.code?.startsWith?.("E") ? "storage" : "network";
      setStatus(ready ? "ready" : code === "cancelled" && candidate ? "available" : code === "cancelled" ? "idle" : "error", code);
    }).finally(() => { if (operation === op) operation = null; }).then(getState);
    return op.promise;
  }

  async function saveReceipt(bundle) {
    // Pin the newest verified version even before downloading the executable.
    // The local state contains only data that was signed by the release publisher.
    latestFloor = bundle.manifest.version;
    receipt = bundle;
    const dir = await cacheRoot();
    const receiptPath = path.join(dir, RECEIPT);
    try { await plainStat(receiptPath); }
    catch (error) { if (error?.code !== "ENOENT") throw error; }
    await atomicWriteUtf8(receiptPath, JSON.stringify({
      manifest: bundle.raw.toString("base64"), signature: bundle.sig.toString("base64"),
    }) + "\n");
  }

  async function stage(signal) {
    assertActive(signal);
    if (!candidate) return;
    const bundle = candidate;
    const entry = fileOf(bundle);
    const dir = await cacheRoot();
    const final = path.join(dir, entry.name);
    ready = false;
    done = 0;
    lastProgress = 0;
    setStatus("downloading");
    const verifiedExisting = await checkFile(final, entry, signal);
    if (!verifiedExisting) {
      try { await plainStat(final); await fsp.unlink(final); }
      catch (error) { if (error?.code !== "ENOENT") throw error; }
      const staging = path.join(dir, ".download-" + randomUUID() + ".part");
      let file;
      let response;
      let madeFile = false;
      try {
        const network = requestSignal(signal, DOWNLOAD_TIMEOUT);
        response = await getResponse(fetchImpl, downloadUrl(bundle.manifest.version, entry.name), network, "asset", "application/octet-stream");
        const length = contentLength(response);
        if (length !== null && length !== entry.bytes) throw err("integrity");
        file = await fsp.open(staging, "wx", 0o600);
        madeFile = true;
        const hash = createHash("sha256");
        for await (const part of response.body) {
          assertActive(network);
          const chunk = Buffer.from(part);
          if (done + chunk.length > entry.bytes) throw err("integrity");
          hash.update(chunk);
          for (let written = 0; written < chunk.length;) {
            const result = await file.write(chunk, written, chunk.length - written);
            if (!result.bytesWritten) throw err("storage");
            written += result.bytesWritten;
          }
          done += chunk.length;
          if (Date.now() - lastProgress > 200) { lastProgress = Date.now(); emit(); }
        }
        if (done !== entry.bytes || hash.digest("hex") !== entry.sha256) throw err("integrity");
        await file.sync();
        await file.close();
        file = null;
        assertActive(signal);
        // Keep Windows' Internet-origin marker when the verified part becomes a visible .exe.
        await markZone(staging);
        assertActive(signal);
        await fsp.rename(staging, final);
        madeFile = false;
      } finally {
        if (file) await file.close().catch(() => {});
        if (madeFile) await fsp.unlink(staging).catch(() => {});
        await stopBody(response);
      }
    } else await markZone(final);
    assertActive(signal);

    await saveReceipt(bundle);
    ready = true;
    done = entry.bytes;
    setStatus("ready");
  }

  function check({ autoDownload = false } = {}) {
    return run(async signal => {
      setStatus("checking");
      await restore(signal);
      const network = requestSignal(signal, METADATA_TIMEOUT);
      const listBody = await smallBody(await getResponse(fetchImpl, RELEASES_API, network, "api", "application/vnd.github+json"), MAX_RELEASES, network);
      let releases;
      try { releases = JSON.parse(listBody.toString("utf8")); }
      catch { throw err("network"); }
      if (!Array.isArray(releases) || releases.length > 30) throw err("network");
      const next = selectRelease(releases, version, latestFloor);
      checkedAt = Date.now();
      if (!next) {
        if (ready) return setStatus("ready");
        if (candidate) return setStatus("available");
        return setStatus("current");
      }
      const [raw, sig] = await Promise.all([
        getResponse(fetchImpl, downloadUrl(next, MANIFEST_NAME), network, "asset", "application/octet-stream").then(r => smallBody(r, MAX_MANIFEST, network)),
        getResponse(fetchImpl, downloadUrl(next, SIGNATURE_NAME), network, "asset", "application/octet-stream").then(r => smallBody(r, MAX_SIGNATURE, network)),
      ]);
      assertActive(signal);
      const latest = manifestOf(raw, sig, next);
      if (receipt?.manifest.version === next &&
          (!receipt.raw.equals(raw) || !["setup", "portable"].every(key => exactBytes(receipt.manifest.files[key], latest.manifest.files[key])))) throw err("authenticity");
      const previous = candidate;
      candidate = latest;
      if (previous?.manifest.version !== next || !exactBytes(fileOf(previous), fileOf(candidate))) {
        ready = false;
        done = 0;
      }
      await saveReceipt(latest);
      if (ready) return setStatus("ready");
      setStatus("available");
      if (autoDownload && automatic) await stage(signal);
    });
  }

  function restoreCached() {
    return run(async signal => { await restore(signal); setStatus(ready ? "ready" : candidate ? "available" : "idle"); });
  }
  function download() { return run(async signal => { await restore(signal); if (candidate && !ready) await stage(signal); }); }
  function cancel() { operation?.controller.abort(); return getState(); }
  function setAutomatic(value) {
    if (typeof value !== "boolean") return getState();
    automatic = value;
    if (!value) cancel();
    emit();
    return getState();
  }
  function close() { dispose = true; cancel(); }
  async function prepareHandoff() {
    if (!supported || dispose || operation || !ready || !receipt || !candidate) throw err("handoff");
    const signal = AbortSignal.timeout(60000);
    try {
      const bundle = manifestOf(receipt.raw, receipt.sig, candidate.manifest.version);
      if (compareVersions(bundle.manifest.version, version) <= 0 ||
          compareVersions(bundle.manifest.version, latestFloor) < 0) throw err("authenticity");
      const dir = await cacheRoot();
      const entry = fileOf(bundle);
      const file = path.join(dir, entry.name);
      if (!await checkFile(file, entry, signal)) throw err("integrity");
      await markZone(file);
      return { file, entry };
    } catch (error) {
      ready = false;
      done = 0;
      setStatus("available", error instanceof UpdateError ? error.code : "integrity");
      throw error;
    }
  }
  async function savePortable(destination) {
    if (kind !== "portable" || typeof destination !== "string" || !path.isAbsolute(destination) ||
        path.extname(destination).toLowerCase() !== ".exe" || /[<>:"|?*\x00-\x1f]/.test(path.basename(destination))) throw err("storage");
    const { file, entry } = await prepareHandoff();
    const output = path.join(await fsp.realpath(path.dirname(destination)), path.basename(destination));
    let created = false;
    try {
      await fsp.copyFile(file, output, fs.constants.COPYFILE_EXCL);
      created = true;
      if (!await checkFile(output, entry, AbortSignal.timeout(60000))) throw err("integrity");
      await markZone(output);
      return output;
    } catch (error) {
      if (created) await fsp.unlink(output).catch(() => {});
      throw error?.code === "EEXIST" ? err("exists") : error instanceof UpdateError ? error : err("storage");
    }
  }
  // Errors shown from explicit OS handoff must be short and never reveal local paths.
  function userError(error) { return MESSAGE[error?.code] ?? MESSAGE.handoff; }
  return { getState, restoreCached, check, download, cancel, setAutomatic, close, prepareHandoff, savePortable, userError };
}

module.exports = { createUpdater, markInternetZone };
