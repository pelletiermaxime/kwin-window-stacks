#include "fake-input-client.h"
#include <wayland-client.h>
#include <linux/input-event-codes.h>
#include <algorithm>
#include <chrono>
#include <cstdlib>
#include <cstring>
#include <iostream>
#include <thread>

static org_kde_kwin_fake_input *input = nullptr;
static void global(void *, wl_registry *registry, uint32_t name, const char *interface, uint32_t version) {
    if (std::strcmp(interface, "org_kde_kwin_fake_input") == 0)
        input = static_cast<org_kde_kwin_fake_input *>(wl_registry_bind(registry, name, &org_kde_kwin_fake_input_interface, std::min(version, 5u)));
}
static void removed(void *, wl_registry *, uint32_t) {}

int main(int argc, char **argv) {
    const char *socket = std::getenv("WAYLAND_DISPLAY");
    if (!socket || std::strncmp(socket, "kwin-stacks-", 12) != 0) {
        std::cerr << "Refusing input outside a kwin-stacks-* nested test display.\n";
        return 2;
    }
    if (argc < 2) { std::cerr << "Usage: input move X Y | click [BUTTON] | key CODE STATE | chord CODE... | wheel DELTA [COUNT] | drag X1 Y1 X2 Y2 [BUTTON [MODIFIER]]\n"; return 2; }
    auto *display = wl_display_connect(nullptr);
    if (!display) { std::cerr << "Cannot connect to test display.\n"; return 1; }
    auto *registry = wl_display_get_registry(display);
    const wl_registry_listener listener{global, removed};
    wl_registry_add_listener(registry, &listener, nullptr);
    wl_display_roundtrip(display);
    if (!input) { std::cerr << "KWin fake-input protocol unavailable.\n"; return 1; }
    org_kde_kwin_fake_input_authenticate(input, "KWin stacks test", "Exercise pointer and keyboard in an isolated nested test compositor");
    wl_display_roundtrip(display);
    auto sync = [&] { wl_display_roundtrip(display); std::this_thread::sleep_for(std::chrono::milliseconds(40)); };
    auto move = [&](int x, int y) { org_kde_kwin_fake_input_pointer_motion_absolute(input, wl_fixed_from_int(x), wl_fixed_from_int(y)); sync(); };
    const std::string command = argv[1];
    if (command == "move" && argc == 4) move(std::atoi(argv[2]), std::atoi(argv[3]));
    else if (command == "click" && argc <= 3) {
        const int button = argc == 3 ? std::atoi(argv[2]) : BTN_LEFT;
        org_kde_kwin_fake_input_button(input, button, WL_POINTER_BUTTON_STATE_PRESSED); sync();
        org_kde_kwin_fake_input_button(input, button, WL_POINTER_BUTTON_STATE_RELEASED); sync();
    } else if (command == "key" && argc == 4) {
        org_kde_kwin_fake_input_keyboard_key(input, std::atoi(argv[2]), std::atoi(argv[3])); sync();
    } else if (command == "chord" && argc >= 3) {
        for (int i = 2; i < argc; ++i) { org_kde_kwin_fake_input_keyboard_key(input, std::atoi(argv[i]), WL_KEYBOARD_KEY_STATE_PRESSED); sync(); }
        for (int i = argc - 1; i >= 2; --i) { org_kde_kwin_fake_input_keyboard_key(input, std::atoi(argv[i]), WL_KEYBOARD_KEY_STATE_RELEASED); sync(); }
    } else if (command == "wheel" && (argc == 3 || argc == 4)) {
        const int count = argc == 4 ? std::atoi(argv[3]) : 1;
        if (count < 1 || count > 120) return 2;
        for (int i = 0; i < count; ++i) {
            org_kde_kwin_fake_input_axis(input, WL_POINTER_AXIS_VERTICAL_SCROLL, wl_fixed_from_int(std::atoi(argv[2]))); sync();
        }
    } else if (command == "drag" && argc >= 6 && argc <= 8) {
        const int x1 = std::atoi(argv[2]), y1 = std::atoi(argv[3]), x2 = std::atoi(argv[4]), y2 = std::atoi(argv[5]);
        const int button = argc >= 7 ? std::atoi(argv[6]) : BTN_LEFT;
        const int modifier = argc == 8 ? std::atoi(argv[7]) : 0;
        move(x1, y1);
        if (modifier) { org_kde_kwin_fake_input_keyboard_key(input, modifier, WL_KEYBOARD_KEY_STATE_PRESSED); sync(); }
        org_kde_kwin_fake_input_button(input, button, WL_POINTER_BUTTON_STATE_PRESSED); sync();
        for (int i = 1; i <= 12; ++i) move(x1 + (x2-x1)*i/12, y1 + (y2-y1)*i/12);
        org_kde_kwin_fake_input_button(input, button, WL_POINTER_BUTTON_STATE_RELEASED); sync();
        if (modifier) { org_kde_kwin_fake_input_keyboard_key(input, modifier, WL_KEYBOARD_KEY_STATE_RELEASED); sync(); }
    } else { std::cerr << "Invalid command or arguments.\n"; return 2; }
    org_kde_kwin_fake_input_destroy(input);
    wl_registry_destroy(registry);
    wl_display_roundtrip(display);
    wl_display_disconnect(display);
}
