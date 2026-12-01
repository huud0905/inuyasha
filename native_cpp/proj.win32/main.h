#pragma once

#ifndef WIN32_LEAN_AND_MEAN
#define WIN32_LEAN_AND_MEAN
#endif
#ifndef NOMINMAX
#define NOMINMAX
#endif

#include <windows.h>
#include "resource.h"

namespace inuyasha::win32 {

// Default 16:9 landscape design metrics (matching public/src/config.lua 1136x640)
inline constexpr int kDesignWidth        = 1136;
inline constexpr int kDesignHeight       = 640;
inline constexpr int kDefaultWindowWidth = 1280;
inline constexpr int kDefaultWindowHeight = 720;
inline constexpr int kMinClientWidth     = 854;
inline constexpr int kMinClientHeight    = 480;
inline constexpr double kAspectRatio     = 16.0 / 9.0;

// Enable Per-Monitor V2 DPI awareness before creating any window.
void InitProcessDpiAwareness();

// Attach F11 / Alt+Enter fullscreen toggle, 16:9 landscape resize lock, and app icon
// to the created Axmol/GLFW game window.
void AttachGameWindow(HWND hwnd);
void AttachCurrentThreadGameWindow();

// Toggle borderless fullscreen on the active game window (or explicit hwnd).
bool ToggleFullscreen(HWND hwnd = nullptr);
bool IsFullscreen();
HWND GetGameWindowHandle();

} // namespace inuyasha::win32
