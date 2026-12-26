/** Host text styles change between Discord builds and can be missing while a font pack is active. */
export function resolveFontPreview(
    fonts: unknown,
    readStyle: () => unknown,
    fontScale: unknown,
    isAllowedUrl: (url: unknown) => url is string
): { family: string | null; size: number; } {
    let fontFamily: unknown;
    let fontSize: unknown;
    try {
        const style = readStyle();
        if (style && typeof style === "object") {
            ({ fontFamily, fontSize } = style as { fontFamily?: unknown; fontSize?: unknown; });
        }
    } catch {
        // The host's lazy TextStyleSheet lookup may itself be unavailable. A preview must not crash Settings.
    }

    const names = typeof fontFamily === "string"
        ? fontFamily.split(",").map(name => name.trim().replace(/^["']|["']$/g, "")).filter(Boolean)
        : [];
    const size = typeof fontSize === "number" && Number.isFinite(fontSize) && fontSize > 0 ? fontSize : 14;
    const scale = typeof fontScale === "number" && Number.isFinite(fontScale) && fontScale > 0 ? fontScale : 1;
    const scaled = size * scale;
    const previewSize = Number.isFinite(scaled) ? scaled : 14;

    if (!fonts || typeof fonts !== "object" || Array.isArray(fonts)) return { family: null, size: previewSize };
    const map = fonts as Record<string, unknown>;
    // Prefer the actual host's face. If it changed or disappeared, choose a readable face in this pack,
    // never a fabricated URL or a default from a different installed font.
    const candidates = [...names, "ggsans-Medium", "ggsans-Normal", "Whitney-Medium", "Whitney-Book", ...Object.keys(map)];
    for (const name of candidates) {
        if (!Object.prototype.hasOwnProperty.call(map, name)) continue;
        const url = map[name];
        if (isAllowedUrl(url)) return { family: url, size: previewSize };
    }
    return { family: null, size: previewSize };
}
