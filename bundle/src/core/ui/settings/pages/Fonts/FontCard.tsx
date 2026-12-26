import { Strings, t } from "@core/i18n";
import { CardWrapper } from "@core/ui/components/AddonCard";
import { showConfirmationAlert } from "@core/vendetta/alerts";
import { useProxy } from "@core/vendetta/storage";
import { FontDefinition, fonts, selectFont } from "@lib/addons/fonts";
import { findAssetId } from "@lib/api/assets";
import { BundleUpdaterManager } from "@lib/api/native/modules";
import { TextStyleSheet } from "@lib/ui/styles";
import { isAddonUrl } from "@lib/utils/addonUrl";
import { lazyDestructure } from "@lib/utils/lazy";
import { findByProps } from "@metro";
import { NavigationNative, tokens } from "@metro/common";
import { Button, Card, IconButton, Stack, Text } from "@metro/common/components";
import { useEffect, useState } from "react";
import { PixelRatio, StyleSheet, Text as NativeText, useColorScheme, View } from "react-native";
import { WebView } from "react-native-webview";

import FontEditor from "./FontEditor";
import { resolveFontPreview } from "./fontPreview";
import previewHtml from "./preview.html";

const { useToken } = lazyDestructure(() => findByProps("useToken"));

const styles = StyleSheet.create({
    full: {
        position: "absolute",
        top: 0,
        left: 0,
        width: "100%",
        height: "100%"
    },
    placeholder: { justifyContent: "center", alignItems: "center", padding: 8, minHeight: 64 },
});

const sample = "Lorem ipsum dolor sit amet, consectetur adipiscing elit, sed do eiusmod tempor incididunt ut labore et dolore magna aliqua.";

function PreviewMessage({ color, loading = false }: { color: string; loading?: boolean; }) {
    return <View style={styles.placeholder}>
        <NativeText style={{ color, textAlign: "center", fontSize: 14 }}>
            {loading ? t("Loading...") : t("Font preview unavailable")}
        </NativeText>
    </View>;
}

function FontPreviewWebView({ family, size, color }: { family: string; size: number; color: string; }) {
    const [status, setStatus] = useState<"loading" | "ready" | "failed">("loading");

    useEffect(() => {
        if (status !== "loading") return;
        const timeout = setTimeout(() => setStatus("failed"), 10_000);
        return () => clearTimeout(timeout);
    }, [status]);

    if (status === "failed") return <PreviewMessage color={color} />;

    const props = { family, size, color, text: sample };
    const html = previewHtml.replace("$$props", () => JSON.stringify(props).replace(/</g, "\\u003c"));
    return <View style={{ width: "100%", height: 64 }}>
        <WebView
            onMessage={event => {
                if (event.nativeEvent.data === "loaded") setStatus("ready");
                if (event.nativeEvent.data === "failed") setStatus("failed");
            }}
            onError={() => setStatus("failed")}
            onHttpError={() => setStatus("failed")}
            source={{ html }}
            javaScriptEnabled
            scrollEnabled={false}
            overScrollMode="never"
            showsHorizontalScrollIndicator={false}
            showsVerticalScrollIndicator={false}
            pointerEvents="none"
            style={[styles.full, { backgroundColor: "transparent", opacity: Number(status === "ready") }]}
        />
        {status === "loading" && <PreviewMessage color={color} loading />}
    </View>;
}

function FontPreview({ font }: { font: FontDefinition; }) {
    const resolvedColor = useToken(tokens.colors.TEXT_DEFAULT);
    const scheme = useColorScheme();
    const color = typeof resolvedColor === "string" ? resolvedColor : scheme === "light" ? "#202124" : "#F3F6FB";
    const { family, size } = resolveFontPreview(
        font.main,
        () => StyleSheet.flatten(TextStyleSheet["text-md/medium"]),
        PixelRatio.getFontScale(),
        isAddonUrl
    );

    // A missing face is not an error with the font itself: the card remains usable to apply/remove it.
    if (!family) return <PreviewMessage color={color} />;

    // Reset so loading an edited/replaced face cannot inherit the last WebView's ready state.
    return <FontPreviewWebView key={JSON.stringify([family, size, color])} family={family} size={size} color={color} />;
}

export default function FontCard({ item: font }: CardWrapper<FontDefinition>) {
    useProxy(fonts);

    const navigation = NavigationNative.useNavigation();
    const selected = fonts.__selected === font.name;

    return (
        <Card>
            <Stack spacing={16}>
                <View style={{ flexDirection: "row", alignItems: "center" }}>
                    <View>
                        <Text variant="heading-lg/semibold">
                            {font.name}
                        </Text>
                        {/* TODO: Text wrapping doesn't work well */}
                        {/* <Text color="text-muted" variant="text-sm/semibold">
                            {font.description}
                        </Text> */}
                    </View>
                    <View style={{ marginLeft: "auto" }}>
                        <Stack spacing={12} direction="horizontal">
                            <IconButton
                                onPress={() => {
                                    navigation.push("BUNNY_CUSTOM_PAGE", {
                                        title: t("Edit font"),
                                        render: () => <FontEditor name={font.name} />
                                    });
                                }}
                                size="sm"
                                variant="secondary"
                                disabled={selected}
                                icon={findAssetId("WrenchIcon")}
                            />
                            <Button
                                size="sm"
                                variant={selected ? "secondary" : "primary"}
                                text={selected ? t("Remove") : t("Apply")}
                                onPress={async () => {
                                    await selectFont(selected ? null : font.name);
                                    showConfirmationAlert({
                                        title: Strings.HOLD_UP,
                                        content: t("Reload Discord to apply changes?"),
                                        confirmText: Strings.RELOAD,
                                        cancelText: Strings.CANCEL,
                                        confirmColor: "red",
                                        onConfirm: BundleUpdaterManager.reload
                                    });
                                }}
                            />
                        </Stack>
                    </View>
                </View>
                <FontPreview font={font} />
            </Stack>
        </Card>
    );
}
