#pragma once

#if __has_include("axmol/platform/ios/AxmolSceneDelegate.h")
#import "axmol/platform/ios/AxmolSceneDelegate.h"
#else
#import "platform/ios/AxmolSceneDelegate.h"
#endif

API_AVAILABLE(ios(13.0))
@interface GameSceneDelegate : AxmolSceneDelegate

@end
