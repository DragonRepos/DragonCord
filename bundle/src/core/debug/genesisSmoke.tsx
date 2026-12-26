/* Only compiled by the disposable QA branch's --test build; not part of the production artifact. */
import { getGenesisPreferences, getSavedGenesisPreferences } from "@core/ui/genesis/preferences";
import { awaitStorage, createFileBackend, useProxy } from "@core/vendetta/storage";
import { fetchTheme, getCurrentTheme, selectTheme, themes } from "@lib/addons/themes";
import { builtinThemeId } from "@lib/addons/themes/builtin";
import { getThemeFilePath, isThemeSupported } from "@lib/api/native/loader";
import { NativeClientInfoModule } from "@lib/api/native/modules";
import { settings } from "@lib/api/settings";
import { findByFilePath, findByProps } from "@metro";
import { afterRender, currentUserId } from "@plugins/common";
import { useState } from "react";
import { Pressable, StyleSheet, Text, View } from "react-native";

import { showTestScreen } from "./testScreens";

function report(kind: string, data: unknown) {
    console.log(`DRAGONCORD_TEST ${JSON.stringify({ kind, data })}`);
}

function patchable(path: string) {
    try {
        const module = findByFilePath(path);
        const restore = afterRender(module, "default", (_, element) => element);
        restore?.();
        return !!restore;
    } catch {
        return false;
    }
}

const Dashboard = () => require("@core/ui/genesis/Dashboard").default;
const Studio = () => require("@core/ui/settings/pages/DragonStudio").default;
const blueprintId = builtinThemeId("dragoncord");
let verification = 0;

function QAButton({ label, press }: { label: string; press: () => void; }) {
    return <Pressable accessibilityRole="button" accessibilityLabel={label} onPress={press} style={styles.button}>
        <Text style={styles.label}>{label}</Text>
    </Pressable>;
}

function CheckScreen() {
    useProxy(settings);
    const [page, setPage] = useState<"home" | "studio" | "closed">("closed");
    const DashboardComponent = Dashboard();
    const StudioComponent = Studio();
    const saved = getSavedGenesisPreferences();
    const close = () => setPage("closed");
    const verify = () => void (async () => {
        // Verify the live safe-mode gate, without leaving safe mode on or touching an external device.
        const previous = settings.safeMode;
        let safeModePaused = false;
        try {
            settings.safeMode = { ...previous, enabled: true };
            const effective = getGenesisPreferences();
            safeModePaused = !effective.enabled && !effective.motion && !effective.particles;
        } finally {
            if (previous === undefined) delete settings.safeMode;
            else settings.safeMode = previous;
        }
        const hostThemeFile = isThemeSupported()
            ? await createFileBackend(getThemeFilePath() || "theme.json").get() as { id?: string }
            : null;
        report("verified", {
            step: ++verification,
            accent: saved.accent,
            safeModePaused,
            account: currentUserId() == null ? "logged-out" : "unexpected",
            selectedTheme: getCurrentTheme()?.id ?? null,
            nativeThemeFile: hostThemeFile?.id ?? null,
        });
    })().catch(error => report("fatal", String(error)));
    return <View style={styles.container}>
        <View style={styles.controls}>
            <QAButton label="QA Dashboard" press={() => setPage("home")} />
            <QAButton label="QA Studio" press={() => setPage("studio")} />
            <QAButton label="QA Verify" press={verify} />
        </View>
        <View style={styles.content}>
            {page === "home" ? <DashboardComponent accountId="1111111111111111111" initialTab="home" close={close} />
                : page === "studio" ? <StudioComponent /> : <Text style={styles.label}>QA surface closed</Text>}
        </View>
    </View>;
}

const styles = StyleSheet.create({
    container: { flex: 1, backgroundColor: "#080d18" },
    controls: { flexDirection: "row", justifyContent: "space-around", zIndex: 2, backgroundColor: "#101e33" },
    button: { minHeight: 44, justifyContent: "center", paddingHorizontal: 8 },
    label: { color: "#f3f6fb", fontSize: 14 },
    content: { flex: 1 },
});

export function initGenesisSmoke() {
    setTimeout(() => {
        void (async () => {
            await awaitStorage(settings, themes);
            const client = NativeClientInfoModule.getConstants();
            const build = String(client.Build);
            if (build !== "357013") throw new Error(`Expected stock build 357013, received ${build}`);
            if (currentUserId() != null) throw new Error("QA must run signed out");
            settings.language = "en";
            const hostThemeSupported = isThemeSupported();
            if (hostThemeSupported && !getCurrentTheme()) {
                if (!themes[blueprintId]) await fetchTheme(blueprintId);
                await selectTheme(themes[blueprintId]);
            }
            report("env", { build, version: String(client.Version), loggedOut: true, hostThemeSupported });
            let audioActions = false;
            try {
                const audio = findByProps("toggleSelfMute", "toggleSelfDeaf");
                audioActions = typeof audio?.toggleSelfMute === "function" && typeof audio?.toggleSelfDeaf === "function";
            } catch { }
            report("host", {
                composerPatchable: patchable("modules/chat_input/native/ChatInput.tsx"),
                profileBannerPatchable: patchable("modules/user_profile/native/UserProfileBanner.tsx"),
                profileAvatarPatchable: patchable("modules/profile_customization/native/HeaderAvatar.tsx"),
                audioActions,
            });
            showTestScreen({ title: "Genesis runtime test", render: CheckScreen });
        })().catch(error => report("fatal", String(error)));
    }, 3500);
}
