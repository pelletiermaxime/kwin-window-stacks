pragma ComponentBehavior: Bound

import QtQuick
import QtQml.Models
import org.kde.kwin

Item {
    id: root
    property var stacks: []
    property var pending: null
    property var trackedWindows: []
    property int windowRevision: 0
    property bool shuttingDown: false
    onWindowRevisionChanged: visibilityUpdate.restart()
    onStacksChanged: visibilityUpdate.restart()

    Timer {
        id: visibilityUpdate
        interval: 0
        onTriggered: {
            for (const stack of root.stacks)
                stack.barVisible = stack.members.length > 1 && root.stackVisible(stack);
        }
    }

    function stackFor(window) {
        while (window) {
            const stack = stacks.find(s => s.entry(window));
            if (stack) return stack;
            window = window.transientFor;
        }
        return null;
    }

    function onCurrentSpace(window) {
        return window && window.output
            && (window.onAllDesktops || window.desktops.indexOf(Workspace.currentDesktopForScreen(window.output)) !== -1)
            && (window.activities.length === 0 || window.activities.indexOf(Workspace.currentActivity) !== -1);
    }

    function stackVisible(stack) {
        // Read imperatively: this list has no notifier. Window signals schedule updates.
        const current = stack.current;
        if (!current || current.minimized || current.hidden || current.fullScreen || !onCurrentSpace(current)) return false;
        const r = current.frameGeometry;
        if (Workspace.windowAt(Qt.point(r.x + r.width / 2, r.y + r.height / 2), -1).indexOf(current) === -1) return false;
        const order = Workspace.stackingOrder;
        const area = stack.groupRect;
        for (let i = order.length - 1; i >= 0; --i) {
            const w = order[i];
            if (w === current) return true;
            if (w.deleted || w.minimized || w.hidden || !onCurrentSpace(w)
                || w.popupWindow || w.outline || w.caption === "Window Stacks — tab strip"
                || !(w.normalWindow || w.dialog || w.utility) || stack.ownsFocus(w)) continue;
            const g = w.frameGeometry;
            if (g.x < area.x + area.width && g.x + g.width > area.x
                && g.y < area.y + area.height && g.y + g.height > area.y) return false;
        }
        return false;
    }

    function eligible(window) {
        return window && window.normalWindow && !window.specialWindow
            && !window.fullScreen && window.resizeable && window.moveable
            && window.minimizable && !window.skipTaskbar;
    }

    function joinActive() {
        const window = Workspace.activeWindow;
        if (!eligible(window)) return;
        if (stackFor(window)) {
            pending = window;
            return;
        }
        const selected = stackFor(pending);
        const local = stacks.filter(s => s.current && s.current.output === window.output && onCurrentSpace(s.current))
            .sort((a, b) => b.current.stackingOrder - a.current.stackingOrder)[0];
        if (selected || local) {
            (selected || local).add(window);
        } else if (pending && pending !== window && eligible(pending) && pending.output === window.output) {
            const first = pending;
            pending = null;
            const stack = stackComponent.createObject(root, { manager: root, groupRect: first.frameGeometry });
            stacks = stacks.concat([stack]);
            stack.add(first);
            stack.add(window);
        } else pending = window;
    }

    function removeStack(stack) {
        if (shuttingDown) return;
        stacks = stacks.filter(s => s !== stack);
        stack.destroy();
    }

    onPendingChanged: {
        if (pending) {
            Workspace.showOutline(pending.frameGeometry);
            selectionTimeout.restart();
        } else Workspace.hideOutline();
    }

    Timer {
        id: selectionTimeout
        interval: 30000
        onTriggered: root.pending = null
    }

    Component { id: stackComponent; Stack {} }

    ShortcutHandler {
        name: "WindowStacksJoin"
        text: "Window Stacks: select / add window"
        sequence: "Meta+S"
        onActivated: root.joinActive()
    }
    ShortcutHandler {
        name: "WindowStacksNext"
        text: "Window Stacks: next tab"
        sequence: "Meta+Alt+PgDown"
        onActivated: { const stack = root.stackFor(Workspace.activeWindow); if (stack) stack.cycle(1); }
    }
    ShortcutHandler {
        name: "WindowStacksPrevious"
        text: "Window Stacks: previous tab"
        sequence: "Meta+Alt+PgUp"
        onActivated: { const stack = root.stackFor(Workspace.activeWindow); if (stack) stack.cycle(-1); }
    }
    ShortcutHandler {
        name: "WindowStacksDetach"
        text: "Window Stacks: detach active tab"
        sequence: "Meta+Ctrl+U"
        onActivated: { const stack = root.stackFor(Workspace.activeWindow); if (stack) stack.detach(stack.current, false); }
    }
    ShortcutHandler {
        name: "WindowStacksDissolve"
        text: "Window Stacks: dissolve stack"
        sequence: "Meta+Ctrl+Shift+U"
        onActivated: { const stack = root.stackFor(Workspace.activeWindow); if (stack) stack.dissolve(); }
    }
    ShortcutHandler {
        name: "WindowStacksCancel"
        text: "Window Stacks: cancel selection"
        sequence: "Meta+Alt+Escape"
        onActivated: root.pending = null
    }

    Connections {
        target: Workspace
        function onWindowActivated() { root.windowRevision++; }
        function onWindowAdded(window) {
            root.trackedWindows = root.trackedWindows.concat([window]);
            root.windowRevision++;
        }
        function onWindowRemoved(window) {
            if (root.pending === window) root.pending = null;
            root.trackedWindows = root.trackedWindows.filter(w => w !== window);
            root.windowRevision++;
        }
        function onCurrentDesktopChanged() { root.windowRevision++; }
        function onCurrentActivityChanged() { root.windowRevision++; }
        function onScreensChanged() { root.windowRevision++; }
    }

    Instantiator {
        model: root.trackedWindows
        delegate: Connections {
            required property var modelData
            target: modelData
            function onFrameGeometryChanged() { root.windowRevision++; }
            function onStackingOrderChanged() { root.windowRevision++; }
            function onMinimizedChanged() { root.windowRevision++; }
            function onHiddenChanged() { root.windowRevision++; }
            function onFullScreenChanged() { root.windowRevision++; }
            function onOutputChanged() { root.windowRevision++; }
            function onDesktopsChanged() { root.windowRevision++; }
            function onActivitiesChanged() { root.windowRevision++; }
        }
    }

    Component.onCompleted: {
        trackedWindows = Array.from(Workspace.windows);
        console.info("windowstacks: loaded (multiple stacks)");
    }
    Component.onDestruction: {
        shuttingDown = true;
        Workspace.hideOutline();
        for (const stack of stacks) stack.restoreAll();
    }
}
