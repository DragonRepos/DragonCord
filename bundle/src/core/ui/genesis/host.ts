import { t } from "@core/i18n";
import { awaitStorage, createMMKVBackend, createStorage, useProxy, wrapSync } from "@core/vendetta/storage";
import { findByName, findByProps } from "@metro";
import { metroModules } from "@metro/internals/modules";
import { subscribe } from "@plugins/common";
import { useEffect, useReducer, useState } from "react";

import { asPresence, changeFavorite, distinctIds, favoriteIds, HOME_DMS, type Presence, readMessagePreview, recentIds, sortFriends, speakerOn, validId, VOICE_PARTICIPANTS } from "./model";
import { getGenesisPreferences } from "./preferences";

let favorites: { accounts: Record<string, string[]>; } | undefined;
const favoritesStorage = () => favorites ??= wrapSync(createStorage<{ accounts: Record<string, string[]>; }>(
    createMMKVBackend("DRAGONCORD_GENESIS_HOME", { accounts: {} })
));
const recentLocal = new Map<string, string[]>();
const noEvents: readonly string[] = [];
const loadedStores = new Map<string, any>();
const lastMiss = new Map<string, number>();
const actionsPath = "actions/AudioActionCreators.tsx";
const matchesStore = (value: any, name: string) => typeof value?.getName === "function" && value.getName.length === 0 && optional(() => value.getName()) === name;

function getStore(name: string) {
    if (loadedStores.has(name)) return loadedStores.get(name);
    if (Date.now() - (lastMiss.get(name) ?? 0) < 400) return undefined;
    // Do not call a full Metro discovery which can require thousands of Discord modules on an unknown host.
    for (const id in metroModules) {
        const module = metroModules[id];
        if (!module?.isInitialized || module.hasError) continue;
        const { exports } = module.publicModule;
        const value = optional(() => exports?.default);
        const match = matchesStore(value, name) ? value : matchesStore(exports, name) ? exports : undefined;
        if (match) {
            loadedStores.set(name, match);
            lastMiss.delete(name);
            return match;
        }
    }
    lastMiss.set(name, Date.now());
    return undefined;
}

const getChannel = (id: string) => getStore("ChannelStore")?.getChannel?.(id);
const getGuild = (id: string) => getStore("GuildStore")?.getGuild?.(id);
const getUser = (id: string) => getStore("UserStore")?.getUser?.(id);

/** Hosts have changed method names across releases. Unknown data is invisible, not simulated. */
export function optional<T>(read: () => T): T | undefined {
    try {
        return read();
    } catch {
        return undefined;
    }
}

export function currentAccount(): string | undefined {
    const id = optional(() => getStore("UserStore")?.getCurrentUser?.()?.id);
    return validId(id) ? id : undefined;
}

export function currentChannel(): string | undefined {
    const id = optional(() => getStore("SelectedChannelStore")?.getChannelId?.());
    return validId(id) ? id : undefined;
}

export function currentVoice(): string | undefined {
    const id = optional(() => getStore("SelectedChannelStore")?.getVoiceChannelId?.());
    return validId(id) ? id : undefined;
}

export function useHostChanges(stores: readonly string[], events: readonly string[] = noEvents) {
    const [, refresh] = useReducer(n => n + 1, 0);
    useEffect(() => {
        let alive = true;
        let timer: ReturnType<typeof setTimeout> | undefined;
        const schedule = () => {
            if (!alive || timer != null) return;
            timer = setTimeout(() => {
                timer = undefined;
                if (alive) refresh();
            }, 45);
        };
        const cleanups: (() => unknown)[] = events.map(event => optional(() => subscribe(event, schedule))).filter((u): u is () => void => !!u);
        for (const storeName of stores) {
            const store = optional(() => getStore(storeName));
            if (typeof store?.addChangeListener !== "function" || typeof store?.removeChangeListener !== "function") continue;
            try {
                store.addChangeListener(schedule);
                cleanups.push(() => store.removeChangeListener(schedule));
            } catch { /* Missing host store is not fatal. */ }
        }
        // Capture loading stores and actions which may have changed between the render and mounting.
        schedule();
        return () => {
            alive = false;
            clearTimeout(timer);
            for (const cleanup of cleanups) optional(cleanup);
        };
    }, [stores, events]);
}

const authStores = ["UserStore"] as const;
const authEvents = ["CONNECTION_OPEN", "CONNECTION_OPEN_SUPPLEMENTAL", "LOGOUT"] as const;
export function useAuthenticatedAccount() {
    useHostChanges(authStores, authEvents);
    return currentAccount();
}

function userName(user: any): string | undefined {
    const name = user?.globalName ?? user?.global_name ?? user?.username;
    return typeof name === "string" && name.trim() ? name : undefined;
}

export function userLabel(id: string) {
    return userName(optional(() => getUser(id))) ?? t("Unknown user");
}

function safeHash(value: unknown): value is string {
    return typeof value === "string" && /^[\da-z_]{8,70}$/i.test(value);
}

function avatarUrl(id: string, avatar: unknown): string | undefined {
    // The only network requests are static avatars/icons from Discord's own CDN, exactly as in the host.
    return validId(id) && safeHash(avatar) ? `https://cdn.discordapp.com/avatars/${id}/${avatar}.webp?size=128` : undefined;
}

export interface Person {
    id: string;
    name: string;
    handle?: string;
    image?: string;
    status?: Presence;
}

export function personFor(id: string): Person | undefined {
    if (!validId(id)) return undefined;
    const user = optional(() => getUser(id));
    const name = userName(user);
    if (!name) return undefined;
    return { id, name, handle: typeof user.username === "string" ? user.username : undefined,
        image: avatarUrl(id, user.avatar), status: asPresence(optional(() => getStore("PresenceStore")?.getStatus?.(id))) };
}

interface Destination { id: string; name: string; image?: string; }
interface ServerDestination extends Destination { favorite: boolean; }

function channelData(id: string): Destination | undefined {
    const channel = optional(() => getChannel(id));
    if (!channel) return undefined;
    const recipients = distinctIds(channel.recipients ?? [optional(() => channel.getRecipientId?.())], 6);
    const peers = recipients.map(personFor).filter((peer): peer is Person => !!peer);
    const name = typeof channel.name === "string" && channel.name.trim() ? channel.name : peers.map(({ name }) => name).join(", ");
    if (!name) return undefined;
    return { id, name: channel.guild_id ? `#${name}` : name, image: peers.length === 1 ? peers[0].image : undefined };
}

export function labelChannel(id: string) {
    return channelData(id)?.name ?? t("Conversation");
}

const homeStores = ["UserStore", "RelationshipStore", "PresenceStore", "PrivateChannelSortStore", "GuildStore", "ChannelStore"] as const;
const homeEvents = ["CHANNEL_SELECT", "PRESENCE_UPDATES", "RELATIONSHIP_ADD", "RELATIONSHIP_REMOVE"] as const;

export function useHomeData(accountId: string, includeServers: boolean) {
    useHostChanges(homeStores, homeEvents);
    const storage = useProxy(includeServers ? favoritesStorage() : undefined);
    const relationships = optional(() => getStore("RelationshipStore"));
    const privateSort = optional(() => getStore("PrivateChannelSortStore"));
    const channelStore = optional(() => getStore("ChannelStore"));
    const guildStore = optional(() => getStore("GuildStore"));
    const activeIds = optional(() => privateSort?.getPrivateChannelIds?.() ?? channelStore?.getPrivateChannelIds?.()
        ?? Object.keys(channelStore?.getMutablePrivateChannels?.() ?? {}));
    const online = sortFriends(distinctIds(optional(() => relationships?.getFriendIDs?.()), 1000).flatMap(id => {
        const person = personFor(id);
        return person?.status ? [{ ...person, status: person.status }] : [];
    }));
    const saved = favoriteIds(optional(() => storage?.accounts), accountId);
    const available = includeServers ? optional(() => guildStore?.getGuilds?.()) ?? {} : {};
    const serverIds = distinctIds([...saved, ...Object.keys(available).slice(0, 160)], 160);
    const servers: ServerDestination[] = serverIds.flatMap(id => {
        const guild = optional(() => getGuild(id));
        if (typeof guild?.name !== "string" || !guild.name.trim()) return [];
        const image = safeHash(guild.icon) ? `https://cdn.discordapp.com/icons/${id}/${guild.icon}.webp?size=96` : undefined;
        return [{ id, name: guild.name, image, favorite: saved.includes(id) }];
    });
    const friends = online.filter(friend => friend.id !== accountId);
    const dms = recentIds(recentLocal.get(accountId), activeIds).map(channelData).filter((channel): channel is Destination => !!channel);
    return { friends, dms, servers, me: personFor(accountId) };
}

export function trackSessionChannels() {
    const offSelect = subscribe("CHANNEL_SELECT", ({ channelId }) => {
        const accountId = currentAccount();
        if (!getGenesisPreferences().enabled || !accountId || !validId(channelId)) return;
        const channel = optional(() => getChannel(channelId));
        if (channel?.type !== 1 && channel?.type !== 3) return;
        // Session ordering only, no DM preview or message body is kept.
        recentLocal.set(accountId, distinctIds([channelId, ...(recentLocal.get(accountId) ?? [])], HOME_DMS));
        if (recentLocal.size > 4) recentLocal.delete(recentLocal.keys().next().value!);
    });
    const offLogout = subscribe("LOGOUT", () => recentLocal.clear());
    return () => {
        offSelect();
        offLogout();
        recentLocal.clear();
    };
}

export async function toggleFavorite(accountId: string, guildId: string) {
    const storage = favoritesStorage();
    await awaitStorage(storage);
    if (accountId !== currentAccount() || !optional(() => getGuild(guildId))) return;
    const next = changeFavorite(storage.accounts, accountId, guildId);
    if (next) storage.accounts = next;
}

export function openChannel(id: string) {
    const channel = optional(() => getChannel(id));
    const router = optional(() => findByProps("transitionToGuild"));
    if (!channel || typeof router?.transitionToGuild !== "function") throw new Error("Missing native channel route");
    return router.transitionToGuild(channel.guild_id ?? "@me", id);
}

export function openServer(id: string) {
    if (!optional(() => getGuild(id))) throw new Error("Missing server");
    const router = optional(() => findByProps("transitionToGuild"));
    if (typeof router?.transitionToGuild !== "function") throw new Error("Missing native guild route");
    return router.transitionToGuild(id);
}

export function openProfile(id: string) {
    if (!personFor(id)) throw new Error("Missing cached profile user");
    const sheet = optional(() => findByName("showUserProfileActionSheet"));
    if (typeof sheet === "function") return sheet({ userId: id });
    const router = optional(() => findByProps("showUserProfile"));
    if (typeof router?.showUserProfile !== "function") throw new Error("Missing native profile route");
    return router.showUserProfile({ userId: id });
}

export async function openStudio() {
    const ref = optional(() => findByProps("getRootNavigationRef")?.getRootNavigationRef?.());
    if (typeof ref?.navigate !== "function") throw new Error("Missing settings navigation");
    const { default: render } = await import("@core/ui/settings/pages/DragonStudio");
    ref.navigate("BUNNY_CUSTOM_PAGE", { title: "DragonUI Studio", render });
}

const chatStores = ["SelectedChannelStore", "ChannelStore", "MessageStore", "RelationshipStore", "TypingStore"] as const;
const chatEvents = ["CHANNEL_SELECT", "MESSAGE_CREATE", "MESSAGE_DELETE", "MESSAGE_UPDATE", "TYPING_START", "TYPING_STOP"] as const;

export function useChatPreview(accountId: string) {
    useHostChanges(chatStores, chatEvents);
    const channelId = currentChannel();
    const channel = channelId && optional(() => getChannel(channelId));
    if (!channelId || !channel || channel.nsfw === true || optional(() => channel.isNSFW?.()) === true) return { entries: [], typing: [] };
    const relationships = optional(() => getStore("RelationshipStore"));
    const canShow = (id: string) => id === accountId || optional(() => relationships?.isBlocked?.(id)) === false && optional(() => relationships?.isIgnored?.(id)) !== true;
    const rows = optional(() => {
        const list = getStore("MessageStore")?.getMessages?.(channelId);
        return Array.isArray(list?._array) ? list._array.slice(-40) : list?.toArray?.();
    });
    const users = optional(() => getStore("TypingStore")?.getTypingUsers?.(channelId));
    const typing = distinctIds(users && typeof users === "object" ? Object.keys(users) : [], 10).filter(id => id !== accountId && canShow(id)).map(personFor).filter((p): p is Person => !!p).slice(0, 3);
    return { id: channelId, channel: labelChannel(channelId), entries: readMessagePreview(rows, accountId, canShow), typing };
}

function findLoadedAction(...names: string[]) {
    for (const id in metroModules) {
        const module = metroModules[id];
        if (!module?.isInitialized || module.hasError) continue;
        const { exports } = module.publicModule;
        for (const candidate of [exports, exports?.default]) {
            if (candidate && names.every(key => typeof candidate[key] === "function")) return candidate;
        }
    }
}

let audioActions: any;
let voiceActions: any;
let nextAudioLookup = 0;
let nextVoiceLookup = 0;
function findAudioActions() {
    if (audioActions) return audioActions;
    if (Date.now() < nextAudioLookup) return undefined;
    nextAudioLookup = Date.now() + 1500;
    for (const id in metroModules) {
        const module = metroModules[id];
        if (!module?.isInitialized || module.hasError || module.__filePath !== actionsPath) continue;
        const e = module.publicModule.exports;
        if (typeof e?.toggleSelfMute === "function") return (audioActions = e);
        if (typeof e?.default?.toggleSelfMute === "function") return (audioActions = e.default);
    }
    return (audioActions = findLoadedAction("toggleSelfMute", "toggleSelfDeaf"));
}

function findVoiceActions() {
    if (voiceActions) return voiceActions;
    if (Date.now() < nextVoiceLookup) return undefined;
    nextVoiceLookup = Date.now() + 1500;
    return (voiceActions = findLoadedAction("selectVoiceChannel", "disconnect"));
}

const voiceStores = ["SelectedChannelStore", "VoiceStateStore", "MediaEngineStore", "UserStore"] as const;
const voiceEvents = ["VOICE_CHANNEL_SELECT", "VOICE_STATE_UPDATES", "AUDIO_TOGGLE_SELF_MUTE", "AUDIO_TOGGLE_SELF_DEAF"] as const;

export function useSpeaking(id: string | undefined) {
    const [active, setActive] = useState<ReadonlyMap<string, boolean>>(() => new Map());
    useEffect(() => {
        setActive(new Map());
        if (!id) return;
        const speakers = new Map<string, ReturnType<typeof setTimeout>>();
        const sync = () => setActive(new Map([...speakers.keys()].map(userId => [userId, true])));
        const stop = (userId: string) => {
            clearTimeout(speakers.get(userId));
            if (speakers.delete(userId)) sync();
        };
        const off = optional(() => subscribe("SPEAKING", ({ userId, speakingFlags, channelId }) => {
            if (!validId(userId) || channelId && channelId !== id) return;
            const on = speakerOn(speakingFlags);
            const wasOn = speakers.has(userId);
            if (!on) return stop(userId);
            if (!wasOn && speakers.size >= VOICE_PARTICIPANTS) return;
            clearTimeout(speakers.get(userId));
            speakers.set(userId, setTimeout(() => stop(userId), 10_000));
            if (!wasOn) sync();
        }));
        return () => {
            optional(() => off?.());
            for (const timer of speakers.values()) clearTimeout(timer);
        };
    }, [id]);
    return active;
}

export function useVoiceData(accountId: string) {
    useHostChanges(voiceStores, voiceEvents);
    const channelId = currentVoice();
    const speaking = useSpeaking(channelId);
    const data = channelId && optional(() => getStore("VoiceStateStore")?.getVoiceStatesForChannel?.(channelId));
    const memberStates: Record<string, any> = data instanceof Map ? Object.fromEntries(data) : Array.isArray(data)
        ? Object.fromEntries(data.flatMap(state => validId(state?.userId) ? [[state.userId, state]] : []))
        : data && typeof data === "object" ? data : {};
    const participants = channelId ? distinctIds([accountId, ...Object.keys(memberStates)], VOICE_PARTICIPANTS).map(id => ({
        ...personFor(id), id, name: userLabel(id), speaking: speaking.get(id) === true, muted: memberStates[id]?.selfMute === true || memberStates[id]?.mute === true,
    })) : [];
    const media = channelId ? optional(() => getStore("MediaEngineStore")) : undefined;
    const isMuted = optional(() => media?.isSelfMute?.());
    const isDeaf = optional(() => media?.isSelfDeaf?.());
    const muted = typeof isMuted === "boolean" ? isMuted : undefined;
    const deaf = typeof isDeaf === "boolean" ? isDeaf : undefined;
    const audio = channelId ? optional(() => findAudioActions()) : undefined;
    const voice = channelId ? optional(findVoiceActions) : undefined;
    const control = (fn: () => unknown) => () => {
        if (currentAccount() !== accountId || currentVoice() !== channelId) throw new Error("Call changed");
        return fn();
    };
    return {
        id: channelId, channel: channelId ? labelChannel(channelId) : undefined, participants, muted, deaf,
        toggleMute: muted !== undefined && typeof audio?.toggleSelfMute === "function" ? control(() => audio.toggleSelfMute()) : undefined,
        toggleDeaf: deaf !== undefined && typeof audio?.toggleSelfDeaf === "function" ? control(() => audio.toggleSelfDeaf()) : undefined,
        disconnect: typeof voice?.disconnect === "function" ? control(() => voice.disconnect()) : undefined,
    };
}
