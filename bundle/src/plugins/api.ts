/*
 * DragonCord for Android
 * Copyright (c) 2026 rootpoi and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { t, tx } from "@core/i18n";
import { recordPluginStart } from "@core/timings";
import { awaitStorage, createMMKVBackend, createStorage, wrapSync } from "@core/vendetta/storage";
import { findAssetId } from "@lib/api/assets";
import { showToast } from "@lib/ui/toasts";
import { guardPluginEffect } from "@lib/utils/guardPluginEffect";
import { createLogger, Logger } from "@lib/utils/logger";
import { redactSecrets } from "@lib/utils/redact";
import type { ComponentType } from "react";

export type SettingDef =
    | { type: "boolean"; label: string; description?: string; default: boolean; }
    | {
        type: "select"; label: string; description?: string; default: string; options: { label: string; value: string; }[];
        /** Where what the plugin sends goes, like which upload service: as for a string, never in a backup */
        sensitive?: boolean;
    }
    | { type: "number"; label: string; description?: string; default: number; min: number; max: number; }
    | {
        type: "string"; label: string; description?: string; default: string; placeholder?: string; multiline?: boolean;
        /**
         * A key, a password, or an address what the plugin sends or opens goes to, as DragonCord PC marks them: never in a
         * backup, and left as it is when one is restored, since a backup someone else made could point it elsewhere
         */
        sensitive?: boolean;
    };

export type SettingsSchema = Record<string, SettingDef>;

/** DragonCord PC's plugin tags that apply on mobile */
export const PLUGIN_TAGS = ["Appearance", "Chat", "Customisation", "Emotes", "Friends", "Fun", "Media", "Notifications", "Privacy", "Servers", "Utility", "Voice"] as const;
export type PluginTag = typeof PLUGIN_TAGS[number];

// The tags' labels, translated where the filters show them
void [tx("Appearance"), tx("Chat"), tx("Customisation"), tx("Emotes"), tx("Friends"), tx("Fun"), tx("Media"), tx("Notifications"), tx("Privacy"), tx("Servers"), tx("Utility"), tx("Voice")];

export type SettingsValues<S extends SettingsSchema> = {
    -readonly [K in keyof S]: S[K]["default"] extends boolean ? boolean : S[K]["default"] extends number ? number : string;
};

export interface PluginContext<S extends SettingsSchema> {
    /** The plugin's settings, saved as they change */
    store: SettingsValues<S>;
    logger: Logger;
    /** Registers functions to call when the plugin stops, such as unpatches */
    cleanup(...fns: Array<(() => unknown) | undefined | null | void>): void;
}

export interface DragonCordPluginDefinition<S extends SettingsSchema = SettingsSchema> {
    /** Stable ID, used for its settings: dragoncord.<name> */
    id: string;
    /** The plugin's name, the same as on DragonCord PC */
    name: string;
    /** English, marked with tx() so it is translated where it is shown */
    description: string;
    /** Position in DragonCord PC's list of popular plugins, which are listed first */
    popular?: number;
    /** Named asset shown next to the name */
    icon?: string;
    /** DragonCord PC's tags, for the plugin page's filters */
    tags?: PluginTag[];
    /** On until the user turns it off, also for those who had DragonCord before the plugin was added */
    enabledByDefault?: boolean;
    settings?: S;
    start(ctx: PluginContext<S>): void | Promise<void>;
    stop?(ctx: PluginContext<S>): void;
    /** Shown under the generated settings, for settings that need more than a row */
    SettingsComponent?: ComponentType<{ store: SettingsValues<S>; }>;
}

export interface DragonCordPlugin<S extends SettingsSchema = SettingsSchema> extends DragonCordPluginDefinition<S> {
    store: SettingsValues<S>;
    /** Set when the plugin failed to start, until it is started again */
    error?: unknown;
}

export function definePlugin<S extends SettingsSchema>(def: DragonCordPluginDefinition<S>): DragonCordPlugin<S> {
    const defaults = Object.fromEntries(Object.entries(def.settings ?? {}).map(([k, v]) => [k, v.default]));
    let store: SettingsValues<S> | undefined;
    // Opened the first time something reads it, so the settings of plugins that are off aren't loaded at startup
    Object.defineProperty(def, "store", {
        enumerable: true,
        get: () => store ??= wrapSync(createStorage<SettingsValues<S>>(createMMKVBackend(`DRAGONCORD_PLUGIN_${def.id}`, defaults))),
    });
    return def as DragonCordPlugin<S>;
}

/** Calls back with the setting's key whenever one of the store's settings changes, wherever it is changed from */
export function onSettingChange(store: object, cb: (key: string) => void) {
    const emitter = (store as any)[Symbol.for("vendetta.storage.emitter")];
    if (!emitter) return () => { };
    let active = true;
    const run = guardPluginEffect("setting listener", (_event: string, data: { path: string[]; }) => cb(data.path[0]));
    const listener = (_event: string, data: { path: string[]; }) => {
        if (active) run(_event, data);
    };
    emitter.on("SET", listener);
    return () => {
        if (!active) return;
        active = false;
        emitter.off("SET", listener);
    };
}

const running = new Map<string, Array<() => unknown>>();

export interface PluginLogEntry {
    level: "warn" | "error";
    message: string;
    time: number;
}

const MAX_LOG_ENTRIES = 20;
const pluginLogs = new Map<string, PluginLogEntry[]>();

/** The warnings and errors a plugin logged since the app started, newest last */
export const pluginLogsOf = (id: string): readonly PluginLogEntry[] => pluginLogs.get(id) ?? [];
export const allPluginLogs = () => Object.fromEntries(pluginLogs);

const describeArg = (arg: unknown) => {
    if (arg instanceof Error) return arg.message;
    if (typeof arg === "string") return arg;
    try {
        return JSON.stringify(arg);
    } catch {
        return String(arg);
    }
};

/** What's kept of a log line: its arguments as text, without the secrets in them */
export const describeLogLine = (args: unknown[]) => redactSecrets(args.map(describeArg).join(" ")).slice(0, 500);

/**
 * Discord's logger, which also keeps the plugin's warnings and errors: Discord's own doesn't hand them back, and a
 * plugin that can't find what it patches says so with a warning
 */
function pluginLogger(plugin: DragonCordPlugin): Logger {
    const base: Logger = createLogger(`DragonCord/${plugin.name}`);
    const keep = (level: PluginLogEntry["level"]) => (...args: unknown[]) => {
        base[level](...args);
        let list = pluginLogs.get(plugin.id);
        if (!list) pluginLogs.set(plugin.id, list = []);
        list.push({ level, message: describeLogLine(args), time: Date.now() });
        if (list.length > MAX_LOG_ENTRIES) list.shift();
    };
    return {
        log: (...args) => base.log(...args),
        info: (...args) => base.info(...args),
        time: (...args) => base.time(...args),
        trace: (...args) => base.trace(...args),
        verbose: (...args) => base.verbose(...args),
        warn: keep("warn"),
        error: keep("error"),
    };
}

/** Fills in settings added after the plugin's storage was first created */
async function loadStore(plugin: DragonCordPlugin, store: SettingsValues<any>, stopped: () => boolean) {
    await awaitStorage(store);
    if (stopped()) return;
    for (const [key, def] of Object.entries(plugin.settings ?? {})) {
        const value = store[key];
        if (value === undefined || typeof value !== typeof def.default) store[key] = def.default;
    }
}

function runCleanup(id: string, fn: () => unknown) {
    guardPluginEffect(`${id} cleanup`, fn)();
}

function runCleanups(id: string) {
    const fns = running.get(id);
    running.delete(id);
    // Last registered first, so patches stacked on each other come off in order
    for (const fn of fns?.reverse() ?? []) runCleanup(id, fn);
}

export async function startDragonCordPlugin(plugin: DragonCordPlugin) {
    if (running.has(plugin.id)) return;

    const cleanups: Array<() => unknown> = [];
    running.set(plugin.id, cleanups);
    // Turned off while it was still starting (waiting for its storage or the network): whatever it sets up from then
    // on is undone right away, so nothing keeps running for a plugin that shows as off
    const stopped = () => running.get(plugin.id) !== cleanups;
    try {
        const ctx: PluginContext<any> = {
            store: plugin.store,
            logger: pluginLogger(plugin),
            cleanup: (...fns) => {
                for (const fn of fns) {
                    if (typeof fn !== "function") continue;
                    if (stopped()) runCleanup(plugin.id, fn);
                    else cleanups.push(fn);
                }
            }
        };
        await loadStore(plugin, ctx.store, stopped);
        if (stopped()) return;
        // From after its storage loaded: all plugins load theirs at once, so that wait is shared, not this plugin's
        const started = Date.now();
        await plugin.start(ctx);
        if (stopped()) return;
        recordPluginStart(plugin.id, Date.now() - started);
        plugin.error = undefined;
    } catch (e) {
        console.error(`[DragonCord] ${plugin.name} failed to start`, e);
        // Nothing to report for a plugin that was turned off meanwhile
        if (stopped()) return;
        plugin.error = e;
        runCleanups(plugin.id);
        // The reason, so whoever sees it can tell us what failed
        const reason = String((e as Error)?.message ?? e).split("\n")[0].slice(0, 120);
        showToast(reason
            ? t("{name} couldn't start and was turned off: {reason}", { name: plugin.name, reason })
            : t("{name} couldn't start and was turned off", { name: plugin.name }), findAssetId("CircleXIcon-primary"));
        throw e;
    }
}

export function stopDragonCordPlugin(plugin: DragonCordPlugin) {
    guardPluginEffect(`${plugin.id} stop`, () => plugin.stop?.({
        store: plugin.store,
        logger: pluginLogger(plugin),
        cleanup: () => { }
    }))();
    runCleanups(plugin.id);
}

export function isDragonCordPluginRunning(id: string) {
    return running.has(id);
}
