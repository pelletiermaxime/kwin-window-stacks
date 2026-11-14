#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
session=$(cat last-session)
if [[ "$session" != /tmp/kwin-stacks-* || ! -f "$session/bus" ]]; then
    echo 'No isolated KWin test session found.' >&2
    exit 1
fi
bus=$(cat "$session/bus")
if [[ "$bus" != unix:path=/tmp/dbus-* ]]; then
    echo 'Refusing to capture a bus outside the isolated test session.' >&2
    exit 1
fi
mkdir -p build
if [[ ! -x build/screenshot || screenshot.cpp -nt build/screenshot ]]; then
    g++ -std=c++17 -O2 -fPIC screenshot.cpp -o build/screenshot $(pkg-config --cflags --libs Qt6Gui Qt6DBus)
fi
exec env DBUS_SESSION_BUS_ADDRESS="$bus" build/screenshot "${1:-$session/screenshot.png}"
