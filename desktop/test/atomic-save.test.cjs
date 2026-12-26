"use strict";

const assert = require("node:assert/strict");
const fs = require("node:fs/promises");
const os = require("node:os");
const path = require("node:path");
const test = require("node:test");
const { atomicWriteUtf8 } = require("../src/atomic-save.cjs");

function ioFixture(errors) {
  const target = "workspace.json";
  const files = new Map([[target, "old preferences"]]);
  const attempts = [];
  const cleanups = [];
  let writes = 0;
  let temporary;
  let index = 0;
  const io = {
    async open(destination, flag, mode) {
      assert.match(destination, /^workspace\.json\.[0-9a-f-]{36}\.pending$/);
      assert.equal(flag, "wx");
      assert.equal(mode, 0o600);
      temporary = destination;
      assert.equal(files.has(destination), false);
      assert.equal(files.get(target), "old preferences");
      files.set(destination, "");
      return {
        async writeFile(text, encoding) {
          assert.equal(encoding, "utf8");
          files.set(destination, text);
          writes++;
        },
        async close() {},
      };
    },
    async rename(from, to) {
      assert.equal(from, temporary);
      assert.equal(to, target);
      assert.equal(files.get(target), "old preferences");
      attempts.push(from);
      const code = errors[index++];
      if (code) throw Object.assign(new Error("synthetic filesystem error"), { code });
      files.set(target, files.get(from));
      files.delete(from);
    },
    async rm(filename) {
      assert.equal(filename, temporary);
      assert.notEqual(filename, target);
      cleanups.push(filename);
      files.delete(filename);
    },
  };
  return { target, files, io, attempts, cleanups, writeCount: () => writes };
}

test("Windows retries temporary rename errors without changing the prior workspace until replacement succeeds", async () => {
  const sample = ioFixture(["EPERM", "EBUSY", "EACCES", null]);
  const waits = [];
  await atomicWriteUtf8(sample.target, "changed", { io: sample.io, platform: "win32", wait: async ms => waits.push(ms) });
  assert.deepEqual(waits, [30, 60, 120]);
  assert.equal(sample.attempts.length, 4);
  assert.equal(sample.writeCount(), 1);
  assert.deepEqual([...sample.files], [[sample.target, "changed"]]);
  assert.equal(sample.cleanups.length, 0);
});

test("persistent Windows replacement failures have a finite retry budget and preserve old bytes", async () => {
  const sample = ioFixture(new Array(20).fill("EPERM"));
  const waits = [];
  await assert.rejects(() => atomicWriteUtf8(sample.target, "unwritten",
    { io: sample.io, platform: "win32", wait: async ms => waits.push(ms) }), { code: "EPERM" });
  assert.equal(waits.length, 6);
  assert.equal(sample.attempts.length, 7);
  assert.equal(sample.cleanups.length, 1);
  assert.deepEqual([...sample.files], [[sample.target, "old preferences"]]);
});

test("nontransient errors and non-Windows replacement failures are not retried", async () => {
  for (const [platform, code] of [["win32", "ENOSPC"], ["linux", "EACCES"]]) {
    const sample = ioFixture([code]);
    await assert.rejects(() => atomicWriteUtf8(sample.target, "unwritten",
      { io: sample.io, platform, wait: async () => assert.fail("unexpected retry") }), { code });
    assert.equal(sample.attempts.length, 1);
    assert.deepEqual([...sample.files], [[sample.target, "old preferences"]]);
  }
});

test("a failed temporary write is closed and cleaned without calling rename or deleting destination", async () => {
  const sample = ioFixture([]);
  const open = sample.io.open;
  let closed = false;
  sample.io.open = async (...args) => {
    const handle = await open(...args);
    return {
      async writeFile(text, encoding) {
        await handle.writeFile(text.slice(0, 3), encoding);
        throw Object.assign(new Error("synthetic disk full"), { code: "ENOSPC" });
      },
      async close() { closed = true; },
    };
  };
  await assert.rejects(() => atomicWriteUtf8(sample.target, "unwritten",
    { io: sample.io, platform: "win32", wait: async () => assert.fail("unexpected retry") }), { code: "ENOSPC" });
  assert.equal(closed, true);
  assert.equal(sample.attempts.length, 0);
  assert.equal(sample.cleanups.length, 1);
  assert.deepEqual([...sample.files], [[sample.target, "old preferences"]]);
});

test("atomic workspace writer can create and replace a real file without staging leftovers", async t => {
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "dc-atomic-qa-"));
  t.after(() => fs.rm(dir, { recursive: true, force: true }));
  const target = path.join(dir, "workspace.json");
  await atomicWriteUtf8(target, '{"first":1}\n');
  await atomicWriteUtf8(target, '{"second":"🐉"}\n');
  assert.equal(await fs.readFile(target, "utf8"), '{"second":"🐉"}\n');
  assert.deepEqual(await fs.readdir(dir), ["workspace.json"]);
});
