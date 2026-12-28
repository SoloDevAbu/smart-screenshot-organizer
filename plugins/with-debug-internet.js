const fs = require('node:fs');
const path = require('node:path');
const { withDangerousMod } = require('expo/config-plugins');

const INTERNET = '<uses-permission android:name="android.permission.INTERNET"/>';

/**
 * Release builds have no INTERNET permission (see `blockedPermissions` in app.json), so Android
 * itself guarantees that nothing can be uploaded. Debug builds still need it to reach Metro.
 */
module.exports = function withDebugInternet(config) {
  return withDangerousMod(config, [
    'android',
    (mod) => {
      const src = path.join(mod.modRequest.platformProjectRoot, 'app/src');
      const variants = ['debug', 'debugOptimized'].map((name) =>
        path.join(src, name, 'AndroidManifest.xml'),
      );
      const manifests = variants.filter((file) => fs.existsSync(file));
      if (manifests.length === 0) {
        throw new Error('with-debug-internet: no debug AndroidManifest.xml found');
      }
      for (const file of manifests) {
        const xml = fs.readFileSync(file, 'utf8');
        if (!xml.includes('android.permission.INTERNET')) {
          fs.writeFileSync(file, xml.replace(/(<manifest[^>]*>)/, `$1\n    ${INTERNET}`));
        }
      }
      return mod;
    },
  ]);
};
