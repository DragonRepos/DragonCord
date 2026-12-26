import { describe, expect, mock, test } from "bun:test";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";

import { SRC } from "./src";

mock.module(SRC + "core/i18n/index.ts", () => ({ t: (s: string) => s, tx: (s: string) => s }));

const { resolveFontPreview } = await import(SRC + "core/ui/settings/pages/Fonts/fontPreview.ts");
const { isAddonUrl } = await import(SRC + "lib/utils/addonUrl.ts");
const { BUILTIN_FONTS } = await import(SRC + "lib/addons/fonts/builtin.ts");

const sample = {
    "ggsans-Medium": "https://example.com/medium.ttf",
    "ggsans-Normal": "https://example.com/regular.ttf",
    "Custom": "https://example.com/custom.ttf",
};

describe("Font card preview resolves the font despite missing host typography", () => {
    test("regression: Discord's text-md/medium style returns undefined after applying a font", () => {
        expect(resolveFontPreview(sample, () => undefined, 1, isAddonUrl)).toEqual({ family: sample["ggsans-Medium"], size: 14 });
    });

    test("a missing lazy stylesheet and invalid style fields never crash", () => {
        expect(resolveFontPreview(sample, () => { throw new Error("host changed"); }, 2, isAddonUrl)).toEqual({ family: sample["ggsans-Medium"], size: 28 });
        expect(resolveFontPreview(sample, () => ({ fontFamily: 5, fontSize: Number.NaN }), undefined, isAddonUrl)).toEqual({ family: sample["ggsans-Medium"], size: 14 });
        expect(resolveFontPreview(sample, () => ({ fontFamily: null, fontSize: -1 }), 0, isAddonUrl)).toEqual({ family: sample["ggsans-Medium"], size: 14 });
    });

    test("uses the first available preferred family and preserves valid text size and font scaling", () => {
        const fontFamily = "NotInPack, \"Custom\", ggsans-Medium";
        expect(resolveFontPreview(sample, () => ({ fontFamily, fontSize: 16 }), 1.5, isAddonUrl)).toEqual({ family: sample.Custom, size: 24 });
    });

    test("every built-in font still previews on a host without the style; changing packs selects its own face", () => {
        const first = BUILTIN_FONTS[0].definition.main;
        const second = BUILTIN_FONTS[1].definition.main;
        expect(resolveFontPreview(first, () => undefined, 1, isAddonUrl).family).toBe(first["ggsans-Medium"]);
        expect(resolveFontPreview(second, () => undefined, 1, isAddonUrl).family).toBe(second["ggsans-Medium"]);
        expect(first["ggsans-Medium"]).not.toBe(second["ggsans-Medium"]);
        for (const { definition } of BUILTIN_FONTS) {
            const result = resolveFontPreview(definition.main, () => undefined, 1, isAddonUrl);
            expect(result.family).toBe(definition.main["ggsans-Medium"]);
            expect(result.size).toBe(14);
        }
    });

    test("falls back to a real compatible font even if this pack has only a custom key", () => {
        expect(resolveFontPreview({ MyFace: sample.Custom }, () => undefined, 1, isAddonUrl).family).toBe(sample.Custom);
    });

    test("missing/invalid entries use the unavailable fallback instead of a bogus WebView URL", () => {
        for (const bad of [null, {}, [], "bad", { "ggsans-Medium": null }, { "ggsans-Medium": "http://example.com/medium.ttf" }]) {
            expect(resolveFontPreview(bad, () => undefined, 1, isAddonUrl)).toEqual({ family: null, size: 14 });
        }
        // Ignore inherited properties.
        expect(resolveFontPreview(Object.create(sample), () => undefined, 1, isAddonUrl).family).toBeNull();
    });
});

describe("font preview WebView script signals success and failure", () => {
    const html = readFileSync(new URL("../src/core/ui/settings/pages/Fonts/preview.html", import.meta.url), "utf8");
    const payload = JSON.stringify({ family: sample["ggsans-Medium"], size: 14, color: "#fff", text: "Preview" });
    const script = html.match(/<script>([\s\S]*?)<\/script>/)![1].replace("$$props", () => payload);

    async function render(failure?: "throw" | "reject") {
        const messages: string[] = [];
        const painted: any[] = [];
        class Face {
            constructor(public family: string, public source: string) {
                if (failure === "throw") throw new Error("bad font face");
            }
            load() {
                return failure === "reject" ? Promise.reject(new Error("network error")) : Promise.resolve(this);
            }
        }
        runInNewContext(script, {
            FontFace: Face,
            document: {
                fonts: { add() { } },
                createElement: () => ({ textContent: "", style: {} }),
                body: { appendChild(p: any) { painted.push(p); } },
            },
            ReactNativeWebView: { postMessage(message: string) { messages.push(message); } },
        });
        await new Promise(resolve => setTimeout(resolve, 0));
        return { messages, painted };
    }

    test("a successful face paints the sample and reveals the WebView", async () => {
        const { messages, painted } = await render();
        expect(messages).toEqual(["loaded"]);
        expect(painted[0].textContent).toBe("Preview");
        expect(painted[0].style.fontSize).toBe("14px");
    });
    test("constructor and network failures signal the native fallback", async () => {
        expect(await render("throw")).toEqual({ messages: ["failed"], painted: [] });
        expect(await render("reject")).toEqual({ messages: ["failed"], painted: [] });
    });
});
