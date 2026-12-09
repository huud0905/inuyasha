# Win32 platform sources & target configuration helper for InuYasha Native C++
# Included by native_cpp/CMakeLists.txt on WIN32 builds.

set(INUYASHA_WIN32_DIR "${CMAKE_CURRENT_LIST_DIR}")

set(INUYASHA_WIN32_SOURCES
    "${INUYASHA_WIN32_DIR}/main.cpp"
    "${INUYASHA_WIN32_DIR}/main.h"
    "${INUYASHA_WIN32_DIR}/WinSelfUpdater.cpp"
    "${INUYASHA_WIN32_DIR}/WinSelfUpdater.h"
    "${INUYASHA_WIN32_DIR}/resource.h"
    "${INUYASHA_WIN32_DIR}/game.rc"
)

if(MSVC)
    list(APPEND INUYASHA_WIN32_SOURCES "${INUYASHA_WIN32_DIR}/app.manifest")
endif()

function(inuyasha_configure_win32_target TARGET_NAME)
    if(NOT TARGET "${TARGET_NAME}")
        message(FATAL_ERROR "inuyasha_configure_win32_target: target '${TARGET_NAME}' does not exist")
    endif()

    target_include_directories("${TARGET_NAME}" PRIVATE "${INUYASHA_WIN32_DIR}")

    target_compile_definitions("${TARGET_NAME}" PRIVATE
        UNICODE
        _UNICODE
        WIN32_LEAN_AND_MEAN
        NOMINMAX
    )

    target_link_libraries("${TARGET_NAME}"
        winhttp
        bcrypt
        advapi32
        shell32
        ole32
        user32
        iphlpapi
        ws2_32
        crypt32
    )

    set_target_properties("${TARGET_NAME}" PROPERTIES
        WIN32_EXECUTABLE TRUE
        VS_DPI_AWARE "PerMonitor"
    )

    if(MSVC)
        target_compile_options("${TARGET_NAME}" PRIVATE /utf-8)
        target_link_options("${TARGET_NAME}" PRIVATE /ENTRY:wWinMainCRTStartup)
    endif()
endfunction()
