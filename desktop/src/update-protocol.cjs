"use strict";

const { createHash, createPublicKey, verify } = require("node:crypto");

const REPO = "DragonRepos/DragonCord";
const RELEASES_PAGE = "https://github.com/" + REPO + "/releases";
const RELEASES_API = "https://api.github.com/repos/" + REPO + "/releases?per_page=30";
const MANIFEST_NAME = "desktop-update.json";
const SIGNATURE_NAME = "desktop-update.sig";
const MAX_MANIFEST = 16 * 1024;
const MAX_SIGNATURE = 128;
const MAX_BINARY = 256 * 1024 * 1024;
const PRODUCT = "dragoncord-desktop";
const SIGNING_PREFIX = Buffer.from("DragonCord Desktop Update Manifest v1\0", "ascii");
// Extracted from the released Android loader and validated against its published signed manifest.
// Source bundle/release-key.pub is a different key; the release workflow must match this fingerprint.
const PUBLIC_KEY_DER = Buffer.from("MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEa57v5s86zQ1Y9XH9O7MFTA53K8xCVIg0NUyOMTsCU9eWSaDgyglTxQaCbR0/IYeo15e/9Ufw2exT5pUd4xHqcw==", "base64");
const PUBLIC_KEY_SHA256 = "b06b6aa024ac8e1914010e45a2e5be6ebe020e04c15fdbd5b8464f1b9b828587";

function parseVersion(value) {
  if (typeof value !== "string" || value.length > 32) return null;
  const match = /^(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})\.(0|[1-9]\d{0,4})-alpha\.([1-9]\d{0,5})$/.exec(value);
  return match && match[0] === value ? match.slice(1).map(Number) : null;
}

function compareVersions(left, right) {
  const a = parseVersion(left), b = parseVersion(right);
  if (!a || !b) throw new TypeError("Invalid alpha version");
  for (let n = 0; n < a.length; n++) if (a[n] !== b[n]) return a[n] > b[n] ? 1 : -1;
  return 0;
}

function assetName(version, kind) {
  if (!parseVersion(version) || (kind !== "setup" && kind !== "portable")) throw new TypeError("Invalid desktop asset");
  return "DragonCord-Desktop-" + (kind === "setup" ? "Setup" : "Portable") + "-" + version + "-x64.exe";
}

function downloadUrl(version, name) {
  if (!parseVersion(version) || ![MANIFEST_NAME, SIGNATURE_NAME, assetName(version, "setup"), assetName(version, "portable")].includes(name)) {
    throw new TypeError("Invalid desktop asset");
  }
  return RELEASES_PAGE + "/download/v" + version + "/" + name;
}

function allowedAssetRedirect(value) {
  if (typeof value !== "string" || value.length > 8192 || !value.startsWith("https://release-assets.githubusercontent.com/") || /[\x00-\x20\x7f\\]/.test(value)) return false;
  try {
    const url = new URL(value);
    return url.protocol === "https:" && url.hostname === "release-assets.githubusercontent.com" && !url.port &&
      !url.username && !url.password && !url.hash && ["/github-production-release-asset/1477262177/", "/github-production-release-asset-2e65be/1477262177/"]
        .some(prefix => url.pathname.startsWith(prefix) && url.pathname.length > prefix.length);
  } catch { return false; }
}

function selectRelease(list, currentVersion, floorVersion = currentVersion) {
  if (!Array.isArray(list) || list.length > 30 || !parseVersion(currentVersion) || !parseVersion(floorVersion)) return null;
  let latest = null;
  for (const release of list) {
    if (!release || typeof release.tag_name !== "string" || !release.tag_name.startsWith("v") ||
        release.draft !== false || release.prerelease !== true || !Array.isArray(release.assets) || release.assets.length > 100) continue;
    const version = release.tag_name.slice(1);
    if (!parseVersion(version) || compareVersions(version, currentVersion) <= 0 || compareVersions(version, floorVersion) < 0) continue;
    const required = [MANIFEST_NAME, SIGNATURE_NAME, assetName(version, "setup"), assetName(version, "portable")];
    if (!required.every(name => release.assets.filter(item => item?.name === name).length === 1)) continue;
    if (latest === null || compareVersions(version, latest) > 0) latest = version;
  }
  return latest;
}

function exactKeys(value, keys) {
  return value !== null && typeof value === "object" && !Array.isArray(value) &&
    Object.keys(value).length === keys.length && keys.every(key => Object.hasOwn(value, key));
}

function validateManifest(value, expectedVersion) {
  if (!exactKeys(value, ["schema", "product", "channel", "platform", "arch", "version", "commit", "files"]) ||
      value.schema !== 1 || value.product !== PRODUCT || value.channel !== "alpha" ||
      value.platform !== "win32" || value.arch !== "x64" || !parseVersion(value.version) ||
      (expectedVersion !== undefined && value.version !== expectedVersion) ||
      typeof value.commit !== "string" || value.commit.length !== 40 || !/^[0-9a-f]{40}$/.test(value.commit) ||
      !exactKeys(value.files, ["setup", "portable"])) throw new Error("Invalid desktop update manifest");
  for (const kind of ["setup", "portable"]) {
    const file = value.files[kind];
    if (!exactKeys(file, ["name", "bytes", "sha256"]) || file.name !== assetName(value.version, kind) ||
        !Number.isSafeInteger(file.bytes) || file.bytes < 1 || file.bytes > MAX_BINARY ||
        typeof file.sha256 !== "string" || file.sha256.length !== 64 || !/^[0-9a-f]{64}$/.test(file.sha256)) throw new Error("Invalid desktop update manifest");
  }
  return value;
}

function signedBytes(raw) { return Buffer.concat([SIGNING_PREFIX, raw]); }

function verifyManifest(raw, signature, expectedVersion, publicKeyDer = PUBLIC_KEY_DER) {
  if (!Buffer.isBuffer(raw) || !raw.length || raw.length > MAX_MANIFEST ||
      !Buffer.isBuffer(signature) || !signature.length || signature.length > MAX_SIGNATURE) throw new Error("Malformed update signature");
  const key = createPublicKey({ key: publicKeyDer, type: "spki", format: "der" });
  if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1" ||
      !verify("sha256", signedBytes(raw), key, signature)) throw new Error("Untrusted update signature");
  // Decode strictly only after verifying the original, domain-separated bytes.
  return validateManifest(JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(raw)), expectedVersion);
}

if (createHash("sha256").update(PUBLIC_KEY_DER).digest("hex") !== PUBLIC_KEY_SHA256) throw new Error("Invalid pinned update key");

module.exports = {
  RELEASES_API, RELEASES_PAGE, MANIFEST_NAME, SIGNATURE_NAME, MAX_MANIFEST, MAX_SIGNATURE, MAX_BINARY, PRODUCT,
  SIGNING_PREFIX, PUBLIC_KEY_DER, PUBLIC_KEY_SHA256, parseVersion, compareVersions, assetName,
  selectRelease, verifyManifest, validateManifest, signedBytes, downloadUrl, allowedAssetRedirect,
};
