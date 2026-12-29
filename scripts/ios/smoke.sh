#!/usr/bin/env bash
set -euo pipefail

if [[ $# != 3 || ( $3 != counter && $3 != todo && $3 != catima ) ]]; then
  echo "Usage: $0 <simulator-udid> <bundle-id> <counter|todo|catima>" >&2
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

# Expoが生成したプロジェクトは変更せず、インストール済みのアプリを別のテストターゲットから操作する。
ruby -rxcodeproj - "$work" "$bundle" "$example" <<'RUBY'
work, bundle, example = ARGV
Dir.chdir(work)
project = Xcodeproj::Project.new('Smoke.xcodeproj')
target = project.new_target(:ui_test_bundle, 'SmokeTests', :ios, '16.4')
target.add_file_references([project.main_group.new_file('SmokeTests.swift')])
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
  {key: 'OXIDE_IOS_SCREENSHOTS', value: ENV.fetch('OXIDE_IOS_SCREENSHOTS', '1')},
])
scheme.save_as(project.path, 'SmokeTests', true)
RUBY

result="$PWD/target/ios/$example-$bundle.xcresult"
if [[ -e $result ]]; then mv "$result" "$work/previous.xcresult"; fi
nice -n 10 xcodebuild test -project "$work/Smoke.xcodeproj" -scheme SmokeTests \
  -destination "platform=iOS Simulator,id=$udid" -destination-timeout 180 -parallel-testing-enabled NO -jobs 1 \
  -derivedDataPath "$work/build" -resultBundlePath "$result"
