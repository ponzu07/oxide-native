#include "OxideNative.h"

#include <cmath>
#include <cstdint>
#include <cstring>
#include <utility>

extern "C" {
uint32_t oxide_start();
uint32_t oxide_event(uint32_t id, uint32_t phase, double x, double y);
uint32_t oxide_change(uint32_t id, uint32_t length);
uint32_t oxide_load(uint32_t length);
uint32_t oxide_store();
uint8_t* oxide_input(uint32_t length);
const uint8_t* oxide_state();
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

uint32_t writeInput(jsi::Runtime& runtime, const std::string& text) {
  const uint32_t length = asUint32(runtime, text.size());
  uint8_t* input = oxide_input(length);
  if (length) std::memcpy(input, text.data(), length);
  return length;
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

std::vector<double> OxideNative::change(
    jsi::Runtime& runtime, double id, const std::string& text) {
  return readOutput(oxide_change(asUint32(runtime, id), writeInput(runtime, text)));
}

std::vector<double> OxideNative::load(jsi::Runtime& runtime, const std::string& json) {
  return readOutput(oxide_load(writeInput(runtime, json)));
}

std::string OxideNative::store(jsi::Runtime&) {
  const uint32_t length = oxide_store();
  if (length == 0) return {};
  return std::string(reinterpret_cast<const char*>(oxide_state()), length);
}

} // namespace facebook::react
