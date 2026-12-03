#include "main.h"
#include "AppDelegate.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cwchar>
#include <string>

#ifdef _MSC_VER
#pragma comment(lib, "user32.lib")
#pragma comment(lib, "shell32.lib")
#pragma comment(lib, "advapi32.lib")
#pragma comment(lib, "winhttp.lib")
#pragma comment(lib, "ole32.lib")
#endif

namespace inuyasha::win32 {
namespace {

HINSTANCE g_hInstance = nullptr;
HWND g_gameHwnd = nullptr;
WNDPROC g_origWndProc = nullptr;
HHOOK g_cbtHook = nullptr;
bool g_isFullscreen = false;
bool g_startFullscreen = false;
bool g_lockAspectRatio = true;

LONG_PTR g_savedStyle = 0;
LONG_PTR g_savedExStyle = 0;
WINDOWPLACEMENT g_savedPlacement = {sizeof(WINDOWPLACEMENT)};

void ApplyWindowIcons(HWND hwnd) {
    if (!hwnd || !g_hInstance) return;
    HICON hBig = static_cast<HICON>(LoadImageW(
        g_hInstance,
        MAKEINTRESOURCEW(IDI_INUYASHA_ICON),
        IMAGE_ICON,
        GetSystemMetrics(SM_CXICON),
        GetSystemMetrics(SM_CYICON),
        LR_DEFAULTCOLOR));
    HICON hSmall = static_cast<HICON>(LoadImageW(
        g_hInstance,
        MAKEINTRESOURCEW(IDI_SMALL_ICON),
        IMAGE_ICON,
        GetSystemMetrics(SM_CXSMICON),
        GetSystemMetrics(SM_CYSMICON),
        LR_DEFAULTCOLOR));
    if (hBig) {
        SendMessageW(hwnd, WM_SETICON, ICON_BIG, reinterpret_cast<LPARAM>(hBig));
        SetClassLongPtrW(hwnd, GCLP_HICON, reinterpret_cast<LONG_PTR>(hBig));
    }
    if (hSmall) {
        SendMessageW(hwnd, WM_SETICON, ICON_SMALL, reinterpret_cast<LPARAM>(hSmall));
        SetClassLongPtrW(hwnd, GCLP_HICONSM, reinterpret_cast<LONG_PTR>(hSmall));
    }
}

void EnforceLandscapeAspectRatio(HWND hwnd, WPARAM edge, RECT* rect) {
    if (!hwnd || !rect || g_isFullscreen || !g_lockAspectRatio) return;

    RECT winRect{};
    RECT cliRect{};
    if (!GetWindowRect(hwnd, &winRect) || !GetClientRect(hwnd, &cliRect)) return;

    const int frameW = (winRect.right - winRect.left) - (cliRect.right - cliRect.left);
    const int frameH = (winRect.bottom - winRect.top) - (cliRect.bottom - cliRect.top);

    int clientW = std::max(kMinClientWidth, static_cast<int>(rect->right - rect->left) - frameW);
    int clientH = std::max(kMinClientHeight, static_cast<int>(rect->bottom - rect->top) - frameH);

    const bool driveFromHeight = (edge == WMSZ_TOP || edge == WMSZ_BOTTOM);
    if (driveFromHeight) {
        clientW = std::max(kMinClientWidth, static_cast<int>(std::lround(clientH * kAspectRatio)));
        clientH = std::max(kMinClientHeight, static_cast<int>(std::lround(clientW / kAspectRatio)));
    } else {
        clientH = std::max(kMinClientHeight, static_cast<int>(std::lround(clientW / kAspectRatio)));
        clientW = std::max(kMinClientWidth, static_cast<int>(std::lround(clientH * kAspectRatio)));
    }

    const int newWinW = clientW + frameW;
    const int newWinH = clientH + frameH;

    switch (edge) {
        case WMSZ_LEFT:
            rect->left = rect->right - newWinW;
            rect->bottom = rect->top + newWinH;
            break;
        case WMSZ_TOPLEFT:
            rect->left = rect->right - newWinW;
            rect->top = rect->bottom - newWinH;
            break;
        case WMSZ_BOTTOMLEFT:
            rect->left = rect->right - newWinW;
            rect->bottom = rect->top + newWinH;
            break;
        case WMSZ_TOP:
        case WMSZ_TOPRIGHT:
            rect->right = rect->left + newWinW;
            rect->top = rect->bottom - newWinH;
            break;
        case WMSZ_RIGHT:
        case WMSZ_BOTTOM:
        case WMSZ_BOTTOMRIGHT:
        default:
            rect->right = rect->left + newWinW;
            rect->bottom = rect->top + newWinH;
            break;
    }
}

LRESULT CALLBACK GameWindowSubclassProc(HWND hwnd, UINT msg, WPARAM wParam, LPARAM lParam) {
    switch (msg) {
        case WM_KEYDOWN: {
            const bool isRepeat = (lParam & (1LL << 30)) != 0;
            if (wParam == VK_F11 && !isRepeat) {
                ToggleFullscreen(hwnd);
                return 0;
            }
            break;
        }
        case WM_KEYUP: {
            if (wParam == VK_F11) {
                return 0;
            }
            break;
        }
        case WM_SYSKEYDOWN: {
            const bool isRepeat = (lParam & (1LL << 30)) != 0;
            const bool altHeld = (lParam & (1LL << 29)) != 0;
            if (wParam == VK_RETURN && altHeld && !isRepeat) {
                ToggleFullscreen(hwnd);
                return 0;
            }
            break;
        }
        case WM_SIZE: {
            LRESULT res = g_origWndProc
                ? CallWindowProcW(g_origWndProc, hwnd, msg, wParam, lParam)
                : DefWindowProcW(hwnd, msg, wParam, lParam);
            if (wParam != SIZE_MINIMIZED) {
                const int cw = static_cast<int>(LOWORD(lParam));
                const int ch = static_cast<int>(HIWORD(lParam));
                if (cw > 0 && ch > 0) {
                    AppDelegate::syncDesktopResolutionPolicy(static_cast<float>(cw), static_cast<float>(ch));
                }
            }
            return res;
        }
        case WM_EXITSIZEMOVE:
        case WM_DPICHANGED: {
            LRESULT res = g_origWndProc
                ? CallWindowProcW(g_origWndProc, hwnd, msg, wParam, lParam)
                : DefWindowProcW(hwnd, msg, wParam, lParam);
            RECT cr{};
            if (GetClientRect(hwnd, &cr)) {
                const int cw = cr.right - cr.left;
                const int ch = cr.bottom - cr.top;
                if (cw > 0 && ch > 0) {
                    AppDelegate::syncDesktopResolutionPolicy(static_cast<float>(cw), static_cast<float>(ch));
                }
            }
            return res;
        }
        case WM_SIZING: {
            if (lParam) {
                EnforceLandscapeAspectRatio(hwnd, wParam, reinterpret_cast<RECT*>(lParam));
                return TRUE;
            }
            break;
        }
        case WM_GETMINMAXINFO: {
            if (!g_isFullscreen && lParam) {
                auto* mmi = reinterpret_cast<MINMAXINFO*>(lParam);
                RECT r = {0, 0, kMinClientWidth, kMinClientHeight};
                const DWORD style = static_cast<DWORD>(GetWindowLongPtrW(hwnd, GWL_STYLE));
                const DWORD exStyle = static_cast<DWORD>(GetWindowLongPtrW(hwnd, GWL_EXSTYLE));
                AdjustWindowRectEx(&r, style, FALSE, exStyle);
                mmi->ptMinTrackSize.x = r.right - r.left;
                mmi->ptMinTrackSize.y = r.bottom - r.top;
            }
            break;
        }
        case WM_NCDESTROY: {
            WNDPROC orig = g_origWndProc;
            if (orig && hwnd == g_gameHwnd) {
                SetWindowLongPtrW(hwnd, GWLP_WNDPROC, reinterpret_cast<LONG_PTR>(orig));
                g_origWndProc = nullptr;
                g_gameHwnd = nullptr;
                return CallWindowProcW(orig, hwnd, msg, wParam, lParam);
            }
            break;
        }
        default:
            break;
    }
    return g_origWndProc
        ? CallWindowProcW(g_origWndProc, hwnd, msg, wParam, lParam)
        : DefWindowProcW(hwnd, msg, wParam, lParam);
}

bool IsLikelyGameWindow(HWND hwnd) {
    if (!hwnd || !IsWindow(hwnd)) return false;
    // Ignore child windows or tool/helper windows
    if (GetWindow(hwnd, GW_OWNER) != nullptr) return false;
    const LONG_PTR style = GetWindowLongPtrW(hwnd, GWL_STYLE);
    if ((style & WS_CHILD) != 0) return false;

    wchar_t className[128] = {};
    if (GetClassNameW(hwnd, className, static_cast<int>(std::size(className))) > 0) {
        // GLFW 3.x (Axmol 2.x default backend) uses "GLFW30"
        if (wcsncmp(className, L"GLFW", 4) == 0) return true;
        // Skip internal Windows/IME/console helper classes
        if (wcscmp(className, L"IME") == 0 ||
            wcscmp(className, L"MSCTFIME UI") == 0 ||
            wcscmp(className, L"ConsoleWindowClass") == 0 ||
            wcscmp(className, L"tooltips_class32") == 0) {
            return false;
        }
    }
    return (style & WS_OVERLAPPEDWINDOW) != 0;
}

LRESULT CALLBACK CbtWindowWatchProc(int nCode, WPARAM wParam, LPARAM lParam) {
    if (nCode == HCBT_ACTIVATE && g_gameHwnd == nullptr) {
        HWND hwnd = reinterpret_cast<HWND>(wParam);
        if (IsLikelyGameWindow(hwnd)) {
            AttachGameWindow(hwnd);
            if (g_cbtHook) {
                UnhookWindowsHookEx(g_cbtHook);
                g_cbtHook = nullptr;
            }
        }
    }
    return CallNextHookEx(g_cbtHook, nCode, wParam, lParam);
}

void MaybeAttachDebugConsole(LPWSTR lpCmdLine) {
    bool wantConsole = false;
#if defined(_DEBUG)
    wantConsole = true;
#endif
    if (lpCmdLine && wcsstr(lpCmdLine, L"--console") != nullptr) {
        wantConsole = true;
    }
    if (!wantConsole) return;

    if (AllocConsole()) {
        SetConsoleOutputCP(CP_UTF8);
        SetConsoleCP(CP_UTF8);
        FILE* fp = nullptr;
        freopen_s(&fp, "CONOUT$", "w", stdout);
        freopen_s(&fp, "CONOUT$", "w", stderr);
        freopen_s(&fp, "CONIN$", "r", stdin);
    }
}

} // namespace

void InitProcessDpiAwareness() {
    using SetDpiCtxFn = BOOL(WINAPI*)(DPI_AWARENESS_CONTEXT);
    HMODULE hUser32 = GetModuleHandleW(L"user32.dll");
    if (hUser32) {
        auto setDpiCtx = reinterpret_cast<SetDpiCtxFn>(
            GetProcAddress(hUser32, "SetProcessDpiAwarenessContext"));
        if (setDpiCtx && setDpiCtx(DPI_AWARENESS_CONTEXT_PER_MONITOR_AWARE_V2)) {
            return;
        }
    }
    SetProcessDPIAware();
}

void ComputeInitialClientSize(int& outWidth, int& outHeight) {
    RECT work = {0, 0, 1920, 1080};
    if (!SystemParametersInfoW(SPI_GETWORKAREA, 0, &work, 0)) {
        work.right = GetSystemMetrics(SM_CXSCREEN);
        work.bottom = GetSystemMetrics(SM_CYSCREEN);
    }

    RECT frameProbe = {0, 0, kDefaultWindowWidth, kDefaultWindowHeight};
    AdjustWindowRectEx(&frameProbe, WS_OVERLAPPEDWINDOW, FALSE, 0);
    const int frameW = (frameProbe.right - frameProbe.left) - kDefaultWindowWidth;
    const int frameH = (frameProbe.bottom - frameProbe.top) - kDefaultWindowHeight;

    const int workW = std::max(640, static_cast<int>(work.right - work.left));
    const int workH = std::max(360, static_cast<int>(work.bottom - work.top));

    const int maxClientW = std::max(640, static_cast<int>(std::floor((workW - frameW) * 0.92)));
    const int maxClientH = std::max(360, static_cast<int>(std::floor((workH - frameH) * 0.92)));

    int clientW = std::min(kDefaultWindowWidth, maxClientW);
    int clientH = static_cast<int>(std::lround(clientW / kAspectRatio));
    if (clientH > maxClientH) {
        clientH = maxClientH;
        clientW = static_cast<int>(std::lround(clientH * kAspectRatio));
    }
    if (clientW > maxClientW) {
        clientW = maxClientW;
        clientH = static_cast<int>(std::lround(clientW / kAspectRatio));
    }

    outWidth = std::max(640, clientW);
    outHeight = std::max(360, clientH);
}

void CenterWindowInWorkArea(HWND hwnd) {
    if (!hwnd || !IsWindow(hwnd) || g_isFullscreen) return;
    HMONITOR monitor = MonitorFromWindow(hwnd, MONITOR_DEFAULTTONEAREST);
    MONITORINFO mi = {sizeof(MONITORINFO)};
    if (!GetMonitorInfoW(monitor, &mi)) return;

    RECT wr{};
    if (!GetWindowRect(hwnd, &wr)) return;
    const int winW = wr.right - wr.left;
    const int winH = wr.bottom - wr.top;
    const int workW = mi.rcWork.right - mi.rcWork.left;
    const int workH = mi.rcWork.bottom - mi.rcWork.top;

    const int x = mi.rcWork.left + std::max(0, (workW - winW) / 2);
    const int y = mi.rcWork.top + std::max(0, (workH - winH) / 2);
    SetWindowPos(hwnd, nullptr, x, y, 0, 0, SWP_NOSIZE | SWP_NOZORDER | SWP_NOACTIVATE);
}

void AttachGameWindow(HWND hwnd) {
    if (!hwnd || !IsWindow(hwnd) || hwnd == g_gameHwnd) return;

    g_gameHwnd = hwnd;
    ApplyWindowIcons(hwnd);

    WNDPROC prev = reinterpret_cast<WNDPROC>(
        SetWindowLongPtrW(hwnd, GWLP_WNDPROC, reinterpret_cast<LONG_PTR>(GameWindowSubclassProc)));
    if (prev && prev != GameWindowSubclassProc) {
        g_origWndProc = prev;
    }

    if (g_startFullscreen && !g_isFullscreen) {
        ToggleFullscreen(hwnd);
    } else {
        CenterWindowInWorkArea(hwnd);
    }
}

BOOL CALLBACK EnumAttachGameWindowProc(HWND hwnd, LPARAM) {
    if (IsLikelyGameWindow(hwnd)) {
        AttachGameWindow(hwnd);
        return FALSE;
    }
    return TRUE;
}

void AttachCurrentThreadGameWindow() {
    if (g_gameHwnd && IsWindow(g_gameHwnd)) {
        ApplyWindowIcons(g_gameHwnd);
        return;
    }
    EnumThreadWindows(GetCurrentThreadId(), EnumAttachGameWindowProc, 0);
}

bool ToggleFullscreen(HWND hwnd) {
    HWND target = hwnd ? hwnd : g_gameHwnd;
    if (!target || !IsWindow(target)) return false;

    if (!g_isFullscreen) {
        g_savedPlacement.length = sizeof(WINDOWPLACEMENT);
        GetWindowPlacement(target, &g_savedPlacement);
        g_savedStyle = GetWindowLongPtrW(target, GWL_STYLE);
        g_savedExStyle = GetWindowLongPtrW(target, GWL_EXSTYLE);

        HMONITOR monitor = MonitorFromWindow(target, MONITOR_DEFAULTTONEAREST);
        MONITORINFO mi = {sizeof(MONITORINFO)};
        if (!GetMonitorInfoW(monitor, &mi)) return false;

        const LONG_PTR fsStyle = g_savedStyle & ~(WS_CAPTION | WS_THICKFRAME | WS_MINIMIZEBOX | WS_MAXIMIZEBOX | WS_SYSMENU);
        const LONG_PTR fsExStyle = g_savedExStyle & ~(WS_EX_DLGMODALFRAME | WS_EX_WINDOWEDGE | WS_EX_CLIENTEDGE | WS_EX_STATICEDGE);

        SetWindowLongPtrW(target, GWL_STYLE, fsStyle);
        SetWindowLongPtrW(target, GWL_EXSTYLE, fsExStyle);

        const RECT& rc = mi.rcMonitor;
        SetWindowPos(
            target,
            HWND_TOP,
            rc.left,
            rc.top,
            rc.right - rc.left,
            rc.bottom - rc.top,
            SWP_NOOWNERZORDER | SWP_FRAMECHANGED | SWP_SHOWWINDOW);
        g_isFullscreen = true;
    } else {
        SetWindowLongPtrW(target, GWL_STYLE, g_savedStyle);
        SetWindowLongPtrW(target, GWL_EXSTYLE, g_savedExStyle);
        SetWindowPlacement(target, &g_savedPlacement);
        SetWindowPos(
            target,
            nullptr,
            0,
            0,
            0,
            0,
            SWP_NOMOVE | SWP_NOSIZE | SWP_NOZORDER | SWP_NOOWNERZORDER | SWP_FRAMECHANGED | SWP_SHOWWINDOW);
        g_isFullscreen = false;
    }

    RECT cr{};
    if (GetClientRect(target, &cr)) {
        const int cw = cr.right - cr.left;
        const int ch = cr.bottom - cr.top;
        if (cw > 0 && ch > 0) {
            AppDelegate::syncDesktopResolutionPolicy(static_cast<float>(cw), static_cast<float>(ch));
        }
    }

    return g_isFullscreen;
}

bool IsFullscreen() {
    return g_isFullscreen;
}

HWND GetGameWindowHandle() {
    return g_gameHwnd;
}

} // namespace inuyasha::win32

int WINAPI wWinMain(HINSTANCE hInstance, HINSTANCE /*hPrevInstance*/, LPWSTR lpCmdLine, int /*nCmdShow*/) {
    inuyasha::win32::g_hInstance = hInstance;
    inuyasha::win32::InitProcessDpiAwareness();
    inuyasha::win32::MaybeAttachDebugConsole(lpCmdLine);

    // Ensure working directory is always the executable's own folder so
    // Content/ and companion DLLs resolve reliably even when launched from a shortcut.
    {
        wchar_t exePath[MAX_PATH * 4] = {};
        DWORD len = GetModuleFileNameW(nullptr, exePath, static_cast<DWORD>(std::size(exePath)));
        if (len > 0 && len < std::size(exePath)) {
            std::wstring dir(exePath, len);
            size_t slash = dir.find_last_of(L"\\/");
            if (slash != std::wstring::npos) {
                dir.resize(slash);
                SetCurrentDirectoryW(dir.c_str());
            }
        }
    }

    if (lpCmdLine && wcsstr(lpCmdLine, L"--fullscreen") != nullptr) {
        inuyasha::win32::g_startFullscreen = true;
    }
    if (lpCmdLine && wcsstr(lpCmdLine, L"--free-aspect") != nullptr) {
        inuyasha::win32::g_lockAspectRatio = false;
    }

    inuyasha::win32::g_cbtHook = SetWindowsHookExW(
        WH_CBT,
        inuyasha::win32::CbtWindowWatchProc,
        nullptr,
        GetCurrentThreadId());

    AppDelegate app;
    const int exitCode = ax::Application::getInstance()->run();

    if (inuyasha::win32::g_cbtHook) {
        UnhookWindowsHookEx(inuyasha::win32::g_cbtHook);
        inuyasha::win32::g_cbtHook = nullptr;
    }
    return exitCode;
}
