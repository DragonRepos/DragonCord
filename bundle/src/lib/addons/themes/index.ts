import { t } from "@core/i18n";
import { awaitStorage, createFileBackend, createMMKVBackend, createStorage, wrapSync } from "@core/vendetta/storage";
import { writeFile } from "@lib/api/native/fs";
import { getStoredTheme, getThemeFilePath, isPyonLoader, isThemeSupported } from "@lib/api/native/loader";
import { awaitStorage as newAwaitStorage } from "@lib/api/storage";
import type { GenesisPreferences } from "@lib/ui/genesisStudio";
import { isAddonUrl, requireAddonResponse } from "@lib/utils/addonUrl";
import { MAX_SIZES, readText } from "@lib/utils/safeFetch";
import { isSafeObject } from "@lib/utils/safeJson";
import { Platform } from "react-native";

import { builtinTheme, isBuiltinTheme, STUDIO_THEME_ID } from "./builtin";
import initColors from "./colors";
import { applyAndroidAlphaKeys, normalizeToHex } from "./colors/parser";
import { colorsPref } from "./colors/preferences";
import { VendettaThemeManifest } from "./colors/types";
import { updateBunnyColor } from "./colors/updater";

export interface VdThemeInfo {
    id: string;
    selected: boolean;
    data: VendettaThemeManifest;
}

export const themes = wrapSync(createStorage<Record<string, VdThemeInfo>>(createMMKVBackend("VENDETTA_THEMES")));

let selectionEpoch = 0;
let nativeThemeWrite = Promise.resolve();

/**
 * @internal
 */
export async function writeThemeToNative(theme: VdThemeInfo | {}) {
    if (typeof theme !== "object") throw new Error("Theme must be an object");

    // Save the current theme as current-theme.json. When supported by loader,
    // this json will be written to appropriate path and be used to theme the native side.
    // The host can get two choices before its first native write completes. Keep the final on-disk choice in that order.
    const backend = createFileBackend(getThemeFilePath() || "theme.json");
    const write = nativeThemeWrite.then(() => backend.set(theme));
    nativeThemeWrite = write.catch(() => { /* Keep subsequent choices writable after any failure. */ });
    await write;
}

// Process data for some compatiblity with native side
function processData(data: VendettaThemeManifest) {
    if (data.semanticColors) {
        const { semanticColors } = data;

        for (const key in semanticColors) {
            for (const index in semanticColors[key]) {
                semanticColors[key][index] &&= normalizeToHex(semanticColors[key][index] as string) || false;
            }
        }
    }

    if (data.rawColors) {
        const { rawColors } = data;

        for (const key in rawColors) {
            const normalized = normalizeToHex(rawColors[key]);
            if (normalized) data.rawColors[key] = normalized;
        }

        if (Platform.OS === "android") applyAndroidAlphaKeys(rawColors);
    }

    // this field is required by the spec but vd seems to ignore this
    // so are most vd themes
    data.spec ??= 2;

    return data;
}

function validateTheme(themeJSON: any): boolean {
    if (typeof themeJSON !== "object" || themeJSON === null) return false;
    if (themeJSON.spec !== 2 && themeJSON.spec !== 3) return false;
    if (themeJSON.spec === 3 && !themeJSON.main) return false;

    return true;
}

/** Why a theme couldn't be downloaded: its site couldn't be reached, the file is gone, the site refused, or it isn't a theme */
export class ThemeDownloadError extends Error {
    constructor(readonly kind: "unreachable" | "gone" | "refused" | "invalid", message: string) {
        super(message);
    }
}

const hostOf = (url: string) => url.match(/^\w+:\/\/([^/?#]+)/)?.[1] ?? url;

/** A GitHub file page (github.com/<owner>/<repo>/blob/...) as its raw file, which is what people often paste */
const rawFileUrl = (url: string) => url.replace(/^https:\/\/github\.com\/([^/]+)\/([^/]+)\/blob\//, "https://raw.githubusercontent.com/$1/$2/");

async function fetchOnce(url: string, timeout: number) {
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), timeout);
    try {
        return await fetch(url, { cache: "no-store", signal: abort.signal });
    } finally {
        clearTimeout(timer);
    }
}

/** Downloads a theme and checks it is one, with a reason people can act on when it isn't */
export async function downloadTheme(url: string): Promise<VendettaThemeManifest> {
    const source = rawFileUrl(url);
    if (!isAddonUrl(source)) throw new ThemeDownloadError("invalid", t("Themes can only be installed from an https:// link."));
    let res: Response;
    try {
        res = await fetchOnce(source, 20000);
    } catch {
        // Once more, for a connection that dropped on the way
        try {
            res = await fetchOnce(source, 20000);
        } catch {
            throw new ThemeDownloadError("unreachable", t("Couldn't reach {host}. Check your connection; if it keeps happening, the site the theme is on may be down.", { host: hostOf(source) }));
        }
    }

    if (res.status === 404 || res.status === 410) {
        throw new ThemeDownloadError("gone", t("The theme isn't at this link anymore ({status}). Its author may have moved or deleted it.", { status: res.status }));
    }
    if (!res.ok) throw new ThemeDownloadError("refused", t("{host} didn't send the theme ({status}).", { host: hostOf(source), status: res.status }));
    // Not after a redirect to plain http, or into the phone or its network
    try {
        requireAddonResponse(res);
    } catch {
        throw new ThemeDownloadError("invalid", t("Themes can only be installed from an https:// link."));
    }

    let text: string;
    try {
        text = await readText(res, MAX_SIZES.theme);
    } catch {
        throw new ThemeDownloadError("invalid", t("This file isn't a theme DragonCord can use."));
    }
    let themeJSON: any;
    try {
        // trimStart also drops the byte order mark some Windows editors write, which JSON.parse doesn't accept
        themeJSON = JSON.parse(text.trimStart());
    } catch {
        throw new ThemeDownloadError("invalid", t("This link doesn't lead to a theme file."));
    }
    // A theme is kept and merged into Discord's colors: no key in it may change an object's prototype
    if (!isSafeObject(themeJSON) || !validateTheme(themeJSON)) throw new ThemeDownloadError("invalid", t("This file isn't a theme DragonCord can use."));
    return themeJSON;
}

export async function fetchTheme(url: string, selected = false) {
    const started = selectionEpoch;
    // DragonCord's own themes are made from its code, never downloaded
    let studioAppearance: GenesisPreferences | undefined;
    if (url === STUDIO_THEME_ID) {
        const { settings } = await import("@lib/api/settings");
        await awaitStorage(settings);
        studioAppearance = settings.genesis;
    }
    const themeJSON = isBuiltinTheme(url) ? builtinTheme(url, studioAppearance)! : await downloadTheme(url);
    const data = processData(themeJSON);

    // A selected theme can finish refreshing after the person has chosen a different one. Cache it without switching
    // back, and never replace the manifest of a more recently selected copy of the same theme.
    const selectionChanged = started !== selectionEpoch;
    if (selectionChanged && themes[url]?.selected) return;
    const apply = selected && !selectionChanged;
    themes[url] = { id: url, selected: apply, data };
    if (apply) for (const id of Object.keys(themes)) {
        if (id !== url && themes[id].selected) themes[id].selected = false;
    }

    // As on most starts, the colors the app started with are these already: applying them again would only redraw
    // every screen for nothing
    if (apply && !isApplied(url, data)) {
        updateBunnyColor(themes[url].data, { update: true });
        await writeThemeToNative(themes[url]);
    }
}

/** The same value with every object's keys in one order: the iOS loader hands the theme back through a dictionary */
const sortedKeys = (value: unknown): unknown => Array.isArray(value) ? value.map(sortedKeys)
    : value && typeof value === "object"
        ? Object.fromEntries(Object.keys(value).sort().map(key => [key, sortedKeys((value as Record<string, unknown>)[key])]))
        : value;
const sameJson = (a: unknown, b: unknown) => JSON.stringify(sortedKeys(a ?? null)) === JSON.stringify(sortedKeys(b ?? null));

/** Whether the theme the loader started the app with is this one, with these colors and this background */
function isApplied(id: string, data: VendettaThemeManifest) {
    const applied = getThemeFromLoader();
    return applied?.id === id
        && sameJson(applied.data?.semanticColors, data.semanticColors)
        && sameJson(applied.data?.rawColors, data.rawColors)
        // A spec 3 theme's colors. An older Android loader leaves this and the background out of what it hands over:
        // then they're applied here
        && sameJson((applied.data as any)?.main, (data as any).main)
        && sameJson(applied.data?.background, data.background);
}

export async function installTheme(url: string) {
    if (typeof url !== "string" || url in themes) throw new Error("Theme already installed");
    await fetchTheme(url);
}

export function selectTheme(theme: VdThemeInfo | null, write = true) {
    selectionEpoch++;
    if (theme) theme.selected = true;
    Object.keys(themes).forEach(
        k => themes[k].selected = themes[k].id === theme?.id
    );

    if (theme == null && write) {
        updateBunnyColor(null, { update: true });
        return writeThemeToNative({});
    } else if (theme) {
        updateBunnyColor(theme.data, { update: true });
        return writeThemeToNative(theme);
    }
}

/** Select Studio colors in the same resolver and loader file as every other theme. Never apply during preview. */
export async function applyStudioTheme(appearance: GenesisPreferences) {
    const { settings } = await import("@lib/api/settings");
    await awaitStorage(settings, themes);
    if (!isThemeSupported() || settings.safeMode?.enabled) throw new Error("Studio host theme unavailable");
    const data = processData(builtinTheme(STUDIO_THEME_ID, appearance)!);
    const previous = getCurrentTheme();
    if (previous?.id === STUDIO_THEME_ID && sameJson(previous.data, data)) return;

    const previousStudio = themes[STUDIO_THEME_ID];
    themes[STUDIO_THEME_ID] = { id: STUDIO_THEME_ID, selected: false, data };
    const transition = selectionEpoch + 1;
    try {
        await selectTheme(themes[STUDIO_THEME_ID]);
        if (selectionEpoch === transition && previous?.id !== STUDIO_THEME_ID) {
            if (previous) settings.genesisPreviousTheme = previous.id;
            else delete settings.genesisPreviousTheme;
        }
    } catch (error) {
        // If a later choice won, it is not ours to undo.
        if (selectionEpoch === transition) {
            if (previousStudio) themes[STUDIO_THEME_ID] = previousStudio;
            else delete themes[STUDIO_THEME_ID];
            try { await selectTheme(previous); }
            catch (restoreError) { console.error("[DragonCord] Couldn't restore the previous theme", restoreError); }
        }
        throw error;
    }
}

export async function restoreThemeBeforeStudio(): Promise<void> {
    const { settings } = await import("@lib/api/settings");
    await awaitStorage(settings, themes);
    const studio = getCurrentTheme();
    if (studio?.id !== STUDIO_THEME_ID || settings.safeMode?.enabled) return;
    const id = settings.genesisPreviousTheme;
    const previous = typeof id === "string" && id !== STUDIO_THEME_ID && Object.prototype.hasOwnProperty.call(themes, id)
        ? themes[id]
        : null;
    const transition = selectionEpoch + 1;
    try {
        await selectTheme(previous);
        if (selectionEpoch === transition) delete settings.genesisPreviousTheme;
    } catch (error) {
        if (selectionEpoch === transition) {
            try { await selectTheme(studio); }
            catch (restoreError) { console.error("[DragonCord] Couldn't restore the Studio theme", restoreError); }
        }
        throw error;
    }
}

export async function removeTheme(id: string) {
    const theme = themes[id];
    if (theme.selected) await selectTheme(null);
    delete themes[id];

    return theme.selected;
}

export async function updateThemes() {
    await awaitStorage(themes);
    // The loader provides the starting selection, not the live selection after a person changes it in the app.
    const currentTheme = selectionEpoch === 0 ? getThemeFromLoader() : getCurrentTheme();
    await Promise.allSettled(Object.keys(themes).map(id => fetchTheme(id, currentTheme?.id === id)));
}

export function getCurrentTheme() {
    return Object.values(themes).find(t => t.selected) ?? null;
}

/**
 * @internal
 */
export function getThemeFromLoader(): VdThemeInfo | null {
    return getStoredTheme();
}

/**
 * @internal
 */
export async function initThemes() {
    if (!isThemeSupported()) return;

    try {
        if (isPyonLoader()) {
            // The loader reads it from the documents directory itself, beside DragonCord's own folder
            writeFile("vendetta_theme.json", "null", { prefix: "" });
        }

        await newAwaitStorage(colorsPref);

        const currentTheme = getThemeFromLoader();
        initColors(currentTheme?.data ?? null);

        updateThemes().catch(e => console.error("Failed to update themes", e));
    } catch (e) {
        console.error("Failed to initialize themes", e);
    }
}
