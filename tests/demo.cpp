#include <QApplication>
#include <QDBusConnection>
#include <QDialog>
#include <QHBoxLayout>
#include <QJsonArray>
#include <QJsonDocument>
#include <QJsonObject>
#include <QLabel>
#include <QPlainTextEdit>
#include <QPointer>
#include <QPushButton>
#include <QVBoxLayout>
#include <QWindow>

class Demo : public QObject {
    Q_OBJECT
    Q_CLASSINFO("D-Bus Interface", "org.kde.KWinWindowStacks.Demo")
    QList<QPointer<QWidget>> windows;
    QString snapshot;
public:
    Demo() {
        const QStringList names{"Blue notes", "Green editor", "Amber custom header"};
        for (int i = 0; i < names.size(); ++i) NewWindow(names[i], i == 2);
    }
public slots:
    int NewWindow(const QString &name, bool customHeader) {
            const int i = windows.size();
            const QStringList colors{"#1d3459", "#1d493b", "#694820"};
            auto *w = new QWidget;
            w->setAttribute(Qt::WA_DeleteOnClose);
            w->setWindowTitle(name);
            w->setObjectName(QString("stack-demo-%1").arg(i));
            if (customHeader) w->setWindowFlag(Qt::FramelessWindowHint);
            w->setStyleSheet(QString("QWidget { background: %1; color: white; } QPlainTextEdit { padding: 12px; }").arg(colors[i % colors.size()]));
            auto *layout = new QVBoxLayout(w);
            auto *header = new QHBoxLayout;
            auto *label = new QLabel(name, w);
            label->setStyleSheet("font-size: 20px; font-weight: bold; padding: 12px;");
            header->addWidget(label, 1);
            auto *dialog = new QPushButton("Open dialog", w);
            connect(dialog, &QPushButton::clicked, this, [this, i] { Dialog(i); });
            header->addWidget(dialog);
            layout->addLayout(header);
            auto *edit = new QPlainTextEdit(w);
            edit->setPlainText("Native Wayland test window\n\nGroup with Meta+S.\nSwitch tabs by clicking the shared strip.\n\nThis editor remains a real, independent application window.");
            layout->addWidget(edit);
            w->resize(600, 390);
            w->move(90 + i * 110, 90 + i * 70);
            windows.append(w);
            w->show();
            return i;
    }
    void Snapshot(const QString &json) { snapshot = json; }
    QString LastSnapshot() const { return snapshot; }
    QString Report() const {
        QJsonArray result;
        for (int i = 0; i < windows.size(); ++i) {
            auto *w = windows[i].data();
            if (!w) { result.append(QJsonObject{{"index", i}, {"closed", true}}); continue; }
            const QRect r = w->frameGeometry();
            result.append(QJsonObject{{"index", i}, {"title", w->windowTitle()},
                {"active", w->isActiveWindow()}, {"minimized", w->isMinimized()},
                {"visible", w->isVisible()}, {"x", r.x()}, {"y", r.y()},
                {"width", r.width()}, {"height", r.height()}});
        }
        return QJsonDocument(QJsonObject{{"platform", QGuiApplication::platformName()}, {"windows", result}}).toJson(QJsonDocument::Compact);
    }
    void Activate(int i) {
        if (i < 0 || i >= windows.size() || !windows[i]) return;
        windows[i]->showNormal();
        windows[i]->raise();
        windows[i]->activateWindow();
        if (windows[i]->windowHandle()) windows[i]->windowHandle()->requestActivate();
    }
    void Rename(int i, const QString &name) {
        if (i >= 0 && i < windows.size() && windows[i]) windows[i]->setWindowTitle(name);
    }
    void Close(int i) { if (i >= 0 && i < windows.size() && windows[i]) windows[i]->close(); }
    void Dialog(int i) {
        if (i < 0 || i >= windows.size() || !windows[i]) return;
        auto *d = new QDialog(windows[i]);
        d->setAttribute(Qt::WA_DeleteOnClose);
        d->setWindowTitle("Stack demo dialog");
        auto *l = new QVBoxLayout(d);
        l->addWidget(new QLabel("A real transient dialog belonging to this tab.", d));
        auto *close = new QPushButton("Close dialog", d);
        connect(close, &QPushButton::clicked, d, &QDialog::accept);
        l->addWidget(close);
        d->resize(360, 140);
        d->show();
    }
    void Quit() { qApp->quit(); }
};

int main(int argc, char **argv) {
    QApplication app(argc, argv);
    app.setApplicationName("kwin-stacks-demo");
    Demo demo;
    auto bus = QDBusConnection::sessionBus();
    if (!bus.registerService("org.kde.KWinWindowStacks.Demo") ||
        !bus.registerObject("/Demo", &demo, QDBusConnection::ExportAllSlots)) return 1;
    return app.exec();
}

#include "demo.moc"
