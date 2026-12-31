#!/bin/bash
set -euo pipefail

case "${1:-}" in
  counter) scheme=OxideCounter ;;
  todo) scheme=OxideTasks ;;
  catima) scheme=CatimaOxide ;;
  form) scheme=OxideForm ;;
  notes) scheme=OxideNotes ;;
  *) echo 'Usage: bash scripts/test-ios.sh counter|todo|catima|form|notes release|expo-go' >&2; exit 2 ;;
esac
mode=${2:-release}
[[ "$mode" == release || "$mode" == expo-go ]] || exit 2

cd "$(dirname "$0")/.."
root=$PWD
out="$root/target/ios/$1"
mkdir -p "$out"
echo "Testing $1 in $mode"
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
  exec bash scripts/ios/expo-go.sh "$udid" "$1"
fi

case "$1" in
  catima) cd apps/catima ;;
  form|notes) cd "target/$scheme" ;;
  *) cd "examples/$1" ;;
esac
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
if [[ "$1" == form ]];then
  installed=$(xcrun simctl get_app_container "$udid" "$bundle_id" app)
  check="$root/target/ios/spacing"
  cp "$installed/Info.plist" "$check/Info.plist"
  test -s "$installed/Assets.car"
  test "$(plutil -extract CFBundleIdentifier raw "$installed/Info.plist")" = jp.example.borrow
  plutil -extract CFBundleIcons xml1 "$installed/Info.plist" -o "$check/icons.plist"
  plutil -p "$check/icons.plist"
  cp ios/OxideForm/Images.xcassets/AppIcon.appiconset/Contents.json "$check/icon.json"
  cp ios/OxideForm/Images.xcassets/AppIcon.appiconset/App-Icon-1024x1024@1x.png "$check/app-icon.png"
  echo "ICON_IN_BUNDLE $bundle_id"
fi
cd "$root"
bash scripts/ios/smoke.sh "$udid" "$bundle_id" "$1"
