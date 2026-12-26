/** DragonCord's shared Blueprint palette. Used by the app-owned UI and the optional DragonCord theme. */
export const dragonColors = {
    canvas: "#080d18",
    background: "#0b1426",
    panel: "#142039",
    panelHigh: "#1b304d",
    pressed: "#213858",
    border: "#355d93",
    borderSubtle: "#29405f",
    borderStrong: "#6faeff",
    accent: "#93c4ff",
    accentStrong: "#2865e7",
    text: "#f3f6fb",
    muted: "#b6c7e0",
    green: "#92e7be",
    warning: "#ffd69c",
} as const;

/** The same panel roles in the host's raw palette. Keep light-mode anchors readable. */
export const dragonThemeGrays: Array<[number, string]> = [
    [1, dragonColors.text], [2, "#eff3f9"], [5, "#e6ebf3"], [8, "#dce2ec"], [15, "#c3ccdc"],
    [23, "#a6b2c8"], [29, "#9caeca"], [35, "#71809b"], [43, "#55637f"], [55, "#33456a"],
    [64, dragonColors.borderSubtle], [71, dragonColors.pressed], [73, dragonColors.panelHigh], [76, "#172943"],
    [79, dragonColors.panel], [82, "#101b30"], [86, dragonColors.background], [92, dragonColors.canvas], [100, "#03060d"],
];

type BlueprintSurface = "base" | "panel" | "canvas" | "raised" | "overlay" | "input" | "selected" | "border";

/** Current and older surface roles used by the existing theme resolver / host components. */
const surfaceAliases: Record<BlueprintSurface, string[]> = {
    base: ["BG_BASE_PRIMARY", "BACKGROUND_PRIMARY", "BACKGROUND_BASE_LOW", "CHAT_BACKGROUND"],
    panel: ["BG_BASE_SECONDARY", "BACKGROUND_SECONDARY", "BACKGROUND_BASE_LOWER", "BACKGROUND_MOBILE_PRIMARY", "BG_SURFACE_RAISED", "CARD_SECONDARY_BG", "CARD_SECONDARY_BACKGROUND_DEFAULT"],
    canvas: ["BG_BASE_TERTIARY", "BACKGROUND_SECONDARY_ALT", "BACKGROUND_BASE_LOWEST", "BACKGROUND_TERTIARY", "BACKGROUND_MOBILE_SECONDARY"],
    raised: ["CARD_BACKGROUND_DEFAULT", "CARD_PRIMARY_BG"],
    overlay: ["BG_SURFACE_OVERLAY", "BG_SURFACE_OVERLAY_TMP", "BACKGROUND_FLOATING", "BACKGROUND_SURFACE_HIGH", "BACKGROUND_SURFACE_HIGHEST", "BACKGROUND_NESTED_FLOATING"],
    input: ["INPUT_BACKGROUND_DEFAULT", "INPUT_BACKGROUND", "CHAT_INPUT_BACKGROUND", "REDESIGN_CHAT_INPUT_BACKGROUND", "MOBILE_CHATINPUT_BACKGROUND_DEFAULT"],
    selected: ["BACKGROUND_MODIFIER_SELECTED", "BACKGROUND_MOD_STRONG"],
    border: ["BORDER_SUBTLE"],
};

export function dragonSemanticSurfaces(grays: Record<number, string>, border: string = dragonColors.border): Record<string, string[]> {
    const surfaces: Record<BlueprintSurface, [string, string]> = {
        base: [grays[86], grays[2]],
        panel: [grays[79], grays[4]],
        canvas: [grays[92], grays[5]],
        raised: [grays[73], grays[1]],
        overlay: [grays[73], grays[1]],
        input: [grays[82], grays[2]],
        selected: [grays[71], grays[5]],
        border: [border, grays[35]],
    };
    return Object.fromEntries((Object.keys(surfaceAliases) as BlueprintSurface[]).flatMap(role =>
        surfaceAliases[role].map(name => [name, [...surfaces[role]]])
    ));
}
