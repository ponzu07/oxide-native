#pragma once

#include <OxideNativeSpecJSI.h>
#include <string>
#include <vector>

namespace facebook::react {

class OxideNative final : public NativeOxideCxxSpec<OxideNative> {
 public:
  explicit OxideNative(std::shared_ptr<CallInvoker> invoker);
  std::vector<double> start(jsi::Runtime& runtime);
  std::vector<double> event(jsi::Runtime& runtime, double id, double phase, double x, double y);
  std::vector<double> change(jsi::Runtime& runtime, double id, const std::string& text);
  std::vector<double> load(jsi::Runtime& runtime, const std::string& json);
  std::string store(jsi::Runtime& runtime);
};

} // namespace facebook::react
