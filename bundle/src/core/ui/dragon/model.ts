import type { Timings } from "@core/timings";

// Keep the app-owned surfaces and the optional DragonCord theme on the same tokens.
export { dragonColors } from "@lib/ui/dragonPalette";

export const dragonMotion = { duration: 320, shift: 7, opacity: 0.86, pressDuration: 110, pressScale: 0.978 } as const;

export function motionWindow(phase: number): [number, number] {
    const start = Math.min(3, Math.max(0, Number.isFinite(phase) ? Math.floor(phase) : 0)) * 0.12;
    return [start, Math.min(1, start + 0.64)];
}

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
