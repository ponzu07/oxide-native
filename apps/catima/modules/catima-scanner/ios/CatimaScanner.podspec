# SPDX-License-Identifier: GPL-3.0-or-later
Pod::Spec.new do |s|
  s.name = 'CatimaScanner'
  s.version = '0.1.0'
  s.summary = 'Read loyalty card codes from images and PDFs on the device'
  s.homepage = 'https://github.com/ponzu07/oxide-native/tree/main/apps/catima'
  s.source = { :git => 'https://github.com/ponzu07/oxide-native.git' }
  s.license = 'GPL-3.0-or-later'
  s.author = 'Catima Oxide contributors'
  s.platforms = { :ios => '16.4' }
  s.swift_version = '5.0'
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.frameworks = 'CoreGraphics', 'ImageIO', 'Vision'
  s.source_files = '*.swift'
end
