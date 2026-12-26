#include "OxideNative.h"

#include <cmath>
#include <cstdint>
#include <utility>

extern "C" {
uint32_t oxide_start();
uint32_t oxide_event(uint32_t id, uint32_t phase, double x, double y);
const double* oxide_output();
}

namespace facebook::react {
namespace {

uint32_t asUint32(jsi::Runtime& runtime, double value) {
  if (!(value >= 0 && value <= UINT32_MAX && std::trunc(value) == value)) {
    throw jsi::JSError(runtime, "Expected an unsigned 32-bit integer");
  }
  return static_cast<uint32_t>(value);
}

std::vector<double> readOutput(uint32_t length) {
  if (length == 0) return {};
  const double* output = oxide_output();
  return {output, output + length};
}

} // namespace

OxideNative::OxideNative(std::shared_ptr<CallInvoker> invoker)
    : NativeOxideCxxSpec(std::move(invoker)) {}

std::vector<double> OxideNative::start(jsi::Runtime&) {
  return readOutput(oxide_start());
}

std::vector<double> OxideNative::event(
    jsi::Runtime& runtime, double id, double phase, double x, double y) {
  return readOutput(oxide_event(asUint32(runtime, id), asUint32(runtime, phase), x, y));
}

} // namespace facebook::react
