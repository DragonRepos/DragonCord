import DragonCordIcon from "@assets/icons/dragoncord.png";
import { type GenesisPalette, getGenesisPalette, useGenesisPreferences } from "@core/ui/genesis/preferences";
import { genesisAlpha } from "@lib/ui/genesisStudio";
import { createContext, type ReactNode, useContext, useEffect, useMemo, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Image, Pressable, StyleSheet, Text, View } from "react-native";

import { dragonColors as blueprint, dragonMotion, motionWindow, shouldAnimate } from "./model";

const DragonMotionContext = createContext<{ allowed: boolean; progress: Animated.Value | null; }>({ allowed: false, progress: null });

const blueprintStyles = createDragonStyles(blueprint);
const DragonStyleContext = createContext(blueprintStyles);
let lastPalette: GenesisPalette | undefined;
let lastStyles = blueprintStyles;

function themedStyles(enabled: boolean) {
    if (!enabled) return blueprintStyles;
    const palette = getGenesisPalette();
    if (palette !== lastPalette) {
        const { accent, accentStrong, border, surface, surfaceHigh, background, muted, text } = palette;
        lastPalette = palette;
        lastStyles = createDragonStyles({
            ...blueprint,
            accent, accentStrong, border, background, muted, text,
            panel: genesisAlpha(surface, palette.panelOpacity),
            panelHigh: genesisAlpha(surfaceHigh, palette.panelOpacity),
            pressed: surfaceHigh,
            borderStrong: accent,
            borderSubtle: genesisAlpha(border, 0.72),
        }, palette);
    }
    return lastStyles;
}

/** One preference listener and one finite entrance signal per DragonCord panel group. */
export function DragonMotionScope({ children }: { children: ReactNode }) {
    const preferences = useGenesisPreferences();
    const requested = preferences.motion;
    const styles = themedStyles(preferences.enabled);
    const value = useRef(new Animated.Value(1)).current;
    const [allowed, setAllowed] = useState(false);

    useEffect(() => {
        let alive = true;
        let changeReceived = false;
        let animation: Animated.CompositeAnimation | undefined;
        const stop = () => {
            animation?.stop();
            value.setValue(1);
        };
        if (!requested) {
            setAllowed(false);
            stop();
            return;
        }

        let subscription: ReturnType<typeof AccessibilityInfo.addEventListener> | undefined;
        try {
            subscription = AccessibilityInfo.addEventListener?.("reduceMotionChanged", reduced => {
                if (!alive) return;
                changeReceived = true;
                setAllowed(shouldAnimate(requested, reduced));
                if (reduced) stop();
            });
            AccessibilityInfo.isReduceMotionEnabled?.().then(reduced => {
                if (!alive || changeReceived) return;
                const canAnimate = shouldAnimate(requested, reduced);
                setAllowed(canAnimate);
                if (!canAnimate) return;
                value.setValue(0);
                animation = Animated.timing(value, { toValue: 1, duration: dragonMotion.duration, useNativeDriver: true });
                animation.start();
            }).catch(() => { /* Keep visible and still when the host cannot report its preference. */ });
        } catch { /* Older hosts without the accessibility API remain static. */ }

        return () => {
            alive = false;
            subscription?.remove();
            stop();
        };
    }, [requested, value]);

    const motion = useMemo(() => ({ allowed: requested && allowed, progress: value }), [requested, allowed, value]);
    return <DragonStyleContext.Provider value={styles}>
        <DragonMotionContext.Provider value={motion}>{children}</DragonMotionContext.Provider>
    </DragonStyleContext.Provider>;
}

/** All stages share the scope's same native value rather than starting an animation for each card or row. */
export function DragonEntrance({ children, phase = 0 }: { children: ReactNode; phase?: number; }) {
    const { progress } = useContext(DragonMotionContext);
    if (!progress) return <View>{children}</View>;
    const [start, end] = motionWindow(phase);
    return <Animated.View style={{
        opacity: progress.interpolate({ inputRange: [start, end], outputRange: [dragonMotion.opacity, 1], extrapolate: "clamp" }),
        transform: [{ translateY: progress.interpolate({ inputRange: [start, end], outputRange: [dragonMotion.shift, 0], extrapolate: "clamp" }) }],
    }}>{children}</Animated.View>;
}

function CornerMark() {
    const styles = useContext(DragonStyleContext);
    return <View pointerEvents="none" accessible={false} style={styles.corner}>
        <View style={styles.cornerTop} />
        <View style={styles.cornerRight} />
    </View>;
}

export function DragonSurface({ children }: { children: ReactNode }) {
    const styles = useContext(DragonStyleContext);
    return <View style={styles.surface}>
        <CornerMark />
        {children}
    </View>;
}

/** Decorative frame around existing host groups. No host controls, callbacks or semantics are replaced. */
export function DragonSettingsFrame({ children }: { children: ReactNode }) {
    // These can be standalone around native settings groups, not just descendants of the panel scope.
    const styles = themedStyles(useGenesisPreferences().enabled);
    return <View style={styles.settingsFrame}>{children}</View>;
}

/** Direct image, not the host TableRow.Icon (which can flatten multicolor artwork into a tint). */
export function DragonBrandMark({ size = 56 }: { size?: number; }) {
    const styles = useContext(DragonStyleContext);
    return <View accessible={false} style={[styles.brandPlate, { width: size, height: size, borderRadius: size * 0.26 }]}>
        <Image accessible={false} accessibilityIgnoresInvertColors source={{ uri: DragonCordIcon }} style={{ width: size - 4, height: size - 4, borderRadius: size * 0.23 }} />
    </View>;
}

function DragonHeaderContent({ title, subtitle, eyebrow }: { title: string; subtitle?: string; eyebrow?: string }) {
    const styles = useContext(DragonStyleContext);
    return <DragonSurface>
        <View style={styles.headerRail}>
            <View style={styles.railLong} />
            <View style={styles.railShort} />
            <View style={styles.railTail} />
        </View>
        {eyebrow && <Text style={styles.eyebrow}>{eyebrow}</Text>}
        <Text accessibilityRole="header" style={styles.title}>{title}</Text>
        {subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
    </DragonSurface>;
}

export function DragonPageHeader(props: Parameters<typeof DragonHeaderContent>[0]) {
    const { progress } = useContext(DragonMotionContext);
    const surface = <DragonHeaderContent {...props} />;
    // Headers in virtualized screens can animate once without each list item doing any work.
    return progress ? surface : <DragonMotionScope><DragonEntrance>{surface}</DragonEntrance></DragonMotionScope>;
}

export function DragonMetric({ label, value, detail }: { label: string; value: string; detail?: string }) {
    const styles = useContext(DragonStyleContext);
    return <View style={styles.metric}>
        <View pointerEvents="none" accessible={false} style={styles.metricRail} />
        <Text style={styles.muted}>{label}</Text>
        <Text style={styles.metricValue}>{value}</Text>
        {detail && <Text style={styles.muted}>{detail}</Text>}
    </View>;
}

export function DragonAction({ title, detail, onPress, disabled = false, compact = false, icon, selected }: {
    title: string;
    detail?: string;
    onPress: () => void;
    disabled?: boolean;
    compact?: boolean;
    icon?: number;
    selected?: boolean;
}) {
    const { allowed } = useContext(DragonMotionContext);
    const styles = useContext(DragonStyleContext);
    const scale = useRef(new Animated.Value(1)).current;
    const active = useRef<Animated.CompositeAnimation>();
    const press = (down: boolean) => {
        active.current?.stop();
        if (!allowed || disabled) {
            scale.setValue(1);
            return;
        }
        active.current = Animated.timing(scale, {
            toValue: down ? dragonMotion.pressScale : 1,
            duration: dragonMotion.pressDuration,
            useNativeDriver: true
        });
        active.current.start();
    };
    useEffect(() => {
        if (!allowed || disabled) {
            active.current?.stop();
            scale.setValue(1);
        }
        return () => active.current?.stop();
    }, [allowed, disabled, scale]);

    return <Animated.View style={[compact ? styles.compact : styles.full, { transform: [{ scale: allowed ? scale : 1 }] }]}>
        <Pressable
            accessibilityRole={selected == null ? "button" : "radio"}
            accessibilityLabel={title}
            accessibilityHint={detail}
            accessibilityState={{ disabled, selected }}
            disabled={disabled}
            onPress={onPress}
            onPressIn={() => press(true)}
            onPressOut={() => press(false)}
            style={({ pressed }) => [styles.action, compact ? styles.actionCompact : styles.actionWide, selected && styles.selected, pressed && styles.pressed, disabled && styles.disabled]}
        >
            {(icon != null || compact) && <View accessible={false} style={styles.iconWell}>
                {icon != null ? <Image source={icon} style={styles.actionIcon} /> : <View style={styles.railShort} />}
            </View>}
            <View style={{ flex: compact ? undefined : 1, gap: 5, flexShrink: 1 }}>
                <Text style={styles.actionTitle}>{title}</Text>
                {detail && <Text style={styles.muted}>{detail}</Text>}
            </View>
            <Text accessible={false} style={[styles.chevron, compact && styles.compactChevron]}>{selected ? "✓" : "›"}</Text>
        </Pressable>
    </Animated.View>;
}

export function DragonTimingRow({ label, value, relative }: { label: string; value: string; relative: number }) {
    const styles = useContext(DragonStyleContext);
    const width = `${Math.round(Math.min(Math.max(0, Number.isFinite(relative) ? relative : 0), 1) * 100)}%` as `${number}%`;
    return <View style={{ gap: 5 }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
            <Text style={[styles.subtitle, { flex: 1 }]}>{label}</Text>
            <Text style={styles.muted}>{value}</Text>
        </View>
        <View accessible={false} style={styles.track}>
            <View style={[styles.trackFill, { width }]} />
        </View>
    </View>;
}

function createDragonStyles(c: Record<keyof typeof blueprint, string>, palette?: GenesisPalette) {
    const fontFamily = palette?.fontFamily;
    const radius = (fallback: number, inset: number) => palette ? Math.max(4, palette.radius - inset) : fallback;
    return StyleSheet.create({
        surface: { gap: 12, padding: 18, borderRadius: radius(20, 0), borderWidth: 1, borderColor: c.border, backgroundColor: c.background },
        settingsFrame: { padding: 6, borderRadius: radius(18, 0), borderWidth: 1, borderColor: c.border, backgroundColor: c.background },
        corner: { position: "absolute", right: 12, top: 12, width: 21, height: 21 },
        cornerTop: { height: 2, width: 18, alignSelf: "flex-end", backgroundColor: c.borderStrong, borderRadius: 1 },
        cornerRight: { height: 14, width: 2, alignSelf: "flex-end", backgroundColor: c.borderStrong, borderRadius: 1 },
        brandPlate: { backgroundColor: c.panelHigh, alignItems: "center", justifyContent: "center", borderWidth: 1, borderColor: c.border },
        headerRail: { flexDirection: "row", alignItems: "center", gap: 4 },
        railLong: { backgroundColor: c.accentStrong, height: 3, borderRadius: 2, width: 40 },
        railShort: { backgroundColor: c.borderStrong, height: 3, borderRadius: 2, width: 11 },
        railTail: { backgroundColor: c.border, height: 3, borderRadius: 2, width: 6 },
        eyebrow: { fontFamily, color: c.accent, fontSize: 11, letterSpacing: 1.4, fontWeight: "700" },
        title: { fontFamily, color: c.text, fontSize: 24, fontWeight: "800" },
        subtitle: { fontFamily, color: c.text, fontSize: 14, lineHeight: 20 },
        muted: { fontFamily, color: c.muted, fontSize: 12, lineHeight: 18 },
        metric: { backgroundColor: c.panel, borderRadius: radius(12, 6), borderWidth: 1, borderColor: c.borderSubtle, padding: 13, flex: 1, gap: 7, minHeight: 64 },
        metricRail: { backgroundColor: c.borderStrong, borderRadius: 1, height: 2, width: 20 },
        metricValue: { fontFamily, color: c.text, fontSize: 23, fontWeight: "800", fontVariant: ["tabular-nums"] },
        action: { backgroundColor: c.panel, borderWidth: 1, borderColor: c.border, padding: 13, borderRadius: radius(14, 4), minHeight: 70, gap: 9, flexGrow: 1 },
        actionCompact: { flexDirection: "column", alignItems: "flex-start", minHeight: 132, justifyContent: "flex-start" },
        actionWide: { flexDirection: "row", alignItems: "center" },
        compact: { flex: 1, flexBasis: "45%" },
        full: { width: "100%" },
        selected: { borderColor: c.borderStrong, backgroundColor: c.panelHigh },
        pressed: { borderColor: c.accent, backgroundColor: c.pressed },
        disabled: { opacity: 0.62 },
        iconWell: { width: 33, height: 33, borderRadius: Math.min(14, radius(10, 8)), borderWidth: 1, borderColor: c.borderSubtle, backgroundColor: c.panelHigh, alignItems: "center", justifyContent: "center" },
        actionIcon: { width: 18, height: 18, tintColor: c.accent },
        actionTitle: { fontFamily, color: c.text, fontSize: 15, fontWeight: "700" },
        chevron: { fontFamily, color: c.accent, fontSize: 24, fontWeight: "600" },
        compactChevron: { position: "absolute", top: 11, right: 13 },
        track: { borderRadius: 4, height: 6, backgroundColor: c.panelHigh },
        trackFill: { backgroundColor: c.accentStrong, borderRadius: 4, height: 6 },
    });
}
