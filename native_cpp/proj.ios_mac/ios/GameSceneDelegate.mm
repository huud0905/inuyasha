#import "GameSceneDelegate.h"
#import "RootViewController.h"

API_AVAILABLE(ios(13.0))
@implementation GameSceneDelegate

- (UIViewController *)createRootViewController
{
    return [[RootViewController alloc] init];
}

- (void)scene:(UIScene *)scene
    willConnectToSession:(UISceneSession *)session
                 options:(UISceneConnectionOptions *)connectionOptions
{
    [UIApplication sharedApplication].idleTimerDisabled = YES;
    [super scene:scene willConnectToSession:session options:connectionOptions];
}

@end
