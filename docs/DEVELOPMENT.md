# Developing DragonCord

Windows and Android share the `DragonRepos/DragonCord` repository and the Genesis visual identity. Their code, testing and distribution are platform-specific. See [UPSTREAM.md](../UPSTREAM.md) for inherited sources and licenses. No changes to the Android package identities are needed for desktop support.

## Repository structure

| Directory | Purpose |
| --- | --- |
| `desktop/` | Independent Electron workspace that hosts Discord's official web UI in an isolated view. Desktop shell, Genesis customization, tests and Windows packaging. |
| `bundle/` | JavaScript running inside Discord on Android: Genesis, plugins (`src/plugins`), settings, themes, fonts and translations (`src/core/i18n`). Built with Bun to JS and Hermes bytecode. |
| `android/loader/` | Xposed module loading the Android bundle; based on revenge-xposed (GPL-3). |
| `android/installer/` | Android installer patching a separate Discord installation with LSPatch; based on revenge-manager (OSL-3). |
| `ios/` | Inherited experimental iOS tweak and tests. See [ios/README.md](../ios/README.md); this is not part of the Windows/Android launch. |

## Windows (x64)

Use Node.js 24 and the checked-in dependency lockfile:

```sh
cd desktop
npm ci
npm test
npm start
# Build Windows distributables (Windows preferred; publish disabled)
npm run pack:win
```

Keep the desktop shell isolated from Discord's remote content. Do not add code that reads tokens or credentials, weakens Electron security, patches the installed Discord app or automatically performs Discord account actions. Desktop behavior is based on the web client; Android-specific plugins and adapters must stay in the mobile tree.

## Android

Requirements: [Bun](https://bun.sh) (CI pins 1.4.4), JDK 25 for the loader, JDK 17+ for the installer, and Android SDK.

```sh
# From the repository root, build the bundle:
(cd bundle && bun install --frozen-lockfile && bun run build --release-branch next --build-minify && node scripts/hermes.mjs)

# Local debug builds, from the repository root:
(cd android/loader && ./gradlew :app:assembleDebug -Pdragoncord.bundleUrl=http://10.0.2.2:4040/dragoncord.min.js)
(cd android/installer && ./gradlew :app:assembleDebug)
```

Use `bun run serve` in `bundle/` for the local debug loader URL. The existing package IDs remain `com.dragoncord.installer.next` (installer), `com.dragoncord.next` (patched app), and `com.dragoncord.xposed` (loader). The visible default app name is `DragonCord`.

For Android plugins see [PLUGINS.md](PLUGINS.md). Plugins use `definePlugin` from `bundle/src/plugins/api.ts`, explicit cleanup, guarded host module lookups and lazy loading. User-visible strings go through `t()` or `tx()`; `bun run i18n` updates the mobile translation data. Check types, lint, translations, tests and JS/Hermes compilation before enabling the live bundle update.

For the Android Genesis feature boundaries and smoke checks, see [dragonui-genesis.md](dragonui-genesis.md).

## Testing and publishing

- Windows: run the desktop unit tests and Windows package smoke test, confirm that Discord's actual login surface loads, and record remaining signed-in test limitations. Publish the exact Windows assets and checksums from the tested build. Keep the desktop workflow independent of the Android signing secrets.
- Android: the [integrated Android workflow](../.github/workflows/android-integrated.yml) builds the bundle, module and installer and signs the distribution using the existing release key. It publishes the bundle, Hermes files, APKs and signed manifest to `builds-next`. **This workflow is triggered by applicable `android/**` or `bundle/**` pushes on any branch**; do not push an unverified mobile candidate on a test branch unless publication is prevented.
- Signed Android bundle updates are separate from Android package signatures. Changing the installer signing certificate can prevent in-place updates. Do not delete user data, rotate keys or change package IDs merely to align releases.
- Preserve released assets and tags. A unified pre-release can include both platforms, but only copy Android assets that have been authenticated and verified against their signed manifest, and identify the Android source commit separately from the Windows source if they differ. Do not repurpose the Android installer-specific update tag format for an umbrella release.

The source, checksums and workflow evidence should identify the exact platform build. A successful CI run is not proof of every authenticated Discord function or physical-device performance.
