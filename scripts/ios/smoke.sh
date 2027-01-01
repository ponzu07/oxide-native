#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 3 || ( $3 != counter && $3 != todo && $3 != catima && $3 != form && $3 != notes ) ]]; then
  echo "Usage: $0 <simulator-udid> <bundle-id> <counter|todo|catima|form|notes>" >&2
  exit 2
fi

udid=$1
bundle=$2
example=$3
cd "$(dirname "$0")/../.."
xcrun simctl get_app_container "$udid" "$bundle" app
mkdir -p target/ios
work=$(mktemp -d "$PWD/target/ios/$example.XXXXXX")
cp scripts/ios/SmokeTests.swift "$work"
if [[ $example == catima ]]; then
  xcrun simctl ui "$udid" content_size accessibility-large
  xcrun simctl ui "$udid" content_size
fi
# Expoが生成したプロジェクトは変更せず、インストール済みのアプリを別のテストターゲットから操作する。
ruby -rxcodeproj - "$work" "$bundle" "$example" <<'RUBY'
work, bundle, example = ARGV
Dir.chdir(work)
project = Xcodeproj::Project.new('Smoke.xcodeproj')
target = project.new_target(:ui_test_bundle, 'SmokeTests', :ios, '16.4')
target.add_file_references([project.main_group.new_file('SmokeTests.swift')])
if File.exist?('CardCodeReaderTests.swift')
  target.add_file_references(Dir['Card*.swift'].sort.map { |f| project.main_group.new_file(f) })
  %w[demo.pdf code.png qr.png original.bin compressed.bin changed.bin].each do |f|
    target.resources_build_phase.add_file_reference(project.main_group.new_file(f))
  end
end
target.build_configurations.each do |config|
  config.build_settings.merge!(
    'GENERATE_INFOPLIST_FILE' => 'YES',
    'PRODUCT_BUNDLE_IDENTIFIER' => 'dev.oxidenative.SmokeTests',
    'SWIFT_VERSION' => '5.0',
  )
end
project.save

scheme = Xcodeproj::XCScheme.new
scheme.configure_with_targets(nil, target)
scheme.test_action.should_use_launch_scheme_args_env = false
scheme.test_action.environment_variables = Xcodeproj::XCScheme::EnvironmentVariables.new([
  {key: 'OXIDE_BUNDLE_ID', value: bundle},
  {key: 'OXIDE_EXAMPLE', value: example},
  {key: 'OXIDE_TEST_RUN', value: File.basename(work)},
  {key: 'OXIDE_IOS_SCREENSHOTS', value: ENV.fetch('OXIDE_IOS_SCREENSHOTS', '1')},
  {key: 'OXIDE_TEST_CSV', value: ENV.fetch('OXIDE_TEST_CSV', '')},
  {key: 'OXIDE_RETRY_CSV', value: ENV.fetch('OXIDE_RETRY_CSV', '')},
])
scheme.save_as(project.path, 'SmokeTests', true)
RUBY

result="$PWD/target/ios/$example-$bundle.xcresult"
if [[ -e $result ]]; then mv "$result" "$work/previous.xcresult"; fi
run_tests() {
  nice -n 10 xcodebuild test -project "$work/Smoke.xcodeproj" -scheme SmokeTests \
    -destination "platform=iOS Simulator,id=$udid" -destination-timeout 180 -parallel-testing-enabled NO -jobs 1 \
    -derivedDataPath "$work/build" -resultBundlePath "$result"
}

# テストで入力中の欄を確認してから、そのシミュレーターの配色を変更する。
set_appearance() {
  xcrun simctl ui "$udid" appearance "$1"
}

# 配色切り替え中にXCTestが画面を連続取得するのを避ける。
confirm_appearance() {
  local runner
  set_appearance "$1" || return $?
  runner=$(xcrun simctl get_app_container "$udid" dev.oxidenative.SmokeTests.xctrunner data) || return $?
  [[ -n $runner && -d $runner/tmp ]] || return 1
  (set -C; : > "$runner/tmp/${work##*/}-$1")
}

follow_appearance() {
  local line rc=0
  while IFS= read -r line; do
    printf '%s\n' "$line"
    case "$line" in
      'OXIDE_APPEARANCE dark'|'OXIDE_APPEARANCE light')
        confirm_appearance "${line##* }" || rc=$?
        ;;
    esac
  done
  return "$rc"
}

status=0
if [[ $example == todo ]]; then
  previous=$(xcrun simctl ui "$udid" appearance)
  case "$previous" in
    *[Dd]ark) previous=dark ;;
    *[Ll]ight) previous=light ;;
    *) echo "不明な配色 $previous" >&2; exit 1 ;;
  esac
  trap 'set_appearance "$previous"' EXIT
  set_appearance light
  run_tests 2>&1 | follow_appearance || status=$?
else
  run_tests || status=$?
fi

if [[ ${OXIDE_IOS_SCREENSHOTS:-} == export ]]; then
  # テストが途中で失敗しても、そこまでの画面を取り出し、元の終了コードを返す。
  exported=0
  xcrun xcresulttool export attachments --path "$result" --output-path "$work/attachments" &&
    node scripts/ios/preview.mjs "$work/attachments" "target/ios/$example-preview" "$example" || exported=$?
  if (( status == 0 )); then status=$exported; fi
fi
exit "$status"
