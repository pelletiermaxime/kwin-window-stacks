# Project guidance

- Read README.md for installation and controls, and DEV.md for architecture,
  packaging, and native test commands.
- Preserve the pure QML/JavaScript runtime. C++ helpers belong under tests/ and
  must not be included in the installable package.
- Verify compositor changes in `./try-nested --screens 2` first. Control that
  session through `tests/in-session`; do not replace or restart the primary
  desktop compositor without explicit authorization.
- Keep independent stacks and restoration intact across both outputs. Distinguish
  nested Wayland evidence from validation in a full Plasma session.
- Copy saved frame rectangles with `Qt.rect(...)`; retaining a QML value wrapper
  in a JavaScript object can make the saved rectangle follow later changes.
- Tab strips need `transientParent: null` and the current Qt.Window,
  FramelessWindowHint, BypassWindowManagerHint, WindowStaysOnTopHint, and
  WindowDoesNotAcceptFocus flags. Qt.Tool is treated as a dismissible popup by
  KWin and makes the strip disappear on application-content clicks.
- KWin's shared QML engine caches imported components. Integration runners copy
  QML to a fresh temporary path before reload; alternatively refresh only the
  isolated test compositor when checking component changes.
- After runtime changes, rebuild with `./package` and ensure the package contents
  match the tested source.
