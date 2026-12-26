/*
 * DragonCord for Android
 * Copyright (c) 2026 rootpoi and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 *
 * The themes that come with DragonCord: its own, in the colors of the logo with the dragon emblem in the chat, and the
 * presets of DragonCord PC's Theme Studio. Each is an accent and a background, from which Discord's color scales are made
 * again, as Theme Studio does: its grays (NEUTRAL_*, and PRIMARY_* that older screens use) step from the background to a
 * white of the same hue, and its brand colors (BRAND_*, BLURPLE_*) from the accent. Every screen then takes the theme's
 * colors, including the ones a theme that names a few colors would miss, in dark and in light.
 *
 * They're made from this code, not downloaded: nothing to fetch, and the ones picked are made again on each start, so
 * a fix here reaches everyone who uses them.
 */

import { tx } from "@core/i18n";
import { dragonColors, dragonSemanticSurfaces, dragonThemeGrays } from "@lib/ui/dragonPalette";
import { genesisContrastOn, makeGenesisPalette, normalizeGenesisPreferences } from "@lib/ui/genesisStudio";

import type { VendettaThemeManifest } from "../colors/types";
import wallpaper from "./dragoncord-wallpaper.png";
import { contrast, mix, ramp, readable, shift, toOklab } from "./palette";

/** A built-in theme's ID: never a link, so it can't be mistaken for a theme to download */
export const BUILTIN_THEME_PREFIX = "dragoncord:theme/";
/** Dynamic: never a download, and listed in its editor rather than with the static presets. */
export const STUDIO_THEME_ID = `${BUILTIN_THEME_PREFIX}studio`;

interface Preset {
    key: string;
    name: string;
    description: string;
    accent: string;
    background: string;
    /** The accent's light shade, for links and highlights on a dark background */
    light?: string;
    /** Exact colors for some of the gray steps, over the ones worked out from the background */
    grays?: Array<[number, string]>;
    wallpaper?: boolean;
}

const PRESETS: Preset[] = [
    { key: "neon-evolution", name: "DragonCord Neon Evolution", description: tx("Electric blue on midnight black, without a wallpaper for a clean, lightweight interface."), accent: "#397bff", light: "#9ccbff", background: "#080d18" },
    { key: "obsidian", name: "DragonCord Obsidian", description: tx("Near-black surfaces with icy blue highlights."), accent: "#619bff", background: "#090a0d" },
    {
        key: "dragoncord",
        name: "DragonCord",
        description: tx("DragonCord's own colors: night blue and ice, with the dragon emblem in the chat."),
        accent: dragonColors.accentStrong.toLowerCase(),
        light: dragonColors.accent.toLowerCase(),
        background: dragonColors.background.toLowerCase(),
        grays: dragonThemeGrays,
        wallpaper: true,
    },
    { key: "midnight", name: "Midnight", description: tx("Deep blue with a soft periwinkle accent."), accent: "#7aa2ff", background: "#0d1424" },
    { key: "ocean", name: "Ocean", description: tx("Dark teal with sky blue."), accent: "#4fc3f7", background: "#0b1a24" },
    { key: "forest", name: "Forest", description: tx("Deep green with bamboo green."), accent: "#74d49a", background: "#102018" },
    { key: "soft", name: "Soft", description: tx("Muted plum with lavender."), accent: "#c4a7e7", background: "#232136" },
    { key: "rose", name: "Rose", description: tx("Dark with rose pink."), accent: "#f38ba8", background: "#1e1e2e" },
    { key: "sunset", name: "Sunset", description: tx("Dark plum with warm orange."), accent: "#ff8a5c", background: "#1f1418" },
    { key: "neon", name: "Neon", description: tx("Dark violet with hot pink."), accent: "#ff3d9a", background: "#140b1f" },
    { key: "mono", name: "Mono", description: tx("Black and white, without color."), accent: "#d8d8d8", background: "#121212" },
];

const NEUTRAL_STEPS = Array.from({ length: 100 }, (_, i) => i + 1);
const BRAND_STEPS = [100, 130, 160, 200, 230, 260, 300, 330, 345, 360, 400, 430, 460, 500, 530, 560, 600, 630, 660, 700, 730, 760, 800, 830, 860, 900];
/** Discord's older grays, each as the gray step of the same lightness */
const PRIMARY_AS_NEUTRAL: Record<number, number> = {
    100: 3, 130: 4, 160: 6, 200: 8, 230: 10, 260: 12, 300: 15, 330: 19, 345: 24, 360: 28, 400: 34, 430: 41, 460: 46, 500: 50,
    530: 58, 560: 64, 600: 69, 630: 73, 645: 75, 660: 79, 700: 83, 730: 86, 760: 89, 800: 92, 830: 95, 860: 98, 900: 99,
};

/**
 * The gray steps of a background. In Discord's dark theme the chat is step 86, cards 79, the floating bars 73, muted
 * text 29 and text 1 to 5; its light theme reads the same scale from the other end
 */
function grayAnchors(preset: Preset): Array<[number, string]> {
    const bg = preset.background;
    // A white of the background's hue, so text sits in the theme rather than on top of it
    const paper = shift(mix(bg, "#ffffff", 0.94), 0, 0.6);
    const worked: Array<[number, string]> = [
        [1, paper], [2, mix(bg, paper, 0.98)], [5, mix(bg, paper, 0.93)], [8, mix(bg, paper, 0.88)], [15, mix(bg, paper, 0.79)],
        [23, mix(bg, paper, 0.68)], [29, mix(bg, paper, 0.62)], [35, mix(bg, paper, 0.47)], [43, mix(bg, paper, 0.3)],
        [55, shift(bg, 0.19)], [64, shift(bg, 0.11)], [71, shift(bg, 0.075)], [73, shift(bg, 0.064)], [76, shift(bg, 0.05)],
        [79, shift(bg, 0.035)], [82, shift(bg, 0.017)], [86, bg], [92, shift(bg, -0.035)], [100, shift(bg, -0.2, 0.5)],
    ];
    if (!preset.grays) return worked;
    const exact = new Map(preset.grays);
    return worked.map(([step, color]) => [step, exact.get(step) ?? color]);
}

/** A built-in theme, made anew each time */
function makeTheme(preset: Preset): VendettaThemeManifest {
    const { accent } = preset;
    const light = preset.light ?? mix(accent, "#ffffff", 0.42);
    const rawColors: Record<string, string> = {};

    const grays = ramp(grayAnchors(preset), NEUTRAL_STEPS);
    for (const step of NEUTRAL_STEPS) rawColors[`NEUTRAL_${step}`] = grays[step];
    for (const [primary, neutral] of Object.entries(PRIMARY_AS_NEUTRAL)) rawColors[`PRIMARY_${primary}`] = grays[neutral];

    const brand = ramp([
        [100, mix(accent, "#ffffff", 0.93)], [200, mix(accent, "#ffffff", 0.8)], [300, mix(light, "#ffffff", 0.35)], [360, light],
        [500, accent], [600, shift(accent, -0.08)], [700, shift(accent, -0.2)], [800, shift(accent, -0.3, 0.8)],
        [900, shift(accent, -0.45, 0.5)],
    ], BRAND_STEPS);
    for (const step of BRAND_STEPS) rawColors[`BRAND_${step}`] = brand[step];

    // Discord's newer brand scale: 36 is brand text on dark, 50 the brand background, 53 brand text on light
    const blurple = ramp([
        [1, mix(light, "#ffffff", 0.8)], [10, mix(light, "#ffffff", 0.5)], [26, light], [50, accent], [53, shift(accent, -0.025)],
        [75, shift(accent, -0.25, 0.8)], [99, shift(accent, -0.6, 0.3)], [100, "#000000"],
    ], NEUTRAL_STEPS);
    for (const step of NEUTRAL_STEPS) rawColors[`BLURPLE_${step}`] = blurple[step];

    // Text on the accent (buttons): Discord's is white, unreadable on a light accent like Mono's or Forest's
    const dark = shift(preset.background, -0.1);
    const onAccent = contrast(grays[1], accent) >= contrast(dark, accent) ? grays[1] : dark;
    // The accent as text and icons, readable on every background it's drawn on: on dark the lightest of those, the
    // floating bars (73); on light the darkest, the server list (4)
    const onDark = (color: string, min = 4.5) => readable(color, grays[73], min);
    const onLight = (color: string, min = 4.5) => readable(color, grays[4], min);
    const brandText = [onDark(blurple[36]), onLight(blurple[53])];
    const brandControl = [onDark(brand[360], 3), onLight(brand[500], 3)];

    const theme: VendettaThemeManifest = {
        spec: 2,
        name: preset.name,
        description: preset.description,
        authors: [{ name: "DragonCord", id: "0" }],
        semanticColors: {
            TEXT_LINK: [onDark(light), onLight(shift(accent, -0.12))],
            TEXT_BRAND: brandText,
            ICON_BRAND: brandText,
            CONTROL_BRAND_FOREGROUND: brandControl,
            CONTROL_BRAND_FOREGROUND_NEW: brandControl,
            CONTROL_PRIMARY_TEXT_DEFAULT: [onAccent, onAccent],
            ...(preset.key === "dragoncord" ? dragonSemanticSurfaces(grays) : {}),
        },
        rawColors,
    };
    if (preset.wallpaper) theme.background = { url: wallpaper, blur: 0, alpha: 1 };
    return theme;
}

export const builtinThemeId = (key: string) => `${BUILTIN_THEME_PREFIX}${key}`;

/** Whether an ID is one of DragonCord's own themes */
export const isBuiltinTheme = (id: unknown): id is string =>
    typeof id === "string" && id.startsWith(BUILTIN_THEME_PREFIX) && (id === STUDIO_THEME_ID || PRESETS.some(p => builtinThemeId(p.key) === id));

/** DragonCord's own themes, as theme IDs with their English names and descriptions */
export const builtinThemes = () => PRESETS.map(p => ({ id: builtinThemeId(p.key), name: p.name, description: p.description, accent: p.accent, background: p.background }));

/** A built-in theme's manifest, or null for an ID that isn't one */
export function builtinTheme(id: string, studioAppearance?: unknown): VendettaThemeManifest | null {
    if (id === STUDIO_THEME_ID) return studioTheme(studioAppearance);
    const preset = PRESETS.find(p => builtinThemeId(p.key) === id);
    return preset ? makeTheme(preset) : null;
}

/** Studio is an optional theme through the existing color resolver, not an override of host layouts. */
function studioTheme(value: unknown): VendettaThemeManifest {
    const appearance = normalizeGenesisPreferences(value);
    const p = makeGenesisPalette(appearance, "android");
    // Together with the normal ramp these anchors maintain separate chat/card/input/overlay depths.
    // The host can flatten its panels against our background, while owned surfaces use actual alpha.
    const hostSurface = (color: string) => mix(p.background, color, appearance.panelOpacity);
    const grays: Array<[number, string]> = [
        [73, hostSurface(p.surfaceHigh)], [76, hostSurface(mix(p.surface, p.surfaceHigh, 0.45))],
        [79, hostSurface(p.surface)], [82, hostSurface(mix(p.background, p.surface, 0.56))],
        [86, p.background], [92, p.canvas],
    ];
    // Keep the preceding neutral anchors in brightness order even if the user's accent is near-black.
    for (let i = grays.length - 3; i >= 0; i--) {
        const [step, color] = grays[i];
        const [, next] = grays[i + 1];
        const delta = toOklab(next).L + 0.013 - toOklab(color).L;
        if (delta > 0) grays[i] = [step, shift(color, delta)];
    }
    const paperAnchor = shift(mix(p.background, "#ffffff", 0.94), 0, 0.6);
    const preceding = toOklab(mix(p.background, paperAnchor, 0.3)).L;
    const space = Math.max(0, preceding - toOklab(grays[0][1]).L);
    const interpolate = (part: number) => shift(grays[0][1], space * part, 0.9);
    grays.unshift([55, interpolate(0.78)], [64, interpolate(0.48)], [71, interpolate(0.17)]);
    const theme = makeTheme({
        key: "studio", name: "DragonUI Studio",
        description: tx("Your saved Studio colors on supported Discord surfaces."),
        accent: p.accentStrong, light: p.accent, background: p.background,
        grays, wallpaper: appearance.wallpaper,
    });
    const neutral = Object.fromEntries(NEUTRAL_STEPS.map(n => [n, theme.rawColors![`NEUTRAL_${n}`]]));
    const surfaces = dragonSemanticSurfaces(neutral, p.border);
    // These are semantic tokens, not layout hooks; unknown roles are ignored by the existing resolver.
    const extraSurfaces = {
        TYPING_INDICATOR_BG: surfaces.BG_BASE_PRIMARY,
        CHAT_BORDER: surfaces.BORDER_SUBTLE,
        CHANNELTEXTAREA_BACKGROUND: surfaces.CHAT_INPUT_BACKGROUND,
        PROFILE_GRADIENT_SECTION_BOX: surfaces.CARD_BACKGROUND_DEFAULT,
        VOICE_VIDEO_VIDEO_TILE_BACKGROUND: surfaces.BG_BASE_TERTIARY,
    };
    const surfaceRoles = [...Object.values(surfaces)].filter(colors => colors !== surfaces.BORDER_SUBTLE);
    const bright = surfaceRoles.map(colors => colors[0]).reduce((a, b) => contrast("#000000", a) >= contrast("#000000", b) ? a : b);
    const paper = surfaceRoles.map(colors => colors[1]).reduce((a, b) => contrast("#000000", a) <= contrast("#000000", b) ? a : b);
    const onTheme = (minimum: number) => [genesisContrastOn(p.accent, bright, minimum), genesisContrastOn(p.accentStrong, paper, minimum)];
    theme.semanticColors = {
        ...theme.semanticColors,
        ...surfaces,
        ...extraSurfaces,
        TEXT_LINK: onTheme(4.5),
        TEXT_BRAND: onTheme(4.5),
        ICON_BRAND: onTheme(4.5),
        CONTROL_BRAND_FOREGROUND: onTheme(3),
        CONTROL_BRAND_FOREGROUND_NEW: onTheme(3),
        CONTROL_PRIMARY_TEXT_DEFAULT: [p.onAccent, p.onAccent],
    };
    return theme;
}
