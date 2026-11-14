# Development

See [README.md](README.md) for installation and controls, and
[AGENTS.md](AGENTS.md) for project implementation guidance.

## Architecture and source layout

The installed feature is pure QML/JavaScript. C++ programs are test tools only
and must not be included in the installable package.

- `contents/ui/main.qml`: stack registry, screen-aware selection, shortcuts,
  and visibility/occlusion updates.
- `contents/ui/Stack.qml`: one stack's members, active tab, shared geometry,
  movement, maximization, and restoration.
- `contents/ui/TabBar.qml`: clickable, draggable tab strip.
- `metadata.json`: package identity (`windowstacks`), version, and license.
- `package`: creates `build/windowstacks.kwinscript` from metadata, license, and QML.
- `reload`: reloads the installed script without logging out or restarting KWin.
- `try-nested`: isolated nested Wayland compositor, configuration, and demo.
- `tests/`: native Wayland demo, input/screenshot helpers, and integration checks.

Inactive tabs are minimized internally. Original geometry, decorations, and
workspace assignments are saved for restoration when windows detach or the
script unloads.

## Build and reload

```sh
./package
```

After runtime changes, verify that the package contents match the tested source.
The archive must contain only `metadata.json`, `LICENSE`, and `contents/`.

KWin's shared QML engine caches imported components. Loading from the same path
after a script reload can reuse old components. The integration runners copy
the UI to fresh temporary paths before loading it. The user-facing `./reload`
command does the same with the installed package, using a session-local copy.
It also migrates the old conflicting cancel shortcut while preserving other
custom assignments.

## Native test setup

Dependencies for the test tools: KWin, Qt 6 Widgets/DBus/Gui development files,
a C/C++ compiler, pkg-config, wayland-client, wayland-scanner, curl, Node.js,
zip/unzip, qdbus6, dbus-send, and flock. The test build downloads a pinned KDE
fake-input protocol revision.

The nested session works inside another Wayland desktop, including COSMIC.
It uses a separate D-Bus session, configuration, data directory, and the
`kwin-stacks-test` Wayland socket. It does not replace the desktop compositor.

Build the test tools and launch two outputs:

```sh
bash tests/build.sh
./try-nested --screens 2
```

Leave that terminal running. From another terminal in this directory:

```sh
node tests/smoke.mjs --reload --same-output --unload
node tests/multiscreen.mjs --reload --leave-ready
```

The edge-case and strip-persistence runners use three demo windows on one
output. Close the two-output session and start a fresh session with:

```sh
./try-nested
```

From another terminal:

```sh
node tests/edges.mjs
node tests/hover.mjs --reload --assert-persistent --tab-click --idle20
```

The runners drive real demo windows with native Wayland input. Keep interaction
inside the test windows idle while they run. Other desktop applications can be
used normally. Closing the nested KWin output windows ends the session.

`tests/in-session` selects only the last nested session's bus and socket.
Screenshots and JSON results are generated in `tests/build/`; the current
session directory is recorded in `tests/last-session`. These local artifacts
are ignored by Git.

## Verification scope

The native checks cover independent stacks on two nested outputs, an
app-drawn-header demo, dialogs, movement/resizing, quick tiling, keyboard and
wheel navigation, closing, and detach/unload restoration. The reload command
can also be exercised through `tests/in-session ./reload` against a package
installed in the nested session.

Nested Wayland evidence is distinct from validation in a full Plasma session.
Everyday applications, activities, monitor hotplug, and HiDPI or mixed scaling
still need broader validation.
