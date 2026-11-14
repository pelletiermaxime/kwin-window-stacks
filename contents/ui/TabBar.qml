import QtQuick
import QtQuick.Window
import QtQuick.Controls as Controls
import org.kde.kirigami as Kirigami

Window {
    id: bar
    required property var controller

    title: "Window Stacks — tab strip"
    // The script's root Item never enters a visual scene; do not wait for its window.
    transientParent: null
    // KWin treats Qt.Tool's overlapping Popup bits as an outside-click dismissal grab.
    flags: Qt.Window | Qt.FramelessWindowHint | Qt.BypassWindowManagerHint
        | Qt.WindowStaysOnTopHint | Qt.WindowDoesNotAcceptFocus
    visible: controller.barVisible
    x: controller.barRect.x
    y: controller.barRect.y
    width: controller.barRect.width
    height: controller.barRect.height
    color: "#20242c"
    property int wheelDelta: 0

    function revealCurrent() {
        const index = controller.members.findIndex(member => member.window === controller.current);
        if (index < 0) return;
        const tab = tabRepeater.itemAt(index);
        if (!tab) return;
        tabViewport.contentX = Math.max(0, Math.min(tabViewport.contentX, tab.x));
        if (tab.x + tab.width > tabViewport.contentX + tabViewport.width)
            tabViewport.contentX = tab.x + tab.width - tabViewport.width;
    }
    onWidthChanged: Qt.callLater(revealCurrent)
    onVisibleChanged: Qt.callLater(revealCurrent)
    Timer {
        id: wheelReset
        interval: 750
        onTriggered: bar.wheelDelta = 0
    }
    Connections {
        target: controller
        function onCurrentChanged() { Qt.callLater(bar.revealCurrent); }
        function onMembersChanged() { Qt.callLater(bar.revealCurrent); }
    }

    component DragArea: MouseArea {
        property var memberWindow: null
        property string hint: "Drag to move the stack · double-click to maximize"
        property point origin
        property point previous
        property bool dragged: false
        hoverEnabled: true
        acceptedButtons: Qt.LeftButton | Qt.MiddleButton
        cursorShape: pressed && dragged ? Qt.ClosedHandCursor : Qt.ArrowCursor

        function globalPoint(mouse) {
            const p = mapToItem(bar.contentItem, mouse.x, mouse.y);
            return Qt.point(bar.x + p.x, bar.y + p.y);
        }
        onPressed: mouse => {
            origin = globalPoint(mouse);
            previous = origin;
            dragged = false;
        }
        onPositionChanged: mouse => {
            if (!pressed || !(pressedButtons & Qt.LeftButton)) return;
            const p = globalPoint(mouse);
            if (!dragged && Math.abs(p.x - origin.x) + Math.abs(p.y - origin.y) < 6) return;
            dragged = true;
            const dx = p.x - previous.x;
            const dy = p.y - previous.y;
            previous = p;
            controller.moveBy(dx, dy);
        }
        onReleased: mouse => {
            if (!memberWindow || dragged) return;
            if (mouse.button === Qt.MiddleButton) controller.detach(memberWindow);
            else controller.activate(memberWindow);
        }
        onDoubleClicked: mouse => {
            if (mouse.button === Qt.LeftButton) controller.toggleMaximize();
        }
        Controls.ToolTip.visible: containsMouse && !pressed
        Controls.ToolTip.delay: 900
        Controls.ToolTip.text: hint
    }

    Row {
        anchors.fill: parent
        anchors.margins: 3
        spacing: 3

        DragArea {
            width: 18
            height: parent.height
            Text { anchors.centerIn: parent; text: "⠿"; color: "#9da7b8"; font.pixelSize: 18 }
        }

        Flickable {
            id: tabViewport
            width: Math.max(0, parent.width - 18 - 3 * 27 - 4 * parent.spacing)
            height: parent.height
            contentWidth: tabRow.width
            contentHeight: height
            clip: true
            interactive: false

            Row {
                id: tabRow
                height: parent.height
                spacing: 2
                Repeater {
                    id: tabRepeater
                    model: controller.members
                    Rectangle {
                        required property var modelData
                        width: Math.max(64, Math.min(240, (tabViewport.width - (controller.members.length - 1) * 2) / Math.max(1, controller.members.length)))
                        height: tabViewport.height
                        radius: 4
                        color: controller.current === modelData.window ? "#455a78" : tabMouse.containsMouse ? "#333c4b" : "#292f39"
                        border.color: controller.current === modelData.window ? "#8bbcff" : "transparent"
                        Kirigami.Icon {
                            id: appIcon
                            anchors.left: parent.left
                            anchors.leftMargin: 9
                            anchors.verticalCenter: parent.verticalCenter
                            width: 16
                            height: 16
                            source: modelData.window ? modelData.window.icon : ""
                            fallback: "application-x-executable"
                        }
                        Text {
                            anchors.left: appIcon.right
                            anchors.right: parent.right
                            anchors.top: parent.top
                            anchors.bottom: parent.bottom
                            anchors.leftMargin: 6
                            anchors.rightMargin: 9
                            verticalAlignment: Text.AlignVCenter
                            text: modelData.window ? modelData.window.caption : ""
                            elide: Text.ElideRight
                            color: "#f1f4fa"
                            font.pixelSize: 12
                        }
                        DragArea {
                            id: tabMouse
                            anchors.fill: parent
                            memberWindow: modelData.window
                            hint: (modelData.window ? modelData.window.caption : "") + "\nClick to switch · middle-click to detach · scroll to cycle"
                        }
                    }
                }
            }
        }

        Repeater {
            model: [
                { label: "+", hint: "Add a window: focus it, then press Meta+S", action: () => controller.beginJoin() },
                { label: "↗", hint: "Detach the active tab · Meta+Ctrl+U", action: () => controller.detach(controller.current) },
                { label: "×", hint: "Dissolve the stack · Meta+Ctrl+Shift+U", action: () => controller.dissolve() }
            ]
            Rectangle {
                required property var modelData
                width: 27
                height: parent.height
                radius: 4
                color: buttonMouse.containsMouse ? "#495468" : "#303743"
                Text { anchors.centerIn: parent; text: modelData.label; color: "#f1f4fa"; font.pixelSize: 18 }
                MouseArea {
                    id: buttonMouse
                    anchors.fill: parent
                    hoverEnabled: true
                    onClicked: modelData.action()
                    Controls.ToolTip.visible: containsMouse
                    Controls.ToolTip.delay: 600
                    Controls.ToolTip.text: modelData.hint
                }
            }
        }
    }

    MouseArea {
        anchors.fill: parent
        acceptedButtons: Qt.NoButton
        onWheel: wheel => {
            const delta = wheel.angleDelta.y;
            if (bar.wheelDelta * delta < 0) bar.wheelDelta = 0;
            bar.wheelDelta += delta;
            while (Math.abs(bar.wheelDelta) >= 120) {
                const direction = bar.wheelDelta > 0 ? 1 : -1;
                controller.cycle(-direction);
                bar.wheelDelta -= direction * 120;
            }
            wheelReset.restart();
            wheel.accepted = true;
        }
    }
}
