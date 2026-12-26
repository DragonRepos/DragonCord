"use strict";

const assert = require("node:assert/strict");
const test = require("node:test");
const { authenticodeRequest } = require("../src/windows-authenticode.cjs");

test("Authenticode check uses only system PowerShell and its built-in Security module", () => {
  const filename = String.raw`C:\test dir\Discord ' filename & [].exe`;
  const [file, args, options] = authenticodeRequest(filename, {
    SYSTEMROOT: String.raw`C:\Windows`,
    psModulePath: String.raw`C:\Program Files\PowerShell\7\Modules`,
    PATH: String.raw`C:\User\tools`,
    TEMP: String.raw`C:\temp`,
    dc_native_verify_file: String.raw`C:\unrelated.exe`,
    TOKEN: "not inherited",
  });
  assert.equal(file, String.raw`C:\Windows\System32\WindowsPowerShell\v1.0\powershell.exe`);
  assert.deepEqual(args.slice(0,-1), ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command"]);
  assert(args.at(-1).includes(String.raw`$PSHOME + '\Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1'`));
  assert(args.at(-1).includes(String.raw`Microsoft.PowerShell.Security\Get-AuthenticodeSignature -LiteralPath $env:DC_NATIVE_VERIFY_FILE`));
  assert(args.at(-1).includes("$s.Status -ne 'Valid' -or -not $s.SignerCertificate"));
  assert.equal(args.at(-1).includes(filename), false);
  assert.equal(options.cwd, String.raw`C:\Windows\System32`);
  assert.equal(options.env.DC_NATIVE_VERIFY_FILE, filename);
  assert.equal(options.env.PSModulePath, String.raw`C:\Windows\System32\WindowsPowerShell\v1.0\Modules`);
  assert.equal(options.env.PATH, options.cwd);
  assert.equal(options.env.TEMP, String.raw`C:\temp`);
  assert.equal(Object.hasOwn(options.env,"psModulePath"), false);
  assert.equal(Object.hasOwn(options.env,"dc_native_verify_file"), false);
  assert.equal(Object.hasOwn(options.env,"TOKEN"), false);
  assert.equal(Boolean(options.shell), false);
});

test("Authenticode check rejects missing absolute Windows system and target paths", () => {
  assert.throws(() => authenticodeRequest(String.raw`C:\tmp\Discord.exe`, {}), /Windows Authenticode/);
  assert.throws(() => authenticodeRequest("Discord.exe", { SystemRoot: String.raw`C:\Windows` }), /Windows Authenticode/);
  assert.throws(() => authenticodeRequest("C:\\test\n.exe", { SystemRoot: String.raw`C:\Windows` }), /Windows Authenticode/);
});
