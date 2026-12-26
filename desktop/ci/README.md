# Windows x64 builds

[DragonCord Desktop Windows](../../.github/workflows/desktop-windows.yml) is a read-only build workflow. It runs on a clean Windows 2022 x64 runner, installs dependencies from the committed npm lockfile, tests the source, then packages portable and setup executables. It does not publish releases, request credentials, save a Discord login or alter the Android build channel. Dependency and tool versions are pinned; rebuilding is **not** a promise of bit-for-bit reproducible binaries.

## Build and verification

In PowerShell 7 on Windows x64, with the Node version from the workflow:

```powershell
cd desktop
npm ci --ignore-scripts --no-audit --no-fund
npm test
npm run pack:win
./ci/verify-windows.ps1
```

The verifier executes both the unpacked executable and the portable launcher with the application's isolated offline self-test. A launch counts only if it exits successfully and returns a fresh versioned result with actual assertions. It checks the Electron executable architecture, Windows executable headers and bundled license notices, and records the exact output digests and Authenticode status. The GitHub-hosted job additionally installs Setup per-user into a unique temporary folder, checks that the installed executable and application resources match, smokes the installed app and uninstalls it. On GitHub-hosted runners, the replacement trial first verifies the size and SHA-256 of the public, pinned Alpha 5 Setup, installs and runs it in the same disposable folder, then installs the build under test and checks that synthetic workspace settings remain byte-identical. It records `setup.reinstall` in the test results when rebuilding Alpha 5, and `setup.upgrade` for newer versions. This verifies the installer separately from updater transport and signed-manifest tests; it never uses an existing account or personal machine. The optional live-host check opens the signed-out official Discord HTTPS page on an isolated profile. No sign-in, calls, or personal machines are used.

## Downloads

Use the repository's [Releases](https://github.com/DragonRepos/DragonCord/releases) once published. Experimental CI artifacts are available under the matching successful run and expire; they are not releases.

- `DragonCord-Desktop-Portable-<version>-x64.exe`: no installation. Open it separately from the official Discord app.
- `DragonCord-Desktop-Setup-<version>-x64.exe`: optional per-user installation. GitHub CI checks the actual per-user setup, installed launch and uninstall in a disposable runner.
- `SHA256SUMS.txt` and `build.json`: hashes, source commit, version, runtime and test status for the exact Windows executables. The optional `host-smoke.json` reports the separate signed-out network check.

These preview builds are not signed by a DragonCord Windows publisher. Windows may show an unknown-publisher warning. Download only from the repository, verify the expected file hash, and do not disable Windows protections. Prefer a publisher-signed release if your Windows policy does not allow unsigned apps. A SHA-256 comparison verifies file integrity, not the publisher's identity:

```powershell
Get-FileHash -LiteralPath '.\DragonCord-Desktop-Portable-2.2.0-alpha.5-x64.exe' -Algorithm SHA256
```

Compare it against the line for that exact filename in `SHA256SUMS.txt`. DragonCord Desktop is unofficial; its Windows download is separate from the Android APK, and the portable app may keep DragonCord's own settings/session on the Windows account.

## Release gate

Select the successful workflow run for the release's exact source commit. Download `DragonCord-Desktop-Windows-x64`, check portable, unpacked and installed-app results in `build.json`, and verify every file against `SHA256SUMS.txt` before uploading identical bytes. Keep any published release immutable. Before retiring a release used by the installer verification, pin its replacement in `verify-windows.ps1` and verify the new fixture in CI first. Android assets, if shipped in the same GitHub release, must come from their independently verified signed distribution, not from this artifact.
