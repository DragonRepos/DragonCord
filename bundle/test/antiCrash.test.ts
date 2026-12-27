import { describe, expect, jest, mock, test } from "bun:test";

import { SRC } from "./src";

let storageGate: Promise<void> | undefined;
const createdStorage = new Map<string, any>();
const noop = () => { };
const log = { log: noop, info: noop, warn: noop, error: noop, time: noop, trace: noop, verbose: noop };
mock.module(SRC + "core/i18n/index.ts", () => ({ tx: (s: string) => s, t: (s: string) => s }));
mock.module(SRC + "core/timings.ts", () => ({ recordPluginStart: noop }));
mock.module(SRC + "core/vendetta/storage.ts", () => ({
    createMMKVBackend: (key: string, value: any) => ({ key, value }),
    createStorage: ({ key, value }: any) => {
        if (!createdStorage.has(key)) createdStorage.set(key, { ...value });
        return createdStorage.get(key);
    },
    wrapSync: (value: any) => value,
    awaitStorage: () => storageGate ?? Promise.resolve(),
}));
mock.module(SRC + "lib/api/assets/index.ts", () => ({ findAssetId: () => 1 }));
mock.module(SRC + "lib/ui/toasts.ts", () => ({ showToast: noop }));
mock.module(SRC + "lib/utils/logger.ts", () => ({ createLogger: () => log }));

let stateHandler: ((state: string) => void) | undefined;
mock.module("react-native", () => ({
    AppState: {
        addEventListener: (_: string, fn: (state: string) => void) => {
            stateHandler = fn;
            return { remove: () => { stateHandler = undefined; } };
        }
    }
}));

let reloaded = 0, account: string | undefined, channel: string | null | undefined;
let selectedStorePresent = true, selectedGetterThrows = false;
let rtcGetterThrows = false, channelGetterThrows = false, reads = 0, joins = 0, channelLookups = 0;
let registrationThrows = false, commandThrows = false, rtcOnRegister = false;
const subscriptions = new Map<string, (event: any) => void>();
mock.module(SRC + "lib/api/native/modules/index.ts", () => ({ BundleUpdaterManager: { reload: () => { reloaded++; } } }));
mock.module(SRC + "plugins/common.tsx", () => ({
    getStore: (name: string) => {
        if (name === "UserStore") return { getCurrentUser: () => account ? { id: account } : null };
        if (name === "SelectedChannelStore") return selectedStorePresent ? { getVoiceChannelId: () => {
            if (selectedGetterThrows) throw new Error("host changed");
            return channel;
        } } : undefined;
        if (name === "RTCConnectionStore") return { getHostname: () => {
            if (rtcGetterThrows) throw new Error("RTC unavailable");
            return "test.invalid";
        } };
    },
    subscribe: (type: string, cb: (event: any) => void) => {
        if (registrationThrows) throw new Error("subscription unavailable");
        subscriptions.set(type, cb);
        if (rtcOnRegister && type === "RTC_CONNECTION_STATE") cb({ state: "RTC_CONNECTED" });
        return () => { subscriptions.delete(type); };
    },
}));
mock.module(SRC + "plugins/hooks.tsx", () => ({
    botMessage: noop,
    command: () => {
        if (commandThrows) throw new Error("command unavailable");
        return noop;
    },
    getChannel: () => { channelLookups++; return { name: "test channel" }; },
}));
mock.module(SRC + "plugins/shared/voice.ts", () => ({
    join: () => { joins++; },
    myVoiceChannel: () => {
        reads++;
        if (channelGetterThrows) throw new Error("voice host changed");
        return channel;
    },
}));

const { guardPluginEffect } = await import(SRC + "lib/utils/guardPluginEffect.ts");
const { isDragonCordPluginRunning, startDragonCordPlugin, stopDragonCordPlugin, onSettingChange } = await import(SRC + "plugins/api.ts");
const idleAutoRestart = (await import(SRC + "plugins/idleAutoRestart/index.ts")).default;
const voiceServerInfo = (await import(SRC + "plugins/voiceServerInfo/index.ts")).default;
const voiceRejoin = (await import(SRC + "plugins/voiceRejoin/index.ts")).default;
const flush = async () => { await Promise.resolve(); await Promise.resolve(); };
const ctx = (store: any) => {
    const cleanups: (() => unknown)[] = [];
    return {
        store, logger: log, cleanup(...fns: (() => unknown)[]) { cleanups.push(...fns); },
        stop() { cleanups.reverse().forEach(fn => fn()); }
    };
};

describe("fire-and-forget plugin effects", () => {
    test("synchronous and asynchronous failure, throwing thenable, and repeat cap", async () => {
        const spy = jest.spyOn(console, "error").mockImplementation(noop);
        try {
            let count = 0;
            const effect = guardPluginEffect("test effect", (kind: number) => {
                count++;
                if (kind === 1) throw new Error("sensitive test payload");
                if (kind === 2) return Promise.reject(new Error("sensitive test payload"));
                if (kind === 3) return { get then() { throw new Error("sensitive test payload"); } };
                return undefined;
            });
            for (const kind of [1, 2, 3, 1, 0]) expect(effect(kind)).toBeUndefined();
            await flush();
            expect(count).toBe(5);
            expect(spy).toHaveBeenCalledTimes(3);
            expect(JSON.stringify(spy.mock.calls)).not.toContain("sensitive test payload");
        } finally { spy.mockRestore(); }
    });

    test("an async setting callback cannot leak a rejection and stale callbacks stop", async () => {
        let listener: any;
        let calls = 0, removed = 0;
        const spy = jest.spyOn(console, "error").mockImplementation(noop);
        try {
            const stop = onSettingChange({
                [Symbol.for("vendetta.storage.emitter")]: {
                    on: (_: string, fn: Function) => { listener = fn; },
                    off: () => { removed++; }
                }
            }, async () => { calls++; throw new Error("async setting"); });
            listener("SET", { path: ["value"] });
            await flush();
            stop(); stop();
            listener("SET", { path: ["value"] });
            expect(calls).toBe(1);
            expect(removed).toBe(1);
            expect(spy).toHaveBeenCalledTimes(1);
        } finally { spy.mockRestore(); }
    });
});

describe("built-in lifecycle", () => {
    test("throwing store getter is a failed start, not a stale running marker", async () => {
        const spy = jest.spyOn(console, "error").mockImplementation(noop);
        try {
            const plugin = { id: "test.bad-store", name: "Test", get store() { throw new Error("store unavailable"); }, start: noop };
            await expect(startDragonCordPlugin(plugin as any)).rejects.toThrow("store unavailable");
            expect(isDragonCordPluginRunning(plugin.id)).toBe(false);
        } finally { spy.mockRestore(); }
    });

    test("disabled while storage was loading never runs start", async () => {
        let ready!: () => void;
        storageGate = new Promise<void>(resolve => { ready = resolve; });
        let starts = 0;
        const plugin = { id: "test.storage-race", name: "Test", store: {}, start: () => { starts++; } };
        try {
            const pending = startDragonCordPlugin(plugin as any);
            stopDragonCordPlugin(plugin as any);
            ready();
            await pending;
            expect(starts).toBe(0);
            expect(isDragonCordPluginRunning(plugin.id)).toBe(false);
        } finally { storageGate = undefined; }
    });

    test("async stop and rejecting disposer don't prevent remaining cleanup", async () => {
        const spy = jest.spyOn(console, "error").mockImplementation(noop);
        const order: number[] = [];
        const plugin = {
            id: "test.cleanup", name: "Test", store: {},
            start({ cleanup }: any) { cleanup(() => order.push(1), async () => { order.push(2); throw new Error("disposer"); }, () => order.push(3)); },
            async stop() { throw new Error("stop"); }
        };
        try {
            await startDragonCordPlugin(plugin as any);
            stopDragonCordPlugin(plugin as any);
            await flush();
            expect(order).toEqual([3, 2, 1]);
            expect(isDragonCordPluginRunning(plugin.id)).toBe(false);
            expect(spy).toHaveBeenCalledTimes(2);
        } finally { spy.mockRestore(); }
    });
});

describe("IdleAutoRestart", () => {
    function runCase(from: any, to: any, options: { noStoreAtStart?: boolean; noStoreAtEnd?: boolean; throwsAtStart?: boolean; throwsAtEnd?: boolean; accountSwitch?: boolean; duplicate?: boolean; short?: boolean; } = {}) {
        jest.useFakeTimers();
        const spy = jest.spyOn(console, "error").mockImplementation(noop);
        account = "123"; channel = from; reloaded = 0;
        selectedStorePresent = !options.noStoreAtStart; selectedGetterThrows = !!options.throwsAtStart;
        jest.setSystemTime(new Date(1_000_000));
        const context = ctx({ minutes: 60 });
        idleAutoRestart.start(context as any);
        try {
            const fire = stateHandler!;
            fire("background");
            channel = to;
            selectedGetterThrows = !!options.throwsAtEnd;
            selectedStorePresent = !options.noStoreAtEnd;
            if (options.accountSwitch) account = "456";
            if (options.duplicate) fire("background");
            jest.setSystemTime(new Date(1_000_000 + (options.short ? 10 : 70) * 60_000));
            fire("active");
            fire("active");
            const result = reloaded;
            context.stop();
            fire("background"); fire("active");
            expect(reloaded).toBe(result);
            return result;
        } finally {
            selectedStorePresent = true; selectedGetterThrows = false;
            spy.mockRestore(); jest.useRealTimers();
        }
    }

    test("normal known no-call behavior is preserved, once only", () => {
        expect(runCase(null, null)).toBe(1);
        expect(runCase(null, null, { short: true })).toBe(0);
    });
    test("previous call, dropped call, current call and duplicate events never reload", () => {
        expect(runCase("44", "44")).toBe(0);
        expect(runCase("44", null)).toBe(0);
        expect(runCase("44", null, { duplicate: true })).toBe(0);
        expect(runCase(null, "44")).toBe(0);
    });
    test("missing/throwing host or account switched is not evidence of no call", () => {
        expect(runCase(null, null, { noStoreAtStart: true })).toBe(0);
        expect(runCase(null, null, { noStoreAtEnd: true })).toBe(0);
        expect(runCase(null, null, { throwsAtStart: true })).toBe(0);
        expect(runCase(null, null, { throwsAtEnd: true })).toBe(0);
        expect(runCase(null, null, { accountSwitch: true })).toBe(0);
        expect(runCase(undefined, null)).toBe(0);
        expect(runCase(null, undefined)).toBe(0);
    });
});

describe("existing voice timers", () => {
    test("VoiceServerInfo drops subscription and pending timer if command registration fails", async () => {
        jest.useFakeTimers();
        const spy = jest.spyOn(console, "error").mockImplementation(noop);
        try {
            voiceServerInfo.store.notifyOnConnect = true;
            commandThrows = true;
            rtcOnRegister = true;
            rtcGetterThrows = true;
            await expect(startDragonCordPlugin(voiceServerInfo)).rejects.toThrow("command unavailable");
            expect(subscriptions.has("RTC_CONNECTION_STATE")).toBe(false);
            expect(isDragonCordPluginRunning(voiceServerInfo.id)).toBe(false);
            const before = spy.mock.calls.length;
            jest.advanceTimersByTime(60_000);
            expect(spy).toHaveBeenCalledTimes(before);
        } finally {
            commandThrows = false; rtcOnRegister = false; rtcGetterThrows = false;
            spy.mockRestore(); jest.useRealTimers();
        }
    });

    test("VoiceRejoin drops heartbeat and existing startup timer if subscription registration fails", async () => {
        jest.useFakeTimers();
        jest.setSystemTime(new Date(1_000_000));
        const spy = jest.spyOn(console, "error").mockImplementation(noop);
        const snapshot = createdStorage.get("DRAGONCORD_VOICE_REJOIN")!;
        try {
            channel = null; channelGetterThrows = false;
            snapshot.channelId = "44"; snapshot.at = Date.now();
            registrationThrows = true; reads = 0; joins = 0; channelLookups = 0;
            await expect(startDragonCordPlugin(voiceRejoin)).rejects.toThrow("subscription unavailable");
            expect(isDragonCordPluginRunning(voiceRejoin.id)).toBe(false);
            const before = reads;
            jest.advanceTimersByTime(60_000);
            expect(reads).toBe(before);
            expect(channelLookups).toBe(0);
            expect(joins).toBe(0);
        } finally {
            registrationThrows = false; delete snapshot.channelId; delete snapshot.at;
            spy.mockRestore(); jest.useRealTimers();
        }
    });
    test("VoiceServerInfo callback errors isolated and timer canceled on stop", () => {
        jest.useFakeTimers();
        const spy = jest.spyOn(console, "error").mockImplementation(noop);
        const context = ctx({ notifyOnConnect: true });
        try {
            rtcGetterThrows = true;
            voiceServerInfo.start(context as any);
            subscriptions.get("RTC_CONNECTION_STATE")!({ state: "RTC_CONNECTED" });
            jest.advanceTimersByTime(1600);
            expect(spy).toHaveBeenCalledTimes(1);
            subscriptions.get("RTC_CONNECTION_STATE")!({ state: "RTC_CONNECTED" });
            context.stop();
            jest.advanceTimersByTime(1600);
            expect(spy).toHaveBeenCalledTimes(1);
        } finally { rtcGetterThrows = false; spy.mockRestore(); jest.useRealTimers(); }
    });

    test("VoiceRejoin pending snapshot/heartbeat cannot run after stop, nor escape on host error", async () => {
        jest.useFakeTimers();
        const spy = jest.spyOn(console, "error").mockImplementation(noop);
        const context = ctx({ rejoinTimeout: 10, rejoinDelay: 3, applyOnlyToDms: false });
        try {
            channel = null; channelGetterThrows = false; reads = 0; joins = 0;
            await voiceRejoin.start(context as any);
            channelGetterThrows = true;
            subscriptions.get("VOICE_CHANNEL_SELECT")!({});
            jest.advanceTimersByTime(30001);
            expect(spy).toHaveBeenCalledTimes(2);
            subscriptions.get("VOICE_CHANNEL_SELECT")!({});
            const before = reads;
            context.stop();
            jest.advanceTimersByTime(60_000);
            expect(reads).toBe(before);
            expect(joins).toBe(0);
        } finally { channelGetterThrows = false; spy.mockRestore(); jest.useRealTimers(); }
    });
});
