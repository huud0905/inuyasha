#include "AppDelegate.h"
#include "axmol.h"
#include <jni.h>
#include <memory>

namespace {
std::unique_ptr<AppDelegate> g_appDelegate;
}

void ax_android_app_init(JNIEnv* /*env*/) {
    AXLOGD("ax_android_app_init: creating InuYasha AppDelegate");
    g_appDelegate = std::make_unique<AppDelegate>();
}
