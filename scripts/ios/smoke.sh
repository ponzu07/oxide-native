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
if [[ $example == catima && $bundle != host.exp.Exponent ]]; then
  inbox="$(xcrun simctl get_app_container "$udid" "$bundle" data)/Documents/Inbox"
  mkdir -p "$inbox"
  OXIDE_RETRY_CSV="$inbox/再取り込み-$(uuidgen).csv"
  (set -C; printf '_id,store,cardid\n1,港の書店,000618\n' >"$OXIDE_RETRY_CSV")
  OXIDE_TEST_CSV="$inbox/会員証-$(uuidgen).csv"
  export OXIDE_RETRY_CSV OXIDE_TEST_CSV
  cp -n apps/catima/test/demo.csv "$OXIDE_TEST_CSV"
  scanner=apps/catima/modules/catima-scanner
  cp "$scanner"/ios/Card*.swift "$scanner"/test/Card*Tests.swift "$work"
  cp apps/catima/test/demo.pdf "$work"
  node - "$work" <<'JS'
const {writeFileSync} = require('node:fs');
const {join} = require('node:path');
const {barcodePng} = require('./apps/catima/lib/barcode');
const {photoSamples} = require('./apps/catima/test/photo-samples');
// XcodeがPNGを再圧縮して比較用の2枚を同じバイト列に変えるのを防ぐ。
for (const [name, bytes] of Object.entries(photoSamples())) {
  writeFileSync(join(process.argv[2], name + '.bin'), bytes);
}
for (const [file, barcodetype, cardid] of [
  ['code.png', 'CODE_128', 'BK-000159'],
  ['qr.png', 'QR_CODE', '000314159'],
]) {
  const {uri} = barcodePng({barcodetype, cardid});
  writeFileSync(join(process.argv[2], file), Buffer.from(uri.split(',')[1], 'base64'));
}
JS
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
  {key: 'OXIDE_TRIAL', value: File.basename(work)},
  {key: 'OXIDE_IOS_SCREENSHOTS', value: ENV.fetch('OXIDE_IOS_SCREENSHOTS', '1')},
  {key: 'OXIDE_TEST_CSV', value: ENV.fetch('OXIDE_TEST_CSV', '')},
  {key: 'OXIDE_RETRY_CSV', value: ENV.fetch('OXIDE_RETRY_CSV', '')},
])
scheme.save_as(project.path, 'SmokeTests', true)
RUBY

result="$PWD/target/ios/$example-$bundle.xcresult"
if [[ -e $result ]]; then mv "$result" "$work/previous.xcresult"; fi
trial=$(basename "$work")
log=$PWD/target/ios/catima-expo.log
file=$PWD/apps/catima/src
cp "$file/lib.rs" "$file/ui.rs" "$work/"
(
  runner=
  for change in first fault empty fixed back; do
    while true; do
      if [[ -e "$work/finished" ]]; then exit 5; fi
      if [[ -z ${runner:-} || ! -d "$runner/tmp" ]]; then
        runner=$(xcrun simctl get_app_container "$udid" dev.oxidenative.SmokeTests.xctrunner data 2>/dev/null || :)
      fi
      if [[ -n ${runner:-} && -f "$runner/tmp/$trial-$change" ]]; then break; fi
      sleep 1
    done
    echo "HOST_SOURCE $change"
    marker=$runner/tmp/$trial-$change
    before=$(grep -Fc 'Rust → JS:' "$log")
    n=$(grep -Fc '変更を反映できませんでした。' "$log" || true)
    nice -n 10 node - "$work" "$file" "$change" <<'JS'
const fs = require('node:fs');
const assert = require('node:assert/strict');
const [work, dir, name] = process.argv.slice(2);
const ui = name === 'first' || name === 'back';
const path = ui ? '/ui.rs' : '/lib.rs';
let text = fs.readFileSync(work + path, 'utf8');
const start = 'fn restore(mut state: State) -> State {';
if (name === 'first') {
  assert.equal(text.split('"カードを追加"').length, 2);
  text = text.replace('"カードを追加"', '"カードを登録"');
}
if (name === 'fault' || name === 'empty') {
  assert.equal(text.split(start).length, 2);
  text = text.replace(start, start + '\n    ' + (name === 'fault'
    ? 'assert_ne!(state.draft.cardid, "00031");'
    : 'state.wallet.cards.clear();'));
}
fs.writeFileSync(dir + path, text);
JS
    until [[ "$(grep -Fc 'Rust → JS:' "$log")" -gt "$before" ]]; do
      if [[ -e "$work/finished" ]]; then exit 5; fi
      sleep 1
    done
    if [[ $change == fault || $change == empty ]]; then
      until [[ "$(grep -Fc '変更を反映できませんでした。' "$log" || true)" -gt "$n" ]]; do
        if [[ -e "$work/finished" ]]; then exit 5; fi
        sleep 1
      done
      echo "CARD_WARNING $change"
    fi
    touch "$marker.ok"
  done
) &
worker=$!
status=0
nice -n 10 xcodebuild test -project "$work/Smoke.xcodeproj" -scheme SmokeTests \
  -destination "platform=iOS Simulator,id=$udid" -destination-timeout 180 -parallel-testing-enabled NO -jobs 1 \
  -derivedDataPath "$work/build" -resultBundlePath "$result" || status=$?
touch "$work/finished"
wait "$worker" || status=5
if (( status == 0 )); then
  cmp "$file/lib.rs" "$work/lib.rs" || status=6
  cmp "$file/ui.rs" "$work/ui.rs" || status=6
  if grep -q 'reloads are disabled' "$log"; then status=7; fi
fi

if [[ ${OXIDE_IOS_SCREENSHOTS:-} == export ]]; then
  # テストが途中で失敗しても、そこまでの画面を取り出し、元の終了コードを返す。
  exported=0
  xcrun xcresulttool export attachments --path "$result" --output-path "$work/attachments" &&
    node scripts/ios/preview.mjs "$work/attachments" "target/ios/$example-preview" "$example" || exported=$?
  if (( status == 0 )); then status=$exported; fi
fi
exit "$status"
