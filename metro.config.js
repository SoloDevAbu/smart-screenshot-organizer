const { getDefaultConfig } = require('expo/metro-config');
const { withNativeWind } = require('nativewind/metro');

// NativeWind makes everything 14/16 of Tailwind's documented sizes by default. Buttons would then be
// 42 high instead of 48, which is too small for many fingers.
module.exports = withNativeWind(getDefaultConfig(__dirname), {
  input: './src/global.css',
  inlineRem: 16,
});
