"use strict";

const path = require("node:path").win32;
const { execFile } = require("node:child_process");
const { promisify } = require("node:util");
const runFile = promisify(execFile);

// Use only the Security module that ships with Windows PowerShell, not a module
// selected from a PowerShell 7 or user PSModulePath inherited through Electron/Node.
const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
$env:PSModulePath = $PSHOME + '\Modules'
Import-Module -Name ($PSHOME + '\Modules\Microsoft.PowerShell.Security\Microsoft.PowerShell.Security.psd1') -ErrorAction Stop
$s = Microsoft.PowerShell.Security\Get-AuthenticodeSignature -LiteralPath $env:DC_NATIVE_VERIFY_FILE
if ($s.Status -ne 'Valid' -or -not $s.SignerCertificate) {
  throw ('Windows Authenticode status: ' + $s.Status)
}
$s.SignerCertificate.GetNameInfo([System.Security.Cryptography.X509Certificates.X509NameType]::SimpleName,$false)
`;
const PROFILE_ENV = ["USERPROFILE", "APPDATA", "LOCALAPPDATA", "PROGRAMDATA", "TEMP", "TMP"];
const PATH_ON_DRIVE = /^[A-Za-z]:[\\/]/;

function authenticodeRequest(executable, incoming = process.env) {
  const values = new Map(Object.entries(incoming).map(([k, v]) => [k.toUpperCase(), v]));
  const root = values.get("SYSTEMROOT");
  if (typeof root !== "string" || !PATH_ON_DRIVE.test(root) ||
      typeof executable !== "string" || !PATH_ON_DRIVE.test(executable) || /[\u0000-\u001f]/.test(root + executable)) {
    throw new Error("Cannot verify a Windows Authenticode file path.");
  }
  const system32 = path.join(root, "System32");
  const home = path.join(system32, "WindowsPowerShell", "v1.0");
  const env = {
    SystemRoot: root, WINDIR: root, SystemDrive: root.slice(0, 2), PATH: system32,
    PSModulePath: path.join(home, "Modules"), DC_NATIVE_VERIFY_FILE: executable,
  };
  for (const key of PROFILE_ENV) if (values.has(key)) env[key] = values.get(key);
  return [path.join(home, "powershell.exe"), ["-NoLogo", "-NoProfile", "-NonInteractive", "-Command", SCRIPT],
    { cwd: system32, env, windowsHide: true, timeout: 20000, maxBuffer: 8192 }];
}

async function verifyDiscordPublisher(executable) {
  const { stdout } = await runFile(...authenticodeRequest(executable));
  return /^discord,?\s+inc\.?$/i.test(stdout.trim());
}

module.exports = { authenticodeRequest, verifyDiscordPublisher };
