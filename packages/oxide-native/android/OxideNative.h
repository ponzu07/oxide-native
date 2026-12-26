#pragma once

#include <OxideNativeSpecJSI.h>
#include <vector>

namespace facebook::react {

class OxideNative final : public NativeOxideCxxSpec<OxideNative> {
 public:
  explicit OxideNative(std::shared_ptr<CallInvoker> invoker);
  std::vector<double> start(jsi::Runtime& runtime);
  std::vector<double> event(jsi::Runtime& runtime, double id, double phase, double x, double y);
};

} // namespace facebook::react
