# Native integration, independent fixture QA

All tests use unique disposable directories and do not read user profiles,
credentials or existing installed Discord paths. No approval to patch a
personal computer is implied.

From `desktop/` with frozen dependencies installed:

    npm test
    node ci/verify-native-fixture.cjs
    node ci/verify-native-official-layout.cjs

The first command includes a separate set of synthetic Windows Squirrel
Stable and Canary tests for version selection, publisher gating, foreign
patches, integrity/ASAR-only fuses, unpacked resources, path containment and
junctions, explicit channel and closed-process gates, non-destructive
rollback after simulated busy-file failure, idempotency, exact restoration,
and old-version detection after an update.

The stock Electron harness can accept the exact local installed development
Electron distribution directory as its optional argument. Otherwise
`@electron/get` obtains the same exact Electron version as locked in this
repo and verifies its checksum. It runs real stock packaged Electron with
a generated ASAR and bounded offline test pages, sandbox on. It checks every
synthetic channel before activation, after activation, in safe mode and
after removal. HTTPS in this harness is intercepted entirely locally;
neither real Discord content nor existing credentials are involved.
The original CJS entry, relative loading, sandboxed preload, identity,
login/other-origin exclusion, actual controls/scoped CSS, and original
file bytes must stay correct. It runs exact Alpha 6 (Stable fixture) and
Alpha 5 (Canary fixture) payloads, saves local appearance preferences and
updates to rev. 3. It tests settings-only placement in contemporary and legacy
User Settings DOMs, 1000px and 565px layouts, dashboard navigation, live preview,
profiles, effect search, motion settings, recovery/undo, focus and a disposable
profile restart. It rejects server settings and ambiguous/unknown layouts. The current
modal class grouping was cross-checked against the vendor's public stylesheet;
these fixture DOMs are not authenticated Discord sessions.

The **CI-only official layout** test fetches only the pinned public Windows
Stable 1.0.9275 and Canary 1.0.1445 direct vendor assets. It verifies exact
sizes and SHA-256, calls Windows Authenticode validation for both signed
installers and both signed desktop executables, and extracts only the two
expected files for each from each Squirrel package. It does not install or
execute either package or Discord.exe. It runs the same native patch manager
against the two real layouts, with its normal Windows publisher and
closed-process checks, and verifies restoration without altered executable
or ASAR bytes. Keep this as a separate Windows CI step so DNS, CDN, or
Windows trust-chain failure is visible. This result is independent from
the synthetic Electron proof and is not a signed-in Discord session test.

These tests do not establish that an authenticated Discord account can use
the add-on on the owner's PC, that Discord signs all future builds the same
way, or that its release packaging will remain compatible. Never suggest
weakening platform protections to make an unsupported layout pass.
