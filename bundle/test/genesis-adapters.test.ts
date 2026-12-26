import { beforeEach, describe, expect, mock, test } from "bun:test";
import { resolve } from "node:path";

// For independent testing, GENESIS_BUNDLE can point to the working candidate bundle without editing it.
const SRC = resolve(process.env.GENESIS_BUNDLE ?? resolve(import.meta.dir, ".."), "src") + "/";
const me = "111", other = "222", peer = "333", awake = "444", invisible = "555";
const dmA = "666", dmB = "777", room = "888", server = "999", call = "101", secondCall = "102";
const stores: Record<string, any> = {};
const modules: Record<string, any> = {};
const loadedModules: Record<string, any> = {};
const users: Record<string, any> = {};
const channels: Record<string, any> = {};
const guilds: Record<string, any> = {};
const storage = { accounts: {} as Record<string, string[]> };
const listeners = new Map<string, Set<(payload: any) => void>>();
const cleanupEffects: (() => void)[] = [];
let mountEffects = false;
let refreshes = 0;
const mockEvent = (name: string, value: any) => listeners.get(name)?.forEach(listener => listener(value));
const fail = () => { throw new Error("host unavailable"); };
const storeNames = ["UserStore", "RelationshipStore", "PresenceStore", "PrivateChannelSortStore", "GuildStore", "ChannelStore", "SelectedChannelStore",
    "MessageStore", "TypingStore", "VoiceStateStore", "MediaEngineStore", "ProbeStore"];
for (const [index, name] of storeNames.entries()) {
    // Loaded Flux stores are stable objects; their snapshots (the methods in stores[name]) change every test.
    const api = new Proxy({}, { get: (_, property) => property === "getName" ? () => name : stores[name]?.[property] });
    loadedModules[100 + index] = { isInitialized: true, publicModule: { exports: { default: api } } };
}

mock.module(SRC + "core/i18n/index.ts", () => ({ t: (s: string) => s }));
mock.module(SRC + "core/vendetta/storage.ts", () => ({
    createMMKVBackend: () => ({}), createStorage: () => storage, wrapSync: (value: unknown) => value, useProxy: (value: unknown) => value,
    awaitStorage: async () => { },
}));
mock.module(SRC + "core/ui/genesis/preferences.ts", () => ({ getGenesisPreferences: () => ({ enabled: true }) }));
mock.module(SRC + "lib/api/assets/index.ts", () => ({ findAssetId: () => 1 }));
mock.module(SRC + "lib/ui/toasts.ts", () => ({ showToast: () => undefined }));
mock.module(SRC + "metro/index.ts", () => ({
    findByName: (name: string) => modules[name],
    findByProps: (...props: string[]) => Object.values(modules).find(m => m && props.every(prop => !!m[prop])),
}));
mock.module(SRC + "metro/internals/modules.ts", () => ({ metroModules: loadedModules }));
mock.module(SRC + "plugins/common.tsx", () => ({
    getStore: (name: string) => stores[name],
    moduleAt: (path: string) => modules[path],
    subscribe: (name: string, fn: (event: any) => void) => {
        const group = listeners.get(name) ?? new Set();
        group.add(fn);
        listeners.set(name, group);
        return () => group.delete(fn);
    },
}));
mock.module(SRC + "plugins/hooks.tsx", () => ({
    getChannel: (id: string) => channels[id], getGuild: (id: string) => guilds[id], getUser: (id: string) => users[id],
}));
mock.module("react", () => ({
    useEffect: (fn: () => (() => void) | void) => {
        if (!mountEffects) return;
        const cleanup = fn();
        if (cleanup) cleanupEffects.push(cleanup);
    },
    useReducer: () => [0, () => refreshes++],
    useState: (init: () => unknown) => [init(), () => undefined],
}));

const host = await import(SRC + "core/ui/genesis/host.ts");

beforeEach(() => {
    cleanupEffects.splice(0).forEach(fn => fn());
    for (const map of [stores, modules, users, channels, guilds]) for (const id of Object.keys(map)) delete map[id];
    for (const id of Object.keys(loadedModules)) if (Number(id) < 100) delete loadedModules[id];
    listeners.clear();
    storage.accounts = {};
    mountEffects = false;
    refreshes = 0;
});

function installStores() {
    stores.UserStore = { getCurrentUser: () => users[me], getUser: (id: string) => users[id] };
    users[me] = { id: me, username: "test-me" };
    users[other] = { id: other, username: "friend", avatar: "ABCD123abcd" };
    users[peer] = { id: peer, username: "peer", avatar: "invalid/url" };
    users[awake] = { id: awake, username: "awake" };
    users[invisible] = { id: invisible, username: "invisible" };
    stores.ChannelStore = { getChannel: (id: string) => channels[id] };
    channels[dmA] = { id: dmA, type: 1, recipients: [other] };
    channels[dmB] = { id: dmB, type: 3, name: "Group", recipients: [other, peer] };
    channels[room] = { id: room, type: 0, name: "Testing", guild_id: server };
    channels[call] = { id: call, type: 2, name: "Lounge", guild_id: server };
    guilds[server] = { id: server, name: "Test server", icon: "valid_hash_007" };
    stores.PresenceStore = { getStatus: (id: string) => ({ [other]: "online", [peer]: "dnd", [awake]: "idle", [invisible]: "invisible" }[id] ?? "offline") };
    stores.RelationshipStore = { getFriendIDs: () => [invisible, peer, awake, other, other], isBlocked: (id: string) => id === peer, isIgnored: (id: string) => id === awake };
    stores.PrivateChannelSortStore = { getPrivateChannelIds: () => [dmA, dmB] };
    stores.SelectedChannelStore = { getChannelId: () => room, getVoiceChannelId: () => call };
    stores.GuildStore = { getGuilds: () => guilds, getGuild: (id: string) => guilds[id] };
}

describe("Genesis adapters against unavailable or evolving host data", () => {
    test("safe empty views on signed-out or throwing stores, without synthetic active calls", () => {
        stores.UserStore = { getCurrentUser: fail };
        stores.SelectedChannelStore = { getChannelId: fail, getVoiceChannelId: fail };
        expect(host.currentAccount()).toBeUndefined();
        expect(host.useHomeData(me, true)).toEqual({ friends: [], dms: [], servers: [], me: undefined });
        expect(host.useChatPreview(me)).toEqual({ entries: [], typing: [] });
        const voice = host.useVoiceData(me);
        expect(voice.participants).toEqual([]);
        expect(voice.toggleMute).toBeUndefined();
        expect(voice.disconnect).toBeUndefined();
    });

    test("reads known friends and native DM order, and does not infer presence or use an external avatar URL", () => {
        installStores();
        const data = host.useHomeData(me, true);
        expect(data.friends.map((value: any) => value.id)).toEqual([other, awake, peer]);
        expect(data.friends[0].image).toMatch(/^https:\/\/cdn\.discordapp\.com\//);
        expect(data.friends[2].image).toBeUndefined();
        expect(data.dms.map((value: any) => value.id)).toEqual([dmA, dmB]);
        expect(data.servers[0].favorite).toBe(false);
    });

    test("DM session resumption keeps only active channels and tears down its session listeners", () => {
        installStores();
        const stop = host.trackSessionChannels();
        mockEvent("CHANNEL_SELECT", { channelId: dmB });
        expect(host.useHomeData(me, true).dms.map((item: any) => item.id)).toEqual([dmB, dmA]);
        stores.PrivateChannelSortStore.getPrivateChannelIds = () => [dmA];
        expect(host.useHomeData(me, true).dms.map((item: any) => item.id)).toEqual([dmA]);
        stop();
        expect(listeners.get("CHANNEL_SELECT")?.size).toBe(0);
        expect(listeners.get("LOGOUT")?.size).toBe(0);
    });

    test("favorites cannot be written for a different account or unknown server", async () => {
        installStores();
        await host.toggleFavorite(me, server);
        await host.toggleFavorite(other, server);
        await host.toggleFavorite(me, room);
        expect(storage.accounts).toEqual({ [me]: [server] });
        expect(host.useHomeData(me, true).servers[0].favorite).toBe(true);
        expect(host.useHomeData(other, true).servers[0].favorite).toBe(false);
    });

    test("cached chat and typing never expose blocked/ignored peers, spoilers or attachment URLs", () => {
        installStores();
        const visible = { id: "200", type: 0, author: { id: other }, content: "Visible ||not visible||", attachments: [{ url: "private" }] };
        const blocked = { id: "201", type: 0, author: { id: peer }, content: "blocked private", attachments: [] };
        const ignored = { id: "202", type: 0, author: { id: awake }, content: "ignored private", attachments: [] };
        stores.MessageStore = { getMessages: () => ({ toArray: () => [visible, blocked, ignored] }) };
        stores.TypingStore = { getTypingUsers: () => ({ [other]: 1, [peer]: 1, [awake]: 1 }) };
        const result = host.useChatPreview(me);
        expect(result.entries).toHaveLength(1);
        expect(result.entries[0]).toMatchObject({ text: "Visible ▰▰▰", attachments: 1 });
        expect(result.typing.map((item: any) => item.id)).toEqual([other]);
        expect(JSON.stringify(result)).not.toContain("private");
        channels[room].nsfw = true;
        expect(host.useChatPreview(me)).toEqual({ entries: [], typing: [] });
    });

    test("voice actions preserve receiver and refuse attempts after leaving a call", () => {
        installStores();
        const calls: string[] = [];
        stores.VoiceStateStore = { getVoiceStatesForChannel: () => new Map([[other, { selfMute: true }]]) };
        stores.MediaEngineStore = { isSelfMute: () => false, isSelfDeaf: () => true };
        const audio = { default: {
            label: "audio", toggleSelfMute() { calls.push(`${this.label}:mute`); }, toggleSelfDeaf() { calls.push(`${this.label}:deaf`); },
        } };
        const actions = { label: "voice", selectVoiceChannel: () => { }, disconnect() { calls.push(`${this.label}:leave`); } };
        modules["actions/AudioActionCreators.tsx"] = audio;
        modules.voice = actions;
        loadedModules[1] = { isInitialized: true, __filePath: "actions/AudioActionCreators.tsx", publicModule: { exports: audio } };
        loadedModules[2] = { isInitialized: true, publicModule: { exports: actions } };
        const voice = host.useVoiceData(me);
        expect(voice.participants.map((member: any) => [member.id, member.muted])).toEqual([[me, false], [other, true]]);
        voice.toggleMute?.();
        voice.toggleDeaf?.();
        voice.disconnect?.();
        expect(calls).toEqual(["audio:mute", "audio:deaf", "voice:leave"]);
        stores.SelectedChannelStore.getVoiceChannelId = () => secondCall;
        expect(voice.toggleMute).toThrow("Call changed");
        expect(voice.disconnect).toThrow("Call changed");
        expect(calls).toHaveLength(3);
    });

    test("no call control is fabricated when state reads fail", () => {
        installStores();
        stores.MediaEngineStore = { isSelfMute: fail, isSelfDeaf: fail };
        modules.audio = { toggleSelfMute: fail, toggleSelfDeaf: fail };
        const voice = host.useVoiceData(me);
        expect(voice.toggleMute).toBeUndefined();
        expect(voice.toggleDeaf).toBeUndefined();
    });

    test("debounced subscriptions coalesce changes and release both bindings and timer", async () => {
        mountEffects = true;
        const changes = new Set<() => void>();
        stores.ProbeStore = { addChangeListener: (fn: () => void) => changes.add(fn), removeChangeListener: (fn: () => void) => changes.delete(fn) };
        host.useHostChanges(["ProbeStore", "MissingStore"], ["PROBE"]);
        for (let i = 0; i < 10; i++) mockEvent("PROBE", {});
        await Bun.sleep(75);
        expect(refreshes).toBe(1);
        mockEvent("PROBE", {});
        cleanupEffects.splice(0).forEach(fn => fn());
        await Bun.sleep(75);
        expect(refreshes).toBe(1);
        expect(changes.size).toBe(0);
        expect(listeners.get("PROBE")?.size).toBe(0);
    });
});
