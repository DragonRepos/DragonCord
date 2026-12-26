// The selected theme at start: applied again only when it changed. Applying it redraws every screen, so doing it when the
// colors Discord started with are the theme's already costs every start a second drawing for nothing
import { beforeEach, describe, expect, mock, test } from "bun:test";

import { SRC } from "./src";

mock.module(SRC + "core/i18n/index.ts", () => ({ t: (s: string) => s, tx: (s: string) => s }));
mock.module(SRC + "lib/addons/themes/builtin/dragoncord-wallpaper.png", () => ({ default: "data:image/png;base64,AAAA" }));

const written: unknown[] = [];
let failWriteOnce = false;
mock.module(SRC + "core/vendetta/storage.ts", () => ({
    awaitStorage: async () => { },
    createFileBackend: () => ({
        get: async () => ({}),
        set: async (value: unknown) => {
            if (failWriteOnce) {
                failWriteOnce = false;
                throw new Error("Write failed");
            }
            written.push(value);
        },
    }),
    createMMKVBackend: () => ({}),
    createStorage: () => ({}),
    wrapSync: (value: unknown) => value,
}));
let stored: any = null;
mock.module(SRC + "lib/api/native/loader.ts", () => ({
    getStoredTheme: () => stored,
    getThemeFilePath: () => "current-theme.json",
    isPyonLoader: () => false,
    isThemeSupported: () => true,
}));
mock.module(SRC + "lib/api/native/fs.ts", () => ({ writeFile: async () => { } }));
mock.module(SRC + "lib/api/storage/index.ts", () => ({ awaitStorage: async () => { } }));
const recolored: unknown[] = [];
mock.module(SRC + "lib/addons/themes/colors/updater.ts", () => ({ updateBunnyColor: (data: unknown) => void recolored.push(data) }));
mock.module(SRC + "lib/addons/themes/colors/index.ts", () => ({ default: () => { } }));
mock.module(SRC + "lib/addons/themes/colors/preferences.ts", () => ({ colorsPref: {} }));
// The built-in themes' colors are hex already: the parser hands them back as they are
mock.module(SRC + "lib/addons/themes/colors/parser.ts", () => ({ normalizeToHex: (color: string) => color, applyAndroidAlphaKeys: () => { } }));
mock.module("react-native", () => ({ Platform: { OS: "ios" } }));

const settings: { safeMode?: { enabled: boolean }; genesis?: any; genesisPreviousTheme?: string } = {};
mock.module(SRC + "lib/api/settings.ts", () => ({ settings }));
const themesModule = await import(SRC + "lib/addons/themes/index.ts");
const ID = "dragoncord:theme/dragoncord";
const { builtinTheme, STUDIO_THEME_ID } = await import(SRC + "lib/addons/themes/builtin/index.ts");
const { defaultGenesisPreferences } = await import(SRC + "lib/ui/genesisStudio.ts");

/** The keys of every object in reverse order, as a dictionary on iOS may hand them back */
const reversed = (value: unknown): unknown => Array.isArray(value) ? value.map(reversed)
    : value && typeof value === "object" ? Object.fromEntries(Object.keys(value).reverse().map(k => [k, reversed((value as any)[k])])) : value;

beforeEach(() => {
    written.length = 0;
    recolored.length = 0;
});

describe("the selected theme at start", () => {
    test("isn't applied again when Discord started with it", async () => {
        stored = { id: ID, selected: true, data: builtinTheme(ID) };
        await themesModule.fetchTheme(ID, true);
        expect(written).toEqual([]);
        expect(recolored).toEqual([]);
    });

    test("...whatever order the loader hands its keys back in", async () => {
        stored = reversed({ id: ID, selected: true, data: builtinTheme(ID) });
        expect(Object.keys(stored.data)[0]).not.toBe(Object.keys(builtinTheme(ID)!)[0]);
        await themesModule.fetchTheme(ID, true);
        expect(written).toEqual([]);
    });

    test("is applied when its colors or its background changed, or the loader left the background out", async () => {
        for (const change of [
            (data: any) => void (data.rawColors.NEUTRAL_86 = "#000000"),
            (data: any) => void (data.semanticColors.TEXT_LINK = ["#000000", "#000000"]),
            (data: any) => void (data.background = { ...data.background, alpha: 0.5 }),
            (data: any) => void delete data.background,
        ]) {
            const data = builtinTheme(ID)!;
            change(data);
            stored = { id: ID, selected: true, data };
            written.length = 0;
            await themesModule.fetchTheme(ID, true);
            expect(written.length).toBe(1);
        }
    });

    test("a spec 3 theme is compared by its colors too", async () => {
        stored = { id: ID, selected: true, data: { ...builtinTheme(ID), main: { type: "dark", raw: { X: "#000000" } } } };
        await themesModule.fetchTheme(ID, true);
        expect(written.length).toBe(1);
    });

    test("another theme, or none, is applied", async () => {
        for (const theme of [{ id: "dragoncord:theme/ocean", selected: true, data: builtinTheme("dragoncord:theme/ocean") }, null]) {
            stored = theme;
            written.length = 0;
            await themesModule.fetchTheme(ID, true);
            expect(written.length).toBe(1);
        }
    });

    test("a theme that isn't selected is never applied", async () => {
        stored = null;
        await themesModule.fetchTheme(ID, false);
        expect(written).toEqual([]);
        expect(recolored).toEqual([]);
    });
});

describe("applying the Studio colors", () => {
    test("explicitly applies a single theme and avoids redrawing an unchanged palette", async () => {
        settings.genesis = { ...defaultGenesisPreferences, accent: "#dd80ff" };
        await themesModule.fetchTheme(ID);
        await themesModule.selectTheme(themesModule.themes[ID]);
        written.length = 0;
        recolored.length = 0;

        await themesModule.applyStudioTheme(settings.genesis);
        expect(themesModule.getCurrentTheme()?.id).toBe(STUDIO_THEME_ID);
        expect(themesModule.themes[ID]?.selected).toBe(false);
        expect(written.length).toBe(1);
        expect(recolored.length).toBe(1);
        expect(themesModule.getCurrentTheme()?.data.rawColors?.BLURPLE_50).toBe("#dd80ff");

        await themesModule.applyStudioTheme(settings.genesis);
        expect(written.length).toBe(1);
        expect(recolored.length).toBe(1);
    });

    test("reconstructs from saved Studio preferences on restart, without reinstall or needless recolor", async () => {
        settings.genesis = { ...defaultGenesisPreferences, background: "#041520", wallpaper: false };
        stored = { id: STUDIO_THEME_ID, selected: true, data: builtinTheme(STUDIO_THEME_ID, settings.genesis) };
        await themesModule.fetchTheme(STUDIO_THEME_ID, true);
        expect(themesModule.themes[STUDIO_THEME_ID].data.rawColors?.NEUTRAL_86).toBe("#041520");
        expect(themesModule.themes[STUDIO_THEME_ID].data.background).toBeUndefined();
        expect(written).toEqual([]);
        expect(recolored).toEqual([]);
    });

    test("put the previous theme back if the new theme cannot be written", async () => {
        await themesModule.fetchTheme(ID);
        await themesModule.selectTheme(themesModule.themes[ID]);
        written.length = 0;
        failWriteOnce = true;
        await expect(themesModule.applyStudioTheme(defaultGenesisPreferences)).rejects.toThrow("Write failed");
        expect(themesModule.getCurrentTheme()?.id).toBe(ID);
        expect(themesModule.themes[STUDIO_THEME_ID]?.selected).toBe(false);
        expect(written).toHaveLength(1);
        expect((written[0] as { id: string }).id).toBe(ID);
    });

    test("restores the person's prior Blueprint theme after several Studio edits", async () => {
        await themesModule.fetchTheme(ID);
        await themesModule.selectTheme(themesModule.themes[ID]);
        await themesModule.applyStudioTheme(defaultGenesisPreferences);
        expect(settings.genesisPreviousTheme).toBe(ID);
        await themesModule.applyStudioTheme({ ...defaultGenesisPreferences, accent: "#ff8800" });
        expect(settings.genesisPreviousTheme).toBe(ID);
        await themesModule.restoreThemeBeforeStudio();
        expect(themesModule.getCurrentTheme()?.id).toBe(ID);
        expect(themesModule.themes[STUDIO_THEME_ID]?.selected).toBe(false);
        expect(settings.genesisPreviousTheme).toBeUndefined();
    });

    test("does not let a previous theme's slow startup refresh overwrite the Studio choice", async () => {
        const oldFetch = globalThis.fetch;
        let release!: (response: Response) => void;
        globalThis.fetch = (() => new Promise<Response>(resolve => { release = resolve; })) as typeof fetch;
        try {
            const id = "https://example.com/dragoncord-test-theme.json";
            const pending = themesModule.fetchTheme(id, true);
            await themesModule.applyStudioTheme(defaultGenesisPreferences);
            const writes = written.length;
            const paints = recolored.length;
            release(new Response(JSON.stringify({ spec: 2, name: "Old", rawColors: { PRIMARY_600: "#101010" } })));
            await pending;
            expect(themesModule.getCurrentTheme()?.id).toBe(STUDIO_THEME_ID);
            expect(themesModule.themes[id].selected).toBe(false);
            expect(written).toHaveLength(writes);
            expect(recolored).toHaveLength(paints);
        } finally {
            globalThis.fetch = oldFetch;
        }
    });

    test("never applies a Studio theme in Safe Mode", async () => {
        settings.safeMode = { enabled: true };
        try {
            await expect(themesModule.applyStudioTheme(defaultGenesisPreferences)).rejects.toThrow("unavailable");
            expect(written).toEqual([]);
            expect(recolored).toEqual([]);
        } finally { delete settings.safeMode; }
    });
});
