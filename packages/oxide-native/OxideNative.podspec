require 'json'

package = JSON.parse(File.read(File.join(__dir__, 'package.json')))

Pod::Spec.new do |s|
  s.name = 'OxideNative'
  s.version = package['version']
  s.summary = package['description']
  s.homepage = package['homepage']
  s.license = package['license']
  s.author = 'handakun'
  s.source = { git: 'https://github.com/ponzu07/oxide-native.git', tag: "v#{s.version}" }
  s.platforms = { ios: '16.4' }
  s.static_framework = true
  s.source_files = 'ios/OxideNativeProvider.mm', 'android/OxideNative.{cpp,h}'
  s.private_header_files = 'android/OxideNative.h'

  install_modules_dependencies(s)
end
