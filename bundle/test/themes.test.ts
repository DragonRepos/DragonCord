// DragonCord's built-in themes: every color one, the grays in order, and text readable on what it's drawn on, in dark and
// in light (WCAG: 4.5 for text, 3 for icons and large text)
import { describe, expect, mock, test } from "bun:test";

import { SRC } from "./src";

mock.module(SRC + "core/i18n/index.ts", () => ({ t: (s: string) => s, tx: (s: string) => s }));
mock.module(SRC + "lib/addons/themes/builtin/dragoncord-wallpaper.png", () => ({ default: "data:image/png;base64,AAAA" }));

const builtin = await import(SRC + "lib/addons/themes/builtin/index.ts");
const { contrast, toOklab } = await import(SRC + "lib/addons/themes/builtin/palette.ts");
const { dragonColors } = await import(SRC + "lib/ui/dragonPalette.ts");

// Which raw color Discord 353 draws each of these from, in its darker (dark) and light themes
const DARK = { text: 4, strong: 1, muted: 29, icon: 23, channelIcon: 35, chat: 86, card: 79, lowest: 92, floating: 73, brandText: "BLURPLE_36", brandControl: "BRAND_360" };
const LIGHT = { text: 72, strong: 76, muted: 41, icon: 47, channelIcon: 43, chat: 2, card: 1, lowest: 4, floating: 1, brandText: "BLURPLE_53", brandControl: "BRAND_500" };

const themes = builtin.builtinThemes().map(({ id }: { id: string; }) => builtin.builtinTheme(id)!);

describe("each built-in theme", () => {
    test("there are the DragonCord theme and Theme Studio's presets, each with an ID that isn't a link", () => {
        const ids = builtin.builtinThemes().map((t: any) => t.id);
        // Neon Evolution and Obsidian were introduced alongside the existing nine presets.
        const expected = [
            "dragoncord", "forest", "midnight", "mono", "neon", "neon-evolution",
            "obsidian", "ocean", "rose", "soft", "sunset",
        ].map(key => `dragoncord:theme/${key}`).sort();
        expect([...ids].sort()).toEqual(expected);
        for (const id of ids) {
            expect(builtin.isBuiltinTheme(id)).toBe(true);
            expect(/^https?:/.test(id)).toBe(false);
        }
        expect(builtin.isBuiltinTheme("dragoncord:theme/nope")).toBe(false);
        expect(builtin.isBuiltinTheme("https://example.com/theme.json")).toBe(false);
        expect(builtin.builtinTheme("dragoncord:theme/__proto__")).toBeNull();
    });

    test("is a spec 2 theme of colors only, made the same every time", () => {
        for (const theme of themes) {
            expect(theme.spec).toBe(2);
            expect(Object.keys(theme.rawColors!).length).toBe(100 + 27 + 26 + 100);
            for (const value of Object.values(theme.rawColors!)) expect(value).toMatch(/^#[0-9a-f]{6}$/);
            for (const values of Object.values(theme.semanticColors!)) for (const value of values) expect(value).toMatch(/^#[0-9a-f]{6}$/);
            expect(builtin.builtinTheme(builtin.builtinThemes().find((t: any) => t.name === theme.name)!.id)).toEqual(theme);
        }
    });

    test("steps its grays from light to dark", () => {
        for (const theme of themes) {
            let last = Infinity;
            for (let step = 1; step <= 100; step++) {
                const L = toOklab(theme.rawColors![`NEUTRAL_${step}`]).L;
                expect(L).toBeLessThanOrEqual(last + 1e-9);
                last = L;
            }
        }
    });

    for (const [mode, at] of [["dark", DARK], ["light", LIGHT]] as const) {
        test(`reads well in ${mode}`, () => {
            for (const theme of themes) {
                const raw = theme.rawColors!;
                const gray = (step: number) => raw[`NEUTRAL_${step}`];
                const semantic = (key: string, fallback: string) => theme.semanticColors![key]?.[mode === "dark" ? 0 : 1] || fallback;
                const check = (what: string, fg: string, bg: string, min: number) => {
                    const ratio = contrast(fg, bg);
                    if (ratio < min) throw new Error(`${theme.name} ${mode}: ${what} ${fg} on ${bg} is ${ratio.toFixed(2)}, under ${min}`);
                };
                for (const bg of [at.chat, at.card, at.lowest, at.floating]) {
                    check("text", gray(at.text), gray(bg), 7);
                    check("strong text", gray(at.strong), gray(bg), 7);
                    check("muted text", gray(at.muted), gray(bg), 4.5);
                    check("icons", gray(at.icon), gray(bg), 3);
                }
                check("channel icons", gray(at.channelIcon), gray(at.chat), 3);
                for (const bg of [at.chat, at.card, at.lowest, at.floating]) {
                    check("links", semantic("TEXT_LINK", ""), gray(bg), 4.5);
                    check("brand text", semantic("TEXT_BRAND", raw[at.brandText]), gray(bg), 4.5);
                    check("brand icons", semantic("ICON_BRAND", raw[at.brandText]), gray(bg), 4.5);
                    check("brand controls", semantic("CONTROL_BRAND_FOREGROUND", raw[at.brandControl]), gray(bg), 3);
                }
                check("text on the accent", semantic("CONTROL_PRIMARY_TEXT_DEFAULT", gray(1)), raw.BLURPLE_50, 4.5);
            }
        });
    }

    test("only the DragonCord theme has the DragonCord emblem wallpaper", () => {
        expect(themes.filter((t: any) => t.background).map((t: any) => t.name)).toEqual(["DragonCord"]);
        const dragoncord = themes.find((t: any) => t.name === "DragonCord")!;
        // DragonCord's theme and own panels now share a single palette.
        expect(dragoncord.rawColors!.NEUTRAL_86).toBe(dragonColors.background);
        expect(dragoncord.rawColors!.NEUTRAL_79).toBe(dragonColors.panel);
        expect(dragoncord.rawColors!.NEUTRAL_73).toBe(dragonColors.panelHigh);
        expect(dragoncord.rawColors!.NEUTRAL_92).toBe(dragonColors.canvas);
        expect(dragoncord.rawColors!.NEUTRAL_1).toBe(dragonColors.text);
        expect(dragoncord.rawColors!.BRAND_500).toBe(dragonColors.accentStrong);
        expect(dragoncord.rawColors!.BRAND_360).toBe(dragonColors.accent);
    });
});

describe("DragonCord Blueprint surfaces reach the host's supported roles without changing other themes", () => {
    const theme = builtin.builtinTheme("dragoncord:theme/dragoncord")!;
    const semantic = theme.semanticColors!;
    const aliases = [
        ["BG_BASE_PRIMARY", "BACKGROUND_BASE_LOW", "BACKGROUND_PRIMARY", "CHAT_BACKGROUND"],
        ["BG_BASE_SECONDARY", "BACKGROUND_BASE_LOWER", "BACKGROUND_SECONDARY", "CARD_SECONDARY_BG"],
        ["BG_BASE_TERTIARY", "BACKGROUND_BASE_LOWEST", "BACKGROUND_TERTIARY"],
        ["CARD_BACKGROUND_DEFAULT", "CARD_PRIMARY_BG"],
        ["BG_SURFACE_OVERLAY", "BACKGROUND_FLOATING", "BACKGROUND_SURFACE_HIGH"],
        ["INPUT_BACKGROUND_DEFAULT", "CHAT_INPUT_BACKGROUND", "MOBILE_CHATINPUT_BACKGROUND_DEFAULT"],
        ["BACKGROUND_MODIFIER_SELECTED", "BACKGROUND_MOD_STRONG"],
    ];

    test("aliases map consistently and the card / overlay / base / border colors are distinctly blue", () => {
        for (const [first, ...others] of aliases) {
            expect(semantic[first]).toHaveLength(2);
            for (const other of others) expect(semantic[other]).toEqual(semantic[first]);
        }
        expect(semantic.BG_BASE_PRIMARY[0]).toBe(dragonColors.background);
        expect(semantic.BG_BASE_SECONDARY[0]).toBe(dragonColors.panel);
        expect(semantic.BG_SURFACE_OVERLAY[0]).toBe(dragonColors.panelHigh);
        expect(semantic.BORDER_SUBTLE[0]).toBe(dragonColors.border);
        expect(new Set([semantic.BG_BASE_PRIMARY[0], semantic.BG_BASE_SECONDARY[0], semantic.BG_SURFACE_OVERLAY[0], semantic.BORDER_SUBTLE[0]]).size).toBe(4);
        for (const other of themes.filter((item: any) => item.name !== "DragonCord")) {
            for (const [name] of aliases) expect(other.semanticColors?.[name]).toBeUndefined();
        }
    });

    test("real semantic surface roles have readable text at dark and light anchors", () => {
        for (const [mode, index] of [["dark", 0], ["light", 1]] as const) {
            const at = mode === "dark" ? DARK : LIGHT;
            const gray = (n: number) => theme.rawColors![`NEUTRAL_${n}`];
            for (const [role] of aliases) {
                const background = semantic[role][index] as string;
                expect(contrast(gray(at.text), background)).toBeGreaterThanOrEqual(7);
                expect(contrast(gray(at.muted), background)).toBeGreaterThanOrEqual(4.5);
                expect(contrast(semantic.TEXT_LINK[index] as string, background)).toBeGreaterThanOrEqual(4.5);
            }
        }
    });
});
