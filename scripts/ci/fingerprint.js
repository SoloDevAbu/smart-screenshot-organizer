// Prints a hash of everything that ends up in the native app, but not of the JavaScript.
const { createProjectHashAsync } = require('@expo/fingerprint');
const fs = require('node:fs');
const path = require('node:path');

const root = path.join(__dirname, '../..');
const platform = process.argv[2];
if (platform !== 'android' && platform !== 'ios')
  throw new Error('Usage: fingerprint.js <platform>');

const scripts = [`build-${platform}.sh`, 'common.sh'].map((name) => ({
  type: 'contents',
  id: name,
  contents: fs.readFileSync(path.join(__dirname, name)),
  reasons: ['build script'],
}));

createProjectHashAsync(root, { platforms: [platform], extraSources: scripts, silent: true }).then(
  (hash) => process.stdout.write(hash),
);
