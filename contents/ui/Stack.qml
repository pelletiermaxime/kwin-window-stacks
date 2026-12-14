pragma ComponentBehavior: Bound

import QtQuick
import QtQml.Models
import org.kde.kwin

Item {
    id: root
    required property var manager

    readonly property int barHeight: 38
    property var members: []
    property var current: null
    property rect groupRect: Qt.rect(0, 0, 600, 400)
    readonly property rect barRect: Qt.rect(groupRect.x, groupRect.y, groupRect.width, barHeight)
    property bool changing: false
    property bool maximized: false
    property rect restoreRect
    property bool barVisible: false
    property bool closingFocused: false

    // A restored window can be missing from windowAt() for a frame or longer.
    function retryVisibility() {
        if (!barVisible && current) manager.windowRevision++;
    }
    Timer { id: frameRetry; interval: 16; onTriggered: root.retryVisibility() }
    Timer { id: fallbackRetry; interval: 120; onTriggered: root.retryVisibility() }

    function ownsFocus(window) {
        while (window) {
            if (window === current) return true;
            window = window.transientFor;
        }
        return false;
    }

    function entry(window) {
        return members.find(m => m.window === window);
    }

    function remember(window) {
        const r = window.frameGeometry;
        return { window: window, geometry: Qt.rect(r.x, r.y, r.width, r.height), noBorder: window.noBorder,
            maximizeMode: window.maximizeMode, desktops: window.desktops.slice(),
            activities: window.activities.slice() };
    }

    function beginJoin() {
        manager.pending = current;
    }

    function add(window) {
        if (entry(window)) return;
        changing = true;
        members = members.concat([remember(window)]);
        if (current) {
            window.desktops = current.desktops;
            window.activities = current.activities;
        }
        window.setMaximize(false, false);
        window.tile = null;
        window.noBorder = true;
        changing = false;
        activate(window);
    }

    function contentRect() {
        return Qt.rect(groupRect.x, groupRect.y + barHeight,
                       groupRect.width, Math.max(100, groupRect.height - barHeight));
    }

    function place() {
        if (changing || !current) return;
        changing = true;
        const geometry = contentRect();
        for (const m of members) {
            m.window.desktops = current.desktops;
            m.window.activities = current.activities;
            m.window.frameGeometry = geometry;
        }
        changing = false;
    }

    function activate(window, takeFocus = true) {
        if (changing || !entry(window)) return;
        changing = true;
        current = window;
        manager.pending = null;
        window.minimized = false;
        if (takeFocus) Workspace.activeWindow = window;
        for (const m of members) {
            if (m.window !== window) m.window.minimized = true;
        }
        changing = false;
        place();
        manager.windowRevision++;
        frameRetry.restart();
        fallbackRetry.restart();
    }

    function cycle(delta) {
        if (!current || members.length < 2) return;
        const index = members.findIndex(m => m.window === current);
        activate(members[(index + delta + members.length) % members.length].window);
    }

    function restore(m) {
        m.window.minimized = false;
        m.window.noBorder = m.noBorder;
        m.window.desktops = m.desktops;
        m.window.activities = m.activities;
        m.window.setMaximize(false, false);
        m.window.tile = null;
        m.window.frameGeometry = m.geometry;
        m.window.setMaximize((m.maximizeMode & 1) !== 0, (m.maximizeMode & 2) !== 0);
    }

    function detach(window, closed) {
        const m = entry(window);
        if (!m) return;
        const hadFocus = ownsFocus(Workspace.activeWindow)
            || (closed && window === current && closingFocused);
        closingFocused = false;
        changing = true;
        members = members.filter(other => other !== m);
        if (!closed) restore(m);
        if (current === window) current = members.length ? members[0].window : null;
        changing = false;
        if (members.length < 2) dissolve();
        else activate(current, hadFocus);
    }

    function restoreAll() {
        changing = true;
        const old = members;
        members = [];
        current = null;
        maximized = false;
        for (const m of old) restore(m);
        changing = false;
    }

    function dissolve() {
        if (entry(manager.pending)) manager.pending = null;
        restoreAll();
        manager.removeStack(root);
    }

    function geometryChanged(window) {
        if (changing || window !== current || window.minimized || window.fullScreen
            || window.maximizeMode !== 0) return;
        const g = window.frameGeometry;
        const expected = contentRect();
        if (g.x === expected.x && g.y === expected.y
            && g.width === expected.width && g.height === expected.height) return;
        maximized = false;
        if (window.tile) {
            // A native tile includes the strip; release its per-window constraint.
            const tiledRect = Qt.rect(g.x, g.y, g.width, g.height);
            changing = true;
            window.tile = null;
            groupRect = tiledRect;
            changing = false;
        } else groupRect = Qt.rect(g.x, g.y - barHeight, g.width, g.height + barHeight);
        place();
    }

    function moveBy(dx, dy) {
        maximized = false;
        groupRect = Qt.rect(groupRect.x + dx, groupRect.y + dy, groupRect.width, groupRect.height);
        place();
    }

    function toggleMaximize() {
        if (!current) return;
        if (maximized) groupRect = restoreRect;
        else {
            restoreRect = Qt.rect(groupRect.x, groupRect.y, groupRect.width, groupRect.height);
            groupRect = Workspace.clientArea(KWin.MaximizeArea, current);
        }
        maximized = !maximized;
        place();
    }

    TabBar { controller: root }

    Connections {
        target: Workspace
        function onWindowActivated(window) {
            if (!root.changing && root.entry(window)) root.activate(window);
        }
        function onWindowRemoved(window) {
            root.detach(window, true);
        }
    }

    Instantiator {
        model: root.members
        delegate: Connections {
            required property var modelData
            target: modelData.window
            function onClosed() {
                // Capture ownership before KWin changes focus during removal.
                if (target === root.current) root.closingFocused = root.ownsFocus(Workspace.activeWindow);
            }
            function onFrameGeometryChanged() { root.geometryChanged(target); }
            function onDesktopsChanged() { if (target === root.current) root.place(); }
            function onActivitiesChanged() { if (target === root.current) root.place(); }
            function onOutputChanged() {
                if (!root.changing && target === root.current) Qt.callLater(root.followOutput);
            }
            function onMaximizedChanged() {
                if (!root.changing && target === root.current && target.maximizeMode !== 0) {
                    root.changing = true;
                    target.setMaximize(false, false);
                    root.changing = false;
                    if (!root.maximized) root.toggleMaximize();
                }
            }
        }
    }

    function followOutput() {
        if (!current || changing) return;
        const g = current.frameGeometry;
        const area = Workspace.clientArea(KWin.MaximizeArea, current);
        maximized = false;
        const width = Math.min(area.width, g.width);
        const height = Math.min(area.height, g.height + barHeight);
        groupRect = Qt.rect(Math.max(area.x, Math.min(g.x, area.x + area.width - width)),
                            Math.max(area.y, Math.min(g.y - barHeight, area.y + area.height - height)),
                            width, height);
        place();
    }

    Component.onDestruction: restoreAll()
}
