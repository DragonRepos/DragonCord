import { isSafeMode, toggleSafeMode } from "@core/debug/safeMode";
import { t } from "@core/i18n";
import { getTimings } from "@core/timings";
import { DragonCordIcon } from "@core/ui/settings";
import { findAssetId } from "@lib/api/assets";
import { isFontSupported, isThemeSupported } from "@lib/api/native/loader";
import { openAlert } from "@lib/ui/alerts";
import { showToast } from "@lib/ui/toasts";
import { AlertActionButton, AlertActions, AlertModal } from "@metro/common/components";
import { type ComponentType, useEffect, useRef, useState } from "react";
import { Image, Text, useWindowDimensions, View } from "react-native";

import { DragonAction, DragonEntrance, DragonMetric, DragonSurface } from "./DragonUI";
import { collectDragonDiagnostics, dragonColors as c, recordPageTiming, timingNow, twoColumns } from "./model";

type PageModule = { default: ComponentType<any> };
type Navigation = { push: (target: string, params: { title: string; render: ComponentType<any> }) => void };

function reportFailure() {
    showToast(t("DragonCord could not open this page. Try again."), findAssetId("CircleXIcon-primary"));
}

export default function DragonCenter({ navigation, version }: { navigation: Navigation; version: string }) {
    const { width, fontScale } = useWindowDimensions();
    const compact = twoColumns(width - 62, fontScale);
    const safe = isSafeMode();
    const alive = useRef(true);
    const opening = useRef(false);
    const [busy, setBusy] = useState(false);
    useEffect(() => {
        alive.current = true;
        return () => { alive.current = false; };
    }, []);
    const snapshot = collectDragonDiagnostics(getTimings());

    // Keep host navigation's existing lazy import contract. Do not mount a suspended host page.
    async function open(title: string, load: () => Promise<PageModule>) {
        if (opening.current) return;
        opening.current = true;
        setBusy(true);
        const start = timingNow();
        try {
            const { default: render } = await load();
            if (!alive.current) return;
            recordPageTiming(title, start, timingNow());
            navigation.push("BUNNY_CUSTOM_PAGE", { title, render });
        } catch {
            if (alive.current) reportFailure();
        } finally {
            opening.current = false;
            if (alive.current) setBusy(false);
        }
    }

    function recovery() {
        openAlert("dragoncord-control-recovery", <AlertModal
            title={safe ? t("Leave safe mode?") : t("Restart in Safe Mode")}
            content={safe ? t("All add-ons will load normally.") : t("All add-ons will be turned off until you leave safe mode.")}
            actions={<AlertActions>
                <AlertActionButton
                    text={t("Reload now")}
                    variant="destructive"
                    onPress={() => void toggleSafeMode({ to: !safe }).catch(reportFailure)}
                />
                <AlertActionButton text={t("Cancel")} variant="secondary" />
            </AlertActions>}
        />);
    }

    return <DragonEntrance>
        <DragonSurface>
            <View style={{ backgroundColor: c.accentStrong, height: 3, width: 48, borderRadius: 3 }} />
            <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
                <Image accessibilityIgnoresInvertColors source={{ uri: DragonCordIcon }} style={{ width: 56, height: 56, borderRadius: 16 }} />
                <View style={{ flex: 1, gap: 3 }}>
                    <Text accessibilityRole="header" style={{ fontSize: 26, fontWeight: "800", color: c.text }}>DragonCord</Text>
                    <Text style={{ color: c.accent, fontSize: 12, fontWeight: "600" }}>{t("Control center")}</Text>
                </View>
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", alignItems: "center", gap: 8 }}>
                <View style={{ backgroundColor: c.panel, borderRadius: 12, paddingVertical: 6, paddingHorizontal: 10 }}>
                    <Text style={{ fontWeight: "700", color: safe ? c.warning : c.green }}>{safe ? t("Safe mode") : t("Normal mode")}</Text>
                </View>
                <Text style={{ color: c.muted, fontSize: 12, flexShrink: 1 }}>{version}</Text>
            </View>
            <View style={{ flexDirection: compact ? "row" : "column", gap: 9 }}>
                <DragonMetric label={t("Bundle startup")} value={snapshot.bundleMs == null ? t("Not measured") : `${snapshot.bundleMs} ms`} />
                <DragonMetric label={t("Measured plugin starts")} value={String(snapshot.pluginStarts)} />
            </View>
            <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
                <DragonAction compact={compact} title="DragonBoost" detail={t("Startup diagnostics")} disabled={busy} onPress={() => void open("DragonBoost", () => import("../settings/pages/DragonBoost"))} />
                <DragonAction compact={compact} title="DragonGuard" detail={t("Security")} disabled={busy} onPress={() => void open("DragonGuard", () => import("../settings/pages/Security"))} />
                <DragonAction compact={compact} title="DragonStore" detail={t("Plugins")} disabled={busy} onPress={() => void open("DragonStore", () => import("../settings/pages/Plugins"))} />
                {isThemeSupported() && <DragonAction compact={compact} title="DragonThemes" detail={t("Themes")} disabled={busy} onPress={() => void open("DragonThemes", () => import("../settings/pages/Themes"))} />}
                {isFontSupported() && <DragonAction compact={compact} title={t("Fonts")} detail={t("Appearance")} disabled={busy} onPress={() => void open(t("Fonts"), () => import("../settings/pages/Fonts"))} />}
                <DragonAction compact={compact} title="DragonRecovery" detail={safe ? t("Leave safe mode?") : t("Restart in Safe Mode")} disabled={busy} onPress={recovery} />
            </View>
        </DragonSurface>
    </DragonEntrance>;
}
