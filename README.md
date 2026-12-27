<div align="center">

<picture><source media="(prefers-color-scheme: dark)" srcset="bundle/assets/wordmark/wordmark+slogan-dark.svg"><img src="bundle/assets/wordmark/wordmark+slogan-light.svg" alt="DragonCord" width="510"></picture>

# DragonCord

### Your Discord. Your rules. Your style.

**One identity for Windows and Android. A customizable Discord experience powered by DragonUI Genesis.**

[![Windows](https://img.shields.io/badge/Windows-0078D4?style=for-the-badge&logo=windows&logoColor=white)](https://github.com/DragonRepos/DragonCord/releases)
[![Android](https://img.shields.io/badge/Android-3DDC84?style=for-the-badge&logo=android&logoColor=white)](https://github.com/DragonRepos/DragonCord/releases)
[![License](https://img.shields.io/badge/License-OSL--3.0-5865F2?style=for-the-badge)](LICENSE)
[![Development](https://img.shields.io/badge/Status-Experimental-F59E0B?style=for-the-badge)](https://github.com/DragonRepos/DragonCord/actions)

[Downloads](https://github.com/DragonRepos/DragonCord/releases) · [Builds](https://github.com/DragonRepos/DragonCord/actions) · [Report a bug](https://github.com/DragonRepos/DragonCord/issues)

</div>

---

## One project, two platforms

DragonCord is an experimental, unofficial customization project. The Android and Windows clients share a brand, release repository and Genesis design direction, but have independent runtimes and update mechanisms.

| Platform | Experience |
| :--- | :--- |
| Windows x64 | Standalone workspace with Discord Web in an isolated view, plus an optional [DragonCord page inside User Settings](desktop/NATIVE-PATCH.md) on compatible Discord Stable/Canary installations. |
| Android | DragonCord Installer creates a separate customized Discord installation. DragonUI Genesis, themes, fonts and the inherited mobile plugin framework are delivered through a signed bundle. |

Genesis includes DragonHome, DragonDock, DragonChat, DragonProfiles, DragonVoice, DragonBoot and DragonUI Studio. The available features differ by platform. **DragonStore for Windows** lists the entire Android catalog and enables explicitly ported desktop adaptations; Android plugin code itself does not run in the desktop workspace. The original Discord interfaces handle authentication, messages and voice. See the [desktop compatibility guide](desktop/MOBILE-PARITY.md).

## Get DragonCord

Open the [Releases page](https://github.com/DragonRepos/DragonCord/releases) and choose the asset for your device. Windows and Android are distributed from this repository under the same DragonCord name. Releases are experimental pre-releases.

### Windows (x64)

- **Portable (recommended):** Download the `DragonCord-Desktop-Portable-…-x64.exe` file and launch it.
- **Installer:** Download the `DragonCord-Desktop-Setup-…-x64.exe` file and follow the per-user setup prompts.
- Compare the download's SHA-256 with the release's `SHA256SUMS.txt`. Windows alpha builds may be unsigned; a checksum is not an Authenticode signature. Do not disable Windows security protections.
- Sign in directly on Discord's official web page inside the app, if you choose to. DragonCord does not ask for your Discord token, import your installed Discord session, or replace your existing Discord installation.

**Desktop app integration:** Open DragonCord → Centro → Discord nativo, detect the target channel, exit Discord entirely and choose Apply or Update. Open Discord → User Settings → DragonCord. The new native console has visual profiles, a palette studio with a local preview, four visual effects and recovery. No change is made to your official installation unless you explicitly apply the optional integration. After Discord updates, reapplying may be necessary if the new version is compatible.

**Standalone Web workspace:** Voice and video depend on the web client's support and permissions; screen sharing is not included. The local DragonStore adaptations and Organizer are for this workspace; they do not automatically run inside native Discord or Android.

### Android

- **Already using DragonCord?** Close DragonCord completely and reopen it to check for the signed bundle update. Do not reinstall the APK or delete app data to update Genesis.
- **First installation only:** Download `dragoncord-installer.apk` from a compatible release and follow the installer's prompts to create the separate DragonCord app. The loader APK is not the regular installer.
- APKs from different builds may use different Android signing certificates. If Android rejects an installer update, preserve your existing installation and data; do not uninstall or clear data just to replace it.

The Android update channel remains [builds-next](https://github.com/DragonRepos/DragonCord/tree/builds-next). This channel is separate from the desktop build and from immutable release assets.

## Develop and contribute

- [Development guide](docs/DEVELOPMENT.md)
- [Android Genesis overview](docs/dragonui-genesis.md)
- [Android plugin documentation](docs/PLUGINS.md)
- [GitHub Actions](https://github.com/DragonRepos/DragonCord/actions) and [Issues](https://github.com/DragonRepos/DragonCord/issues)

Bug reports, suggestions and pull requests are welcome. Include the platform, exact build and steps to reproduce the problem; never share credentials, Discord tokens or other private data.

## License & credits

DragonCord's Android lineage derives from [Endcord Mobile](https://github.com/Endcord/endcord-mobile), upstream commit `b7dfd7140bd12e620f8ef473c93bc740f3df05a9`, and the Revenge ecosystem. The independent desktop workspace uses Electron. Thanks to the original developers and contributors who make this project possible.

See [LICENSE](LICENSE), [UPSTREAM.md](UPSTREAM.md) and each component's license and notices for licensing and attribution.

DragonCord is an unofficial project, not affiliated with or endorsed by Discord. Modified clients may violate Discord's terms of service. Use at your own discretion.

---

<div align="center">

**🐉 DragonCord — Make it yours.**

[GitHub](https://github.com/DragonRepos/DragonCord) · [Issues](https://github.com/DragonRepos/DragonCord/issues)

</div>
