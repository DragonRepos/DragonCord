/*
 * DragonCord for Android
 * Copyright (c) 2026 rootpoi and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { t, tx } from "@core/i18n";
import { findAssetId } from "@lib/api/assets";
import { showToast } from "@lib/ui/toasts";
import { guardPluginEffect } from "@lib/utils/guardPluginEffect";

import { definePlugin } from "../api";
import { getStore, subscribe } from "../common";
import { botMessage, command } from "../hooks";

function voiceServerInfo() {
    const rtc = getStore("RTCConnectionStore");
    const host = rtc?.getHostname?.();
    if (!host) return undefined;
    const ping = rtc?.getAveragePing?.() ?? rtc?.getLastPing?.();
    return { host, ping: typeof ping === "number" ? Math.round(ping) : undefined };
}

export default definePlugin({
    id: "dragoncord.voice-server-info",
    name: "VoiceServerInfo",
    description: tx("Shows the Discord voice server you're connected to and its ping"),
    icon: "ServerIcon",
    tags: ["Voice", "Utility"],
    settings: {
        notifyOnConnect: { type: "boolean", label: tx("Tell me on connect"), description: tx("Show the voice relay address and location after connecting."), default: false },
    },
    start({ store, cleanup }) {
        const describe = () => {
            const info = voiceServerInfo();
            return info ? `${info.host}${info.ping != null ? ` · ${info.ping} ms` : ""}` : undefined;
        };
        let pending: ReturnType<typeof setTimeout> | undefined;
        let active = true;
        const notify = guardPluginEffect("VoiceServerInfo notification", () => {
            if (!active || !store.notifyOnConnect) return;
            const text = describe();
            if (text) showToast(text, findAssetId("ServerIcon"));
        });
        cleanup(() => {
            active = false;
            clearTimeout(pending);
        });
        if (!active) return;
        cleanup(subscribe("RTC_CONNECTION_STATE", ({ state }) => {
            if (!active) return;
            clearTimeout(pending);
            if (store.notifyOnConnect && state === "RTC_CONNECTED") pending = setTimeout(notify, 1500);
        }));
        cleanup(command({
            name: "voiceserver",
            description: tx("Show the voice server you're connected to (only you see it)"),
            run: (_, ctx) => void botMessage(ctx.channel.id, describe() ? `🔊 ${describe()}` : t("You're not connected to a voice channel.")),
        }));
    },
});
