import type { Timings } from "@core/timings";

/** DragonUI's own palette; it does not overwrite the user's Discord theme. */
export const dragonColors = {
    background: "#080D18",
    panel: "#101A2B",
    pressed: "#192940",
    border: "#315381",
    accent: "#79ABFF",
    accentStrong: "#397BFF",
    text: "#F3F6FB",
    muted: "#B7C7DF",
    green: "#92E7BE",
    warning: "#FFD69C",
} as const;

export const dragonMotion = { duration: 220, shift: 6, opacity: 0.9 } as const;

export function shouldAnimate(preferred: boolean, reduced: boolean | undefined): boolean {
    // When the accessibility preference is not known, leave all content visible and still.
    return preferred && reduced === false;
}

export function twoColumns(width: number, fontScale: number): boolean {
    return width >= 300 && fontScale <= 1.2;
}

export type TimingEntry = { name: string; ms: number; relative: number };
export interface DragonDiagnostics {
    bundleMs: number | null;
    pluginStarts: number;
    steps: TimingEntry[];
    plugins: TimingEntry[];
}

function elapsed(loaded: number, ready?: number): number | null {
    if (!Number.isFinite(loaded) || ready == null || !Number.isFinite(ready) || ready < loaded) return null;
    return Math.round(ready - loaded);
}

function ranked(values: Record<string, number> | undefined, limit: number): TimingEntry[] {
    const valid = Object.entries(values ?? {}).filter(([, ms]) => typeof ms === "number" && Number.isFinite(ms) && ms >= 0);
    valid.sort(([a, x], [b, y]) => y - x || a.localeCompare(b));
    const max = valid[0]?.[1] ?? 0;
    return valid.slice(0, limit).map(([name, ms]) => ({
        name,
        ms: Math.round(ms),
        relative: max > 0 ? Math.min(1, Math.max(0, ms / max)) : 0,
    }));
}

export function collectDragonDiagnostics(timings: Timings): DragonDiagnostics {
    // A snapshot, not an interval or a RAM estimate. Parallel startup steps are deliberately not summed.
    const allPlugins = ranked(timings.plugins, Number.MAX_SAFE_INTEGER);
    return {
        bundleMs: elapsed(timings.loaded, timings.ready),
        pluginStarts: allPlugins.length,
        steps: ranked(timings.steps, 32),
        plugins: allPlugins.slice(0, 5),
    };
}

export interface PageTiming {
    name: string;
    ms: number;
}

let lastPage: PageTiming | null = null;
export const readPageTiming = () => lastPage && { ...lastPage };
export const timingNow = () => typeof performance !== "undefined" && typeof performance.now === "function"
    ? performance.now()
    : Date.now();

export function recordPageTiming(name: string, start: number, end: number) {
    // The sample measures resolving a settings page module, not painting its first frame.
    if (!Number.isFinite(start) || !Number.isFinite(end) || end < start) return;
    lastPage = { name, ms: Math.round(end - start) };
}
