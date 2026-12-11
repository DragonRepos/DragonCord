import { isSafeMode, toggleSafeMode } from "@core/debug/safeMode";
import { getLanguage, LANGUAGES, Strings, t } from "@core/i18n";
import { DragonCordIcon } from "@core/ui/settings";
import About from "@core/ui/settings/pages/General/About";
import Backup from "@core/ui/settings/pages/General/Backup";
import Updates from "@core/ui/settings/pages/General/Updates";
import { useProxy } from "@core/vendetta/storage";
import { findAssetId } from "@lib/api/assets";
import { getDebugInfo } from "@lib/api/debug";
import { BundleUpdaterManager } from "@lib/api/native/modules";
import { settings } from "@lib/api/settings";
import { openAlert } from "@lib/ui/alerts";
import { DISCORD_SERVER, GITHUB } from "@lib/utils/constants";
import { openSafeLink } from "@lib/utils/externalLinks";
import { NavigationNative } from "@metro/common";
import { AlertActionButton, AlertActions, AlertModal, Stack, TableRadioGroup, TableRadioRow, TableRow, TableRowGroup, TableSwitchRow } from "@metro/common/components";
import { useEdgeInsets } from "@ui/insets";
import { AccessibilityInfo, Animated, Image, Pressable, ScrollView, View, Text as NativeText } from "react-native";
import { useEffect, useRef, useState } from "react";
import { getTimings } from "@core/timings";


export default function General() {
    useProxy(settings);

    const debugInfo = getDebugInfo();
    const navigation = NavigationNative.useNavigation();
    const { bottom } = useEdgeInsets();

    return (
        <ScrollView style={{ flex: 1 }} contentContainerStyle={{ paddingBottom: 38 + bottom }}>
            <Stack style={{ paddingVertical: 24, paddingHorizontal: 12 }} spacing={24}>
                <DragonCenter navigation={navigation} version={debugInfo.bunny.version} />
                <TableRowGroup title={Strings.INFO}>
                    <TableRow
                        label="DragonCord"
                        icon={<TableRow.Icon source={{ uri: DragonCordIcon }} />}
                        trailing={<TableRow.TrailingText text={debugInfo.bunny.version} />}
                    />
                    <TableRow
                        label={"Discord"}
                        icon={<TableRow.Icon source={findAssetId("ClydeIcon")!} />}
                        trailing={<TableRow.TrailingText text={`${debugInfo.discord.version} (${debugInfo.discord.build})`} />}
                    />
                    <TableRow
                        arrow
                        label={Strings.ABOUT}
                        icon={<TableRow.Icon source={findAssetId("CircleInformationIcon-primary")!} />}
                        onPress={() => navigation.push("BUNNY_CUSTOM_PAGE", {
                            title: Strings.ABOUT,
                            render: () => <About />,
                        })}
                    />
                </TableRowGroup>
                <Updates />
                <TableRadioGroup
                    title={t("Language")}
                    value={settings.language ?? "auto"}
                    onChange={(v: string) => settings.language = v as typeof settings.language}
                >
                    <TableRadioRow
                        label={t("Same as Discord")}
                        subLabel={LANGUAGES.find(l => l.code === getLanguage())?.nativeName}
                        value="auto"
                    />
                    {LANGUAGES.map(l => <TableRadioRow key={l.code} label={l.nativeName} value={l.code} />)}
                </TableRadioGroup>
                <Backup />
                <TableRowGroup title={t("Support DragonCord")}>
                    <TableRow
                        arrow={true}
                        label={t("Star on GitHub")}
                        subLabel={t("Free and open source, always")}
                        icon={<TableRow.Icon source={findAssetId("StarIcon")!} />}
                        onPress={() => void openSafeLink(GITHUB)}
                    />
                </TableRowGroup>
                <TableRowGroup title={Strings.LINKS}>
                    <TableRow
                        arrow={true}
                        label={Strings.DISCORD_SERVER}
                        icon={<TableRow.Icon source={findAssetId("ClydeIcon")!} />}
                        onPress={() => void openSafeLink(DISCORD_SERVER)}
                    />
                    <TableRow
                        arrow={true}
                        label={Strings.GITHUB}
                        icon={<TableRow.Icon source={findAssetId("img_account_sync_github_white")!} />}
                        onPress={() => void openSafeLink(GITHUB)}
                    />
                </TableRowGroup>
                <TableRowGroup title={Strings.ACTIONS}>
                    <TableRow
                        label={Strings.RELOAD_DISCORD}
                        icon={<TableRow.Icon source={findAssetId("RetryIcon")!} />}
                        onPress={() => BundleUpdaterManager.reload()}
                    />
                    <TableSwitchRow
                        label={Strings.SAFE_MODE}
                        subLabel={settings.safeMode?.enabled ? Strings.RELOAD_IN_NORMAL_MODE_DESC : Strings.RELOAD_IN_SAFE_MODE_DESC}
                        icon={<TableRow.Icon source={findAssetId("ShieldIcon")!} />}
                        value={isSafeMode()}
                        onValueChange={(to: boolean) => {
                            toggleSafeMode({ to, reload: false });
                            openAlert(
                                "bunny-reload-safe-mode",
                                <AlertModal
                                    title={Strings.MODAL_RELOAD_REQUIRED}
                                    content={!to ? t("All add-ons will load normally.") : t("All add-ons will be turned off until you leave safe mode.")}
                                    actions={<AlertActions>
                                        <AlertActionButton
                                            text={t("Reload now")}
                                            variant="destructive"
                                            onPress={() => BundleUpdaterManager.reload()}
                                        />
                                        <AlertActionButton text={t("Later")} variant="secondary" />
                                    </AlertActions>}
                                />
                            );
                        }}
                    />
                    <TableSwitchRow
                        label={Strings.DEVELOPER_SETTINGS}
                        icon={<TableRow.Icon source={findAssetId("WrenchIcon")!} />}
                        value={settings.developerSettings}
                        onValueChange={(v: boolean) => {
                            settings.developerSettings = v;
                        }}
                    />
                </TableRowGroup>
                <TableRowGroup title={Strings.MISCELLANEOUS}>
                    <TableSwitchRow
                        label={Strings.SETTINGS_ACTIVATE_DISCORD_EXPERIMENTS}
                        subLabel={Strings.SETTINGS_ACTIVATE_DISCORD_EXPERIMENTS_DESC}
                        icon={<TableRow.Icon source={findAssetId("WrenchIcon")!} />}
                        value={settings.enableDiscordDeveloperSettings}
                        onValueChange={(v: boolean) => {
                            settings.enableDiscordDeveloperSettings = v;
                        }}
                    />
                </TableRowGroup>
            </Stack>
        </ScrollView>
    );
}

function DragonCenter({ navigation, version }: { navigation: any; version: string }) {
    const entrance = useRef(new Animated.Value(1)).current;
    const [expanded, setExpanded] = useState(false);
    const [timings, setTimings] = useState(() => ({ ...getTimings(), plugins: { ...getTimings().plugins } }));
    useEffect(() => {
        let alive = true;
        let animation: Animated.CompositeAnimation | undefined;
        AccessibilityInfo.isReduceMotionEnabled().then(reduced => {
            if (!alive || reduced) return;
            entrance.setValue(0);
            animation = Animated.timing(entrance, { toValue: 1, duration: 260, useNativeDriver: true });
            animation.start();
        }).catch(() => {});
        return () => { alive = false; animation?.stop(); };
    }, [entrance]);
    const elapsed = timings.ready == null ? null : Math.max(0, timings.ready - timings.loaded);
    const ranked = Object.entries(timings.plugins).sort((a, b) => b[1] - a[1]).slice(0, 5);
    const open = (title: string, render: any) => navigation.push("BUNNY_CUSTOM_PAGE", { title, render });
    const tiles = [
        { name: "DragonGuard", detail: t("Security"), action: () => void import("../Security").then(({ default: Page }) => open("DragonGuard", Page)) },
        { name: "DragonStore", detail: t("Plugins"), action: () => void import("../Plugins").then(({ default: Page }) => open("DragonStore", Page)) },
        { name: "DragonBoost", detail: t("Startup diagnostics"), action: () => { setTimings({ ...getTimings(), plugins: { ...getTimings().plugins } }); setExpanded(v => !v); } },
        { name: "DragonThemes", detail: t("Themes"), action: () => void import("../Themes").then(({ default: Page }) => open("DragonThemes", Page)) },
        { name: "DragonRecovery", detail: t("Restart in Safe Mode"), action: () => toggleSafeMode({ to: true }) },
    ];
    return <Animated.View style={{ opacity: entrance, transform: [{ translateY: entrance.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }], backgroundColor: "#080D18", borderColor: "#254875", borderWidth: 1, borderRadius: 24, padding: 18, gap: 14 }}>
        <View style={{ flexDirection: "row", alignItems: "center", gap: 12 }}>
            <Image source={{ uri: DragonCordIcon }} style={{ width: 52, height: 52, borderRadius: 14 }} />
            <View style={{ flex: 1 }}>
                <NativeText style={{ color: "#F3F6FB", fontSize: 26, fontWeight: "800" }}>DragonCord</NativeText>
                <NativeText style={{ color: "#9CCBFF", fontSize: 11, letterSpacing: 2 }}>MOBILE / CONTROL CENTER</NativeText>
            </View>
        </View>
        <NativeText style={{ color: "#9CCBFF", fontSize: 12 }}>{version} · {isSafeMode() ? "SAFE MODE" : "NORMAL MODE"}</NativeText>
        <View style={{ flexDirection: "row", gap: 10 }}>
            {[["STARTUP", elapsed == null ? "—" : elapsed + " ms"], ["PLUGIN STARTS", String(Object.keys(timings.plugins).length)]].map(([label, value]) => <View key={label} style={{ flex: 1, padding: 12, borderRadius: 14, backgroundColor: "#101A2B" }}>
                <NativeText style={{ color: "#9CCBFF", fontSize: 10, letterSpacing: 1 }}>{label}</NativeText>
                <NativeText style={{ color: "#F3F6FB", fontSize: 19, fontWeight: "700" }}>{value}</NativeText>
            </View>)}
        </View>
        <View style={{ flexDirection: "row", flexWrap: "wrap", gap: 8 }}>
            {tiles.map(tile => <Pressable key={tile.name} accessibilityRole="button" onPress={tile.action} style={({ pressed }) => ({ flexBasis: "47%", flexGrow: 1, padding: 14, borderRadius: 15, backgroundColor: pressed ? "#192940" : "#101A2B", borderWidth: 1, borderColor: pressed ? "#619BFF" : "#254875" })}>
                <NativeText style={{ color: "#619BFF", fontSize: 16, fontWeight: "700" }}>{tile.name}</NativeText>
                <NativeText style={{ color: "#B7C7DF", fontSize: 12, marginTop: 4 }}>{tile.detail}</NativeText>
            </Pressable>)}
        </View>
        {expanded && <View style={{ gap: 8 }}>
            <NativeText style={{ color: "#9CCBFF", fontWeight: "700" }}>PLUGIN STARTUP / TOP 5</NativeText>
            {ranked.map(([id, ms]) => <View key={id} style={{ gap: 4 }}>
                <NativeText style={{ color: "#F3F6FB", fontSize: 12 }}>{id} · {ms} ms</NativeText>
                <View style={{ height: 4, backgroundColor: "#192940", borderRadius: 2 }}><View style={{ height: 4, width: (100 * ms / Math.max(1, ranked[0][1]) + "%") as `${number}%`, backgroundColor: "#397BFF", borderRadius: 2 }} /></View>
            </View>)}
            {!ranked.length && <NativeText style={{ color: "#B7C7DF" }}>No plugin timings recorded.</NativeText>}
        </View>}
    </Animated.View>;
}
