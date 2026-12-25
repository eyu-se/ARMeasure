Pod::Spec.new do |s|
  s.name           = 'RoomScan'
  s.version        = '1.0.0'
  s.summary        = 'Automatic room scanning with RoomPlan'
  s.description    = 'Shows the RoomPlan scanner and returns the walls and openings it found.'
  s.license        = 'UNLICENSED'
  s.author         = 'BM Technology'
  s.homepage       = 'https://github.com/eyu-se/ARMeasure'
  s.platforms      = { :ios => '16.4' }
  s.swift_version  = '5.9'
  s.source         = { git: 'https://github.com/eyu-se/ARMeasure.git' }
  s.static_framework = true
  s.dependency 'ExpoModulesCore'
  s.source_files = '**/*.{h,m,swift}'
  s.pod_target_xcconfig = { 'DEFINES_MODULE' => 'YES' }
end
