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

createProjectHashAsync(root, {
  platforms: [platform],
  extraSources: [buildScript],
  silent: true,
}).then((hash) => process.stdout.write(hash));
