import { expect, jest, mock, test } from "bun:test";

import { SRC } from "./src";

let registered: ((payload: any) => void) | undefined;
let unregistered = 0;
const noop = () => { };
const dispatcher = {
    subscribe: (_: string, handler: (payload: any) => void) => { registered = handler; },
    unsubscribe: (_: string, handler: (payload: any) => void) => {
        if (registered === handler) registered = undefined;
        unregistered++;
    },
};
mock.module(SRC + "core/i18n/index.ts", () => ({ Strings: {} }));
mock.module(SRC + "lib/api/assets/index.ts", () => ({ findAssetId: noop }));
mock.module(SRC + "lib/api/flux/index.ts", () => ({ intercept: noop }));
mock.module(SRC + "lib/api/patcher.ts", () => ({ after: noop }));
mock.module(SRC + "lib/utils/index.ts", () => ({ findInReactTree: noop }));
mock.module(SRC + "metro/index.ts", () => ({ findByFilePath: noop, findByStoreName: noop }));
mock.module(SRC + "metro/common/index.ts", () => ({ FluxDispatcher: dispatcher }));
mock.module(SRC + "lib/ui/settings/index.tsx", () => ({ addSectionRow: noop }));

const { subscribe } = await import(SRC + "plugins/common.tsx");

test("actual DragonCord subscriber isolates its own async rejection and stale queued delivery", async () => {
    const spy = jest.spyOn(console, "error").mockImplementation(noop);
    let pluginCalls = 0, hostCalls = 0;
    try {
        const remove = subscribe("VOICE_STATE_UPDATES", async payload => {
            pluginCalls++;
            expect(payload).toEqual({ value: "private-test-value" });
            throw new Error("private-test-value");
        });
        const listener = registered!;
        listener({ value: "private-test-value" });
        // The next host handler is not wrapped and continues synchronously.
        hostCalls++;
        await Promise.resolve();
        await Promise.resolve();
        expect(spy).toHaveBeenCalledTimes(1);
        expect(JSON.stringify(spy.mock.calls)).not.toContain("private-test-value");
        remove(); remove();
        listener({ value: "different-payload-after-stop" });
        expect(pluginCalls).toBe(1);
        expect(hostCalls).toBe(1);
        expect(unregistered).toBe(1);
    } finally { spy.mockRestore(); }
});
