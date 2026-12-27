/*
 * DragonCord for Android
 * Copyright (c) 2026 rootpoi and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

import { tx } from "@core/i18n";
import { BundleUpdaterManager } from "@lib/api/native/modules";
import { guardPluginEffect } from "@lib/utils/guardPluginEffect";
import { AppState } from "react-native";

import { definePlugin } from "../api";
import { getStore } from "../common";

// An absent store isn't proof that there is no call, and a different account should never inherit a restart.
function idleAccount(): string | undefined {
    const account = getStore("UserStore")?.getCurrentUser?.()?.id;
    const channels = getStore("SelectedChannelStore");
    if (typeof account !== "string" || !account || typeof channels?.getVoiceChannelId !== "function") return;
    // A null channel is explicit; undefined may also mean host state has not loaded.
    if (channels.getVoiceChannelId() === null) return account;
}

export default definePlugin({
    id: "dragoncord.idle-auto-restart",
    name: "IdleAutoRestart",
    description: tx("Reloads Discord when you come back after leaving it in the background for a while, so it starts fresh, but never during a call"),
    icon: "RetryIcon",
    tags: ["Utility"],
    settings: {
        minutes: { type: "number", label: tx("After (minutes)"), default: 60, min: 5, max: 1440 },
    },
    start({ store, cleanup }) {
        let away: { at: number; account?: string; } | undefined;
        let stopped = false;
        const onChange = guardPluginEffect("IdleAutoRestart AppState listener", (state: string) => {
            if (stopped) return;
            if (state === "background") {
                // Record the transition before reading host data. A throwing or unknown host leaves it blocked.
                const previous = away;
                const record: { at: number; account?: string; } = away = { at: previous?.at ?? Date.now() };
                const account = idleAccount();
                // Duplicate background events must never erase the evidence of a call or missing host.
                if (!previous || previous.account === account) record.account = account;
            } else if (state === "active" && away) {
                const { at, account } = away;
                away = undefined;
                // If a call was active before we left, do not reload on return, even if it has since dropped.
                if (account && Date.now() - at >= store.minutes * 60_000 && idleAccount() === account) BundleUpdaterManager.reload();
            }
        });
        cleanup(() => {
            stopped = true;
            away = undefined;
        });
        if (stopped) return;
        const subscription = AppState.addEventListener("change", onChange);
        cleanup(() => subscription.remove());
    },
});
