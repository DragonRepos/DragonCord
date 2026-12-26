import { t } from "@core/i18n";
import { DragonBrandMark } from "@core/ui/dragon/DragonUI";
import { getCurrentTheme } from "@lib/addons/themes";
import { builtinThemeId, STUDIO_THEME_ID } from "@lib/addons/themes/builtin";
import { watchModulePaths } from "@metro/internals/modules";
import { afterRender } from "@plugins/common";
import { cloneElement, isValidElement, type ReactElement, type ReactNode } from "react";
import { Image, ImageBackground, StyleSheet, View } from "react-native";

import { showGenesis } from "./DockHost";
import { optional } from "./host";
import { getGenesisPalette, getGenesisPreferences, useGenesisPreferences } from "./preferences";
import { ink } from "./visual";

const ACTION_BAR = "modules/chat_input/native/action_buttons/ChatInputActions.tsx";
const ACTION_BUTTON = "modules/chat_input/native/action_buttons/ChatInputActionButton.tsx";
const CHAT_INPUT = "modules/chat_input/native/ChatInput.tsx";
const PROFILE_BANNER = "modules/user_profile/native/UserProfileBanner.tsx";

function isCompatibleTheme() {
    const id = optional(() => getCurrentTheme()?.id);
    return id === builtinThemeId("dragoncord") || id === STUDIO_THEME_ID;
}

/** Clone style-only public RN props; unknown host trees come back unchanged. */
function isStyleRoot(rendered: unknown): rendered is ReactElement<{ style?: any }> {
    if (!isValidElement<{ style?: any }>(rendered) || !rendered.props.style) return false;
    const { type } = rendered;
    const style = optional(() => StyleSheet.flatten(rendered.props.style));
    return !!style && style.position !== "absolute" && (type === View || type === Image || type === ImageBackground || type === "RCTView" || type === "RCTImageView");
}

function restyleFrame(entry: ReactElement<{ style?: any }>, mode: "composer" | "profile") {
    const p = getGenesisPalette();
    const style = optional(() => StyleSheet.flatten(entry.props.style));
    if (!style || style.position === "absolute") return entry;
    const extra = mode === "composer" ? {
        borderRadius: p.radius,
        borderColor: p.border,
        borderWidth: Math.max(StyleSheet.hairlineWidth, typeof style.borderWidth === "number" ? style.borderWidth : 0),
        backgroundColor: ink(p.surface, p.panelOpacity),
        // A modest horizontal inset only on self-sized native views; existing widths/margins/layout still control the IME.
        ...(style.width == null && style.margin == null && style.marginHorizontal == null && style.marginLeft == null && style.marginRight == null
            ? { marginHorizontal: 7 } : {}),
    } : {
        borderRadius: p.radius,
        borderColor: p.accent,
        borderWidth: Math.max(StyleSheet.hairlineWidth, typeof style.borderWidth === "number" ? style.borderWidth : 0),
    };
    return cloneElement(entry, { style: [entry.props.style, extra] });
}

/** An additive entry to the actual Android action row, never mutating cached host elements or plugin children. */
function NativeChatEntry({ actionButton: Button }: { actionButton: any }) {
    const { enabled } = useGenesisPreferences();
    if (!enabled) return null;
    return <Button accessibilityLabel={t("Open DragonDock from chat")} IconComponent={ChatIcon} onPress={() => showGenesis("chat")} />;
}

function ChatIcon() {
    return <DragonBrandMark size={22} />;
}

function appendAtButtonRow(node: ReactNode, Button: any, depth = 0): ReactNode {
    if (!isValidElement<{ children?: ReactNode }>(node) || depth > 4) return node;
    const { children } = node.props;
    if (Array.isArray(children) && children.some(child => isValidElement(child) && child.type === Button)) {
        if (children.some(child => isValidElement(child) && child.key === "dragoncord-genesis")) return node;
        return cloneElement(node, undefined, [...children, <NativeChatEntry key="dragoncord-genesis" actionButton={Button} />]);
    }
    if (Array.isArray(children)) {
        let changed = false;
        const patched = children.map(child => {
            if (changed) return child;
            const result = appendAtButtonRow(child, Button, depth + 1);
            changed = result !== child;
            return result;
        });
        return changed ? cloneElement(node, undefined, patched) : node;
    }
    const result = appendAtButtonRow(children, Button, depth + 1);
    return result !== children ? cloneElement(node, undefined, result) : node;
}

export function initGenesisNative() {
    let chatButton: any;
    const undo: (() => unknown)[] = [];
    // Exact paths only, no eager Metro requires when a Discord build doesn't offer a recognized surface.
    const stop = watchModulePaths({
        [ACTION_BUTTON]: module => {
            chatButton = module.default;
        },
        [ACTION_BAR]: module => {
            const unpatch = afterRender(module, "default", (_, rendered) =>
                getGenesisPreferences().enabled && chatButton ? appendAtButtonRow(rendered, chatButton) : rendered);
            if (unpatch) undo.push(unpatch);
        },
        [CHAT_INPUT]: module => {
            const unpatch = afterRender(module, "default", (_, rendered) =>
                getGenesisPreferences().enabled && isCompatibleTheme() && isStyleRoot(rendered) ? restyleFrame(rendered, "composer") : rendered);
            if (unpatch) undo.push(unpatch);
        },
        [PROFILE_BANNER]: module => {
            const unpatch = afterRender(module, "default", (_, rendered) =>
                getGenesisPreferences().enabled && isCompatibleTheme() && isStyleRoot(rendered) ? restyleFrame(rendered, "profile") : rendered);
            if (unpatch) undo.push(unpatch);
        },
    });
    return () => {
        stop();
        for (const unpatch of undo.reverse()) optional(unpatch);
    };
}
