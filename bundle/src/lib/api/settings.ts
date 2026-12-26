import { createFileBackend, createMMKVBackend, createStorage, wrapSync } from "@core/vendetta/storage";
import { getLoaderConfigPath } from "@lib/api/native/loader";
import type { GenesisPreferences } from "@lib/ui/genesisStudio";

export interface Settings {
    debuggerUrl: string;
    enableAutoDebugger?: boolean;
    developerSettings: boolean;
    enableDiscordDeveloperSettings: boolean;
    safeMode?: {
        enabled: boolean;
        currentThemeId?: string;
        /** Turned on by the boot guard after failed starts, rather than by the person */
        fromCrashes?: boolean;
    };
    enableEvalCommand?: boolean;
    /** Enables motion in DragonCord-owned panels; the OS reduce-motion setting always wins. */
    dragonMotion?: boolean;
    /** DragonUI Studio writes normalized local appearance data only. */
    genesis?: GenesisPreferences;
    /** The installed theme to restore after leaving Studio. Never part of an appearance export. */
    genesisPreviousTheme?: string;
    /** "auto" (or unset) follows Discord's language */
    language?: "auto" | import("@core/i18n").DragonCordLanguage;
}

export interface LoaderConfig {
    customLoadUrl: {
        enabled: boolean;
        url: string;
    };
    loadReactDevTools: boolean;
}

export const settings = wrapSync(createStorage<Settings>(createMMKVBackend("VENDETTA_SETTINGS")));

export const loaderConfig = wrapSync(createStorage<LoaderConfig>(
    createFileBackend(getLoaderConfigPath(), {
        customLoadUrl: {
            enabled: false,
            // What `bun run serve` serves
            url: "http://localhost:4040/dragoncord.js"
        }
    })
));

/** Holds on Discord's developer-only features (Experiments) other than the user's own setting */
const developerHolds = new Set<symbol>();

/** Turns Discord's developer-only features on until the returned function is called, leaving the user's setting as is */
export function holdDiscordDeveloper(): () => void {
    const hold = Symbol("developer");
    developerHolds.add(hold);
    return () => void developerHolds.delete(hold);
}

/** Whether Discord's developer-only features are on: by the user's setting or while something holds them on */
export const isDiscordDeveloper = () => Boolean(settings.enableDiscordDeveloperSettings) || developerHolds.size > 0;
