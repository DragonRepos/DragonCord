#!/usr/bin/env bash
set -euo pipefail

mkdir -p results
scripts="$(dirname "$0")"
installer=com.dragoncord.installer.next
candidate=com.dragoncord.next
server=

cleanup() {
    adb logcat -d 2>/dev/null | grep -Ei 'DRAGONCORD_TEST|ReactNativeJS|AndroidRuntime|FATAL EXCEPTION' > results/logcat.txt || true
    [[ -z "$server" ]] || kill "$server" 2>/dev/null || true
}
trap cleanup EXIT

adb wait-for-device
adb logcat -G 16M
python3 -m http.server 4040 --directory serve </dev/null >results/http.log 2>&1 &
server=$!
curl --silent --show-error --fail --retry 10 --retry-connrefused http://127.0.0.1:4040/dragoncord-release.json -o /dev/null

# These are three separate packages on a clean, disposable emulator. No user device or authentication.
adb install-multiple -r discord/*.apk
adb shell dumpsys package com.discord | grep -E 'version(Name|Code)' > results/stock-version.txt
grep -qE 'versionCode=357013([[:space:]]|$)' results/stock-version.txt
adb install -r -g installer.apk
adb shell appops set "$installer" REQUEST_INSTALL_PACKAGES allow
adb shell appops set "$installer" MANAGE_EXTERNAL_STORAGE allow
adb shell dumpsys deviceidle whitelist +"$installer"
adb shell am start -W -n "$installer/app.revenge.manager.ui.activity.MainActivity"
python3 "$scripts/ui.py" install installed
adb shell dumpsys package "$candidate" | grep -E 'version(Name|Code)' > results/dragoncord-version.txt
grep -qE 'versionCode=357013([[:space:]]|$)' results/dragoncord-version.txt
adb shell am force-stop "$installer"

adb logcat -c
adb shell monkey -p "$candidate" -c android.intent.category.LAUNCHER 1
python3 "$scripts/genesis-device.py"
adb logcat -d -s ReactNativeJS | grep 'DRAGONCORD_TEST' > results/first-launch.txt
grep -qE '"GET /pinned/dragoncord\.v(98|99)\.hbc HTTP/1\.[01]" 200' results/http.log

# A new process proves the settings survived app shutdown rather than merely living in a mounted component.
adb shell am force-stop "$candidate"
adb logcat -c
adb shell monkey -p "$candidate" -c android.intent.category.LAUNCHER 1
python3 "$scripts/genesis-device.py" --restart
adb shell pidof "$candidate"
