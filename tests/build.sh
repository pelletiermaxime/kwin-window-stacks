#!/usr/bin/env bash
set -euo pipefail
cd -- "$(dirname -- "$0")"
mkdir -p build
protocol_revision=1db07441870d54157e937674b99380a7dcc0fb32
protocol_file="build/fake-input-$protocol_revision.xml"
protocol="https://raw.githubusercontent.com/KDE/plasma-wayland-protocols/$protocol_revision/src/protocols/fake-input.xml"
if [[ ! -s "$protocol_file" ]]; then
    curl --fail --silent --show-error --location "$protocol" --output "$protocol_file"
fi
wayland-scanner client-header "$protocol_file" build/fake-input-client.h
wayland-scanner private-code "$protocol_file" build/fake-input-protocol.c
"$(pkg-config --variable=libexecdir Qt6Core)/moc" demo.cpp -o build/demo.moc
g++ -std=c++17 -O2 -fPIC -Ibuild demo.cpp -o build/demo $(pkg-config --cflags --libs Qt6Widgets Qt6DBus)
cc -c build/fake-input-protocol.c -o build/fake-input-protocol.o $(pkg-config --cflags wayland-client)
g++ -std=c++17 -O2 -Ibuild input.cpp build/fake-input-protocol.o -o build/input $(pkg-config --cflags --libs wayland-client)
