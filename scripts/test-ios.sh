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
if [[ $1 == notes ]]; then
  scheme=$(node -p 'require("expo/config-plugins").IOSConfig.XcodeUtils.getProjectName(process.cwd())')
fi
(cd ios && pod install)

# Expoのモジュール検出だけが時間切れになった場合に限り、同じビルドを1回だけやり直す。
scan_timed_out() {
  awk '
    /`ExpoModulesMacros scan-modules` timed out after [0-9]+ ms/ { timeout = 1 }
    /error: Scanning for @ExpoModule classes .*missing from the modules provider/ { missing = 1; next }
    /error:|error\[|Undefined symbols|fatal:/ { other = 1 }
    END { exit !(timeout && missing && !other) }
  ' "$out/build.log"
}

for attempt in 1 2; do
  if xcodebuild -workspace "ios/$scheme.xcworkspace" -scheme "$scheme" \
    -configuration Release -destination 'generic/platform=iOS Simulator' \
    -derivedDataPath "$out" -jobs 3 ARCHS="$(uname -m)" ONLY_ACTIVE_ARCH=NO build >"$out/build.log" 2>&1; then
    break
  else
    status=$?
  fi
  if [[ $attempt == 1 && $status == 65 ]] && scan_timed_out; then
    mv "$out/build.log" "$out/scan-timeout.log"
    echo 'Expo module scan timed out. Retrying the build once.' >&2
    continue
  fi
  grep -E 'error:|^error\[|Undefined symbols|ld: |fatal:' "$out/build.log" | tail -60 || true
  tail -50 "$out/build.log"
  exit 1
done
app="$out/Build/Products/Release-iphonesimulator/$scheme.app"
xcrun simctl bootstatus "$udid" -b
xcrun simctl install "$udid" "$app"
cd "$root"
bash scripts/ios/smoke.sh "$udid" "$bundle_id" "$1"
