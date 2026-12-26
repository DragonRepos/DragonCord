#!/usr/bin/env python3
"""Use the real candidate RN components and drive controls through Android accessibility.

No signing into Discord and no chat/voice actions. Store data being empty is by design.
The host capability probes are independently recorded; their absence is an eligibility
warning, not proof of any logged-in Discord screen working.
"""
import json
import re
import sys
import time

from ui import adb, find, screenshot, scroll_down, tap, wait_for


def verify_visible(pattern, timeout=30, scroll=False):
    match = wait_for(pattern, timeout, scroll=scroll)
    if not match:
        raise AssertionError(f"Expected visible element: {pattern}")
    return match


def press(pattern, timeout=30, scroll_steps=0):
    deadline = time.monotonic() + timeout
    while time.monotonic() < deadline:
        match = find(pattern)
        if match and match["enabled"]:
            tap(match)
            return
        if scroll_steps > 0 and not match:
            scroll_down()
            scroll_steps -= 1
        time.sleep(0.7)
    raise AssertionError(f"Expected enabled control: {pattern}")


def reports():
    raw = adb("logcat", "-d", "-s", "ReactNativeJS").decode(errors="replace")
    values = {}
    for line in raw.splitlines():
        if "DRAGONCORD_TEST " in line:
            doc = json.loads(line.split("DRAGONCORD_TEST ", 1)[1])
            values[doc["kind"]] = doc["data"]
    return values


def check_diagnostics():
    result = reports()
    if "fatal" in result:
        raise AssertionError(f"Runtime smoke error: {result['fatal']}")
    if result.get("env", {}).get("build") != "357013" or result.get("env", {}).get("loggedOut") is not True:
        raise AssertionError("Expected the pinned stock build 357013 without a session")
    return result


def verify_saved(expected_theme=None):
    previous_step = check_diagnostics().get("verified", {}).get("step", 0)
    press("QA Verify")
    deadline = time.monotonic() + 15
    while time.monotonic() < deadline:
        verified = check_diagnostics().get("verified")
        if verified is not None and verified.get("step", 0) > previous_step:
            if verified.get("accent") != "#57ddf4" or verified.get("safeModePaused") is not True or verified.get("account") != "logged-out":
                raise AssertionError(f"Persisted accent or safe mode mismatch: {verified}")
            if expected_theme and (verified.get("selectedTheme"), verified.get("nativeThemeFile")) != (expected_theme, expected_theme):
                raise AssertionError(f"Persisted host theme mismatch: {verified}")
            return
        time.sleep(0.7)
    raise AssertionError("Missing validation of persistence and safe mode")


def main(restart=False):
    verify_visible("QA Dashboard", timeout=90)
    result = check_diagnostics()
    theme_supported = result.get("env", {}).get("hostThemeSupported") is True
    blueprint = "dragoncord:theme/dragoncord" if theme_supported else None
    print("Host availability (not logged-in functionality):", result.get("host"), flush=True)
    if restart:
        verify_saved(blueprint)
        screenshot("08-studio-persisted-after-restart")
        print("PASS: persisted Glacier after a new process started", flush=True)
        return

    press("QA Dashboard")
    verify_visible("No online friends are available right now[.]")
    screenshot("01-dragonhome")
    press("Chat")
    verify_visible("Open a conversation first to see its recent messages here[.]")
    screenshot("02-dragonchat")
    press("Voice")
    verify_visible("No active voice call[.]")
    screenshot("03-dragonvoice")
    press("Profiles")
    verify_visible("No profile is available[.]")
    screenshot("04-dragonprofiles")
    press("Close")
    verify_visible("QA surface closed")

    press("QA Studio")
    verify_visible("Live preview")
    screenshot("05-studio-before")
    press("Glacier", scroll_steps=3)
    verify_visible("#57DDF4")
    screenshot("06-studio-glacier-preview")
    press("Save Genesis appearance", scroll_steps=9)
    verify_visible("Genesis appearance saved[.]", scroll=True)
    verify_saved(blueprint)
    screenshot("07-studio-saved")
    if theme_supported:
        press("Apply colors across Discord", scroll_steps=2)
        verify_visible("Studio colors applied to supported Discord screens[.]", scroll=True)
        verify_saved("dragoncord:theme/studio")
        press("Restore previous theme", scroll_steps=2)
        verify_visible("Previous theme restored[.]", scroll=True)
        verify_saved(blueprint)
        screenshot("08-studio-blueprint-restored")
    if re.search(r"FATAL EXCEPTION", adb("logcat", "-d").decode(errors="replace")):
        raise AssertionError("Android fatal error during UI smoke")
    print("PASS: actual host 357013, navigation surfaces, Studio edit + save, Safe Mode gate", flush=True)


if __name__ == "__main__":
    main("--restart" in sys.argv)
