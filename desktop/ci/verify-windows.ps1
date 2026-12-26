# Exercise artifacts exactly as produced by Electron Builder on an isolated Windows runner.
# The optional install/uninstall trial is limited to disposable GitHub-hosted runners.
param([switch]$VerifySetup, [switch]$VerifyLiveHost)

Set-StrictMode -Version Latest
$ErrorActionPreference = 'Stop'

if (-not $IsWindows -or [System.Runtime.InteropServices.RuntimeInformation]::OSArchitecture -ne 'X64') {
    throw 'Windows x64 is required to verify these executables.'
}
Set-Location -LiteralPath (Join-Path $PSScriptRoot '..')
$manifest = Get-Content -LiteralPath 'package.json' -Raw | ConvertFrom-Json
$version = [string]$manifest.version
if ($version -notmatch '^\d+\.\d+\.\d+(-[a-zA-Z0-9.-]+)?$') {
    throw 'Invalid desktop version.'
}

function Assert-WindowsExecutable([string]$Path) {
    $stream = [System.IO.File]::OpenRead($Path)
    try {
        $reader = [System.IO.BinaryReader]::new($stream)
        if ($stream.Length -lt 128 -or $reader.ReadUInt16() -ne 0x5A4D) {
            throw "Not a Windows executable: $Path"
        }
        $stream.Position = 0x3c
        $offset = $reader.ReadInt32()
        if ($offset -lt 0x40 -or $offset -gt ($stream.Length - 24)) { throw "Invalid PE header: $Path" }
        $stream.Position = $offset
        if ($reader.ReadUInt32() -ne 0x4550) { throw "Missing PE header: $Path" }
        return $reader.ReadUInt16()
    } finally { $stream.Dispose() }
}

function Invoke-VerifiedProcess(
    [string]$Exe, [string]$Arguments, [string]$Step, [int]$TimeoutMs = 90000,
    [string]$Stdout = '', [string]$Stderr = ''
) {
    $options = @{ FilePath = $Exe; ArgumentList = $Arguments; PassThru = $true }
    if ($Stdout) { $options.RedirectStandardOutput = $Stdout }
    if ($Stderr) { $options.RedirectStandardError = $Stderr }
    $process = Start-Process @options
    try {
        if (-not $process.WaitForExit($TimeoutMs)) {
            try { $process.Kill($true) } catch { }
            throw "${Step} timed out."
        }
        if ($process.ExitCode -ne 0) { throw "${Step} exited $($process.ExitCode)." }
    } finally { $process.Dispose() }
}

function Invoke-PackageSmoke([string]$Exe, [string]$Mode = '--self-test', [int]$MinimumChecks = 3) {
    # Match the packaged app's Node temp-directory semantics. On Windows,
    # GetTempPath can prefer TMP while Node prefers TEMP, including short aliases.
    $nodeTemp = node -p "require('node:os').tmpdir()"
    if ($LASTEXITCODE -ne 0 -or -not $nodeTemp -or -not [IO.Path]::IsPathFullyQualified($nodeTemp)) {
        throw 'Unable to identify Node temporary directory.'
    }
    $prefix = Join-Path $nodeTemp "dragoncord-$([Guid]::NewGuid().ToString('N'))"
    $resultFile = "$prefix.json"
    $stdout = "$prefix.stdout.log"
    $stderr = "$prefix.stderr.log"
    $native = "$prefix.electron.log"
    $previousLogging = $env:ELECTRON_ENABLE_LOGGING
    $previousLogFile = $env:ELECTRON_LOG_FILE
    $previousResult = $env:DRAGONCORD_SELF_TEST_RESULT
    $env:DRAGONCORD_SELF_TEST_RESULT = $resultFile
    $env:ELECTRON_ENABLE_LOGGING = '1'
    $env:ELECTRON_LOG_FILE = $native
    try {
        try {
            Invoke-VerifiedProcess $Exe $Mode "Packaged $Mode $([System.IO.Path]::GetFileName($Exe))" 90000 $stdout $stderr
        } catch {
            $reason = $_.Exception.Message
            # The isolated app reports a bounded, non-secret reason even on a failed launch.
            # Preserve it in CI instead of replacing e.g. a network rejection with only "exit 1".
            if ((Test-Path -LiteralPath $resultFile -PathType Leaf) -and (Get-Item -LiteralPath $resultFile).Length -lt 16384) {
                try {
                    $detail = (Get-Content -LiteralPath $resultFile -Raw | ConvertFrom-Json).error
                    if ($detail -is [string] -and $detail.Length -gt 0) {
                        $reason += ' ' + ($detail.Substring(0, [Math]::Min(300, $detail.Length)) -replace '[\x00-\x1f\x7f]', ' ')
                    }
                } catch { }
            }
            throw $reason
        }
        if (-not (Test-Path -LiteralPath $resultFile -PathType Leaf)) {
            throw "Packaged self-test did not produce evidence: $Exe"
        }
        $result = Get-Content -LiteralPath $resultFile -Raw | ConvertFrom-Json
        if ($result.ok -ne $true -or $result.version -ne $version -or @($result.checks).Count -lt $MinimumChecks) {
            throw "Packaged self-test missing successful assertions or correct version: $Exe"
        }
        Write-Host ('PASS {0}: {1}' -f [System.IO.Path]::GetFileName($Exe), ($result.checks -join ', '))
        return $result
    } catch {
        foreach ($log in @($stdout, $stderr, $native)) {
            if (-not (Test-Path -LiteralPath $log -PathType Leaf)) { continue }
            Get-Content -LiteralPath $log -Tail 8 -ErrorAction SilentlyContinue | ForEach-Object {
                $line = ($_ -replace '[\x00-\x1f\x7f]', ' ') -replace '(https?://[^?\s]+)\?[^\s]+', '$1?[redacted]'
                if ($line.Length -gt 0) {
                    Write-Warning ('Packaged smoke diagnostic: ' + $line.Substring(0, [Math]::Min(400, $line.Length)))
                }
            }
        }
        throw
    } finally {
        [Environment]::SetEnvironmentVariable('DRAGONCORD_SELF_TEST_RESULT', $previousResult)
        [Environment]::SetEnvironmentVariable('ELECTRON_ENABLE_LOGGING', $previousLogging)
        [Environment]::SetEnvironmentVariable('ELECTRON_LOG_FILE', $previousLogFile)
        Remove-Item -LiteralPath @($resultFile, $stdout, $stderr, $native) -ErrorAction SilentlyContinue
    }
}

function Invoke-SetupSmoke([string]$Setup, [string]$Unpacked) {
    if ($env:GITHUB_ACTIONS -ne 'true' -or $env:RUNNER_ENVIRONMENT -ne 'github-hosted' -or -not $env:RUNNER_TEMP) {
        throw 'Installer smoke may run only in a clean GitHub-hosted Windows job.'
    }
    $scratch = Join-Path (Resolve-Path -LiteralPath $env:RUNNER_TEMP).Path "dragoncord-$([Guid]::NewGuid().ToString('N'))"
    $installDir = Join-Path $scratch 'installed'
    $installed = Join-Path $installDir 'DragonCord.exe'
    $uninstaller = Join-Path $installDir 'Uninstall DragonCord.exe'
    $result = $null
    if (Test-Path -LiteralPath $scratch) { throw 'Reserved installer scratch path already exists.' }
    $null = New-Item -Path $scratch -ItemType Directory
    try {
        # The NSIS /D= path must be the last argument and unquoted, even if it has spaces.
        Invoke-VerifiedProcess $Setup "/S /currentuser /no-desktop-shortcut /D=$installDir" 'Per-user setup'
        if ((Assert-WindowsExecutable $installed) -ne 0x8664) { throw 'Installed Electron is not x64.' }
        if ((Get-FileHash -LiteralPath $installed).Hash -ne (Get-FileHash -LiteralPath $Unpacked).Hash) {
            throw 'The installed executable does not match the packaged executable.'
        }
        $installedAsar = Join-Path $installDir 'resources/app.asar'
        $originalAsar = Join-Path (Split-Path -Parent $Unpacked) 'resources/app.asar'
        if ((Get-FileHash -LiteralPath $installedAsar).Hash -ne (Get-FileHash -LiteralPath $originalAsar).Hash) {
            throw 'The installed app resources do not match the packaged resources.'
        }
        $result = Invoke-PackageSmoke $installed
    } finally {
        if (Test-Path -LiteralPath $uninstaller -PathType Leaf) {
            # Running a copied NSIS uninstaller with _?= returns its real exit status.
            $exe = Join-Path $scratch 'uninstall-smoke.exe'
            Copy-Item -LiteralPath $uninstaller -Destination $exe
            try {
                Invoke-VerifiedProcess $exe "/S /currentuser _?=$installDir" 'Per-user uninstall'
                if (Test-Path -LiteralPath $installed) { throw 'The test executable remained after uninstall.' }
            } finally { Remove-Item -LiteralPath $exe -Force -ErrorAction SilentlyContinue }
        } elseif ($null -ne $result) {
            throw 'Setup did not supply the expected uninstaller.'
        }
        # The uniquely named testing folder is always below RUNNER_TEMP.
        # Avoid recursively removing any directory: this should be empty after uninstall.
        if (Test-Path -LiteralPath $scratch -PathType Container) {
            if (@(Get-ChildItem -LiteralPath $scratch -Force).Count -eq 0) {
                Remove-Item -LiteralPath $scratch
            }
        }
    }
    return $result
}

$unpacked = (Resolve-Path -LiteralPath 'dist/win-unpacked/DragonCord.exe').Path
if ($VerifyLiveHost) {
    $live = [ordered]@{ ok = $false; host = 'https://discord.com'; authenticatedDiscord = $false }
    try {
        $live.result = Invoke-PackageSmoke $unpacked '--verify-host' 1
        $live.ok = $true
    } catch {
        $live.error = $_.Exception.Message
        throw
    } finally {
        $live | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath 'dist/release/host-smoke.json' -Encoding utf8NoBOM
    }
    return
}
$portable = (Resolve-Path -LiteralPath "dist/DragonCord-Desktop-Portable-${version}-x64.exe").Path
$setup = (Resolve-Path -LiteralPath "dist/DragonCord-Desktop-Setup-${version}-x64.exe").Path

if ((Assert-WindowsExecutable $unpacked) -ne 0x8664) { throw 'Packaged Electron is not x64.' }
# The NSIS launchers may themselves be 32-bit even though their packaged Electron payload is x64.
$null = Assert-WindowsExecutable $portable
$null = Assert-WindowsExecutable $setup

$license = Get-ChildItem -LiteralPath 'dist/win-unpacked' -File | Where-Object Name -eq 'LICENSE.electron.txt'
$notices = Get-ChildItem -LiteralPath 'dist/win-unpacked' -File | Where-Object Name -eq 'LICENSES.chromium.html'
if (-not $license -or -not $notices) { throw 'Electron and Chromium notices must ship with the binaries.' }
foreach ($notice in @('LICENSE-DragonCord.txt', 'UPSTREAM-DragonCord.md', 'THIRD-PARTY-NOTICES.md', 'LICENSE-Android-Plugin-Catalog-GPL-3.0.txt')) {
    if (-not (Test-Path -LiteralPath "dist/win-unpacked/resources/$notice" -PathType Leaf)) {
        throw "Missing DragonCord repository notice: $notice"
    }
}

$unpackedSmoke = Invoke-PackageSmoke $unpacked
$portableSmoke = Invoke-PackageSmoke $portable
$setupSmoke = if ($VerifySetup) { Invoke-SetupSmoke $setup $unpacked } else { $null }

$releaseDir = New-Item -Path 'dist/release' -ItemType Directory
$files = @(
    foreach ($path in @($portable, $setup)) {
        $copy = Copy-Item -LiteralPath $path -Destination $releaseDir.FullName -PassThru
        $signature = Get-AuthenticodeSignature -LiteralPath $copy.FullName
        [ordered]@{
            file = $copy.Name
            bytes = $copy.Length
            sha256 = (Get-FileHash -LiteralPath $copy.FullName -Algorithm SHA256).Hash.ToLowerInvariant()
            authenticode = $signature.Status.ToString()
            signer = if ($null -ne $signature.SignerCertificate) { $signature.SignerCertificate.Subject } else { $null }
        }
    }
)

# Hash the exact files uploaded by this workflow; these digests are not publisher signatures.
$files | ForEach-Object { "$($_.sha256) *$($_.file)" } |
    Set-Content -LiteralPath (Join-Path $releaseDir.FullName 'SHA256SUMS.txt') -Encoding utf8NoBOM
$build = [ordered]@{
    schema = 1
    commit = $env:GITHUB_SHA
    product = 'DragonCord Desktop'
    version = $version
    platform = 'win32'
    arch = 'x64'
    node = node --version
    electron = $manifest.devDependencies.electron
    electronBuilder = $manifest.devDependencies.'electron-builder'
    tested = [ordered]@{
        unpacked = $unpackedSmoke
        portable = $portableSmoke
        setup = $setupSmoke
        setupInstalled = $null -ne $setupSmoke
        setupUninstalled = $null -ne $setupSmoke
        authenticatedDiscord = $false
    }
    files = $files
}
$build | ConvertTo-Json -Depth 10 | Set-Content -LiteralPath (Join-Path $releaseDir.FullName 'build.json') -Encoding utf8NoBOM
if ($env:GITHUB_STEP_SUMMARY) {
    @(
        '### DragonCord Desktop Windows x64',
        ('- Source: `' + $env:GITHUB_SHA + '`'),
        ('- Version: `' + $version + '`'),
        '- Windows executable and portable launcher: offline self-tests passed.',
        $(if ($null -ne $setupSmoke) { '- Setup: per-user installation, installed executable self-test and uninstall passed.' } else { '- Setup: executable inspected; installation trial not requested.' })
        '- No Discord account or call used.',
        '- Artifact contains exact SHA-256 values and Authenticode status.'
    ) | Add-Content -LiteralPath $env:GITHUB_STEP_SUMMARY -Encoding utf8NoBOM
}
