// Prints a hash of everything that ends up in the native app, but not of the JavaScript.
const { createProjectHashAsync } = require('@expo/fingerprint');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '../..');
const platform = process.argv[2];
if (platform !== 'android' && platform !== 'ios')
  throw new Error('Usage: fingerprint.js <platform>');

const script = `build-${platform}.sh`;
const buildScript = {
  type: 'contents',
  id: script,
  contents: fs.readFileSync(path.join(__dirname, script)),
  reasons: ['build script'],
};

// Android compiles bundled images into its resources, so a new image needs a new build there.
const images = { type: 'dir', filePath: 'assets/images', reasons: ['bundled images'] };

createProjectHashAsync(root, {
  platforms: [platform],
  extraSources: platform === 'android' ? [buildScript, images] : [buildScript],
  silent: true,
}).then((hash) => process.stdout.write(hash));
