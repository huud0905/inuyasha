# Include from native_cpp/CMakeLists.txt in its IOS branch. The module
# configures InuYasha immediately if that target already exists.
# Otherwise call inuyasha_configure_ios_target(InuYasha) after add_executable.
#
# Prepare native_cpp/Content before configuring for iphoneos with Xcode.
# Build and package with:
#   cmake --build <build-dir> --config Release --target InuYasha_ipa

if(CMAKE_SCRIPT_MODE_FILE)
    if(NOT DEFINED INUYASHA_IOS_APP OR
       NOT IS_DIRECTORY "${INUYASHA_IOS_APP}" OR
       NOT DEFINED INUYASHA_IOS_IPA)
        message(FATAL_ERROR "Packaging requires an existing INUYASHA_IOS_APP and an INUYASHA_IOS_IPA output path")
    endif()

    get_filename_component(_ipa "${INUYASHA_IOS_IPA}" ABSOLUTE)
    get_filename_component(_output_dir "${_ipa}" DIRECTORY)
    get_filename_component(_app_name "${INUYASHA_IOS_APP}" NAME)
    get_filename_component(_app "${INUYASHA_IOS_APP}" ABSOLUTE)
    if(NOT _app_name MATCHES "\\.app$" OR NOT EXISTS "${_app}/Info.plist")
        message(FATAL_ERROR "Expected a built iOS application bundle at ${_app}")
    endif()

    string(RANDOM LENGTH 16 ALPHABET 0123456789abcdef _suffix)
    set(_stage "${_output_dir}/.inuyasha-ipa-${_suffix}")
    file(MAKE_DIRECTORY "${_stage}/Payload")
    file(COPY "${_app}" DESTINATION "${_stage}/Payload" USE_SOURCE_PERMISSIONS)
    execute_process(
        COMMAND "${CMAKE_COMMAND}" -E tar cf "${_stage}/unsigned.ipa" --format=zip Payload
        WORKING_DIRECTORY "${_stage}"
        RESULT_VARIABLE _archive_result
    )
    if(NOT _archive_result STREQUAL "0")
        file(REMOVE_RECURSE "${_stage}")
        message(FATAL_ERROR "Could not package ${_app}: ${_archive_result}")
    endif()
    file(RENAME "${_stage}/unsigned.ipa" "${_ipa}")
    file(REMOVE_RECURSE "${_stage}")
    message(STATUS "Wrote ${_ipa}")
    return()
endif()

include_guard(DIRECTORY)
if(NOT IOS)
    return()
endif()

enable_language(OBJC OBJCXX)

function(inuyasha_configure_ios_target target)
    if(NOT TARGET "${target}")
        message(FATAL_ERROR "Unknown iOS app target: ${target}")
    endif()
    get_property(_configured TARGET "${target}" PROPERTY INUYASHA_IOS_CONFIGURED)
    if(_configured)
        return()
    endif()

    set(_ios_dir "${CMAKE_CURRENT_FUNCTION_LIST_DIR}")
    get_filename_component(_native_root "${_ios_dir}/../.." ABSOLUTE)
    set(_content_dir "${_native_root}/Content")
    set(_sources
        "${_ios_dir}/main.m"
        "${_ios_dir}/AppController.h"
        "${_ios_dir}/AppController.mm"
        "${_ios_dir}/GameSceneDelegate.h"
        "${_ios_dir}/GameSceneDelegate.mm"
        "${_ios_dir}/RootViewController.h"
        "${_ios_dir}/RootViewController.mm"
        "${_native_root}/Source/platform/ios/IPlatformIOS.mm"
    )

    # Accept platform sources already listed by the caller, including relative paths.
    get_target_property(_existing_sources "${target}" SOURCES)
    get_target_property(_target_dir "${target}" SOURCE_DIR)
    foreach(_source IN LISTS _existing_sources)
        get_filename_component(_absolute "${_source}" ABSOLUTE BASE_DIR "${_target_dir}")
        list(REMOVE_ITEM _sources "${_absolute}")
    endforeach()
    if(_sources)
        target_sources("${target}" PRIVATE ${_sources})
    endif()

    target_include_directories("${target}" PRIVATE "${_native_root}/Source")
    target_compile_options("${target}" PRIVATE
        "$<$<COMPILE_LANGUAGE:OBJC,OBJCXX>:-fobjc-arc>"
    )
    set_target_properties("${target}" PROPERTIES
        MACOSX_BUNDLE TRUE
        MACOSX_BUNDLE_INFO_PLIST "${_ios_dir}/Info.plist"
        OBJCXX_STANDARD 20
        OBJCXX_STANDARD_REQUIRED TRUE
        XCODE_ATTRIBUTE_PRODUCT_BUNDLE_IDENTIFIER "com.inuyasha.nativecpp"
        XCODE_ATTRIBUTE_IPHONEOS_DEPLOYMENT_TARGET "13.0"
        XCODE_ATTRIBUTE_ENABLE_BITCODE "NO"
        XCODE_ATTRIBUTE_CODE_SIGNING_ALLOWED "NO"
        XCODE_ATTRIBUTE_CODE_SIGNING_REQUIRED "NO"
        XCODE_ATTRIBUTE_CODE_SIGN_IDENTITY ""
        XCODE_ATTRIBUTE_TARGETED_DEVICE_FAMILY "1,2"
    )

    foreach(_name IN ITEMS UIKit Foundation Metal QuartzCore AudioToolbox
                           AVFoundation Security SystemConfiguration CoreGraphics)
        find_library(INUYASHA_IOS_${_name}_FRAMEWORK NAMES "${_name}" REQUIRED)
        target_link_libraries("${target}" "${INUYASHA_IOS_${_name}_FRAMEWORK}")
    endforeach()

    # Mirror Content/ cleanly into <App>.app/Content (remove stale files before copying)
    add_custom_command(TARGET "${target}" POST_BUILD
        COMMAND "${CMAKE_COMMAND}" -E rm -rf "$<TARGET_BUNDLE_DIR:${target}>/Content"
        COMMAND "${CMAKE_COMMAND}" -E copy_directory
            "${_content_dir}"
            "$<TARGET_BUNDLE_DIR:${target}>/Content"
        COMMENT "Mirroring InuYasha Content/ into iOS .app bundle"
    )
    if(EXISTS "${_ios_dir}/icons")
        add_custom_command(TARGET "${target}" POST_BUILD
            COMMAND "${CMAKE_COMMAND}" -E copy_directory
                "${_ios_dir}/icons"
                "$<TARGET_BUNDLE_DIR:${target}>"
            COMMENT "Copying iOS PNG AppIcons into .app bundle root"
        )
    endif()

    if(NOT CMAKE_OSX_SYSROOT MATCHES "[Ss]imulator")
        # Explicit content sync before IPA packaging so incremental asset-only builds stay fresh
        add_custom_target("${target}_sync_content"
            COMMAND "${CMAKE_COMMAND}" -E rm -rf "$<TARGET_BUNDLE_DIR:${target}>/Content"
            COMMAND "${CMAKE_COMMAND}" -E copy_directory
                "${_content_dir}"
                "$<TARGET_BUNDLE_DIR:${target}>/Content"
            DEPENDS "${target}"
            COMMENT "Syncing InuYasha Content/ before iOS IPA packaging"
            VERBATIM
        )
        add_custom_target("${target}_ipa"
            COMMAND "${CMAKE_COMMAND}"
                "-DINUYASHA_IOS_APP=$<TARGET_BUNDLE_DIR:${target}>"
                "-DINUYASHA_IOS_IPA=$<TARGET_FILE_DIR:${target}>/../InuYasha-iOS-Unsigned.ipa"
                -P "${_ios_dir}/CMakeIOSBundle.cmake"
            DEPENDS "${target}" "${target}_sync_content"
            VERBATIM
        )
    endif()
    set_property(TARGET "${target}" PROPERTY INUYASHA_IOS_CONFIGURED TRUE)
endfunction()

if(TARGET InuYasha)
    inuyasha_configure_ios_target(InuYasha)
elseif(TARGET InuYashaNative)
    inuyasha_configure_ios_target(InuYashaNative)
endif()

# The workspace supplies the interface header and Win32 target helper.
# The top-level target, AppDelegate implementation and Xcode build were
# unavailable for integration verification here.
