import { DragonBrandMark } from "@core/ui/dragon/DragonUI";
import { useEffect, useRef, useState } from "react";
import { Animated, StyleSheet, View } from "react-native";

import { useGenesisPalette, useGenesisPreferences } from "./preferences";
import { AccentRails, BannerLabel, Constellation, GenesisPaletteContext, GenesisText, ink, useGenesisMotion } from "./visual";

let bootPainted = false;

/** The native Android splash is unchanged. This first React paint never intercepts touches or delays the host. */
export default function DragonBoot() {
    const { enabled, particles } = useGenesisPreferences();
    const motion = useGenesisMotion();
    const palette = useGenesisPalette();
    const opacity = useRef(new Animated.Value(1)).current;
    const [ownsBoot] = useState(() => !bootPainted && enabled);
    const [visible, setVisible] = useState(ownsBoot);
    useEffect(() => {
        if (!enabled || !ownsBoot || bootPainted) {
            setVisible(false);
            return;
        }
        bootPainted = true;
        const stop = setTimeout(() => setVisible(false), 720);
        return () => clearTimeout(stop);
    }, [enabled, ownsBoot]);
    useEffect(() => {
        if (!visible || !motion) {
            opacity.setValue(1);
            return;
        }
        const fade = Animated.timing(opacity, { toValue: 0, duration: 230, delay: 320, useNativeDriver: true });
        fade.start();
        return () => fade.stop();
    }, [visible, motion, opacity]);

    if (!enabled || !visible) return null;
    return <GenesisPaletteContext.Provider value={palette}><Animated.View pointerEvents="none" accessible={false} importantForAccessibility="no-hide-descendants" style={[
        StyleSheet.absoluteFill, styles.screen, { backgroundColor: ink(palette.canvas, 0.96), opacity },
    ]}>
        <View style={[styles.mark, { borderColor: palette.accent, backgroundColor: palette.background, borderRadius: palette.radius + 6 }]}>
            <Constellation enabled={particles} />
            <DragonBrandMark size={74} />
            <AccentRails width={39} />
            <GenesisText style={styles.title}>DragonCord</GenesisText>
            <BannerLabel>GENESIS</BannerLabel>
        </View>
    </Animated.View></GenesisPaletteContext.Provider>;
}
const styles = StyleSheet.create({
    screen: { alignItems: "center", justifyContent: "center" },
    mark: { minWidth: 212, padding: 22, gap: 12, alignItems: "center", borderWidth: 1, overflow: "hidden" },
    title: { fontSize: 24, fontWeight: "900", letterSpacing: 0.35 },
});
