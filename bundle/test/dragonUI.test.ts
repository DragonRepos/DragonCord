import { describe, expect, test } from "bun:test";

import { collectDragonDiagnostics, dragonColors, dragonMotion, motionWindow, readPageTiming, recordPageTiming, shouldAnimate, twoColumns } from "../src/core/ui/dragon/model";

describe("DragonUI adaptive layout and motion", () => {
    test("honors both the local animation preference and OS reduced motion", () => {
        expect(shouldAnimate(true, false)).toBe(true);
        expect(shouldAnimate(false, false)).toBe(false);
        expect(shouldAnimate(true, true)).toBe(false);
        expect(shouldAnimate(true, undefined)).toBe(false);
    });

    test("switches to one column on narrow displays and large system text", () => {
        expect(twoColumns(300, 1)).toBe(true);
        expect(twoColumns(299, 1)).toBe(false);
        expect(twoColumns(440, 1.4)).toBe(false);
    });

    test("staggered sections are finite, bounded, and share one progress window", () => {
        expect(motionWindow(0)).toEqual([0, 0.64]);
        expect(motionWindow(1)[0]).toBeCloseTo(0.12);
        expect(motionWindow(2)[0]).toBeCloseTo(0.24);
        expect(motionWindow(3)[1]).toBeCloseTo(1);
        expect(motionWindow(500)).toEqual(motionWindow(3));
        expect(motionWindow(-1)).toEqual(motionWindow(0));
        expect(motionWindow(Number.NaN)).toEqual(motionWindow(0));
        expect(dragonMotion.duration).toBeLessThan(400);
        expect(dragonMotion.pressDuration).toBeLessThan(150);
        expect(dragonMotion.pressScale).toBeGreaterThan(0.96);
    });

    test("the main palette has AA contrast for normal and muted text", () => {
        function luminance(hex: string) {
            const linear = hex.slice(1).match(/.{2}/g)!.map(part => {
                const s = parseInt(part, 16) / 255;
                return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
            });
            return linear[0] * 0.2126 + linear[1] * 0.7152 + linear[2] * 0.0722;
        }
        for (const fg of [dragonColors.text, dragonColors.muted, dragonColors.accent]) {
            for (const bg of [dragonColors.canvas, dragonColors.background, dragonColors.panel, dragonColors.panelHigh, dragonColors.pressed]) {
                expect((luminance(fg) + 0.05) / (luminance(bg) + 0.05)).toBeGreaterThanOrEqual(4.5);
            }
        }
    });
});

describe("DragonBoost uses only finite measured values", () => {
    test("never sums concurrent phases or reports native app startup", () => {
        const input = {
            loaded: 10,
            ready: 110,
            plugins: { a: 10, b: 5 },
            steps: { themes: 90, plugins: 80 }
        };
        expect(collectDragonDiagnostics(input)).toEqual({
            bundleMs: 100,
            pluginStarts: 2,
            steps: [{ name: "themes", ms: 90, relative: 1 }, { name: "plugins", ms: 80, relative: 80 / 90 }],
            plugins: [{ name: "a", ms: 10, relative: 1 }, { name: "b", ms: 5, relative: 0.5 }]
        });
        expect(input.steps).toEqual({ themes: 90, plugins: 80 });
    });

    test("rejects timestamps reversed or absent, negative/invalid samples and no divide by zero", () => {
        expect(collectDragonDiagnostics({ loaded: 100, ready: 1, plugins: {} }).bundleMs).toBeNull();
        expect(collectDragonDiagnostics({ loaded: 100, plugins: {} }).bundleMs).toBeNull();
        const result = collectDragonDiagnostics({ loaded: 100, plugins: { bad: Infinity, negative: -1, notANumber: NaN, zero: 0 } });
        expect(result.pluginStarts).toBe(1);
        expect(result.plugins).toEqual([{ name: "zero", ms: 0, relative: 0 }]);
    });

    test("limits plugin detail to the five slowest samples while reporting their total", () => {
        const plugins = Object.fromEntries(Array.from({ length: 10 }, (_, n) => [String(n), n]));
        const result = collectDragonDiagnostics({ loaded: 0, ready: 1, plugins });
        expect(result.pluginStarts).toBe(10);
        expect(result.plugins.map(item => item.ms)).toEqual([9, 8, 7, 6, 5]);
    });

    test("samples page module loads without misrepresenting UI drawing time", () => {
        recordPageTiming("DragonStore", 1, 21);
        expect(readPageTiming()).toEqual({ name: "DragonStore", ms: 20 });
        recordPageTiming("Invalid", 21, 1);
        expect(readPageTiming()).toEqual({ name: "DragonStore", ms: 20 });
    });
});
