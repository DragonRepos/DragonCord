/*
 * DragonCord for Android
 * Copyright (c) 2026 rootpoi and contributors
 * SPDX-License-Identifier: GPL-3.0-or-later
 */

// Only for DragonCord-owned, fire-and-forget callbacks, never for a host function or a callback whose result matters.
// A try/catch by itself cannot handle a rejection returned by an async handler. Keep bare synchronous calls cheap,
// and cap repetitive diagnostics per registration. Don't retain callback arguments, rejection data, or user content.
export function guardPluginEffect<A extends unknown[]>(label: string, effect: (...args: A) => unknown): (...args: A) => void {
    let failures = 0;
    const report = () => {
        if (++failures > 3) return;
        try {
            console.error(`[DragonCord] ${label} failed; isolated${failures === 3 ? " (repeat logs limited)" : ""}`);
        } catch { /* Logging must not crash the app either. */ }
    };
    return (...args: A) => {
        try {
            const result = effect(...args);
            if (result != null && (typeof result === "object" || typeof result === "function") && typeof (result as PromiseLike<unknown>).then === "function") {
                void Promise.resolve(result).catch(report);
            }
        } catch {
            report();
        }
    };
}
