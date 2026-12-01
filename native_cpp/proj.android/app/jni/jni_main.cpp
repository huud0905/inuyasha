#include "AppDelegate.h"
#include "axmol.h"
#include <android/log.h>
#include <jni.h>
#include <memory>

namespace {
std::unique_ptr<AppDelegate> g_appDelegate;
}

// CRITICAL: Axmol 2.x javaactivity-android.cpp declares:
//   void axmol_android_app_init(JNIEnv* env) __attribute__((weak));
// and calls it from JNI_OnLoad BEFORE getGLContextAttrs() / nativeInit().
// If this exact symbol name is missing, Application::getInstance() stays nullptr and crashes immediately!
void axmol_android_app_init(JNIEnv* /*env*/) {
    __android_log_print(ANDROID_LOG_INFO, "InuYasha", "axmol_android_app_init: creating AppDelegate");
    g_appDelegate.reset(new AppDelegate());
}
