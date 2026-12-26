"use strict";

// Run only in the trusted release promotion job after the CI artifacts are verified.
// The signing key comes from the existing repository secret and is never logged.
const fs = require("node:fs");
const fsp = require("node:fs/promises");
const path = require("node:path");
const { createHash, createPrivateKey, createPublicKey, sign } = require("node:crypto");
const {
  assetName, signedBytes, validateManifest, verifyManifest, parseVersion, MAX_BINARY,
  PUBLIC_KEY_SHA256, PRODUCT, MANIFEST_NAME, SIGNATURE_NAME,
} = require("../src/update-protocol.cjs");

async function descriptor(dir, version, kind) {
  const name = assetName(version, kind);
  const filename = path.join(dir, name);
  const stat = await fsp.lstat(filename);
  if (!stat.isFile() || stat.isSymbolicLink() || stat.size < 1 || stat.size > MAX_BINARY) {
    throw new Error("Missing or invalid executable");
  }
  const hash = createHash("sha256");
  let bytes = 0;
  for await (const chunk of fs.createReadStream(filename)) {
    bytes += chunk.length;
    if (bytes > MAX_BINARY) throw new Error("Executable too large");
    hash.update(chunk);
  }
  if (bytes !== stat.size) throw new Error("Executable changed during validation");
  return { name, bytes, sha256: hash.digest("hex") };
}

async function makeManifest(dir, version, commit) {
  if (!parseVersion(version) || typeof commit !== "string" || !/^[0-9a-f]{40}$/.test(commit)) {
    throw new Error("Provide a valid alpha version and exact source commit");
  }
  const [setup, portable] = await Promise.all([descriptor(dir, version, "setup"), descriptor(dir, version, "portable")]);
  return validateManifest({
    schema: 1, product: PRODUCT, channel: "alpha", platform: "win32", arch: "x64", version, commit, files: { setup, portable },
  }, version);
}

async function main() {
  const [dir, version, commit, ...extra] = process.argv.slice(2);
  if (!dir || extra.length) throw new Error("Usage: node desktop/scripts/sign-update.cjs <dir> <version> <commit>");
  const secret = process.env.DRAGONCORD_RELEASE_KEY;
  if (!secret) throw new Error("Release signing secret not configured");
  let key;
  try { key = createPrivateKey(secret); } catch { throw new Error("Invalid release signing key"); }
  const der = createPublicKey(key).export({ type: "spki", format: "der" });
  if (key.asymmetricKeyType !== "ec" || key.asymmetricKeyDetails?.namedCurve !== "prime256v1" ||
      createHash("sha256").update(der).digest("hex") !== PUBLIC_KEY_SHA256) throw new Error("Release signing key does not match the pinned public key");
  const manifest = await makeManifest(dir, version, commit);
  const raw = Buffer.from(JSON.stringify(manifest) + "\n", "utf8");
  const signature = sign("sha256", signedBytes(raw), key);
  verifyManifest(raw, signature, version);
  const out = path.join(dir, MANIFEST_NAME);
  const sig = path.join(dir, SIGNATURE_NAME);
  await fsp.writeFile(out, raw, { flag: "wx" });
  try { await fsp.writeFile(sig, signature, { flag: "wx" }); }
  catch (error) { await fsp.unlink(out).catch(() => {}); throw error; }
  console.log("Created and verified the signed desktop update manifest for " + version + ".");
}
if (require.main === module) {
  void main().catch(() => {
    console.error("Could not sign the desktop update. Verify trusted artifacts and the configured release key.");
    process.exitCode = 1;
  });
}
module.exports = { makeManifest };
