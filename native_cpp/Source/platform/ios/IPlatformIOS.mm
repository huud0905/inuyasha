#if defined(__APPLE__)
#import <TargetConditionals.h>
#endif

#if defined(__APPLE__) && TARGET_OS_IPHONE

#import <UIKit/UIKit.h>
#import <Security/Security.h>

#include "core/IPlatform.h"

#include <mutex>
#include <utility>

namespace inuyasha {
namespace {

NSString *const kBackend = @"https://inuyasha-server.onrender.com";
NSString *const kDeviceKey = @"InuYashaNative.DeviceUUID";

NSString *toNSString(const std::string& value)
{
    return [[NSString alloc] initWithBytes:value.data()
                                   length:value.size()
                                 encoding:NSUTF8StringEncoding];
}

std::string toString(NSString *value)
{
    NSData *bytes = [value dataUsingEncoding:NSUTF8StringEncoding];
    if (bytes.length == 0) {
        return {};
    }
    return {static_cast<const char *>(bytes.bytes), bytes.length};
}

std::string jsonResult(NSDictionary *object)
{
    NSData *data = [NSJSONSerialization dataWithJSONObject:object options:0 error:nil];
    if (!data.length) {
        return R"({"State":-1,"Message":"JSON serialization failed"})";
    }
    return {static_cast<const char *>(data.bytes), data.length};
}

void complete(const IPlatform::PlatformCallback& callback, std::string result)
{
    if (callback) {
        IPlatform::getInstance()->enqueueMainThreadCallback(
            [callback, result = std::move(result)] { callback(result); });
    }
}

UIViewController *sharePresenter()
{
    UIApplication *app = UIApplication.sharedApplication;
    for (UIScene *scene in app.connectedScenes) {
        if (![scene isKindOfClass:[UIWindowScene class]] ||
            scene.activationState != UISceneActivationStateForegroundActive) {
            continue;
        }
        for (UIWindow *window in ((UIWindowScene *)scene).windows) {
            if (window.isKeyWindow && window.rootViewController) {
                UIViewController *controller = window.rootViewController;
                while (controller.presentedViewController) {
                    controller = controller.presentedViewController;
                }
                return controller;
            }
        }
    }

    id<UIApplicationDelegate> delegate = app.delegate;
    if (app.applicationState == UIApplicationStateActive &&
        [delegate respondsToSelector:@selector(window)]) {
        UIViewController *controller = delegate.window.rootViewController;
        while (controller.presentedViewController) {
            controller = controller.presentedViewController;
        }
        return controller;
    }
    return nil;
}

} // namespace

class IPlatformIOS final : public IPlatform {
public:
    std::string getWritableRootPath() const override
    {
        @autoreleasepool {
            NSFileManager *files = NSFileManager.defaultManager;
            NSURL *documents = [files URLsForDirectory:NSDocumentDirectory
                                             inDomains:NSUserDomainMask].firstObject;
            NSURL *root = [documents URLByAppendingPathComponent:@"InuYashaNative"
                                                     isDirectory:YES];
            NSError *error = nil;
            if (!root || ![files createDirectoryAtURL:root
                           withIntermediateDirectories:YES
                                            attributes:nil
                                                 error:&error]) {
                NSLog(@"Could not create InuYashaNative storage: %@", error);
                return {};
            }

            if (![root setResourceValue:@YES forKey:NSURLIsExcludedFromBackupKey error:&error]) {
                NSLog(@"Could not exclude InuYashaNative storage from backup: %@", error);
            }
            return toString(root.path) + "/";
        }
    }

    std::string getDeviceUUID() const override
    {
        @autoreleasepool {
            static std::mutex mutex;
            const std::lock_guard<std::mutex> lock(mutex);
            NSDictionary *identity = @{
                (__bridge id)kSecClass: (__bridge id)kSecClassGenericPassword,
                (__bridge id)kSecAttrService: @"com.inuyasha.nativecpp",
                (__bridge id)kSecAttrAccount: kDeviceKey
            };
            NSMutableDictionary *query = [identity mutableCopy];
            query[(__bridge id)kSecReturnData] = @YES;
            query[(__bridge id)kSecMatchLimit] = (__bridge id)kSecMatchLimitOne;

            NSUserDefaults *defaults = NSUserDefaults.standardUserDefaults;
            CFTypeRef item = nullptr;
            const OSStatus status = SecItemCopyMatching((__bridge CFDictionaryRef)query, &item);
            if (status == errSecSuccess) {
                NSData *data = CFBridgingRelease(item);
                NSString *uuid = [[NSString alloc] initWithData:data encoding:NSUTF8StringEncoding];
                if ([[NSUUID alloc] initWithUUIDString:uuid ?: @""]) {
                    [defaults setObject:uuid forKey:kDeviceKey];
                    return toString(uuid);
                }
            }

            NSString *uuid = [defaults stringForKey:kDeviceKey];
            if (![[NSUUID alloc] initWithUUIDString:uuid ?: @""]) {
                uuid = UIDevice.currentDevice.identifierForVendor.UUIDString ?: NSUUID.UUID.UUIDString;
                [defaults setObject:uuid forKey:kDeviceKey];
            }

            NSData *data = [uuid dataUsingEncoding:NSUTF8StringEncoding];
            if (status == errSecItemNotFound) {
                NSMutableDictionary *entry = [identity mutableCopy];
                entry[(__bridge id)kSecValueData] = data;
                entry[(__bridge id)kSecAttrAccessible] =
                    (__bridge id)kSecAttrAccessibleAfterFirstUnlockThisDeviceOnly;
                SecItemAdd((__bridge CFDictionaryRef)entry, nullptr);
            } else if (status == errSecSuccess) {
                NSDictionary *attributes = @{(__bridge id)kSecValueData: data};
                SecItemUpdate((__bridge CFDictionaryRef)identity,
                              (__bridge CFDictionaryRef)attributes);
            }
            return toString(uuid);
        }
    }

    std::string getDeviceMAC() const override { return "02:00:00:00:00:00"; }
    std::string getDeviceIMEI() const override { return getDeviceUUID(); }
    std::string getOSType() const override { return "ios"; }
    std::string getOSVersion() const override { return toString(UIDevice.currentDevice.systemVersion); }

    bool isLowMemory() const override
    {
        return NSProcessInfo.processInfo.physicalMemory < (2ULL * 1024 * 1024 * 1024);
    }

    bool openUrl(const std::string& url) override
    {
        NSString *value = toNSString(url);
        NSURL *destination = value.length ? [NSURL URLWithString:value] : nil;
        NSString *scheme = destination.scheme.lowercaseString;
        if (!scheme.length ||
            (![scheme isEqualToString:@"https"] &&
             ![scheme isEqualToString:@"http"] &&
             ![scheme isEqualToString:@"mailto"])) {
            return false;
        }
        dispatch_async(dispatch_get_main_queue(), ^{
            [UIApplication.sharedApplication openURL:destination options:@{} completionHandler:nil];
        });
        return true;
    }

    bool copyWords(const std::string& text) override
    {
        NSString *value = toNSString(text);
        if (!value) {
            return false;
        }
        dispatch_async(dispatch_get_main_queue(), ^{
            UIPasteboard.generalPasteboard.string = value;
        });
        return true;
    }

    void share(const std::string& contentJson, PlatformCallback callback) override
    {
        NSString *input = toNSString(contentJson);
        NSData *data = [input dataUsingEncoding:NSUTF8StringEncoding];
        id decoded = data.length ? [NSJSONSerialization JSONObjectWithData:data
                                                                   options:NSJSONReadingFragmentsAllowed
                                                                     error:nil] : nil;
        NSDictionary *fields = [decoded isKindOfClass:[NSDictionary class]] ? decoded : nil;
        NSMutableArray *items = [NSMutableArray array];
        id text = fields ? (fields[@"text"] ?: fields[@"title"]) : (decoded ?: input);
        if ([text isKindOfClass:[NSString class]] && [text length]) {
            [items addObject:text];
        }

        id link = fields[@"url"];
        if ([link isKindOfClass:[NSString class]]) {
            NSURL *url = [NSURL URLWithString:link];
            if (url.scheme.length) {
                [items addObject:url];
            }
        }

        dispatch_async(dispatch_get_main_queue(), ^{
            UIViewController *presenter = sharePresenter();
            UIView *source = presenter.viewIfLoaded;
            if (!source.window || presenter.isBeingDismissed || presenter.isBeingPresented ||
                [presenter isKindOfClass:[UIActivityViewController class]] || !items.count) {
                complete(callback, R"({"result":"fail","State":-1,"Message":"Share unavailable"})");
                return;
            }

            UIActivityViewController *activity =
                [[UIActivityViewController alloc] initWithActivityItems:items applicationActivities:nil];
            UIPopoverPresentationController *popover = activity.popoverPresentationController;
            if (popover) {
                popover.sourceView = source;
                popover.sourceRect = CGRectMake(CGRectGetMidX(source.bounds),
                                                CGRectGetMidY(source.bounds), 1, 1);
                popover.permittedArrowDirections = 0;
            }
            activity.completionWithItemsHandler =
                ^(UIActivityType type, BOOL completed, NSArray *returnedItems, NSError *error) {
                    complete(callback, jsonResult(@{
                        @"result": error ? @"fail" : (completed ? @"success" : @"cancel"),
                        @"State": error ? @(-1) : (completed ? @1 : @0),
                        @"Message": error.localizedDescription ?: (completed ? @"Shared" : @"Cancelled")
                    }));
                };
            [presenter presentViewController:activity animated:YES completion:nil];
        });
    }

    void login(PlatformCallback callback) override
    {
        // The credential-free SDK hook maps to the Worker's guest login route.
        NSURLComponents *url = [NSURLComponents componentsWithString:
            [kBackend stringByAppendingString:@"/api/sdk/default"]];
        url.queryItems = @[[NSURLQueryItem queryItemWithName:@"udid"
                                                      value:toNSString(getDeviceUUID())]];
        NSMutableURLRequest *request = [NSMutableURLRequest requestWithURL:url.URL
            cachePolicy:NSURLRequestReloadIgnoringLocalCacheData timeoutInterval:30];
        request.HTTPMethod = @"POST";
        [request setValue:@"application/json" forHTTPHeaderField:@"Accept"];
        NSURLSessionDataTask *task = [NSURLSession.sharedSession dataTaskWithRequest:request
            completionHandler:^(NSData *data, NSURLResponse *response, NSError *error) {
                NSHTTPURLResponse *http = [response isKindOfClass:[NSHTTPURLResponse class]]
                    ? (NSHTTPURLResponse *)response : nil;
                id object = data.length
                    ? [NSJSONSerialization JSONObjectWithData:data options:0 error:nil] : nil;
                if (!error && http.statusCode >= 200 && http.statusCode < 300 &&
                    [object isKindOfClass:[NSDictionary class]]) {
                    complete(callback, {static_cast<const char *>(data.bytes), data.length});
                    return;
                }

                complete(callback, jsonResult(@{
                    @"State": @(-1),
                    @"Message": error.localizedDescription ?: @"Invalid SDK login response",
                    @"HttpStatus": @(http.statusCode)
                }));
            }];
        [task resume];
    }

    bool isRechargeSupported() const override { return false; }

    void recharge(const std::string& orderJson, PlatformCallback callback) override
    {
        // The checked-in Worker has guest login and gameplay order RPCs.
        // It exposes no native checkout endpoint with a payment result contract.
        (void)orderJson;
        complete(callback, jsonResult(@{
            @"State": @(-1),
            @"Message": @"Native checkout is unavailable",
            @"Backend": kBackend
        }));
    }
};

IPlatform* createPlatformInstance()
{
    return new IPlatformIOS();
}

} // namespace inuyasha

#endif
