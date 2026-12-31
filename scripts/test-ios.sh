#!/bin/bash
set -euo pipefail

case "${1:-}" in
  counter) scheme=OxideCounter ;;
  todo) scheme=OxideTasks ;;
  catima) scheme=CatimaOxide ;;
  form) scheme=OxideForm ;;
  notes) scheme=Library ;;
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
  form) cd "target/$scheme" ;;
  notes) cd target/OxideNotes ;;
  *) cd "examples/$1" ;;
esac
bundle_id=$(node -p 'require("./app.json").expo.ios.bundleIdentifier')
test "$bundle_id" = jp.example.library
case "$OXIDE_LABEL_STAGE" in
 original) expected='読書 / Library 📚' ;;
 update) expected='書庫 / Library 📚' ;;
 *) exit 4 ;;
esac
test "$(node -p 'require("./app.json").expo.name')" = "$expected"
nice -n 10 ./node_modules/.bin/expo prebuild --platform ios --no-clean --no-install
test -f "ios/$scheme.xcodeproj/project.pbxproj"
test "$(grep -c 'name = "Build oxide-native Rust library";' "ios/$scheme.xcodeproj/project.pbxproj")" = 1
test "$(plutil -extract CFBundleDisplayName raw "ios/$scheme/Info.plist")" = "$expected"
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
test "$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")" = "$bundle_id"
test "$(plutil -extract CFBundleDisplayName raw "$app/Info.plist")" = "$expected"
xcrun simctl install "$udid" "$app"
installed=$(xcrun simctl get_app_container "$udid" "$bundle_id" app)
test "$(plutil -extract CFBundleDisplayName raw "$installed/Info.plist")" = "$expected"
echo "DISPLAY_NAME $OXIDE_LABEL_STAGE $bundle_id $expected"
cp "$installed/Info.plist" "$root/target/ios/spacing/$OXIDE_LABEL_STAGE.plist"
cd "$root"
bash scripts/ios/smoke.sh "$udid" "$bundle_id" "$1"
