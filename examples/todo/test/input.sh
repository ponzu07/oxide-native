#!/usr/bin/env bash
set -euo pipefail

cd "$(dirname "$0")/.."
pkg=dev.oxidenative.todo
runner="$pkg.test/dev.oxidenative.input.InputTest"
case "$*" in
  '') stages=(overlap draft resume recovered storage recovered conflict external create edit list) ;;
  --pages) stages=(pages last) ;;
  *) echo 'Usage: bash examples/todo/test/input.sh [--pages]' >&2; exit 2 ;;
esac
if ! adb -e shell pm path "$pkg" | grep '^package:' >/dev/null; then
  echo 'テスト用エミュレーターにToDoのAPKが必要です。' >&2
  exit 1
fi
if [[ ! -x android/gradlew ]]; then
  echo 'リポジトリ直下でnpm run android:todoを実行し、ToDoをビルドしてください。' >&2
  exit 1
fi
cd android
./gradlew --max-workers 1 -I ../test/input.gradle :app:assembleReleaseAndroidTest
adb -e install -r -t --no-streaming app/build/outputs/apk/androidTest/release/app-release-androidTest.apk
for stage in "${stages[@]}"; do
  adb -e shell am force-stop "$pkg"
  output=$(adb -e shell am instrument -w -r -e stage "$stage" "$runner")
  printf '%s\n' "$output"
  grep -q "入力検証完了 $stage" <<<"$output"
  grep -q 'INSTRUMENTATION_CODE: -1' <<<"$output"
done
