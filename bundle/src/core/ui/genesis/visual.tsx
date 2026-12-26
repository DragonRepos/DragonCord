import { t } from "@core/i18n";
import { findAssetId } from "@lib/api/assets";
import { createContext, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import { AccessibilityInfo, Animated, Easing, Image, Pressable, StyleSheet, Text, type TextProps, View, type ViewStyle } from "react-native";

import type { Presence } from "./model";
import { type GenesisPalette, getGenesisPalette, useGenesisPreferences } from "./preferences";

export const GenesisPaletteContext = createContext<GenesisPalette | undefined>(undefined);
const useVisualPalette = () => useContext(GenesisPaletteContext) ?? getGenesisPalette();

export function ink(hex: string, alpha: number) {
    return /^#[\da-f]{6}$/i.test(hex) ? `${hex}${Math.round(Math.max(0, Math.min(1, alpha)) * 255).toString(16).padStart(2, "0")}` : hex;
}

let reduced: boolean | undefined;
const motionListeners = new Set<(value: boolean | undefined) => void>();
let stopMotion: (() => void) | undefined;

function motionListener(listener: (value: boolean | undefined) => void) {
    motionListeners.add(listener);
    if (!stopMotion) {
        let alive = true;
        let hasEvent = false;
        const publish = (next: boolean) => {
            reduced = next;
            for (const fn of motionListeners) fn(next);
        };
        let subscription: ReturnType<typeof AccessibilityInfo.addEventListener> | undefined;
        try {
            subscription = AccessibilityInfo.addEventListener?.("reduceMotionChanged", value => {
                hasEvent = true;
                if (alive) publish(value);
            });
            AccessibilityInfo.isReduceMotionEnabled?.().then(value => {
                if (alive && !hasEvent) publish(value);
            }).catch(() => undefined);
        } catch { /* No support means no motion. */ }
        stopMotion = () => {
            alive = false;
            subscription?.remove();
            reduced = undefined;
            stopMotion = undefined;
        };
    }
    listener(reduced);
    return () => {
        motionListeners.delete(listener);
        if (!motionListeners.size) stopMotion?.();
    };
}

export function useGenesisMotion() {
    const { motion } = useGenesisPreferences();
    const [systemReduced, setSystemReduced] = useState<boolean | undefined>(undefined);
    useEffect(() => motionListener(setSystemReduced), []);
    return motion && systemReduced === false;
}

export function Reveal({ children }: { children: ReactNode }) {
    const allowed = useGenesisMotion();
    const progress = useRef(new Animated.Value(1)).current;
    useEffect(() => {
        if (!allowed) {
            progress.setValue(1);
            return;
        }
        progress.setValue(0);
        const animation = Animated.timing(progress, { toValue: 1, duration: 270, easing: Easing.out(Easing.cubic), useNativeDriver: true });
        animation.start();
        return () => animation.stop();
    }, [allowed, progress]);
    return <Animated.View style={{
        opacity: allowed ? progress.interpolate({ inputRange: [0, 1], outputRange: [0.78, 1] }) : 1,
        transform: [{ translateY: allowed ? progress.interpolate({ inputRange: [0, 1], outputRange: [9, 0] }) : 0 }],
    }}>{children}</Animated.View>;
}

export function GenesisText({ tone = "text", style, ...props }: TextProps & { tone?: "text" | "muted" | "accent" }) {
    const p = useVisualPalette();
    return <Text {...props} style={[{ color: p[tone], fontFamily: p.fontFamily }, style]} />;
}

export function BannerLabel({ children }: { children: ReactNode }) {
    return <GenesisText tone="accent" style={styles.eyebrow}>{children}</GenesisText>;
}

export function Frame({ children, style, bright = false, tight = false }: { children: ReactNode; style?: ViewStyle; bright?: boolean; tight?: boolean }) {
    const p = useVisualPalette();
    return <View style={[styles.frame, {
        borderRadius: p.radius,
        borderColor: bright ? p.accent : p.border,
        backgroundColor: ink(bright ? p.surfaceHigh : p.surface, p.panelOpacity),
        padding: tight ? 10 : 14,
    }, style]}>
        <View pointerEvents="none" style={[styles.rivet, { backgroundColor: bright ? p.accent : p.border }]} />
        {children}
    </View>;
}

const ICONS = {
    home: ["HomeIcon", "⌂"],
    chat: ["ChatBubbleIcon", "◫"],
    voice: ["VoiceNormalIcon", "≋"],
    profiles: ["UserIcon", "◎"],
    studio: ["PaintPaletteIcon", "◈"],
    close: ["CloseIcon", "×"],
    favorite: ["StarIcon", "☆"],
    arrow: ["ChevronSmallRightIcon", "›"],
    mute: ["MicrophoneIcon", "♪"],
    deaf: ["HeadphonesIcon", "∩"],
    leave: ["PhoneHangupIcon", "×"],
    search: ["MagnifyingGlassIcon", "⌕"],
} as const;
export type GlyphName = keyof typeof ICONS;

type Stroke = readonly [number, number, number, number];
const genesisGlyphs: Partial<Record<GlyphName, readonly Stroke[]>> = {
    // Faceted command core, cut-corner message, signal trace, and angular identity scan.
    home: [[12, 2, 21, 7], [21, 7, 21, 16], [21, 16, 12, 22], [12, 22, 3, 16], [3, 16, 3, 7], [3, 7, 12, 2],
        [12, 7, 16, 12], [16, 12, 12, 17], [12, 17, 8, 12], [8, 12, 12, 7]],
    chat: [[3, 5, 17, 5], [17, 5, 21, 9], [21, 9, 21, 16], [21, 16, 9, 16], [9, 16, 4, 21], [4, 21, 4, 16],
        [4, 16, 3, 16], [3, 16, 3, 5], [7, 9, 16, 9], [7, 12, 13, 12]],
    voice: [[2, 12, 6, 12], [6, 12, 9, 5], [9, 5, 12, 20], [12, 20, 15, 8], [15, 8, 18, 12], [18, 12, 22, 12]],
    profiles: [[3, 8, 3, 3], [3, 3, 8, 3], [16, 3, 21, 3], [21, 3, 21, 8], [3, 16, 3, 21], [3, 21, 8, 21], [16, 21, 21, 21], [21, 21, 21, 16],
        [12, 6, 15, 9], [15, 9, 12, 12], [12, 12, 9, 9], [9, 9, 12, 6], [7, 17, 10, 14], [10, 14, 14, 14], [14, 14, 17, 17]],
};

export function Glyph({ name, color, size = 20 }: { name: GlyphName; color: string; size?: number }) {
    const geometry = genesisGlyphs[name];
    if (geometry) {
        const unit = size / 24;
        const height = 1.58 * unit;
        return <View accessible={false} pointerEvents="none" style={{ width: size, height: size }}>
            {geometry.map(([x, y, endX, endY], i) => {
                const width = Math.hypot(endX - x, endY - y) * unit + height;
                return <View key={i} style={{
                    position: "absolute",
                    width, height,
                    left: ((x + endX) / 2) * unit - width / 2,
                    top: ((y + endY) / 2) * unit - height / 2,
                    backgroundColor: color,
                    borderRadius: height / 2,
                    transform: [{ rotate: `${Math.atan2(endY - y, endX - x)}rad` }],
                }} />;
            })}
        </View>;
    }
    const [asset, fallback] = ICONS[name];
    const source = findAssetId(asset);
    return source != null
        ? <Image accessible={false} source={source} style={{ width: size, height: size, tintColor: color }} />
        : <Text accessible={false} style={{ color, fontSize: size, lineHeight: size + 2, fontWeight: "700" }}>{fallback}</Text>;
}

export function IconButton({ icon, label, onPress, selected = false, danger = false, disabled = false, style }: {
    icon: GlyphName; label: string; onPress?: () => void; selected?: boolean; danger?: boolean; disabled?: boolean; style?: ViewStyle;
}) {
    const p = useVisualPalette();
    return <Pressable
        accessibilityLabel={label}
        accessibilityRole="button"
        accessibilityState={{ selected, disabled }}
        disabled={!onPress || disabled}
        onPress={onPress}
        android_ripple={{ color: ink(p.accent, 0.18), borderless: false }}
        style={({ pressed }) => [styles.iconButton, {
            borderRadius: Math.max(10, Math.min(p.radius, 16)),
            borderColor: danger ? "#ae5269" : (selected || pressed) ? p.accent : p.border,
            backgroundColor: danger ? "#461d32" : (selected || pressed) ? p.surfaceHigh : p.surface,
            opacity: !onPress || disabled ? 0.55 : 1,
        }, style]}>
        <Glyph name={icon} color={danger ? "#ffd0de" : p.accent} />
    </Pressable>;
}

export function statusColor(status: Presence | undefined, p: GenesisPalette) {
    return status === "online" ? "#70e8ba" : status === "idle" ? "#ffd582" : status === "dnd" ? "#ff8aa7" : p.muted;
}

export function statusLabel(status?: Presence) {
    return status === "online" ? t("Online") : status === "idle" ? t("Idle") : status === "dnd" ? t("Do Not Disturb") : t("Offline");
}

export function Portrait({ name, source, status, size = 43, highlight = false }: { name: string; source?: string; status?: Presence; size?: number; highlight?: boolean }) {
    const p = useVisualPalette();
    const radius = Math.max(10, Math.round(size * 0.28));
    return <View accessible={false} style={{
        width: size, height: size, borderRadius: radius, borderWidth: 1.5, borderColor: highlight ? p.accent : p.border,
        alignItems: "center", justifyContent: "center", backgroundColor: p.surfaceHigh,
    }}>
        {source
            ? <Image accessible={false} source={{ uri: source }} style={{ width: size - 5, height: size - 5, borderRadius: radius - 2 }} />
            : <GenesisText tone="accent" style={{ fontSize: size * 0.37, fontWeight: "800" }}>{[...name.trim()].slice(0, 2).join("").toUpperCase() || "?"}</GenesisText>}
        {status && <View style={{
            position: "absolute", bottom: -3, right: -3, width: 13, height: 13, borderRadius: 7, borderWidth: 2,
            borderColor: p.surface, backgroundColor: statusColor(status, p),
        }} />}
    </View>;
}

export function AccentRails({ width = 64 }: { width?: number }) {
    const p = useVisualPalette();
    return <View pointerEvents="none" accessible={false} style={styles.rails}>
        <View style={[styles.rail, { width, backgroundColor: p.accent }]} />
        <View style={[styles.rail, { width: 14, backgroundColor: p.border }]} />
        <View style={[styles.rail, { width: 5, backgroundColor: p.muted }]} />
    </View>;
}

const dots = [[11, 78], [17, 91], [31, 74], [43, 95], [53, 65], [69, 84], [76, 72], [85, 94]] as const;

/** A finite reveal not a looping particle emitter; zero timers off-screen. */
export function Constellation({ enabled }: { enabled: boolean }) {
    const p = useVisualPalette();
    const motion = useGenesisMotion();
    const progress = useRef(new Animated.Value(1)).current;
    useEffect(() => {
        if (!enabled || !motion) {
            progress.setValue(1);
            return;
        }
        progress.setValue(0);
        const drift = Animated.timing(progress, { toValue: 1, duration: 540, easing: Easing.out(Easing.cubic), useNativeDriver: true });
        drift.start();
        return () => drift.stop();
    }, [enabled, motion, progress]);
    if (!enabled) return null;
    return <Animated.View pointerEvents="none" accessible={false} style={[StyleSheet.absoluteFill, {
        opacity: motion ? progress.interpolate({ inputRange: [0, 1], outputRange: [0.2, 1] }) : 1,
        transform: [{ translateY: motion ? progress.interpolate({ inputRange: [0, 1], outputRange: [5, 0] }) : 0 }],
    }]}>
        {dots.map(([top, left], i) => <View key={i} style={{
            position: "absolute",
            top: `${top}%`,
            left: `${left}%`,
            opacity: i % 3 === 0 ? 0.64 : 0.24,
            width: i % 3 === 0 ? 4 : 2,
            height: i % 3 === 0 ? 4 : 2,
            transform: [{ rotate: "45deg" }],
            backgroundColor: p.accent,
        }} />)}
    </Animated.View>;
}

export const styles = StyleSheet.create({
    frame: { position: "relative", borderWidth: 1, gap: 10 },
    rivet: { position: "absolute", top: 8, right: 12, width: 11, height: 2, borderRadius: 2 },
    eyebrow: { fontSize: 10, fontWeight: "800", letterSpacing: 1.35 },
    iconButton: { width: 46, minHeight: 46, alignItems: "center", justifyContent: "center", borderWidth: 1, overflow: "hidden" },
    rails: { flexDirection: "row", alignItems: "center", gap: 5 },
    rail: { height: 2, borderRadius: 1 },
});
