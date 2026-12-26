import { contrast, mix, shift, toOklab } from "@lib/addons/themes/builtin/palette";

import { dragonColors } from "./dragonPalette";

/** A portable set of appearance controls; never accounts, messages, file paths or URLs. */
export type GenesisTypeface = "system" | "compact" | "mono";

export interface GenesisPreferences {
    enabled: boolean;
    motion: boolean;
    particles: boolean;
    accent: string;
    background: string;
    border: string;
    radius: number;
    panelOpacity: number;
    typeface: GenesisTypeface;
    wallpaper: boolean;
}

export const defaultGenesisPreferences: Readonly<GenesisPreferences> = Object.freeze({
    enabled: true,
    motion: true,
    particles: true,
    accent: "#4b8dff",
    background: "#0a1020",
    border: "#406aa1",
    radius: 18,
    panelOpacity: 0.94,
    typeface: "system",
    wallpaper: true,
});

export const genesisRange = {
    radius: { min: 6, max: 28, step: 2 },
    panelOpacity: { min: 0.68, max: 1, step: 0.04 },
} as const;

export function genesisHex(value: unknown): string | null {
    if (typeof value !== "string") return null;
    const match = /^#?([\da-f]{6})$/i.exec(value.trim());
    return match ? `#${match[1].toLowerCase()}` : null;
}

function readBounded(value: unknown, fallback: number, min: number, max: number, digits = 0): number {
    return typeof value === "number" && Number.isFinite(value)
        ? Number(Math.max(min, Math.min(max, value)).toFixed(digits))
        : fallback;
}

function isTypeface(value: unknown): value is GenesisTypeface {
    return value === "system" || value === "compact" || value === "mono";
}

function ownRecord(value: unknown): Record<string, unknown> {
    return value && typeof value === "object" && !Array.isArray(value)
        ? value as Record<string, unknown>
        : {};
}

const own = (data: Record<string, unknown>, key: string): unknown => Object.prototype.hasOwnProperty.call(data, key) ? data[key] : undefined;

/** Portable choices may be pure white; the dark Studio design always keeps its canopy dark enough for readable text. */
function darkCanvas(hex: string) {
    const lightness = toOklab(hex).L;
    // Leave enough headroom for Discord's unmodified light-foreground tokens as well as Genesis's own text.
    return lightness > 0.27 ? shift(hex, 0.27 - lightness, 0.58) : hex;
}

export function normalizeGenesisPreferences(value: unknown): GenesisPreferences {
    const data = ownRecord(value);
    const defaults = defaultGenesisPreferences;
    const boolean = (key: "enabled" | "motion" | "particles" | "wallpaper") => {
        const input = own(data, key);
        return typeof input === "boolean" ? input : defaults[key];
    };
    const typeface = own(data, "typeface");
    return {
        enabled: boolean("enabled"),
        motion: boolean("motion"),
        particles: boolean("particles"),
        accent: genesisHex(own(data, "accent")) ?? defaults.accent,
        background: genesisHex(own(data, "background")) ?? defaults.background,
        border: genesisHex(own(data, "border")) ?? defaults.border,
        radius: readBounded(own(data, "radius"), defaults.radius, genesisRange.radius.min, genesisRange.radius.max),
        panelOpacity: readBounded(own(data, "panelOpacity"), defaults.panelOpacity, genesisRange.panelOpacity.min, genesisRange.panelOpacity.max, 2),
        typeface: isTypeface(typeface) ? typeface : defaults.typeface,
        wallpaper: boolean("wallpaper"),
    };
}

export function genesisFont(typeface: GenesisTypeface, platform: string): string | undefined {
    if (typeface === "compact") return platform === "ios" ? "AvenirNextCondensed-Regular" : platform === "android" ? "sans-serif-condensed" : undefined;
    if (typeface === "mono") return platform === "ios" ? "Menlo" : platform === "android" ? "monospace" : undefined;
    return undefined;
}

const white = "#ffffff";
const black = "#070c17";

// Bring a decorative color forward without dimming the entire surface's Text or touch targets.
export function genesisAlpha(hex: string, opacity: number): string {
    return `${hex}${Math.round(Math.max(0, Math.min(1, opacity)) * 255).toString(16).padStart(2, "0")}`;
}

export function genesisContrastOn(color: string, background: string, minimum: number): string {
    if (contrast(color, background) >= minimum) return color;
    const target = contrast(white, background) >= contrast(black, background) ? white : black;
    // First passing approximation rather than flattening every insufficient accent to white.
    let low = 0, high = 1;
    for (let i = 0; i < 10; i++) {
        const mid = (low + high) / 2;
        if (contrast(mix(color, target, mid), background) >= minimum) high = mid;
        else low = mid;
    }
    const result = mix(color, target, high);
    return contrast(result, background) >= minimum ? result : target;
}

export interface GenesisPalette {
    accent: string;
    accentStrong: string;
    background: string;
    canvas: string;
    surface: string;
    surfaceHigh: string;
    border: string;
    text: string;
    muted: string;
    onAccent: string;
    radius: number;
    panelOpacity: number;
    fontFamily: string | undefined;
}

export function makeGenesisPalette(input: GenesisPreferences, platform: string): GenesisPalette {
    const { radius, panelOpacity, typeface } = input;
    const background = darkCanvas(input.background);
    const canvas = shift(background, -0.035);
    const tint = mix(input.accent, background, 0.55);
    const tintLift = Math.max(0.035, toOklab(background).L - toOklab(tint).L + 0.038);
    const lifted = shift(tint, tintLift, 0.78);
    const darkFill = (color: string, ceiling: number) => {
        const lightness = toOklab(color).L;
        return lightness > ceiling ? shift(color, ceiling - lightness) : color;
    };
    const surface = darkFill(mix(background, lifted, 0.21), 0.33);
    const surfaceHigh = darkFill(mix(background, lifted, 0.4), 0.36);
    // Luminance, rather than a palette label, determines the worst case for text on these dark fills.
    const brightest = [background, canvas, surface, surfaceHigh].reduce((a, b) => contrast(black, a) >= contrast(black, b) ? a : b);
    const accent = genesisContrastOn(input.accent, brightest, 4.5);
    return {
        accent,
        accentStrong: input.accent,
        background,
        canvas,
        surface,
        surfaceHigh,
        border: genesisContrastOn(input.border, brightest, 2.25),
        text: genesisContrastOn(dragonColors.text, brightest, 7),
        muted: genesisContrastOn(dragonColors.muted, brightest, 4.5),
        onAccent: contrast(white, input.accent) >= contrast("#000000", input.accent) ? white : "#000000",
        radius,
        panelOpacity,
        fontFamily: genesisFont(typeface, platform),
    };
}

const format = "dragoncord.ui-studio";
export const maxGenesisImportLength = 4096;
const portableKeys = ["accent", "background", "border", "radius", "panelOpacity", "motion", "particles", "typeface", "wallpaper"] as const;
type PortableAppearance = Pick<GenesisPreferences, typeof portableKeys[number]>;

export function exportGenesisAppearance(preferences: GenesisPreferences): string {
    const { accent, background, border, radius, panelOpacity, motion, particles, typeface, wallpaper } = normalizeGenesisPreferences(preferences);
    const appearance: PortableAppearance = { accent, background, border, radius, panelOpacity, motion, particles, typeface, wallpaper };
    return JSON.stringify({ format, version: 1, appearance }, null, 2);
}

/** Invalid, oversized, unknown-version and non-appearance payloads leave the local settings untouched. */
export function importGenesisAppearance(text: string, current: GenesisPreferences): GenesisPreferences | null {
    if (text.length > maxGenesisImportLength) return null;
    try {
        const doc = ownRecord(JSON.parse(text));
        if (own(doc, "format") !== format || own(doc, "version") !== 1 || Object.keys(doc).length !== 3) return null;
        const a = ownRecord(own(doc, "appearance"));
        if (Object.keys(a).length !== portableKeys.length || portableKeys.some(key => own(a, key) === undefined)) return null;
        if (![a.accent, a.background, a.border].every(genesisHex)
            || typeof a.radius !== "number" || a.radius < genesisRange.radius.min || a.radius > genesisRange.radius.max
            || typeof a.panelOpacity !== "number" || a.panelOpacity < genesisRange.panelOpacity.min || a.panelOpacity > 1
            || !isTypeface(a.typeface)
            || [a.motion, a.particles, a.wallpaper].some(x => typeof x !== "boolean")) return null;
        return normalizeGenesisPreferences({ ...a, enabled: current.enabled });
    } catch { return null; }
}
