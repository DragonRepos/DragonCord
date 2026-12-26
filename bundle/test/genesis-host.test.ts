import { describe, expect, test } from "bun:test";
import { asPresence, changeFavorite, distinctIds, favoriteIds, HOME_DMS, readMessagePreview, recentIds, sortFriends, speakerOn } from "../src/core/ui/genesis/model";

describe("Genesis local host data", () => {
    test("recent conversations prefer the session order but only if present in the current account", () => {
        expect(recentIds(["123", "150", "124"], ["124", "151", "150", "151"])).toEqual(["150", "124", "151"]);
        expect(recentIds(["123"], undefined)).toEqual([]);
        expect(recentIds([], Array.from({ length: 40 }, (_, i) => String(i + 100)))).toHaveLength(HOME_DMS);
    });

    test("favorites are scoped by the signed-in account; IDs are deduplicated and bounded", () => {
        const old = { "101": ["501", "502", "502"], "102": ["601"] };
        expect(favoriteIds(old, "102")).toEqual(["601"]);
        expect(changeFavorite(old, "101", "501")).toEqual({ "101": ["502"], "102": ["601"] });
        expect(changeFavorite(old, "102", "777")).toEqual({ "101": ["501", "502"], "102": ["777", "601"] });
        expect(changeFavorite(old, "__proto__", "777")).toBeUndefined();
        expect(favoriteIds(Object.create({ "101": ["501"] }), "101")).toEqual([]);
        expect(distinctIds(["001", "0", "16", "16", "41", {}, null, "918"], 2)).toEqual(["16", "41"]);
    });

    test("offline and invisible are never counted as connected friends", () => {
        expect(asPresence("invisible")).toBeUndefined();
        expect(asPresence("offline")).toBeUndefined();
        expect(asPresence("idle")).toBe("idle");
        expect(sortFriends([
            { id: "11", name: "Amy", status: "idle" },
            { id: "22", name: "Zed", status: "online" },
            { id: "33", name: "Bea", status: "online" },
        ]).map(friend => friend.id)).toEqual(["33", "22", "11"]);
    });

    test("preview never shows blocked, ephemeral, unsent, system or spoiler contents", () => {
        const row = (id: number, userId: string, extra = {}) => ({ id: String(id), author: { id: userId }, type: 0, content: "Text", ...extra });
        const source = [
            row(80, "11", { type: 21, content: "system" }),
            row(81, "12", { content: "blocked" }),
            row(82, "11", { flags: 64, content: "ephemeral" }),
            row(83, "11", { state: "SENDING", content: "unsent" }),
            row(84, "11", { type: 19, content: "Visible ||not visible|| <@999> end ||also private", attachments: [{ filename: "secret.jpg" }], timestamp: "2026-12-26T14:00:00.000Z" }),
        ];
        expect(readMessagePreview(source, "11", id => id !== "12")).toEqual([
            { id: "84", authorId: "11", text: "Visible ▰▰▰ … end ▰▰▰", isMine: true, attachments: 1, timestamp: 1798293600000 },
        ]);
        expect(source[4].content).toContain("not visible");
    });

    test("bounded previews never store source message handles and preserve chronology", () => {
        const rows = Array.from({ length: 80 }, (_, i) => ({ id: String(100 + i), author: { id: "11" }, type: 0, content: "x".repeat(9000) }));
        const output = readMessagePreview(rows, "12", () => true);
        expect(output).toHaveLength(12);
        expect(output[0].id).toBe("168");
        expect(output[11].id).toBe("179");
        expect(output[0].text).toHaveLength(200);
        expect(output[0].isMine).toBe(false);
    });

    test("real speaking flag changes exclude stream audio and absent events", () => {
        expect(speakerOn(0)).toBe(false);
        expect(speakerOn(2)).toBe(false);
        expect(speakerOn(3)).toBe(true);
        expect(speakerOn(true)).toBe(true);
        expect(speakerOn("1")).toBe(false);
    });
});
