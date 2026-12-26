import { t } from "@core/i18n";
import { DragonBrandMark } from "@core/ui/dragon/DragonUI";
import {
    getSavedGenesisPreferences,
    saveGenesisPreferences,
} from "@core/ui/genesis/preferences";
import { useProxy } from "@core/vendetta/storage";
import { applyStudioTheme, getCurrentTheme, restoreThemeBeforeStudio, themes } from "@lib/addons/themes";
import { STUDIO_THEME_ID } from "@lib/addons/themes/builtin";
import { isFontSupported, isThemeSupported } from "@lib/api/native/loader";
import { settings } from "@lib/api/settings";
import { dragonColors as colors } from "@lib/ui/dragonPalette";
import {
    defaultGenesisPreferences,
    exportGenesisAppearance,
    genesisAlpha,
    genesisHex,
    type GenesisPalette,
    type GenesisPreferences,
    genesisRange,
    type GenesisTypeface,
    importGenesisAppearance,
    makeGenesisPalette,
    maxGenesisImportLength,
} from "@lib/ui/genesisStudio";
import { showToast } from "@lib/ui/toasts";
import { clipboard, NavigationNative } from "@metro/common";
import { type ReactNode, useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Platform, Pressable, ScrollView, StyleSheet, Switch, Text, TextInput, View } from "react-native";

type Preset = Pick<GenesisPreferences, "accent" | "background" | "border"> & { name: string };
const presets: Preset[] = [
    { name: "Genesis", accent: "#4b8dff", background: "#0a1020", border: "#406aa1" },
    { name: "Obsidian", accent: "#a7bdff", background: "#0b0c14", border: "#535f87" },
    { name: "Glacier", accent: "#57ddf4", background: "#081a24", border: "#407884" },
    { name: "Ultraviolet", accent: "#ab86ff", background: "#130e21", border: "#6b568f" },
];

function Action({ label, onPress, disabled = false, primary = false }: { label: string; onPress: () => void; disabled?: boolean; primary?: boolean }) {
    return <Pressable
        accessibilityLabel={label}
        accessibilityRole="button"
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [styles.action, primary && styles.primaryAction, (pressed || disabled) && styles.dimmed]}
    >
        <Text style={[styles.actionText, primary && styles.primaryText]}>{label}</Text>
    </Pressable>;
}

function Panel({ n, title, children }: { n: string; title: string; children: ReactNode }) {
    return <View style={styles.panel}>
        <View style={styles.panelHeading}>
            <Text accessible={false} style={styles.index}>{n}</Text>
            <Text accessibilityRole="header" style={styles.sectionTitle}>{title}</Text>
        </View>
        {children}
    </View>;
}

function ColorField({ label, value, onChange }: { label: string; value: string; onChange: (value: string) => void }) {
    const [input, setInput] = useState(value.toUpperCase());
    useEffect(() => setInput(value.toUpperCase()), [value]);
    const valid = genesisHex(input) != null;
    return <View style={styles.field}>
        <View pointerEvents="none" style={[styles.swatch, { backgroundColor: value }]} />
        <View style={styles.fieldLabel}><Text style={styles.label}>{label}</Text><Text style={styles.caption}>HEX</Text></View>
        <TextInput
            accessibilityLabel={label}
            autoCapitalize="characters"
            autoCorrect={false}
            onChangeText={text => {
                setInput(text);
                const next = genesisHex(text);
                if (next != null) onChange(next);
            }}
            onBlur={() => setInput(value.toUpperCase())}
            selectTextOnFocus
            maxLength={7}
            style={[styles.input, styles.hexInput, !valid && styles.invalid]}
            value={input}
        />
    </View>;
}

function Stepper({ label, value, onChange, min, max, step, format = String }: {
    label: string; value: number; onChange: (value: number) => void; min: number; max: number; step: number; format?: (n: number) => string;
}) {
    const change = (delta: number) => onChange(Math.max(min, Math.min(max, Number((value + delta).toFixed(2)))));
    return <View style={styles.field}>
        <Text style={styles.fieldTitle}>{label}</Text>
        <View style={styles.stepper}>
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("Decrease {name}", { name: label })}
                accessibilityState={{ disabled: value <= min }}
                disabled={value <= min}
                onPress={() => change(-step)}
                style={[styles.stepButton, value <= min && styles.dimmed]}
            ><Text accessible={false} style={styles.stepText}>−</Text></Pressable>
            <Text accessibilityLiveRegion="polite" style={styles.stepValue}>{format(value)}</Text>
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("Increase {name}", { name: label })}
                accessibilityState={{ disabled: value >= max }}
                disabled={value >= max}
                onPress={() => change(step)}
                style={[styles.stepButton, value >= max && styles.dimmed]}
            ><Text accessible={false} style={styles.stepText}>+</Text></Pressable>
        </View>
    </View>;
}

function Toggle({ label, detail, value, onChange, disabled }: { label: string; detail?: string; value: boolean; onChange: (value: boolean) => void; disabled?: boolean }) {
    return <View style={styles.field}>
        <View style={styles.fieldLabel}>
            <Text style={styles.label}>{label}</Text>
            {detail && <Text style={styles.caption}>{detail}</Text>}
        </View>
        <Switch
            accessibilityLabel={label}
            accessibilityHint={detail}
            disabled={disabled}
            onValueChange={onChange}
            trackColor={{ true: colors.accentStrong, false: colors.borderSubtle }}
            thumbColor={colors.text}
            value={value}
        />
    </View>;
}

/** Finite, user-triggered native-driver motion. Reduced motion, an unavailable API, or disable leaves it visible. */
function Preview({ palette: p, motion, particles, wallpaper }: { palette: GenesisPalette; motion: boolean; particles: boolean; wallpaper: boolean }) {
    const progress = useRef(new Animated.Value(1)).current;
    const active = useRef<Animated.CompositeAnimation>();
    const [reduced, setReduced] = useState<boolean>();
    const canAnimate = motion && reduced === false;
    const settled = () => {
        active.current?.stop();
        progress.setValue(1);
    };
    useEffect(() => {
        let alive = true;
        let sawEvent = false;
        let subscription: ReturnType<typeof AccessibilityInfo.addEventListener> | undefined;
        try {
            subscription = AccessibilityInfo.addEventListener?.("reduceMotionChanged", value => {
                if (!alive) return;
                sawEvent = true;
                setReduced(value);
            });
            AccessibilityInfo.isReduceMotionEnabled?.().then(value => {
                if (alive && !sawEvent) setReduced(value);
            }).catch(() => { /* An unresolved preference always keeps motion off. */ });
        } catch { /* Older React Native host. */ }
        return () => {
            alive = false;
            subscription?.remove?.();
        };
    }, []);
    useEffect(() => {
        if (!canAnimate) settled();
        return () => active.current?.stop();
    }, [canAnimate, progress]);
    const replay = () => {
        if (!canAnimate) return;
        active.current?.stop();
        progress.setValue(0);
        active.current = Animated.timing(progress, { toValue: 1, duration: 360, useNativeDriver: true });
        active.current.start();
    };
    const stroke = { borderColor: p.border, borderRadius: p.radius };
    const text = { color: p.text, fontFamily: p.fontFamily };
    const muted = { color: p.muted, fontFamily: p.fontFamily };
    return <View style={styles.previewGroup}>
        <View style={[styles.preview, stroke, { backgroundColor: p.background }]}>
            {wallpaper && <View pointerEvents="none" accessible={false} style={styles.previewEmblem}><DragonBrandMark size={124} /></View>}
            {particles && canAnimate && [0, 1, 2, 3].map(i => <Animated.View key={i} accessible={false} pointerEvents="none" style={[
                styles.particle,
                {
                    left: 18 + i * 19, top: 62 + (i % 2) * 84, backgroundColor: p.accent,
                    opacity: progress.interpolate({ inputRange: [0, 0.35, 1], outputRange: [0, 0.55, 0] }),
                    transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [0, -18 - i * 4] }) }],
                },
            ]} />)}
            <View style={styles.previewTop}>
                <DragonBrandMark size={34} />
                <View style={styles.fieldLabel}>
                    <Text style={[styles.previewTitle, text]}>GENESIS / 01</Text>
                    <Text style={[styles.caption, muted]}>{t("Live preview")}</Text>
                </View>
                <View accessible={false} style={[styles.signal, { backgroundColor: p.accent }]} />
            </View>
            <Animated.View style={[styles.previewMessages, canAnimate && {
                opacity: progress.interpolate({ inputRange: [0, 1], outputRange: [0.78, 1] }),
                transform: [{ translateY: progress.interpolate({ inputRange: [0, 1], outputRange: [12, 0] }) }],
            }]}>
                <View style={[styles.bubble, stroke, { backgroundColor: genesisAlpha(p.surface, p.panelOpacity) }]}>
                    <Text style={[styles.bubbleTag, { color: p.accent, fontFamily: p.fontFamily }]}>DRAGON</Text>
                    <Text style={[styles.bubbleText, text]}>{t("This is how your new DragonCord looks.")}</Text>
                </View>
                <View style={[styles.bubble, styles.rightBubble, stroke, { backgroundColor: genesisAlpha(p.surfaceHigh, p.panelOpacity) }]}>
                    <Text style={[styles.bubbleText, text]}>{t("Looks like home.")}</Text>
                </View>
            </Animated.View>
            <View style={[styles.previewDock, stroke, { backgroundColor: genesisAlpha(p.canvas, p.panelOpacity) }]}>
                {[0, 1, 2].map(n => <View key={n} accessible={false} style={[
                    styles.dockLine, n === 1 ? { backgroundColor: p.accent } : { backgroundColor: p.border },
                ]} />)}
            </View>
        </View>
        <Action label={t("Replay motion")} onPress={replay} disabled={!canAnimate} />
    </View>;
}

export default function DragonStudio() {
    useProxy(settings);
    useProxy(themes);
    const navigation = NavigationNative.useNavigation();
    const saved = useMemo(getSavedGenesisPreferences, [settings.genesis]);
    const [edits, setEdits] = useState<GenesisPreferences | null>(null);
    const draft = edits ?? saved;
    const [busy, setBusy] = useState(false);
    const inFlight = useRef(false);
    const [notice, setNotice] = useState<{ text: string; error?: boolean }>();
    const [showImport, setShowImport] = useState(false);
    const [payload, setPayload] = useState("");
    const preview = useMemo(() => makeGenesisPalette(draft, Platform.OS), [draft]);
    const safeMode = settings.safeMode?.enabled === true;
    const hostSupported = isThemeSupported();
    const hostSelected = getCurrentTheme()?.id === STUDIO_THEME_ID;
    const dirty = edits != null && JSON.stringify(edits) !== JSON.stringify(saved);
    const edit = (changes: Partial<GenesisPreferences>) => {
        if (inFlight.current) return;
        setEdits(previous => ({ ...(previous ?? saved), ...changes }));
        setNotice(undefined);
    };
    const run = async (action: () => Promise<void>, success: string) => {
        if (inFlight.current) return;
        inFlight.current = true;
        setBusy(true);
        setNotice(undefined);
        try {
            await action();
            setNotice({ text: success });
        } catch (e) {
            console.error("[DragonCord] Studio action failed", e);
            setNotice({ text: t("Couldn't complete the Studio change. Try again."), error: true });
        } finally {
            inFlight.current = false;
            setBusy(false);
        }
    };
    const apply = (applyHost: boolean) => void run(async () => {
        if (!safeMode && hostSupported && (applyHost || hostSelected)) await applyStudioTheme(draft);
        await saveGenesisPreferences(draft);
        setEdits(null);
    }, applyHost ? t("Studio colors applied to supported Discord screens.") : t("Genesis appearance saved."));
    const copy = () => {
        try {
            clipboard.setString(exportGenesisAppearance(draft));
            showToast.showCopyToClipboard();
            setNotice({ text: t("Appearance copied. It only contains your design choices.") });
        } catch { setNotice({ text: t("Couldn't complete the Studio change. Try again."), error: true }); }
    };
    const load = () => {
        const imported = importGenesisAppearance(payload, draft);
        if (!imported) {
            setNotice({ text: t("Paste a valid Studio appearance export."), error: true });
            return;
        }
        edit(imported);
        setShowImport(false);
        setPayload("");
        setNotice({ text: t("Imported into preview. Save to use it.") });
    };
    const openFonts = () => void run(async () => {
        const { default: render } = await import("../Fonts");
        navigation.push("BUNNY_CUSTOM_PAGE", { title: t("Fonts"), render });
    }, t("Fonts"));
    const typefaces: Array<[GenesisTypeface, string]> = [
        ["system", t("System")], ["compact", t("Compact")], ["mono", t("Monospace")],
    ];

    return <ScrollView
        style={styles.page}
        contentContainerStyle={styles.content}
        keyboardShouldPersistTaps="handled"
        keyboardDismissMode="on-drag"
    >
        <View style={styles.hero}>
            <View accessible={false} pointerEvents="none" style={styles.halo} />
            <View style={styles.heroTop}>
                <DragonBrandMark size={52} />
                <View style={styles.fieldLabel}>
                    <Text style={styles.kicker}>DRAGON LABS / GENESIS</Text>
                    <Text accessibilityRole="header" style={styles.name}>DragonUI Studio</Text>
                </View>
            </View>
            <Text style={styles.caption}>{t("Make Genesis yours. Preview each change before applying it.")}</Text>
            <View style={styles.statusRow}>
                <Text style={[styles.status, dirty && styles.pending]}>{dirty ? t("Unsaved") : t("Saved")}</Text>
                {hostSelected && <Text style={styles.status}>{t("Studio host theme active")}</Text>}
            </View>
        </View>
        <Preview
            palette={preview}
            motion={draft.motion && draft.enabled && !safeMode && settings.dragonMotion !== false}
            particles={draft.particles}
            wallpaper={draft.wallpaper}
        />

        <Panel n="01" title={t("Palette")}>
            <View style={styles.presets}>
                {presets.map(preset => {
                    const { name, accent, background, border } = preset;
                    const selected = draft.accent === accent && draft.background === background && draft.border === border;
                    return <Pressable
                        key={name}
                        accessibilityRole="radio"
                        accessibilityLabel={name}
                        accessibilityState={{ selected, checked: selected }}
                        onPress={() => edit({ accent, background, border })}
                        style={({ pressed }) => [styles.preset, { backgroundColor: background }, selected && styles.presetSelected, pressed && styles.dimmed]}
                    >
                        <View accessible={false} style={[styles.presetSwatch, { backgroundColor: accent, borderColor: border }]} />
                        <Text style={styles.label}>{name}</Text>
                    </Pressable>;
                })}
            </View>
            <ColorField label={t("Accent")} value={draft.accent} onChange={accent => edit({ accent })} />
            <ColorField label={t("Background")} value={draft.background} onChange={background => edit({ background })} />
            <ColorField label={t("Border")} value={draft.border} onChange={border => edit({ border })} />
            <Text style={styles.caption}>{t("Bright backgrounds are toned down to keep text readable.")}</Text>
        </Panel>

        <Panel n="02" title={t("Glass and typography")}>
            <Stepper label={t("Corner radius")} value={draft.radius} {...genesisRange.radius} onChange={radius => edit({ radius })} />
            <Stepper label={t("Panel opacity")} value={draft.panelOpacity} {...genesisRange.panelOpacity}
                format={n => `${Math.round(n * 100)}%`} onChange={panelOpacity => edit({ panelOpacity })} />
            <Toggle label={t("Dragon emblem wallpaper")} detail={t("Uses a built-in image, no download.")} value={draft.wallpaper}
                onChange={wallpaper => edit({ wallpaper })} />
            <Text style={styles.label}>{t("Genesis typeface")}</Text>
            <View style={styles.typefaces}>
                {typefaces.map(([id, label]) => {
                    const selected = draft.typeface === id;
                    return <Pressable key={id} accessibilityRole="radio" accessibilityState={{ selected, checked: selected }}
                        onPress={() => edit({ typeface: id })} style={[styles.action, selected && styles.presetSelected]}>
                        <Text style={styles.actionText}>{label}</Text>
                    </Pressable>;
                })}
            </View>
            {isFontSupported() && <Action label={t("Open Fonts for all of Discord")} onPress={openFonts} disabled={busy} />}
        </Panel>

        <Panel n="03" title={t("Motion and recovery")}>
            <Toggle label={t("Genesis surfaces")} detail={t("Turn off Genesis layouts without changing your theme.")} value={draft.enabled}
                onChange={enabled => edit({ enabled })} />
            <Toggle label={t("Motion")} detail={t("Always respects Reduce Motion on your device.")} value={draft.motion}
                onChange={motion => edit({ motion })} />
            <Toggle label={t("Profile particles")} value={draft.particles} disabled={!draft.motion}
                onChange={particles => edit({ particles })} />
            {!draft.enabled && <Text style={styles.caption}>{t("Genesis stays accessible from DragonCord settings.")}</Text>}
            {safeMode && <Text style={styles.caption}>{t("Safe Mode pauses Genesis and the host theme.")}</Text>}
        </Panel>

        <Panel n="04" title={t("Save and share")}>
            <Action label={t("Save Genesis appearance")} onPress={() => apply(false)} disabled={busy || !dirty} primary />
            {hostSupported && !hostSelected && <Action label={t("Apply colors across Discord")} disabled={busy || safeMode} onPress={() => apply(true)} />}
            {hostSupported && hostSelected && <Action label={t("Restore previous theme")} disabled={busy || safeMode}
                onPress={() => void run(restoreThemeBeforeStudio, t("Previous theme restored."))} />}
            <Text style={styles.caption}>{t("Colors carry across supported Discord screens. Shapes, motion and typeface apply to Genesis surfaces.")}</Text>
            <View style={styles.typefaces}>
                <Action label={t("Copy appearance")} onPress={copy} disabled={busy} />
                <Action label={t("Import appearance")} onPress={() => setShowImport(!showImport)} disabled={busy} />
                <Action label={t("Reset preview")} onPress={() => edit({ ...defaultGenesisPreferences })} disabled={busy} />
            </View>
            {showImport && <View style={styles.import}>
                <TextInput
                    accessibilityLabel={t("Studio appearance JSON")}
                    multiline autoCorrect={false} autoCapitalize="none" maxLength={maxGenesisImportLength}
                    value={payload} onChangeText={setPayload} placeholder={t("Paste your appearance here")} placeholderTextColor={colors.muted}
                    style={[styles.input, styles.importInput]}
                />
                <Action label={t("Load preview")} onPress={load} disabled={busy || !payload.trim()} />
            </View>}
            {notice && <Text accessibilityLiveRegion="polite" style={[styles.caption, { color: notice.error ? colors.warning : colors.green }]}>{notice.text}</Text>}
        </Panel>
    </ScrollView>;
}

const styles = StyleSheet.create({
    page: { flex: 1, backgroundColor: colors.canvas },
    content: { padding: 14, gap: 14, paddingBottom: 38 },
    hero: { padding: 16, gap: 10, overflow: "hidden", borderWidth: 1, borderColor: colors.border, borderRadius: 22, backgroundColor: colors.background },
    heroTop: { flexDirection: "row", gap: 12, alignItems: "center" },
    halo: { position: "absolute", right: -54, top: -100, width: 230, height: 230, borderWidth: 22, borderColor: "#2865e720", borderRadius: 120 },
    kicker: { color: colors.accent, fontSize: 10, fontWeight: "800", letterSpacing: 1.8 },
    name: { color: colors.text, fontSize: 27, fontWeight: "900" },
    statusRow: { flexDirection: "row", flexWrap: "wrap", alignItems: "flex-start", gap: 7 },
    status: { color: colors.green, fontWeight: "700", fontSize: 12, backgroundColor: "#18333f", paddingVertical: 5, paddingHorizontal: 9, borderRadius: 8 },
    pending: { color: colors.warning, backgroundColor: "#302b36" },
    panel: { padding: 14, gap: 10, borderWidth: 1, borderColor: colors.border, borderRadius: 18, backgroundColor: colors.background },
    panelHeading: { flexDirection: "row", alignItems: "center", gap: 10 },
    index: { color: colors.accent, borderWidth: 1, borderColor: colors.border, borderRadius: 7, minWidth: 33, padding: 5, textAlign: "center", fontSize: 12, fontWeight: "800", fontVariant: ["tabular-nums"] },
    sectionTitle: { flexShrink: 1, color: colors.text, fontWeight: "800", fontSize: 19 },
    caption: { color: colors.muted, fontSize: 13, lineHeight: 18 },
    label: { color: colors.text, fontWeight: "700", fontSize: 14 },
    field: { minHeight: 47, flexDirection: "row", alignItems: "center", gap: 8 },
    fieldLabel: { flex: 1, gap: 2 },
    fieldTitle: { flex: 1, color: colors.text, fontWeight: "700", fontSize: 14 },
    swatch: { width: 22, height: 22, borderRadius: 7, borderWidth: 1, borderColor: colors.borderStrong },
    input: { borderWidth: 1, borderColor: colors.border, borderRadius: 10, color: colors.text, backgroundColor: colors.canvas, padding: 8 },
    hexInput: { minWidth: 94, minHeight: 44, fontVariant: ["tabular-nums"], fontSize: 14 },
    invalid: { borderColor: colors.warning },
    presets: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
    preset: { flexGrow: 1, flexBasis: "43%", borderWidth: 1, borderColor: colors.borderSubtle, minHeight: 48, borderRadius: 12, flexDirection: "row", padding: 8, gap: 7, alignItems: "center" },
    presetSwatch: { width: 20, height: 20, borderRadius: 6, borderWidth: 1 },
    presetSelected: { borderColor: colors.accent, backgroundColor: colors.panelHigh },
    stepper: { flexDirection: "row", alignItems: "center", gap: 4 },
    stepButton: { width: 44, minHeight: 44, borderWidth: 1, borderColor: colors.border, borderRadius: 9, backgroundColor: colors.panel, justifyContent: "center" },
    stepText: { color: colors.accent, fontSize: 22, fontWeight: "700", textAlign: "center" },
    stepValue: { color: colors.text, minWidth: 43, textAlign: "center", fontWeight: "700", fontVariant: ["tabular-nums"] },
    action: { paddingVertical: 10, paddingHorizontal: 12, minHeight: 44, borderWidth: 1, borderColor: colors.border, borderRadius: 10, justifyContent: "center", backgroundColor: colors.panel },
    primaryAction: { borderColor: colors.accentStrong, backgroundColor: "#235cc5" },
    actionText: { color: colors.text, fontWeight: "700", fontSize: 14, textAlign: "center" },
    primaryText: { color: "#ffffff" },
    dimmed: { opacity: 0.62 },
    typefaces: { flexDirection: "row", flexWrap: "wrap", gap: 7 },
    import: { gap: 8 },
    importInput: { minHeight: 92, textAlignVertical: "top" },
    previewGroup: { gap: 7 },
    preview: { padding: 12, gap: 11, borderWidth: 1, overflow: "hidden" },
    previewEmblem: { position: "absolute", right: -8, bottom: 11, opacity: 0.16, transform: [{ rotate: "-12deg" }] },
    previewTop: { flexDirection: "row", alignItems: "center", gap: 9 },
    previewTitle: { fontWeight: "900", fontSize: 14, letterSpacing: 1.2 },
    signal: { width: 9, height: 9, borderRadius: 5, marginRight: 4 },
    previewMessages: { gap: 7 },
    bubble: { alignSelf: "flex-start", maxWidth: "90%", padding: 9, gap: 4, borderWidth: 1 },
    rightBubble: { alignSelf: "flex-end", minWidth: "40%" },
    bubbleTag: { fontSize: 10, fontWeight: "800", letterSpacing: 1 },
    bubbleText: { fontSize: 14, fontWeight: "500" },
    particle: { position: "absolute", width: 4, height: 4, borderRadius: 2 },
    previewDock: { minHeight: 27, borderWidth: 1, flexDirection: "row", gap: 14, alignItems: "center", justifyContent: "center" },
    dockLine: { width: 24, height: 3, borderRadius: 2 },
});
