cmake_minimum_required(VERSION 3.22)

set(APP_NAME InuYasha)

project(${APP_NAME} LANGUAGES C CXX)
if(APPLE)
    enable_language(OBJC OBJCXX)
endif()
if(XCODE)
    set(CMAKE_XCODE_GENERATE_TOP_LEVEL_PROJECT_ONLY TRUE)
endif()

set(CMAKE_CXX_STANDARD 20)
set(CMAKE_CXX_STANDARD_REQUIRED ON)
set(CMAKE_CXX_EXTENSIONS OFF)

# ----------------------------------------------------------------------------
# Locate Axmol 2.x Engine Root (via -DAX_ROOT=..., $ENV{AX_ROOT}, or $ENV{AXMOL_ROOT})
# ----------------------------------------------------------------------------
if(NOT DEFINED AX_ROOT OR "${AX_ROOT}" STREQUAL "")
    if(DEFINED ENV{AX_ROOT} AND NOT "$ENV{AX_ROOT}" STREQUAL "")
        set(AX_ROOT "$ENV{AX_ROOT}" CACHE PATH "Path to Axmol 2.x root directory")
    elseif(DEFINED ENV{AXMOL_ROOT} AND NOT "$ENV{AXMOL_ROOT}" STREQUAL "")
        set(AX_ROOT "$ENV{AXMOL_ROOT}" CACHE PATH "Path to Axmol 2.x root directory")
    else()
        message(FATAL_ERROR
            "AX_ROOT is not set. Pass -DAX_ROOT=/path/to/axmol or set the AX_ROOT environment variable.")
    endif()
endif()

# Axmol 2.x AXBuildSet.cmake & AXConfigDefine.cmake require `_AX_ROOT` (normalized CMake path)
file(TO_CMAKE_PATH "${AX_ROOT}" _AX_ROOT)
set(_AX_LUA_PROJ TRUE)
if(ANDROID AND (NOT DEFINED _AX_ANDROID_PROJECT_DIR OR "${_AX_ANDROID_PROJECT_DIR}" STREQUAL ""))
    set(_AX_ANDROID_PROJECT_DIR "${CMAKE_CURRENT_SOURCE_DIR}/proj.android/app")
endif()

# Enable Axmol Lua bindings and disable built-in Spine 3.8/4.x so our dedicated
# Spine 2.1.27 binary parser & runtime (Source/spine21/) owns `sp.SkeletonAnimation`.
set(AX_ENABLE_EXT_LUA ON CACHE BOOL "Enable Axmol Lua bindings" FORCE)
set(AX_ENABLE_EXT_SPINE OFF CACHE BOOL "Disable Axmol Spine 4.x in favor of InuYasha Spine 2.1.27" FORCE)
set(AX_ENABLE_EXT_FAIRYGUI OFF CACHE BOOL "Disable unused FairyGUI (avoids GLoader3D Spine 4.x link dependency)" FORCE)
set(AX_ENABLE_EXT_DRAGONBONES OFF CACHE BOOL "Disable unused DragonBones" FORCE)
set(AX_ENABLE_EXT_GUI ON CACHE BOOL "Enable Axmol GUI extensions" FORCE)
set(AX_ENABLE_EXT_COCOSTUDIO ON CACHE BOOL "Enable Axmol CocoStudio/UI extensions" FORCE)

if(EXISTS "${_AX_ROOT}/cmake/Modules/AXBuildSet.cmake")
    list(APPEND CMAKE_MODULE_PATH "${_AX_ROOT}/cmake/Modules/")
    include(AXBuildSet)
endif()

# ----------------------------------------------------------------------------
# Game Headers & Sources (shared across Windows, Android, iOS)
# ----------------------------------------------------------------------------
set(GAME_HEADER
    Source/AppDelegate.h
    Source/core/IPlatform.h
    Source/core/OtaUpdater.h
    Source/core/NativeNetBridge.h
    Source/core/Spine21Binding.h
    Source/core/LuaCompatBindings.h
    Source/spine21/Spine21Loader.h
)

set(GAME_SOURCE
    Source/AppDelegate.cpp
    Source/core/LuaCompatBindings.cpp
    Source/spine21/Spine21Loader.cpp
    Source/spine21/Spine21Binding.cpp
    Source/ota/OtaUpdater.cpp
    Source/network/NativeNetBridge.cpp
)

# ----------------------------------------------------------------------------
# Platform-specific Sources & Resources
# ----------------------------------------------------------------------------
set(content_folder "${CMAKE_CURRENT_SOURCE_DIR}/Content")

if(WIN32)
    if(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/proj.win32/CMakeLists.txt")
        include("${CMAKE_CURRENT_SOURCE_DIR}/proj.win32/CMakeLists.txt")
        list(APPEND GAME_SOURCE ${INUYASHA_WIN32_SOURCES})
    else()
        list(APPEND GAME_HEADER
            proj.win32/main.h
            proj.win32/WinSelfUpdater.h
            proj.win32/resource.h
        )
        list(APPEND GAME_SOURCE
            proj.win32/main.cpp
            proj.win32/WinSelfUpdater.cpp
            proj.win32/game.rc
        )
    endif()
    list(APPEND GAME_SOURCE
        Source/platform/win32/IPlatformWin32.cpp
    )
elseif(ANDROID)
    list(APPEND GAME_SOURCE
        proj.android/app/jni/jni_main.cpp
        Source/platform/android/IPlatformAndroid.cpp
    )
elseif(APPLE)
    if(IOS)
        list(APPEND GAME_HEADER
            proj.ios_mac/ios/AppController.h
            proj.ios_mac/ios/GameSceneDelegate.h
            proj.ios_mac/ios/RootViewController.h
        )
        list(APPEND GAME_SOURCE
            proj.ios_mac/ios/main.m
            proj.ios_mac/ios/AppController.mm
            proj.ios_mac/ios/GameSceneDelegate.mm
            proj.ios_mac/ios/RootViewController.mm
            Source/platform/ios/IPlatformIOS.mm
        )
        set(APP_UI_RES
            proj.ios_mac/ios/Info.plist
        )
    else()
        list(APPEND GAME_SOURCE
            Source/platform/ios/IPlatformIOS.mm
        )
    endif()
endif()

# ----------------------------------------------------------------------------
# Add Axmol Engine Subdirectory (when not already included by parent build)
# ----------------------------------------------------------------------------
if(NOT TARGET axmol)
    if(EXISTS "${AX_ROOT}/core/CMakeLists.txt")
        add_subdirectory("${AX_ROOT}/core" "${CMAKE_BINARY_DIR}/engine/core")
    elseif(EXISTS "${AX_ROOT}/CMakeLists.txt")
        add_subdirectory("${AX_ROOT}" "${CMAKE_BINARY_DIR}/engine")
    else()
        message(FATAL_ERROR "Could not locate Axmol CMakeLists.txt under AX_ROOT=${AX_ROOT}")
    endif()
endif()

# Ensure Axmol Lua extension is added if not auto-wired by core
if(NOT TARGET axlua AND NOT TARGET ax_lua)
    if(EXISTS "${AX_ROOT}/extensions/scripting/lua-bindings/CMakeLists.txt")
        add_subdirectory(
            "${AX_ROOT}/extensions/scripting/lua-bindings"
            "${CMAKE_BINARY_DIR}/engine/extensions/lua-bindings")
    endif()
endif()

# ----------------------------------------------------------------------------
# Define Target (Executable on Win32/iOS/macOS, Shared Library on Android)
# ----------------------------------------------------------------------------
if(ANDROID)
    add_library(${APP_NAME} SHARED ${GAME_SOURCE} ${GAME_HEADER})
elseif(WIN32)
    add_executable(${APP_NAME} WIN32 ${GAME_SOURCE} ${GAME_HEADER})
elseif(APPLE)
    add_executable(${APP_NAME} MACOSX_BUNDLE ${GAME_SOURCE} ${GAME_HEADER} ${APP_UI_RES})
else()
    add_executable(${APP_NAME} ${GAME_SOURCE} ${GAME_HEADER})
endif()

target_include_directories(${APP_NAME} PRIVATE
    "${CMAKE_CURRENT_SOURCE_DIR}/Source"
    "${CMAKE_CURRENT_SOURCE_DIR}/Source/core"
    "${CMAKE_CURRENT_SOURCE_DIR}/Source/spine21"
)

set(INU_NATIVE_VERSION "1.3.6.0" CACHE STRING "Compiled native client version (major.minor.patch.build)")
target_compile_definitions(${APP_NAME} PRIVATE
    INU_NATIVE_VERSION_RAW=${INU_NATIVE_VERSION}
)

# ----------------------------------------------------------------------------
# Link Axmol Core, Lua Bindings, and OS System Libraries
# (Use plain target_link_libraries signature to match Axmol's AXBuildHelpers.cmake)
# ----------------------------------------------------------------------------
if(TARGET axmol)
    target_link_libraries(${APP_NAME} axmol)
endif()

if(TARGET axlua)
    target_link_libraries(${APP_NAME} axlua)
elseif(TARGET ax_lua)
    target_link_libraries(${APP_NAME} ax_lua)
endif()

if(WIN32)
    if(COMMAND inuyasha_configure_win32_target)
        inuyasha_configure_win32_target(${APP_NAME})
    else()
        target_include_directories(${APP_NAME} PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/proj.win32")
        target_compile_definitions(${APP_NAME} PRIVATE
            UNICODE
            _UNICODE
            NOMINMAX
            WIN32_LEAN_AND_MEAN
        )
        target_link_libraries(${APP_NAME}
            winhttp
            bcrypt
            crypt32
            shell32
            advapi32
            ole32
            user32
            iphlpapi
            ws2_32
        )
    endif()
elseif(ANDROID)
    if(NOT TARGET lua_android_spec AND EXISTS "${_AX_ROOT}/extensions/scripting/lua-bindings/proj.android/CMakeLists.txt")
        add_subdirectory(
            "${_AX_ROOT}/extensions/scripting/lua-bindings/proj.android"
            "${CMAKE_BINARY_DIR}/engine/extensions/lua-android")
    endif()
    if(TARGET cpp_android_spec)
        target_link_libraries(${APP_NAME} -Wl,--whole-archive cpp_android_spec -Wl,--no-whole-archive)
    endif()
    if(TARGET lua_android_spec)
        target_link_libraries(${APP_NAME} -Wl,--whole-archive lua_android_spec -Wl,--no-whole-archive)
    endif()
    target_link_libraries(${APP_NAME}
        android
        log
    )
elseif(APPLE AND IOS)
    target_include_directories(${APP_NAME} PRIVATE "${CMAKE_CURRENT_SOURCE_DIR}/proj.ios_mac/ios")
    target_compile_options(${APP_NAME} PRIVATE
        "$<$<COMPILE_LANGUAGE:OBJC,OBJCXX>:-fobjc-arc>"
    )
    set_target_properties(${APP_NAME} PROPERTIES
        MACOSX_BUNDLE TRUE
        MACOSX_BUNDLE_INFO_PLIST "${CMAKE_CURRENT_SOURCE_DIR}/proj.ios_mac/ios/Info.plist"
        OBJCXX_STANDARD 20
        OBJCXX_STANDARD_REQUIRED ON
        XCODE_ATTRIBUTE_PRODUCT_BUNDLE_IDENTIFIER "com.inuyasha.nativecpp"
        XCODE_ATTRIBUTE_TARGETED_DEVICE_FAMILY "1,2"
        XCODE_ATTRIBUTE_IPHONEOS_DEPLOYMENT_TARGET "13.0"
        XCODE_ATTRIBUTE_CODE_SIGNING_ALLOWED "NO"
        XCODE_ATTRIBUTE_CODE_SIGNING_REQUIRED "NO"
        XCODE_ATTRIBUTE_CODE_SIGN_IDENTITY ""
    )
    target_link_libraries(${APP_NAME}
        "-framework Foundation"
        "-framework UIKit"
        "-framework Metal"
        "-framework QuartzCore"
        "-framework AudioToolbox"
        "-framework AVFoundation"
        "-framework CoreGraphics"
        "-framework Security"
        "-framework SystemConfiguration"
        "-framework SafariServices"
    )
    if(EXISTS "${CMAKE_CURRENT_SOURCE_DIR}/proj.ios_mac/ios/CMakeIOSBundle.cmake")
        include("${CMAKE_CURRENT_SOURCE_DIR}/proj.ios_mac/ios/CMakeIOSBundle.cmake")
    endif()
endif()

# ----------------------------------------------------------------------------
# Content / Asset Packaging (uses Axmol helpers when available, else fallback)
# ----------------------------------------------------------------------------
if(COMMAND ax_setup_app_props)
    ax_setup_app_props(${APP_NAME})
endif()

if(COMMAND ax_setup_app_config)
    ax_setup_app_config(${APP_NAME})
endif()

if(WIN32)
    if(COMMAND ax_sync_target_dlls)
        ax_sync_target_dlls(${APP_NAME} LUA)
    elseif(COMMAND ax_copy_target_dll)
        ax_copy_target_dll(${APP_NAME})
    endif()
endif()

if(EXISTS "${content_folder}")
    if(WIN32)
        add_custom_command(TARGET ${APP_NAME} POST_BUILD
            COMMAND ${CMAKE_COMMAND} -E copy_directory
                "${content_folder}"
                "$<TARGET_FILE_DIR:${APP_NAME}>/Content"
            COMMENT "Copying InuYasha native Content/ assets to Win32 output directory"
        )
    elseif(APPLE AND IOS)
        get_property(_ios_configured TARGET ${APP_NAME} PROPERTY INUYASHA_IOS_CONFIGURED)
        if(NOT _ios_configured)
            add_custom_command(TARGET ${APP_NAME} POST_BUILD
                COMMAND ${CMAKE_COMMAND} -E copy_directory
                    "${content_folder}"
                    "$<TARGET_BUNDLE_CONTENT_DIR:${APP_NAME}>/Content"
                COMMENT "Bundling InuYasha native Content/ assets into iOS .app bundle"
            )
        endif()
    endif()
endif()
