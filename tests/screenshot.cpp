#include <QCoreApplication>
#include <QDBusInterface>
#include <QDBusReply>
#include <QDBusUnixFileDescriptor>
#include <QImage>
#include <QTextStream>
#include <cerrno>
#include <cstring>
#include <poll.h>
#include <unistd.h>

int main(int argc, char **argv)
{
    QCoreApplication app(argc, argv);
    QTextStream err(stderr);
    if (argc != 2) {
        err << "Usage: screenshot OUTPUT.png\n";
        return 2;
    }
    int fds[2];
    if (pipe(fds) != 0) {
        err << "pipe: " << strerror(errno) << '\n';
        return 1;
    }
    QDBusInterface screenshot("org.kde.KWin.ScreenShot2", "/org/kde/KWin/ScreenShot2",
                              "org.kde.KWin.ScreenShot2");
    screenshot.setTimeout(15000);
    const QVariantMap options{{"include-cursor", false}, {"hide-caller-windows", false}};
    QDBusUnixFileDescriptor sink(fds[1]);
    const QDBusReply<QVariantMap> reply = screenshot.call("CaptureWorkspace", options,
                                                        QVariant::fromValue(sink));
    close(fds[1]);
    if (!reply.isValid()) {
        err << reply.error().name() << ": " << reply.error().message() << '\n';
        close(fds[0]);
        return 1;
    }
    const QVariantMap info = reply.value();
    const int width = info.value("width").toInt();
    const int height = info.value("height").toInt();
    const int stride = info.value("stride").toInt();
    const auto format = QImage::Format(info.value("format").toInt());
    const qint64 size = qint64(stride) * height;
    if (width <= 0 || height <= 0 || stride <= 0 || size > 256 * 1024 * 1024) {
        err << "Invalid image metadata\n";
        close(fds[0]);
        return 1;
    }
    QByteArray bytes(size, Qt::Uninitialized);
    qint64 offset = 0;
    while (offset < size) {
        pollfd fd{fds[0], POLLIN, 0};
        const int ready = poll(&fd, 1, 15000);
        if (ready < 0 && errno == EINTR)
            continue;
        if (ready <= 0) {
            err << "Timed out reading screenshot pixels\n";
            close(fds[0]);
            return 1;
        }
        const ssize_t count = read(fds[0], bytes.data() + offset, size - offset);
        if (count < 0 && errno == EINTR)
            continue;
        if (count <= 0) {
            err << "Incomplete screenshot pixels: " << offset << '/' << size << '\n';
            close(fds[0]);
            return 1;
        }
        offset += count;
    }
    close(fds[0]);
    const QImage image(reinterpret_cast<const uchar *>(bytes.constData()), width, height, stride, format);
    if (!image.save(QString::fromLocal8Bit(argv[1]), "PNG")) {
        err << "Could not save screenshot\n";
        return 1;
    }
    QTextStream(stdout) << argv[1] << " (" << width << 'x' << height << ")\n";
}
