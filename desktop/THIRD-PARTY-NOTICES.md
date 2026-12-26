# Third-party notices

DragonCord Desktop is an independent, unofficial Electron application. Its original user interface and DragonCord branding are distributed under this repository's [OSL-3.0 license](../LICENSE). The same DragonCord emblem is also used in the mobile repository.

- **Electron** is distributed under the MIT license. The packaged runtime includes its Electron license and Chromium third-party notices. See the [Electron project](https://github.com/electron/electron).
- **Chromium** and its bundled components retain their applicable open-source licenses; Electron's LICENSES.chromium.html is included in packaged distributions.
- **electron-builder** (MIT) is a build-time development dependency. It is not the renderer or an alternative Discord client library.
- **Discord Web** is loaded over HTTPS from discord.com in a separate sandboxed Chromium session at runtime. Discord's site, proprietary client code and assets are not included in the installers. This project is not affiliated with or endorsed by Discord Inc.
- **Android plugin catalog metadata** (`mobile-catalog.json`) is generated from the [Android plugin manifest](https://github.com/DragonRepos/DragonCord/blob/main/bundle/src/plugins/manifest.ts) and its [descriptions](https://github.com/DragonRepos/DragonCord/blob/main/bundle/src/plugins/descriptions.json). Copyright (c) 2026 rootpoi and contributors. The Android plugin source headers identify `GPL-3.0-or-later`; see the [GNU GPL v3](https://www.gnu.org/licenses/gpl-3.0.html), also included in the packaged `LICENSE-Android-Plugin-Catalog-GPL-3.0.txt`. The source metadata and [generator](https://github.com/DragonRepos/DragonCord/blob/main/desktop/scripts/generate-mobile-catalog.cjs) are in this repository. No executable Android plugin modules are included or loaded by the desktop app.
- See [UPSTREAM.md](../UPSTREAM.md) and the original component licenses for credits for the separate Android and iOS code.
