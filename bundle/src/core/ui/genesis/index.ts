import { isSafeMode } from "@core/debug/safeMode";
import { addOverlay } from "@core/overlay";

import DragonBoot from "./Boot";
import DockHost from "./DockHost";
import { optional, trackSessionChannels } from "./host";
import { initGenesisNative } from "./native";
import { getGenesisPreferences } from "./preferences";

export function initGenesis() {
    if (isSafeMode()) return;
    const undo: (() => unknown)[] = [];
    // Register the dock first, so that the splash paints above it without becoming a responder.
    undo.push(addOverlay("dragoncord-genesis-dock", DockHost));
    if (getGenesisPreferences().enabled) undo.push(addOverlay("dragoncord-genesis-boot", DragonBoot));
    const native = optional(initGenesisNative);
    if (native) undo.push(native);
    const recents = optional(trackSessionChannels);
    if (recents) undo.push(recents);
    return () => {
        for (const cleanup of undo.reverse()) optional(cleanup);
    };
}
