# Master Tiling for KWin

A dependency-free KWin 6 script that provides one master/stack layout for Plasma 6.8. It is intended for Wayland sessions and leaves context windows floating instead of turning Plasma into a separate window manager process.

## Behavior

- The first eligible window occupies the master pane on the left.
- Later windows share the remaining width as a vertical stack on the right.
- A single eligible window fills the usable work area.
- Closing the master promotes the next eligible window.
- Layouts are independent per output, current virtual desktop, and current activity.
- Hidden desktops are laid out when they become current.
- The default master ratio is `0.55`; the default outer and inner gap is `8` pixels.
- Fullscreen, maximized, minimized, non-normal, and non-resizable windows are not tiled.
- Managed windows are detached from KWin's native tiles so the two tiling implementations do not compete.

Disable Plasma's built-in tiling and other tiling scripts before enabling this script.

## Floating windows

Dialogs, popups, menus, tooltips, combo-box popups, applet popups, transient windows, and modal windows float by default. Special window types that are not normal application windows are ignored and left under KWin's normal floating behavior.

Add specific rules to `WINDOW_RULES` near the top of `contents/code/main.js`. The first matching rule wins, so place specific rules before general ones:

```javascript
var WINDOW_RULES = [
    { resourceClass: "firefox", caption: /Picture-in-Picture/i, float: true },
    { resourceClass: "org.example.editor", caption: /^Main/, float: false },
    { resourceClass: "org.example.editor", float: true },
    { desktopFileName: "org.example.float.desktop", float: true }
];
```

Rules support these properties:

- `resourceClass`
- `resourceName`
- `desktopFileName`
- `caption`
- `windowRole`

String values are case-insensitive substring matches. Regular expressions are also supported. A rule must contain at least one property.

`float: true` keeps a matching normal window floating. `float: false` keeps it tiled, which is useful as a specific exception before a broader custom floating rule. Default context-window and non-resizable exclusions are applied before custom rules. Rules do not override non-normal, fullscreen, maximized, or minimized states. Manual floating overrides rules and the default floating and non-resizable behavior.

To inspect window properties, open the KWin console with `plasma-interactiveconsole --kwin` and run:

```javascript
for (var i = 0; i < workspace.stackingOrder.length; ++i) {
    var window = workspace.stackingOrder[i];
    print(window.resourceClass + " | " + window.desktopFileName + " | " + window.caption + " | " + window.windowRole);
}
```

## Shortcuts

- `Meta+Shift+M`: promote the active tiled window to the master pane.
- `Meta+Shift+F`: toggle the active normal window between tiled and manually floating.

Shortcuts can be changed in System Settings under Shortcuts. Manually floating a window preserves its current geometry; the script does not restore an earlier floating size.

## Configuration

Edit these values near the top of `contents/code/main.js`:

```javascript
var MASTER_FACTOR = 0.55;
var GAP_SIZE = 8;
var WINDOW_RULES = [];
```

`MASTER_FACTOR` is the master pane's share of the usable width when a stack is present. After editing, disable and reinstall the package, then enable it again.

## Installation

Run from the package directory:

```bash
kpackagetool6 --type=KWin/Script --install .
kwriteconfig6 --file kwinrc --group Plugins --key kwin_twmEnabled true
qdbus6 org.kde.KWin /KWin reconfigure
```

If `qdbus6` is unavailable, use `qdbus` with the same arguments. The script can also be installed and enabled through System Settings > Window Management > KWin Scripts.

To reinstall after an edit:

```bash
kwriteconfig6 --file kwinrc --group Plugins --key kwin_twmEnabled false
kpackagetool6 --type=KWin/Script --remove kwin_twm
kpackagetool6 --type=KWin/Script --install .
kwriteconfig6 --file kwinrc --group Plugins --key kwin_twmEnabled true
qdbus6 org.kde.KWin /KWin reconfigure
```

To uninstall:

```bash
kwriteconfig6 --file kwinrc --group Plugins --key kwin_twmEnabled false
kpackagetool6 --type=KWin/Script --remove kwin_twm
qdbus6 org.kde.KWin /KWin reconfigure
```

Script output can be inspected with:

```bash
journalctl -f QT_CATEGORY=js QT_CATEGORY=kwin_scripting
```

## Verification

Run the syntax check and mocked KWin behavioral tests from the package directory:

```bash
npm run check
```

The tests cover master/stack geometry, existing windows, dialog and popup floating, custom rules, caption changes, master promotion, window-state changes, manual floating, multiple outputs, current desktops, output geometry changes, and native-tile detachment. They use a mocked KWin API and do not replace a live Plasma 6.8 session test.

## Limits

This is script-driven geometry management inside KWin, not a complete tiling window manager. KWin still owns focus, stacking, input, and window decorations. Application minimum or maximum sizes can prevent exact geometry, and another script that writes window geometry can conflict with this one.

## License

GPLv3
