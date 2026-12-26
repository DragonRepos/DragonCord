"use strict";

const fsp = require("node:fs/promises");
const { randomUUID } = require("node:crypto");
const { setTimeout: delay } = require("node:timers/promises");

const WINDOWS_REPLACE_IN_USE = new Set(["EACCES", "EBUSY", "EEXIST", "EPERM"]);
const RETRY_DELAY_MS = [30, 60, 120, 240, 450, 750];

/**
 * Save to a unique sibling first, then replace the target with one atomic rename.
 * Windows can temporarily refuse replacement while another process scans the
 * file. Retry only that rename; never unlink or overwrite the old file first.
 */
async function atomicWriteUtf8(filename, content, { io = fsp, wait = delay, platform = process.platform } = {}) {
  const temporary = filename + "." + randomUUID() + ".pending";
  let staged = false;
  try {
    const file = await io.open(temporary, "wx", 0o600);
    staged = true;
    try {
      await file.writeFile(content, "utf8");
    } finally {
      await file.close();
    }
    for (let attempt = 0; ; attempt++) {
      try {
        await io.rename(temporary, filename);
        staged = false;
        return;
      } catch (error) {
        if (platform !== "win32" || !WINDOWS_REPLACE_IN_USE.has(error?.code) ||
            attempt >= RETRY_DELAY_MS.length) throw error;
        await wait(RETRY_DELAY_MS[attempt]);
      }
    }
  } finally {
    // Do not clean up an unrelated file if exclusive creation itself found a collision.
    if (staged) await io.rm(temporary, { force: true }).catch(() => {});
  }
}

module.exports = Object.freeze({ atomicWriteUtf8 });
