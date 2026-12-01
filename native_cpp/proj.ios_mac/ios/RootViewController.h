#pragma once

#if __has_include("axmol/platform/ios/AxmolViewController.h")
#import "axmol/platform/ios/AxmolViewController.h"
#else
#import "platform/ios/AxmolViewController.h"
#endif

@interface RootViewController : AxmolViewController
@end
