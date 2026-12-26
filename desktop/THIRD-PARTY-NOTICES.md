# Third-party notices

DragonCord Desktop is an independent, unofficial Electron application. Its original user interface and DragonCord branding are distributed under this repository's [OSL-3.0 license](../LICENSE). The same DragonCord emblem is also used in the mobile repository.

- **Electron** is distributed under the MIT license. The packaged runtime includes its Electron license and Chromium third-party notices. See the [Electron project](https://github.com/electron/electron).
- **Chromium** and its bundled components retain their applicable open-source licenses; Electron's LICENSES.chromium.html is included in packaged distributions.
- **electron-builder** (MIT) is a build-time development dependency. It is not the renderer or an alternative Discord client library.
- **Discord Web** is loaded over HTTPS from discord.com in a separate sandboxed Chromium session at runtime. Discord's site, proprietary client code and assets are not included in the installers. This project is not affiliated with or endorsed by Discord Inc.
- See [UPSTREAM.md](../UPSTREAM.md) and the original component licenses for credits for the separate Android and iOS code. This desktop shell does not include those components or their plugins.
