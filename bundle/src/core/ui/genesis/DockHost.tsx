import { t } from "@core/i18n";
import { DragonBrandMark } from "@core/ui/dragon/DragonUI";
import { useEdgeInsets } from "@ui/insets";
import { useEffect, useState } from "react";
import { Keyboard, Modal, Pressable, useWindowDimensions, View } from "react-native";

import GenesisDashboard from "./Dashboard";
import { currentAccount, useAuthenticatedAccount } from "./host";
import type { GenesisTab } from "./model";
import { getGenesisPreferences, useGenesisPalette, useGenesisPreferences } from "./preferences";
import { ink, useGenesisMotion } from "./visual";

const listeners = new Set<(tab: GenesisTab) => void>();

export function showGenesis(tab: GenesisTab = "home"): boolean {
    if (!getGenesisPreferences().enabled || !currentAccount() || !listeners.size) return false;
    Keyboard.dismiss();
    for (const listener of listeners) listener(tab);
    return true;
}

export default function DockHost() {
    const { enabled } = useGenesisPreferences();
    return enabled ? <DockSession /> : null;
}

function DockSession() {
    const accountId = useAuthenticatedAccount();
    const [open, setOpen] = useState<GenesisTab>();
    const [keyboard, setKeyboard] = useState(false);
    const { right, bottom } = useEdgeInsets();
    const { height } = useWindowDimensions();
    const p = useGenesisPalette();
    const motion = useGenesisMotion();
    useEffect(() => {
        listeners.add(setOpen);
        return () => { listeners.delete(setOpen); };
    }, []);
    useEffect(() => {
        const show = Keyboard.addListener("keyboardDidShow", () => setKeyboard(true));
        const hide = Keyboard.addListener("keyboardDidHide", () => setKeyboard(false));
        return () => { show.remove(); hide.remove(); };
    }, []);
    useEffect(() => setOpen(undefined), [accountId]);

    if (!accountId) return null;
    const showHandle = !keyboard;
    return <>
        {showHandle && !open && <View pointerEvents="box-none" style={{ position: "absolute", right: Math.max(right + 4, 6), bottom: Math.max(bottom + 96, height * 0.15) }}>
            <Pressable
                accessibilityRole="button"
                accessibilityLabel={t("Open DragonDock")}
                onPress={() => setOpen("home")}
                android_ripple={{ color: ink(p.accent, 0.24) }}
                style={({ pressed }) => ({
                    width: 44, height: 44, borderRadius: 16, borderColor: pressed ? p.accent : p.border, borderWidth: 1,
                    backgroundColor: p.surface, alignItems: "center", justifyContent: "center", overflow: "hidden",
                })}
            ><DragonBrandMark size={29} /></Pressable>
        </View>}
        {!!open && <Modal
            visible
            presentationStyle="fullScreen"
            animationType={motion ? "fade" : "none"}
            onRequestClose={() => setOpen(undefined)}
            hardwareAccelerated
        >
            <GenesisDashboard key={`${accountId}:${open}`} accountId={accountId} initialTab={open} close={() => setOpen(undefined)} />
        </Modal>}
    </>;
}
