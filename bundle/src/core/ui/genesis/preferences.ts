import { awaitStorage, useProxy } from "@core/vendetta/storage";
import { settings } from "@lib/api/settings";
import { type GenesisPalette, type GenesisPreferences, makeGenesisPalette, normalizeGenesisPreferences } from "@lib/ui/genesisStudio";
import { Platform } from "react-native";

export type { GenesisPalette, GenesisPreferences } from "@lib/ui/genesisStudio";

let source: unknown;
let motionOverride: boolean | undefined;
let safeMode: boolean | undefined;
let prefs: GenesisPreferences;
let palette: GenesisPalette;

/** Menus can show the person's raw saved settings, even when safe mode deliberately skips them. */
export function getSavedGenesisPreferences() {
    return normalizeGenesisPreferences(settings.genesis);
}

export function getGenesisPreferences(): GenesisPreferences {
    const next = settings.genesis;
    const legacy = settings.dragonMotion !== false;
    const safe = settings.safeMode?.enabled === true;
    if (!prefs || next !== source || legacy !== motionOverride || safe !== safeMode) {
        source = next;
        motionOverride = legacy;
        safeMode = safe;
        const saved = getSavedGenesisPreferences();
        const enabled = saved.enabled && !safe;
        const motion = saved.motion && enabled && legacy;
        prefs = { ...saved, enabled, motion, particles: motion && saved.particles };
        palette = makeGenesisPalette(prefs, Platform.OS);
    }
    return prefs;
}

export function getGenesisPalette(): GenesisPalette {
    getGenesisPreferences();
    return palette;
}

export function useGenesisPreferences() {
    useProxy(settings);
    return getGenesisPreferences();
}

export function useGenesisPalette() {
    useProxy(settings);
    return getGenesisPalette();
}

export async function saveGenesisPreferences(input: GenesisPreferences) {
    await awaitStorage(settings);
    settings.genesis = normalizeGenesisPreferences(input);
    return getSavedGenesisPreferences();
}
