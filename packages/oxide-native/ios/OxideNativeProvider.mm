#import <ReactCommon/RCTTurboModule.h>
#include "../android/OxideNative.h"

@interface OxideNativeProvider : NSObject <RCTModuleProvider>
@end

@implementation OxideNativeProvider

- (std::shared_ptr<facebook::react::TurboModule>)getTurboModule:
    (const facebook::react::ObjCTurboModule::InitParams &)params
{
  return std::make_shared<facebook::react::OxideNative>(params.jsInvoker);
}

@end
