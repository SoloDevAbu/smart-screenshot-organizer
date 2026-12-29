Pod::Spec.new do |s|
  s.name           = 'PhoneActions'
  s.version        = '1.0.0'
  s.summary        = 'Reminders and calendar events, without any server'
  s.description    = s.summary
  s.license        = 'UNLICENSED'
  s.author         = 'SoloDevAbu'
  s.homepage       = 'https://github.com/SoloDevAbu/smart-screenshot-organizer'
  s.platforms      = { :ios => '16.4' }
  s.source         = { :git => '' }
  s.static_framework = true

  s.dependency 'ExpoModulesCore'
  s.frameworks = 'EventKit', 'EventKitUI', 'UserNotifications'
  s.source_files = '**/*.swift'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
