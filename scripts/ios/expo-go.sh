#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 2 || ( $2 != counter && $2 != todo ) ]]; then
  echo "Usage: $0 <simulator-udid> <counter|todo>" >&2
  exit 2
fi

udid=$1
example=$2
cd "$(dirname "$0")/../.."
mkdir -p target/ios
log="$PWD/target/ios/$example-expo.log"

# Expo CLIが起動済みのiPhoneにSDKと同じ版のExpo Goをインストールする。
# npmから起動する監視プロセスとMetroを終了時にまとめて止める。
set -m
CI=1 EXPO_NO_DEV_MENU=1 FORCE_COLOR=0 nice -n 10 npm start -w "examples/$example" -- \
  --ios --localhost --port 8081 --max-workers 1 >"$log" 2>&1 &
server=$!
stop_metro() {
  kill -TERM -- "-$server" 2>/dev/null || true
  wait "$server" 2>/dev/null || true
  tail -80 "$log"
}
trap stop_metro EXIT

# Metroの起動直後はアプリの取得が終わっていないので、iOSへの配信を待つ。
until grep -q 'iOS Bundled' "$log"; do
  if ! kill -0 "$server" 2>/dev/null || grep -q 'Bundling failed' "$log" || ((SECONDS >= 300)); then
    echo "Expo Go did not load $example" >&2
    exit 1
  fi
  sleep 2
done

bash scripts/ios/smoke.sh "$udid" host.exp.Exponent "$example"
