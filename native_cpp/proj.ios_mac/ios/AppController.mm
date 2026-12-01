#import "AppController.h"
#import "RootViewController.h"

#include "AppDelegate.h"
#include "axmol.h"

#if __has_include("axmol/platform/ios/RenderViewImpl-ios.h")
#include "axmol/platform/ios/RenderViewImpl-ios.h"
#else
#include "platform/ios/RenderViewImpl-ios.h"
#endif

static AppDelegate s_sharedApplication;

@interface AppController ()
@property(nonatomic, assign) BOOL engineStarted;
@property(nonatomic, assign) BOOL engineInBackground;
@end

@implementation AppController

- (BOOL)application:(UIApplication *)application
    didFinishLaunchingWithOptions:(NSDictionary *)launchOptions
{
    (void)launchOptions;
    auto *engine = ax::Application::getInstance();
    engine->initGLContextAttrs();

    auto *renderView = ax::RenderViewImpl::createWithFullscreen("InuYasha");
    if (!renderView) {
        NSLog(@"InuYasha could not create its Axmol render view.");
        return NO;
    }

    RootViewController *controller = [[RootViewController alloc] init];
    // Axmol owns the creation of the UIWindow and native rendering surface.
    renderView->showWindow((__bridge void *)controller);
    self.window = controller.view.window;
    if (!self.window) {
        NSLog(@"InuYasha could not attach its Axmol render view to a window.");
        return NO;
    }

    ax::Director::getInstance()->setRenderView(renderView);
    application.idleTimerDisabled = YES;
    engine->run();
    self.engineStarted = YES;
    return YES;
}

- (UIInterfaceOrientationMask)application:(UIApplication *)application
    supportedInterfaceOrientationsForWindow:(UIWindow *)window
{
    return UIInterfaceOrientationMaskLandscape;
}

- (void)enterEngineBackground
{
    if (self.engineStarted && !self.engineInBackground) {
        self.engineInBackground = YES;
        ax::Application::getInstance()->applicationDidEnterBackground();
    }
}

- (void)enterEngineForeground
{
    if (self.engineStarted && self.engineInBackground) {
        self.engineInBackground = NO;
        ax::Application::getInstance()->applicationWillEnterForeground();
    }
}

- (void)applicationWillResignActive:(UIApplication *)application
{
    [self enterEngineBackground];
}

- (void)applicationDidEnterBackground:(UIApplication *)application
{
    [self enterEngineBackground];
}

- (void)applicationWillEnterForeground:(UIApplication *)application
{
    [self enterEngineForeground];
}

- (void)applicationDidBecomeActive:(UIApplication *)application
{
    [self enterEngineForeground];
}

- (void)applicationWillTerminate:(UIApplication *)application
{
    [self enterEngineBackground];
    if (self.engineStarted) {
        self.engineStarted = NO;
        ax::Director::getInstance()->stopAnimation();
    }
}

- (void)applicationDidReceiveMemoryWarning:(UIApplication *)application
{
    if (self.engineStarted) {
        ax::Director::getInstance()->purgeCachedData();
    }
}

@end
