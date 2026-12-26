import { useProxy } from "@core/vendetta/storage";
import { settings } from "@lib/api/settings";
import { type ReactNode, useEffect, useRef } from "react";
import { AccessibilityInfo, Animated, Pressable, StyleSheet, Text, View } from "react-native";

import { dragonColors as c, dragonMotion, shouldAnimate } from "./model";

export function DragonSurface({ children }: { children: ReactNode }) {
    return <View style={styles.surface}>{children}</View>;
}

/** Finite, native-driven entrance for DragonCord-owned panels only. Respects OS and local preferences. */
export function DragonEntrance({ children }: { children: ReactNode }) {
    useProxy(settings);
    const enabled = settings.dragonMotion !== false;
    const value = useRef(new Animated.Value(1)).current;

    useEffect(() => {
        let alive = true;
        let changeReceived = false;
        let animation: Animated.CompositeAnimation | undefined;
        const stop = () => {
            animation?.stop();
            value.setValue(1);
        };
        if (!enabled) {
            stop();
            return;
        }

        // If reduced motion changes while the page is open, stop any in-flight animation immediately.
        const subscription = AccessibilityInfo.addEventListener?.("reduceMotionChanged", reduced => {
            changeReceived = true;
            if (reduced) stop();
        });
        AccessibilityInfo.isReduceMotionEnabled?.().then(reduced => {
            if (!alive || changeReceived || !shouldAnimate(enabled, reduced)) return;
            value.setValue(0);
            animation = Animated.timing(value, { toValue: 1, duration: dragonMotion.duration, useNativeDriver: true });
            animation.start();
        }).catch(() => { /* Keep fully visible when the host cannot report its preference. */ });

        return () => {
            alive = false;
            subscription?.remove();
            stop();
        };
    }, [enabled, value]);

    return <Animated.View style={{
        opacity: value.interpolate({ inputRange: [0, 1], outputRange: [dragonMotion.opacity, 1] }),
        transform: [{ translateY: value.interpolate({ inputRange: [0, 1], outputRange: [dragonMotion.shift, 0] }) }],
    }}>{children}</Animated.View>;
}

export function DragonPageHeader({ title, subtitle, eyebrow }: { title: string; subtitle?: string; eyebrow?: string }) {
    return <DragonSurface>
        <View style={styles.headerAccent} />
        {eyebrow && <Text style={styles.eyebrow}>{eyebrow}</Text>}
        <Text accessibilityRole="header" style={styles.title}>{title}</Text>
        {subtitle && <Text style={styles.subtitle}>{subtitle}</Text>}
    </DragonSurface>;
}

export function DragonMetric({ label, value, detail }: { label: string; value: string; detail?: string }) {
    return <View style={styles.metric}>
        <Text style={styles.muted}>{label}</Text>
        <Text style={styles.metricValue}>{value}</Text>
        {detail && <Text style={styles.muted}>{detail}</Text>}
    </View>;
}

export function DragonAction({ title, detail, onPress, disabled = false, compact = false }: {
    title: string;
    detail?: string;
    onPress: () => void;
    disabled?: boolean;
    compact?: boolean;
}) {
    return <Pressable
        accessibilityRole="button"
        accessibilityLabel={title}
        accessibilityHint={detail}
        accessibilityState={{ disabled }}
        disabled={disabled}
        onPress={onPress}
        style={({ pressed }) => [styles.action, compact ? styles.compact : styles.full, pressed && styles.pressed, disabled && styles.disabled]}
    >
        <View style={{ flex: 1, gap: 5 }}>
            <Text style={styles.actionTitle}>{title}</Text>
            {detail && <Text style={styles.muted}>{detail}</Text>}
        </View>
        <Text accessible={false} style={styles.chevron}>›</Text>
    </Pressable>;
}

export function DragonTimingRow({ label, value, relative }: { label: string; value: string; relative: number }) {
    const width = `${Math.round(Math.min(Math.max(0, Number.isFinite(relative) ? relative : 0), 1) * 100)}%` as `${number}%`;
    return <View style={{ gap: 5 }}>
        <View style={{ flexDirection: "row", alignItems: "flex-start", gap: 8 }}>
            <Text style={[styles.subtitle, { flex: 1 }]}>{label}</Text>
            <Text style={styles.muted}>{value}</Text>
        </View>
        <View accessible={false} style={{ borderRadius: 4, height: 6, backgroundColor: c.pressed }}>
            <View style={{ backgroundColor: c.accentStrong, borderRadius: 4, height: 6, width }} />
        </View>
    </View>;
}

const styles = StyleSheet.create({
    surface: { gap: 12, padding: 18, borderRadius: 22, borderWidth: 1, borderColor: c.border, backgroundColor: c.background },
    headerAccent: { backgroundColor: c.accentStrong, height: 3, borderRadius: 3, width: 42, marginBottom: 2 },
    eyebrow: { color: c.accent, fontSize: 11, letterSpacing: 1.4, fontWeight: "700" },
    title: { color: c.text, fontSize: 24, fontWeight: "800" },
    subtitle: { color: c.text, fontSize: 14, lineHeight: 20 },
    muted: { color: c.muted, fontSize: 12, lineHeight: 18 },
    metric: { backgroundColor: c.panel, borderRadius: 14, padding: 12, flex: 1, gap: 7, minHeight: 64 },
    metricValue: { color: c.text, fontSize: 23, fontWeight: "800" },
    action: { backgroundColor: c.panel, borderWidth: 1, borderColor: c.border, padding: 13, borderRadius: 15, minHeight: 70, gap: 8, flexDirection: "row", alignItems: "center" },
    compact: { flex: 1, flexBasis: "45%" },
    full: { width: "100%" },
    pressed: { borderColor: c.accent, backgroundColor: c.pressed },
    disabled: { opacity: 0.62 },
    actionTitle: { color: c.text, fontSize: 15, fontWeight: "700" },
    chevron: { color: c.accent, fontSize: 24, fontWeight: "600" },
});
