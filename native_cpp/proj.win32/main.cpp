#include "main.h"
#include "WinSelfUpdater.h"
#include "AppDelegate.h"

#include <algorithm>
#include <cmath>
#include <cstdio>
#include <cstdlib>
#include <cstring>
#include <cwchar>
#include <exception>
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
            if (wParam != SIZE_MINIMIZED && !IsIconic(hwnd)) {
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
            if (!IsIconic(hwnd) && GetClientRect(hwnd, &cr)) {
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

        SetLastError(0);
        if (SetWindowLongPtrW(target, GWL_STYLE, fsStyle) == 0 && GetLastError() != 0) {
            return false;
        }
        SetLastError(0);
        if (SetWindowLongPtrW(target, GWL_EXSTYLE, fsExStyle) == 0 && GetLastError() != 0) {
            SetWindowLongPtrW(target, GWL_STYLE, g_savedStyle);
            return false;
        }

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

namespace {

wchar_t g_crashLogPath[MAX_PATH * 2] = {};

void InitCrashLogPath() {
    wchar_t localApp[MAX_PATH] = {};
    DWORD n = GetEnvironmentVariableW(L"LOCALAPPDATA", localApp, MAX_PATH);
    if (n > 0 && n < MAX_PATH - 48) {
        std::wstring dir = std::wstring(localApp, n) + L"\\InuYashaNative";
        CreateDirectoryW(dir.c_str(), nullptr);
        std::wstring full = dir + L"\\inuyasha_crash.log";
        wcsncpy_s(g_crashLogPath, full.c_str(), _TRUNCATE);
        return;
    }
    wcsncpy_s(g_crashLogPath, L"inuyasha_crash.log", _TRUNCATE);
}

void WriteCrashReport(const char* kind, DWORD exceptionCode, void* faultAddr) {
    if (g_cbtHook) {
        UnhookWindowsHookEx(g_cbtHook);
        g_cbtHook = nullptr;
    }

    const wchar_t* path = g_crashLogPath[0] ? g_crashLogPath : L"inuyasha_crash.log";
    HANDLE hFile = CreateFileW(
        path,
        FILE_APPEND_DATA,
        FILE_SHARE_READ | FILE_SHARE_WRITE,
        nullptr,
        OPEN_ALWAYS,
        FILE_ATTRIBUTE_NORMAL,
        nullptr);
    if (hFile == INVALID_HANDLE_VALUE) {
        return;
    }

    SYSTEMTIME st{};
    GetLocalTime(&st);

    char header[512] = {};
    int hLen = std::snprintf(
        header,
        sizeof(header),
        "\r\n===== InuYasha Native Crash [%04u-%02u-%02u %02u:%02u:%02u.%03u] =====\r\n"
        "Kind: %s\r\n"
        "ExceptionCode: 0x%08lX\r\n"
        "FaultAddress: 0x%p\r\n"
        "ThreadId: %lu\r\n",
        st.wYear, st.wMonth, st.wDay, st.wHour, st.wMinute, st.wSecond, st.wMilliseconds,
        kind ? kind : "UNKNOWN",
        static_cast<unsigned long>(exceptionCode),
        faultAddr,
        static_cast<unsigned long>(GetCurrentThreadId()));
    if (hLen > 0) {
        DWORD written = 0;
        WriteFile(hFile, header, static_cast<DWORD>(hLen), &written, nullptr);
    }

    auto logFrame = [hFile](int idx, void* addr) {
        if (!addr) return;
        HMODULE hMod = nullptr;
        char modName[MAX_PATH] = "<unknown>";
        uintptr_t offset = reinterpret_cast<uintptr_t>(addr);
        if (GetModuleHandleExW(
                GET_MODULE_HANDLE_EX_FLAG_FROM_ADDRESS | GET_MODULE_HANDLE_EX_FLAG_UNCHANGED_REFCOUNT,
                reinterpret_cast<LPCWSTR>(addr),
                &hMod) && hMod) {
            char fullMod[MAX_PATH] = {};
            if (GetModuleFileNameA(hMod, fullMod, MAX_PATH) > 0) {
                const char* base = std::strrchr(fullMod, '\\');
                std::snprintf(modName, sizeof(modName), "%s", base ? (base + 1) : fullMod);
            }
            offset = reinterpret_cast<uintptr_t>(addr) - reinterpret_cast<uintptr_t>(hMod);
        }
        char line[384] = {};
        int len = std::snprintf(
            line,
            sizeof(line),
            "  #%02d %s+0x%llX (0x%p)\r\n",
            idx,
            modName,
            static_cast<unsigned long long>(offset),
            addr);
        if (len > 0) {
            DWORD written = 0;
            WriteFile(hFile, line, static_cast<DWORD>(len), &written, nullptr);
        }
    };

    if (faultAddr) {
        logFrame(0, faultAddr);
    }

    void* frames[32] = {};
    const USHORT captured = CaptureStackBackTrace(0, 32, frames, nullptr);
    for (USHORT i = 0; i < captured; ++i) {
        logFrame(static_cast<int>(i + 1), frames[i]);
    }

    CloseHandle(hFile);
}

LONG WINAPI UnhandledCrashFilter(EXCEPTION_POINTERS* ep) {
    DWORD code = 0;
    void* addr = nullptr;
    if (ep && ep->ExceptionRecord) {
        code = ep->ExceptionRecord->ExceptionCode;
        addr = ep->ExceptionRecord->ExceptionAddress;
    }
    WriteCrashReport("SEH_UNHANDLED_EXCEPTION", code, addr);
    return EXCEPTION_EXECUTE_HANDLER;
}

void TerminateCrashHandler() {
    WriteCrashReport("CPP_STD_TERMINATE", 0xE0000001u, nullptr);
    std::abort();
}

#ifdef _MSC_VER
void PureCallCrashHandler() {
    WriteCrashReport("CRT_PURECALL", 0xE0000002u, nullptr);
    std::abort();
}

void InvalidParamCrashHandler(const wchar_t*, const wchar_t*, const wchar_t*, unsigned int, uintptr_t) {
    WriteCrashReport("CRT_INVALID_PARAMETER", 0xE0000003u, nullptr);
    std::abort();
}
#endif

void InstallCrashHandlers() {
    InitCrashLogPath();
    SetUnhandledExceptionFilter(UnhandledCrashFilter);
    std::set_terminate(TerminateCrashHandler);
#ifdef _MSC_VER
    _set_purecall_handler(PureCallCrashHandler);
    _set_invalid_parameter_handler(InvalidParamCrashHandler);
#endif
}

}  // namespace

} // namespace inuyasha::win32

// Mỗi máy chỉ chạy một cửa sổ game: mở thêm thì đưa cửa sổ đang chạy lên trước.
// Chờ 8 giây cho bản cũ thoát hẳn (lúc tự cập nhật) rồi mới coi là đang chạy song song.
struct EnumData {
    DWORD currentPid;
    const wchar_t* currentExeName;
    HWND foundHwnd;
};

static BOOL CALLBACK BringExistingWindowToFrontProc(HWND hwnd, LPARAM lParam) {
    if (!IsWindowVisible(hwnd)) {
        return TRUE;
    }
    EnumData* data = reinterpret_cast<EnumData*>(lParam);
    DWORD pid = 0;
    GetWindowThreadProcessId(hwnd, &pid);
    if (pid == 0 || pid == data->currentPid) {
        return TRUE;
    }
    HANDLE hProcess = OpenProcess(PROCESS_QUERY_LIMITED_INFORMATION, FALSE, pid);
    if (!hProcess) {
        hProcess = OpenProcess(PROCESS_QUERY_INFORMATION | PROCESS_VM_READ, FALSE, pid);
    }
    if (hProcess) {
        wchar_t exePath[MAX_PATH * 2] = {};
        DWORD size = static_cast<DWORD>(std::size(exePath));
        if (QueryFullProcessImageNameW(hProcess, 0, exePath, &size) && size > 0) {
            const wchar_t* exeName = wcsrchr(exePath, L'\\');
            if (!exeName) exeName = wcsrchr(exePath, L'/');
            exeName = exeName ? exeName + 1 : exePath;

            if (_wcsicmp(exeName, data->currentExeName) == 0) {
                data->foundHwnd = hwnd;
                if (IsIconic(hwnd)) {
                    ShowWindow(hwnd, SW_RESTORE);
                }
                SetForegroundWindow(hwnd);
                CloseHandle(hProcess);
                return FALSE;
            }
        }
        CloseHandle(hProcess);
    }
    return TRUE;
}

int WINAPI wWinMain(HINSTANCE hInstance, HINSTANCE /*hPrevInstance*/, LPWSTR lpCmdLine, int /*nCmdShow*/) {
    HANDLE hSingleMutex = CreateMutexW(nullptr, TRUE, L"Local\\InuYashaGameSingleInstance");
    if (hSingleMutex != nullptr && GetLastError() == ERROR_ALREADY_EXISTS) {
        DWORD waitRes = WaitForSingleObject(hSingleMutex, 8000);
        if (waitRes != WAIT_OBJECT_0 && waitRes != WAIT_ABANDONED) {
            wchar_t myExePath[MAX_PATH * 2] = {};
            GetModuleFileNameW(nullptr, myExePath, static_cast<DWORD>(std::size(myExePath)));
            const wchar_t* myExeName = wcsrchr(myExePath, L'\\');
            if (!myExeName) myExeName = wcsrchr(myExePath, L'/');
            myExeName = myExeName ? myExeName + 1 : myExePath;

            EnumData data = { GetCurrentProcessId(), myExeName, nullptr };
            EnumWindows(BringExistingWindowToFrontProc, reinterpret_cast<LPARAM>(&data));

            CloseHandle(hSingleMutex);
            return 0;
        }
    }

    inuyasha::win32::g_hInstance = hInstance;
    inuyasha::win32::InstallCrashHandlers();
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

    inuyasha::win32::StartBackgroundUpdateCheck(lpCmdLine);

    AppDelegate app;
    const int exitCode = ax::Application::getInstance()->run();

    inuyasha::win32::StopBackgroundUpdateCheck();

    if (inuyasha::win32::g_cbtHook) {
        UnhookWindowsHookEx(inuyasha::win32::g_cbtHook);
        inuyasha::win32::g_cbtHook = nullptr;
    }
    return exitCode;
}
