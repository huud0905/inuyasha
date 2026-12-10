#if defined(__ANDROID__)

#include "core/IPlatform.h"
#include "axmol.h"
#if __has_include("platform/android/jni/JniHelper.h")
#include "platform/android/jni/JniHelper.h"
#elif __has_include("axmol/platform/android/jni/JniHelper.h")
#include "axmol/platform/android/jni/JniHelper.h"
#endif

#include <android/log.h>
#include <string>

namespace inuyasha {

namespace {
constexpr const char* kActivityClass = "com/inuyasha/nativecpp/AppActivity";
}

class IPlatformAndroid final : public IPlatform {
public:
    IPlatformAndroid() {
        initDefaultConfig();
        setConfigValue("Model", "Android");
    }

    ~IPlatformAndroid() override = default;

    std::string getWritableRootPath() const override {
        std::string path = ax::JniHelper::callStaticStringMethod(kActivityClass, "getWritableRootPath");
        if (path.empty()) {
            path = ax::FileUtils::getInstance()->getWritablePath() + "InuYasha/";
            ax::FileUtils::getInstance()->createDirectory(path);
        }
        if (!path.empty() && path.back() != '/') {
            path.push_back('/');
        }
        return path;
    }

    std::string getDeviceUUID() const override {
        std::string uuid = ax::JniHelper::callStaticStringMethod(kActivityClass, "getDeviceUUID");
        return uuid.empty() ? "android-unknown" : uuid;
    }

    std::string getDeviceMAC() const override {
        return "02:00:00:00:00:00";
    }

    std::string getDeviceIMEI() const override {
        return getDeviceUUID();
    }

    std::string getOSType() const override {
        return "android";
    }

    std::string getOSVersion() const override {
        std::string ver = ax::JniHelper::callStaticStringMethod(kActivityClass, "getOSVersion");
        return ver.empty() ? "unknown" : ver;
    }

    bool isLowMemory() const override {
        return ax::JniHelper::callStaticBooleanMethod(kActivityClass, "isLowMemory");
    }

    void dump(const std::string& message) override {
        __android_log_print(ANDROID_LOG_DEBUG, "InuYashaNative", "%s", message.c_str());
    }

    void login(PlatformCallback callback = nullptr) override {
        enqueueMainThreadCallback([callback]() {
            if (callback) {
                callback("{\"ok\":true,\"channel\":\"mqkk\",\"platform\":\"android\"}");
            }
        });
    }

    bool isRechargeSupported() const override {
        return false;
    }

    void recharge(const std::string& orderJson, PlatformCallback callback) override {
        enqueueMainThreadCallback([orderJson, callback]() {
            __android_log_print(ANDROID_LOG_DEBUG, "InuYashaNative", "recharge order: %s", orderJson.c_str());
            if (callback) {
                callback("{\"ok\":false,\"status\":\"unsupported\",\"message\":\"Android native recharge is not enabled; please use Web VietQR\"}");
            }
        });
    }

    bool openUrl(const std::string& url) override {
        return ax::JniHelper::callStaticBooleanMethod(kActivityClass, "openUrl", url);
    }

    bool copyWords(const std::string& text) override {
        return ax::JniHelper::callStaticBooleanMethod(kActivityClass, "copyWords", text);
    }

    void share(const std::string& contentJson, PlatformCallback callback) override {
        const bool accepted = ax::JniHelper::callStaticBooleanMethod(kActivityClass, "shareText", contentJson);
        if (callback) {
            enqueueMainThreadCallback([callback, accepted]() {
                callback(accepted
                    ? "{\"result\":\"success\",\"ok\":true}"
                    : "{\"result\":\"fail\",\"ok\":false,\"Message\":\"Share unavailable\"}");
            });
        }
    }
};

IPlatform* createPlatformInstance() {
    return new IPlatformAndroid();
}

}  // namespace inuyasha

#endif  // __ANDROID__
