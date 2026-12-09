#pragma once

#if defined(_WIN32)

#include <windows.h>

namespace inuyasha::win32 {

/**
 * Returns the compiled native Windows client version string (e.g. "1.3.6.42").
 */
const char* GetNativeClientVersion();

/**
 * Starts the asynchronous background self-update checker for Windows.
 * Safe to call once during startup; never blocks the UI/render thread.
 *
 * Behavior:
 *  - Waits a few seconds after launch so startup/boot isn't slowed down.
 *  - Fetches https://inuyasha.onrender.com/public/native_release.json over HTTPS.
 *  - Compares semantic version (major.minor.patch.build); skips unless remote > local.
 *  - Detects Inno Setup installation (unins000.exe) vs Portable ZIP mode.
 *  - Streams the matching release binary into %TEMP%\InuYashaUpdate\ and verifies
 *    exact 64-hex SHA-256 via Windows CNG (bcrypt.dll) before prompting the user.
 *  - If user confirms, runs either Inno Setup (/SILENT /CLOSEAPPLICATIONS) or a
 *    PowerShell portable replacement helper and cleanly exits to relaunch updated.
 */
void StartBackgroundUpdateCheck(LPCWSTR lpCmdLine);

/**
 * Signals any in-flight update check/download to cancel immediately and joins
 * the worker thread cleanly before process shutdown.
 */
void StopBackgroundUpdateCheck();

}  // namespace inuyasha::win32

#endif  // defined(_WIN32)
