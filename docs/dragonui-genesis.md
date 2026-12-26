# DragonUI Genesis

Genesis is a React interface layered over the existing DragonCord bundle. It does not replace the Discord Android package, installer, loader, authentication, message transport, or voice engine.

- **DragonDock:** the dragon control opens the four-section workspace. It is hidden when the system keyboard reports itself visible. Home and Studio are also accessible from DragonCord settings; supported composer action rows can open DragonChat directly. The workspace closes with Android Back or its close button.
- **DragonHome:** shows the current account's online friends and recent DMs using the existing Discord stores. Server stars are stored locally per account and never change Discord's server list.
- **DragonChat:** a bounded local preview of the currently selected chat. Messages are not downloaded, stored, or exported for the preview. Ephemeral and blocked messages and spoilers are not revealed. Open the chat to reply, react, attach files, and use all native functions. Where the exact native composer supports it, Genesis dresses it without remounting it. Native message rows are not replaced.
- **DragonProfiles:** offers animated profile cards and access to native full profiles. Native banner framing is applied only on the recognized profile export when it accepts ordinary styles, and only with a compatible DragonCord theme.
- **DragonVoice:** shows the active call, connected people, and their speaking flags. Supported controls call Discord's own voice actions. Missing controls fall back to the original call view; no mutation of the transport, other users, or audio settings happens on launch.
- **DragonBoot:** a brief, non-blocking brand reveal after the initial React mount. It does not replace the installer or splash before the bundle can run.
- **DragonUI Studio:** preview and save a palette, border geometry, density, typography, and effects. Applying colors across Discord is a separate choice; other installed themes are not modified. Safe Mode skips Genesis; the system's Reduce Motion setting wins over animations.

## Mobile smoke checks

1. Confirm login remains intact after the signed bundle update. Open DragonDock, switch between the four tabs, and dismiss it with Android Back.
2. Open a DM from Home; send and edit a message with the original composer, add an attachment, reopen the chat, and compare the cached preview. Try keyboard opening and closing before and after the Genesis panel.
3. Switch accounts, verify starred servers are independent, and confirm blocked or spoiler text does not show in the preview.
4. Open an online friend's DragonProfiles card and native full profile. Test once with the DragonCord theme and once with a different theme.
5. Join a call on an account consenting to tests. Verify the speaking badge when someone speaks, microphone/deafen state, and disconnect confirmation. Do not disturb ongoing calls.
6. In Studio, change the palette and preview it, save it, reopen both app and Studio, then test reduced motion and opt-out. Re-enter Safe Mode and verify core chat remains accessible.
