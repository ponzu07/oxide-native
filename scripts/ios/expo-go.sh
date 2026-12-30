#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 2 || ( $2 != counter && $2 != todo && $2 != catima && $2 != form ) ]]; then
  echo "Usage: $0 <simulator-udid> <counter|todo|catima|form>" >&2
  exit 2
fi

udid=$1
example=$2
cd "$(dirname "$0")/../.."
mkdir -p target/ios
log="$PWD/target/ios/$example-expo.log"

if curl -fsS --max-time 2 http://127.0.0.1:8081/status >/dev/null 2>&1; then
  echo "Stop the server on port 8081 first." >&2
  exit 1
fi

# npmから起動する監視プロセスとMetroを終了時にまとめて止める。
set -m
project=(-w "examples/$example")
if [[ $example == catima ]]; then project=(--prefix apps/catima); fi
if [[ $example == form ]]; then project=(--prefix target/OxideForm); fi
CI=1 EXPO_NO_DEV_MENU=1 EXPO_OFFLINE=1 FORCE_COLOR=0 nice -n 10 npm start "${project[@]}" -- \
  --localhost --port 8081 --max-workers 1 >"$log" 2>&1 &
server=$!
boot=
stop_metro() {
  if [[ -n $boot ]]; then
    kill -TERM -- "-$boot" 2>/dev/null || true
    wait "$boot" 2>/dev/null || true
  fi
  kill -TERM -- "-$server" 2>/dev/null || true
  wait "$server" 2>/dev/null || true
  tail -80 "$log"
}
trap stop_metro EXIT

# Rustの初回ビルド、シミュレーターの起動、Expo Goの展開を並行して進める。
xcrun simctl bootstatus "$udid" -b &
boot=$!
cache=${RUNNER_TEMP:-"$PWD/target/ios"}
version=58.0.9
sha=e3771d2c77a66582058b527ff8a2378b6b35e85ccd4912e543858daa9aa8bed7
archive="$cache/Expo-Go-$version.tar.gz"
app="$cache/Expo-Go-$version.app"

# Expo CLIによる端末の自動選択を避け、テストと同じシミュレーターにインストールする。
if [[ ! -f "$archive" ]] || ! echo "$sha  $archive" | shasum -a 256 -c -; then
  curl -fLsS --retry 3 -o "$archive" \
    "https://github.com/expo/expo-go-releases/releases/download/Expo-Go-$version/Expo-Go-$version.tar.gz"
  echo "$sha  $archive" | shasum -a 256 -c -
fi
mkdir -p "$app"
tar -xzf "$archive" -C "$app"
status=0
wait "$boot" || status=$?
boot=
if ((status)); then exit "$status"; fi
bundle=$(plutil -extract CFBundleIdentifier raw "$app/Info.plist")
# 同じMacで次のアプリを開く前に、検証用のExpo Goに残ったデータを消す。
if [[ ${RUNNER_ENVIRONMENT:-} == github-hosted && ${OXIDE_IOS_FRESH_EXPO:-} == 1 ]]; then
  [[ $bundle == host.exp.Exponent ]] || exit 1
  if xcrun simctl get_app_container "$udid" "$bundle" app >/dev/null 2>&1; then
    xcrun simctl uninstall "$udid" "$bundle"
  fi
fi
echo "Installing Expo Go $version on $udid"
xcrun simctl install "$udid" "$app"
xcrun simctl get_app_container "$udid" "$bundle" app

SECONDS=0
until [[ $(curl -fs --max-time 3 http://127.0.0.1:8081/status) == *packager-status:running* ]]; do
  if ! kill -0 "$server" 2>/dev/null || ((SECONDS >= 300)); then
    echo "Metro did not start for $example" >&2
    exit 1
  fi
  sleep 2
done

# 初回の変換にかかる時間を画面の起動待ちに含めない。
url=$(curl -fsS --max-time 60 -H 'Expo-Platform: ios' -H 'Accept: application/expo+json' \
  http://127.0.0.1:8081/ | node -p 'JSON.parse(require("node:fs").readFileSync(0)).launchAsset.url')
curl -fsS --max-time 300 --output /dev/null -- "$url"

# 最初のURLを開く前にXCTestが時間切れになったときだけ試し直す。
# 再起動後の検証や画面操作での失敗はそのまま返す。
launch="$PWD/target/ios/$example-expo-launch.log"
status=0
bash scripts/ios/smoke.sh "$udid" "$bundle" "$example" 2>&1 | tee "$launch" || status=$?
if [[ $status == 65 && $bundle == host.exp.Exponent ]] &&
    [[ $(grep -Fc 'Open host.exp.Exponent with URL exp://127.0.0.1:8081?' "$launch") == 1 ]] &&
    [[ $(grep -Fc 'error:' "$launch") == 1 ]] &&
    grep -Fq 'error: -[SmokeTests.SmokeTests testExample] : Failed to launch host.exp.Exponent: Timed out while opening an application with a url.' "$launch"; then
  echo "Expo Go timed out before the first interaction. Retrying once." >&2
  # 起動に失敗した直後は、XCTestが読み上げ用の情報を取得できないことがある。
  if [[ ${RUNNER_ENVIRONMENT:-} == github-hosted ]]; then
    xcrun simctl shutdown "$udid"
    xcrun simctl bootstatus "$udid" -b
  fi
  bash scripts/ios/smoke.sh "$udid" "$bundle" "$example"
else
  exit "$status"
fi
