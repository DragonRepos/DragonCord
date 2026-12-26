import { describe, expect, mock, test } from "bun:test";

import { SRC } from "./src";

mock.module(SRC + "core/i18n/index.ts", () => ({ t: (s: string) => s, tx: (s: string) => s }));
mock.module(SRC + "lib/addons/themes/builtin/dragoncord-wallpaper.png", () => ({ default: "data:image/png;base64,AAAA" }));
mock.module(SRC + "core/vendetta/storage.ts", () => ({ awaitStorage: async () => { }, useProxy: () => { } }));
const settings = {} as Record<string, any>;
mock.module(SRC + "lib/api/settings.ts", () => ({ settings }));
mock.module("react-native", () => ({ Platform: { OS: "android" } }));

const model = await import(SRC + "lib/ui/genesisStudio.ts");
const state = await import(SRC + "core/ui/genesis/preferences.ts");
const { builtinTheme, builtinThemes, isBuiltinTheme, STUDIO_THEME_ID } = await import(SRC + "lib/addons/themes/builtin/index.ts");
const { contrast, toOklab } = await import(SRC + "lib/addons/themes/builtin/palette.ts");
const { defaultGenesisPreferences: defaults, exportGenesisAppearance, importGenesisAppearance, makeGenesisPalette, normalizeGenesisPreferences } = model;

describe("Genesis Studio appearance", () => {
    test("safe defaults, strict local color parsing and bounded numeric values", () => {
        expect(normalizeGenesisPreferences(null)).toEqual(defaults);
        expect(normalizeGenesisPreferences([false])).toEqual(defaults);
        expect(normalizeGenesisPreferences(Object.create({ enabled: false }))).toEqual(defaults);
        expect(normalizeGenesisPreferences({
            enabled: false, accent: " 0Da12F ", background: "file:///tmp/a",
            border: "rgb(0,0,0)", radius: -100, panelOpacity: 12, typeface: "a custom font",
            motion: "no", particles: false, wallpaper: false,
        })).toEqual({
            ...defaults, enabled: false, accent: "#0da12f", radius: 6, panelOpacity: 1, particles: false, wallpaper: false,
        });
        expect(normalizeGenesisPreferences({ radius: Infinity, panelOpacity: NaN })).toEqual(defaults);
        expect(model.genesisAlpha("#123456", 0.8)).toBe("#123456cc");
    });

    test("allows only appearance, never re-enables layouts through imports, rejects malformed or oversized data", () => {
        const input = { ...defaults, accent: "#bf09ff", radius: 26, enabled: false, typeface: "mono" as const };
        const exported = exportGenesisAppearance(input);
        expect(exported).not.toContain("enabled");
        expect(importGenesisAppearance(exported, defaults)).toEqual({ ...input, enabled: true });
        const base = JSON.parse(exported);
        for (const payload of [
            "", "{", '["not a theme"]', "a".repeat(4097), JSON.stringify({ ...base, version: 2 }),
            JSON.stringify({ ...base, username: "not a portable key" }),
            JSON.stringify({ ...base, appearance: { ...base.appearance, enabled: true } }),
            JSON.stringify({ ...base, appearance: { ...base.appearance, accent: "transparent" } }),
            JSON.stringify({ ...base, appearance: { ...base.appearance, wallpaper: "https://example.com/image.jpg" } }),
            JSON.stringify({ ...base, appearance: { ...base.appearance, radius: 99 } }),
            JSON.stringify({ ...base, appearance: { ...base.appearance, panelOpacity: 0.2 } }),
            JSON.stringify({ ...base, appearance: { ...base.appearance, motion: 0 } }),
            exported.replace('"motion": true', '"__proto__": {"motion": true}'),
        ]) expect(importGenesisAppearance(payload, input)).toBeNull();
    });

    test("preferences update the shell without switching unrelated settings; safe mode and the existing motion switch win", async () => {
        expect(state.getGenesisPreferences()).toEqual(defaults);
        expect(state.getGenesisPalette()).toBe(state.getGenesisPalette());
        const saved = await state.saveGenesisPreferences({ ...defaults, typeface: "mono", accent: "#a16dff", radius: 24 });
        expect(settings.genesis).toEqual(saved);
        expect(state.getGenesisPalette().fontFamily).toBe("monospace");
        expect(state.getGenesisPalette().radius).toBe(24);
        settings.dragonMotion = false;
        expect(state.getGenesisPreferences().motion).toBe(false);
        expect(state.getGenesisPreferences().particles).toBe(false);
        settings.safeMode = { enabled: true };
        expect(state.getGenesisPreferences().enabled).toBe(false);
        expect(state.getSavedGenesisPreferences()).toEqual(saved);
        delete settings.dragonMotion;
        delete settings.safeMode;
        expect(state.getGenesisPreferences()).toEqual(saved);
    });

    test("glass, fonts and rounding are explicit, with legible labels even after extreme colors", () => {
        for (const background of ["#ffffff", "#000000", "#0a1020", "#00ffff", "#cc00ff"]) {
            for (const accent of ["#000000", "#ffffff", "#54abff", "#ff7000"]) {
                const palette = makeGenesisPalette({ ...defaults, accent, background, border: "#000000", radius: 24, panelOpacity: 0.72, typeface: "compact" }, "android");
                expect(palette.fontFamily).toBe("sans-serif-condensed");
                expect(palette.radius).toBe(24);
                expect(palette.panelOpacity).toBe(0.72);
                for (const role of [palette.background, palette.surface, palette.surfaceHigh]) {
                    expect(contrast(palette.text, role)).toBeGreaterThanOrEqual(7);
                    expect(contrast(palette.muted, role)).toBeGreaterThanOrEqual(4.5);
                    expect(contrast(palette.accent, role)).toBeGreaterThanOrEqual(4.5);
                }
                expect(contrast(palette.onAccent, palette.accentStrong)).toBeGreaterThanOrEqual(4.5);
            }
        }
        expect(model.genesisFont("system", "android")).toBeUndefined();
        expect(model.genesisFont("mono", "ios")).toBe("Menlo");
    });
});

describe("Studio's built-in Discord theme", () => {
    test("is local, separate from Blueprint, and allowed in both host theme modes", () => {
        const regular = builtinTheme("dragoncord:theme/dragoncord")!;
        expect(isBuiltinTheme(STUDIO_THEME_ID)).toBe(true);
        expect(builtinThemes().map((p: any) => p.id)).not.toContain(STUDIO_THEME_ID);
        for (const background of ["#ffffff", "#000000", "#0a1020", "#36cecc", "#721ef7"]) {
            for (const accent of ["#000000", "#ffffff", "#388cff", "#ff7000"]) {
                const input = { ...defaults, accent, background, border: "#229aa8", wallpaper: false };
                const theme = builtinTheme(STUDIO_THEME_ID, input)!;
                const again = builtinTheme(STUDIO_THEME_ID, input)!;
                expect(theme).toEqual(again);
                expect(theme.name).toBe("DragonUI Studio");
                expect(theme.background).toBeUndefined();
                expect(theme.rawColors!.BLURPLE_50).toBe(accent);
                const neutral = (n: number) => theme.rawColors![`NEUTRAL_${n}`];
                const sem = theme.semanticColors!;
                let prior = 1;
                for (let n = 1; n <= 100; n++) {
                    const L = toOklab(neutral(n)).L;
                    // Three 8-bit RGB channels quantize closely spaced neutral anchors.
                    expect(L).toBeLessThanOrEqual(prior + 0.003);
                    prior = L;
                }
                for (const role of ["BG_BASE_PRIMARY", "BG_BASE_SECONDARY", "BG_BASE_TERTIARY", "BG_SURFACE_OVERLAY", "CHAT_INPUT_BACKGROUND"]) {
                    const dark = sem[role][0] as string, light = sem[role][1] as string;
                    expect(contrast(sem.TEXT_LINK[0] as string, dark)).toBeGreaterThanOrEqual(4.5);
                    expect(contrast(sem.TEXT_LINK[1] as string, light)).toBeGreaterThanOrEqual(4.5);
                    expect(contrast(neutral(4), dark)).toBeGreaterThanOrEqual(7);
                    expect(contrast(neutral(73), light)).toBeGreaterThanOrEqual(7);
                }
                expect(contrast(sem.CONTROL_PRIMARY_TEXT_DEFAULT[0] as string, accent)).toBeGreaterThanOrEqual(4.5);
            }
        }
        const custom = builtinTheme(STUDIO_THEME_ID, { ...defaults, wallpaper: true, accent: "#ff8800" })!;
        expect(custom.background).toEqual(regular.background);
        expect(custom.semanticColors!.BORDER_SUBTLE).not.toEqual(regular.semanticColors!.BORDER_SUBTLE);
        expect(builtinTheme("dragoncord:theme/dragoncord")).toEqual(regular);
    });
});
