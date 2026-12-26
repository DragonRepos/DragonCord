import { t } from "@core/i18n";
import { getTimings } from "@core/timings";
import { DragonAction, DragonEntrance, DragonMetric, DragonMotionScope, DragonPageHeader, DragonSurface, DragonTimingRow } from "@core/ui/dragon/DragonUI";
import { collectDragonDiagnostics, dragonColors as c, readPageTiming, twoColumns } from "@core/ui/dragon/model";
import { useEdgeInsets } from "@ui/insets";
import { useState } from "react";
import { ScrollView, Text, useWindowDimensions, View } from "react-native";

const readSnapshot = () => ({ ...collectDragonDiagnostics(getTimings()), page: readPageTiming() });

/** DragonBoost records only work DragonCord actually timed. It never simulates native performance values. */
export default function DragonBoost() {
    const [snapshot, setSnapshot] = useState(readSnapshot);
    const { width, fontScale } = useWindowDimensions();
    const { bottom } = useEdgeInsets();
    const compact = twoColumns(width - 60, fontScale);
    return <DragonMotionScope>
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ padding: 12, paddingBottom: 38 + bottom, gap: 12 }}>
            <DragonEntrance>
                <DragonPageHeader title="DragonBoost" eyebrow="DRAGONCORD" subtitle={t("Startup diagnostics")} />
            </DragonEntrance>
            <DragonEntrance phase={1}>
                <DragonSurface>
                    <View style={{ flexDirection: compact ? "row" : "column", gap: 8 }}>
                        <DragonMetric label={t("Bundle startup")} value={snapshot.bundleMs == null ? t("Not measured") : `${snapshot.bundleMs} ms`} />
                        <DragonMetric label={t("Measured plugin starts")} value={String(snapshot.pluginStarts)} />
                    </View>
                    <Text style={{ color: c.muted, fontSize: 13, lineHeight: 20 }}>{t("Timing starts when DragonCord code runs, not when Android opens the app. Startup phases can overlap.")}</Text>
                    {snapshot.page && <DragonMetric
                        label={t("Last control center page module")}
                        value={`${snapshot.page.ms} ms`}
                        detail={snapshot.page.name}
                    />}
                    <DragonAction title={t("Refresh diagnostics")} onPress={() => setSnapshot(readSnapshot())} />
                </DragonSurface>
            </DragonEntrance>
            <DragonSurface>
                <Text accessibilityRole="header" style={{ fontSize: 17, fontWeight: "700", color: c.text }}>{t("Startup phases")}</Text>
                {snapshot.steps.map(item => <DragonTimingRow key={item.name} label={item.name} value={`${item.ms} ms`} relative={item.relative} />)}
                {!snapshot.steps.length && <Text style={{ color: c.muted }}>{t("No startup phases recorded.")}</Text>}
            </DragonSurface>
            <DragonSurface>
                <Text accessibilityRole="header" style={{ fontSize: 17, fontWeight: "700", color: c.text }}>{t("Slowest measured plugin starts")}</Text>
                {snapshot.plugins.map(item => <DragonTimingRow key={item.name} label={item.name} value={`${item.ms} ms`} relative={item.relative} />)}
                {!snapshot.plugins.length && <Text style={{ color: c.muted }}>{t("No plugin timings recorded.")}</Text>}
            </DragonSurface>
            <DragonSurface>
                <Text accessibilityRole="header" style={{ fontSize: 17, fontWeight: "700", color: c.text }}>{t("Device performance")}</Text>
                <Text style={{ color: c.warning, fontSize: 13, lineHeight: 20 }}>{t("Cold app launch, RAM, CPU and FPS are not measured by this bundle.")}</Text>
                <Text style={{ color: c.muted, fontSize: 13, lineHeight: 20 }}>{t("Use a device profiler for these metrics. This page does not run a background poller.")}</Text>
            </DragonSurface>
        </ScrollView>
    </DragonMotionScope>;
}
