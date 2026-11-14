# KWin Window Stacks

Group windows from different applications under a shared tab strip in Plasma
Wayland. Each screen can have its own independent stack.

## Install in Plasma Wayland

From the project directory, run:

```sh
./package
kpackagetool6 --type KWin/Script --install "$PWD/build/windowstacks.kwinscript"
kwriteconfig6 --file kwinrc --group Plugins --key windowstacksEnabled true
qdbus6 org.kde.KWin /KWin org.kde.KWin.reconfigure
```

To upgrade an existing installation without logging out:

```sh
./package
kpackagetool6 --type KWin/Script --upgrade "$PWD/build/windowstacks.kwinscript"
./reload
```

The reload command applies the update immediately. It dissolves current stacks
and restores their windows; group them again afterward. Custom shortcuts are
preserved, except the old cancel shortcut is updated to Win+Alt+Escape to avoid
KWin's Kill Window action. Logging out and back in also applies an update.

Installation is for your user only and does not require root access. Building
the package requires `zip`.

To disable:

```sh
kwriteconfig6 --file kwinrc --group Plugins --key windowstacksEnabled false
qdbus6 org.kde.KWin /KWin org.kde.KWin.reconfigure
```

After disabling, uninstall with:

```sh
kpackagetool6 --type KWin/Script --remove windowstacks
```

## Controls

**Meta** is the Windows/Super key.

| Action | Control |
| --- | --- |
| Create a stack | Focus the first window and press Meta+S; focus another on the same screen and press Meta+S again |
| Add a window | Focus an ungrouped window and press Meta+S; it joins the stack on that screen |
| Explicitly select a target stack | Press Meta+S on a member, or click the strip's + button, then focus the incoming window and press Meta+S |
| Switch tabs | Click a tab, scroll over the strip, or Meta+Alt+PageUp / PageDown |
| Move the stack | Drag a tab or the dotted handle |
| Maximize / restore | Double-click the strip |
| Detach | Middle-click a tab, or Meta+Ctrl+U for the active tab |
| Dissolve | Click the strip's × button, or Meta+Ctrl+Shift+U |
| Cancel selection | Meta+Alt+Escape; selection also expires after 30 seconds |

Shortcuts act on the focused stack. Independent screens keep their own tab
strips visible. If multiple stacks are moved onto one screen, implicit additions
target the topmost local stack. Original geometry, decorations, and workspace
assignments are restored when members detach or the script unloads.

KDE may have an existing assignment for a chosen shortcut. Configure the
**Window Stacks** actions in Keyboard Shortcuts if necessary.

## Compatibility and limitations

Tested with KWin 6.8.2 / Qt 6.12 on Wayland. This is an experimental script;
monitor hotplug and differing desktop configurations still need broader testing.

- Windows keep their individual taskbar and Alt+Tab entries.
- Stacks are not saved across sessions or script reloads.

## License

MIT; see [LICENSE](LICENSE).

For source layout, development setup, and testing, see [DEV.md](DEV.md).
