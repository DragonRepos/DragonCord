<p align="center">
  <picture>
    <source width="512" media="(prefers-color-scheme: dark)" srcset="assets/wordmark/wordmark+slogan-dark.svg">
    <img width="512" src="assets/wordmark/wordmark+slogan-light.svg" alt="DragonCord">
  </picture>
</p>

# DragonCord Android Loader

The Xposed module that loads DragonCord into Discord Android, derived from [RevengeXposed](https://github.com/revenge-mod/revenge-xposed). Refer to [upstream attribution](../../UPSTREAM.md).

The root installation method bootstraps the DragonCord bundle inside Discord's process, manages the plugin system, and bridges JavaScript with the Android platform.

## ❓ About

This directory builds the Xposed module (the loader) for DragonCord. The module injects into official Discord Android clients via the Xposed Framework, loads the DragonCord Hermes bytecode bundle,
and provides native capabilities to it: plugin loading, file system access, and more.

## 💪 Features

- **📦 Bundle loading**: Bootstraps the DragonCord bundle inside Discord
- **🔌 Native plugins**: Install, update, and run plugins with native (Kotlin/JVM) and JavaScript parts
- **🎨 Themes, fonts & system colors**: Native support for appearance customization
- **🛡️ Tracking blockers**: Blocks crash reporting and deep-link tracking

## ⬇️ Download

Grab the latest module APK from the [DragonCord Releases](https://github.com/DragonRepos/DragonCord/releases) page and install it on a device with the Xposed Framework (e.g. [Vector](https://github.com/JingMatrix/Vector)):

1. Install the module APK (Android 7.0+).
2. Enable the module for Discord in your Xposed manager.
3. Restart Discord, and you should be running DragonCord!

## 👷 Development

You'll need a JDK (25 recommended) and the Android SDK. Once you have those, follow these steps:

```sh
# Build the debug module APK
./gradlew :app:assembleDebug

# Build the release module APK
./gradlew :app:assembleRelease
```

<sub>APKs are generated at `app/build/outputs/apk/`.</sub>

```sh
# Publish the plugin API to your local Maven repository (for plugin development)
./gradlew :api:publishToMavenLocal
```

<sub>Native plugins link against the `io.github.revenge:api` artifact.</sub>

The API is also published to [GitHub Packages](https://github.com/revenge-mod/revenge-xposed/packages). GitHub Packages requires authentication even for public packages, so use a [personal access token](https://github.com/settings/tokens) with the `read:packages` scope:

```kotlin
repositories {
    maven {
        url = uri("https://maven.pkg.github.com/revenge-mod/revenge-xposed")
        credentials {
            username = providers.gradleProperty("gpr.user").orNull
            password = providers.gradleProperty("gpr.key").orNull
        }
    }
}

dependencies {
    compileOnly("io.github.revenge:api:<version>")
}
```

<sub>To publish a new version, bump `apiVersion` in `gradle/libs.versions.toml`, then push an `api@<version>` tag or run the **Publish API** workflow.</sub>

## 📄 License

This project is licensed under the GPL-3.0 License. See [LICENSE](LICENSE) for details.
