#!/bin/bash
set -euo pipefail

case "${1:-}" in
  counter) scheme=OxideCounter ;;
  todo) scheme=OxideTasks ;;
  catima) scheme=CatimaOxide ;;
  *) echo 'Usage: bash scripts/test-ios.sh counter|todo|catima release|expo-go' >&2; exit 2 ;;
esac
mode=${2:-release}
[[ "$mode" == release || "$mode" == expo-go ]] || exit 2

cd "$(dirname "$0")/.."
root=$PWD
out="$root/target/ios/$1"
mkdir -p "$out"
xcodebuild -version

export IOS_SIM_SDK
IOS_SIM_SDK=$(xcrun --sdk iphonesimulator --show-sdk-version)
udid=$(xcrun simctl list devices available -j | node -e '
  const {devices} = JSON.parse(require("node:fs").readFileSync(0));
  const sdk = process.env.IOS_SIM_SDK.replaceAll(".", "-");
  const iphone = Object.entries(devices)
    .filter(([runtime]) => runtime.includes(".iOS-"))
    .sort(([a], [b]) => Number(b.endsWith("iOS-" + sdk)) - Number(a.endsWith("iOS-" + sdk)))
    .flatMap(([, list]) => list)
    .find(device => device.name.startsWith("iPhone"));
  if (!iphone) throw new Error("No iPhone simulator available");
  console.log(iphone.udid);
')
echo "iOS simulator SDK $IOS_SIM_SDK, device $udid"
if [[ "$mode" == expo-go ]]; then
  xcrun simctl bootstatus "$udid" -b
  exec bash scripts/ios/expo-go.sh "$udid" "$1"
fi

if [[ $1 == catima ]]; then cd apps/catima; else cd "examples/$1"; fi
bundle_id=$(node -p 'require("./app.json").expo.ios.bundleIdentifier')
npx expo prebuild --platform ios --no-clean --no-install
(cd ios && pod install)
xcodebuild -workspace "ios/$scheme.xcworkspace" -scheme "$scheme" \
  -configuration Release -destination 'generic/platform=iOS Simulator' \
  -derivedDataPath "$out" -jobs 3 ARCHS="$(uname -m)" ONLY_ACTIVE_ARCH=NO build >"$out/build.log" 2>&1 || {
  grep -E 'error:|^error\[|Undefined symbols|ld: |fatal:' "$out/build.log" | tail -60 || true
  tail -50 "$out/build.log"
  exit 1
}
app="$out/Build/Products/Release-iphonesimulator/$scheme.app"
xcrun simctl bootstatus "$udid" -b
xcrun simctl install "$udid" "$app"
cd "$root"
bash scripts/ios/smoke.sh "$udid" "$bundle_id" "$1"
