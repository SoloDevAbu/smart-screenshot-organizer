Pod::Spec.new do |s|
  s.name           = 'ScreenshotEngine'
  s.version        = '1.0.0'
  s.summary        = 'On-device text recognition, image hashing and background indexing'
  s.description    = s.summary
  s.license        = 'UNLICENSED'
  s.author         = 'SoloDevAbu'
  s.homepage       = 'https://github.com/SoloDevAbu/smart-screenshot-organizer'
  s.platforms      = { :ios => '16.4' }
  s.source         = { :git => '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'Vision', 'ImageIO', 'BackgroundTasks', 'Photos'
  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
