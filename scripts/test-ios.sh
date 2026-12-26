#!/bin/bash
set -euo pipefail

case "${1:-}" in
  counter) scheme=OxideCounter ;;
  todo) scheme=OxideTasks ;;
  *) echo 'Usage: bash scripts/test-ios.sh counter|todo' >&2; exit 2 ;;
esac

cd "$(dirname "$0")/.."
root=$PWD
out="$root/target/ios/$1"
mkdir -p "$out"
cd "examples/$1"
bundle_id=$(node -p 'require("./app.json").expo.ios.bundleIdentifier')
xcodebuild -version
npx expo prebuild --platform ios --no-install
(cd ios && pod install)

udid=$(xcrun simctl list devices available -j | node -e '
  const {devices} = JSON.parse(require("node:fs").readFileSync(0));
  const iphone = Object.entries(devices)
    .filter(([runtime]) => runtime.includes(".iOS-"))
    .sort(([a], [b]) => b.localeCompare(a, "en", {numeric: true}))
    .flatMap(([, list]) => list)
    .find(device => device.name.startsWith("iPhone"));
  if (!iphone) throw new Error("No iPhone simulator available");
  console.log(iphone.udid);
')
xcrun simctl bootstatus "$udid" -b
xcodebuild -workspace "ios/$scheme.xcworkspace" -scheme "$scheme" \
  -configuration Release -destination "platform=iOS Simulator,id=$udid" \
  -derivedDataPath "$out" -jobs 3 ONLY_ACTIVE_ARCH=YES build >"$out/build.log" 2>&1 || {
  grep -E 'error:|^error\[|Undefined symbols|ld: |fatal:' "$out/build.log" | tail -60 || true
  tail -50 "$out/build.log"
  exit 1
}
app="$out/Build/Products/Release-iphonesimulator/$scheme.app"
xcrun simctl install "$udid" "$app"
cd "$root"
bash scripts/ios/smoke.sh "$udid" "$bundle_id" "$1"
