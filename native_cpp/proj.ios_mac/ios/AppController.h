#pragma once

#if __has_include("axmol/platform/ios/AxmolAppController.h")
#import "axmol/platform/ios/AxmolAppController.h"
#else
#import "platform/ios/AxmolAppController.h"
#endif

@interface AppController : AxmolAppController

@end
