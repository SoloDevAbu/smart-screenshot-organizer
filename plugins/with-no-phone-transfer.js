const { mkdirSync, writeFileSync } = require('node:fs');
const { join } = require('node:path');
const { withAndroidManifest, withDangerousMod } = require('expo/config-plugins');

// Since Android 12, `allowBackup="false"` stops cloud backups, but not the copy to a new phone.
// The library would arrive with addresses of photos that do not exist there, and the vault without
// its key. Leaving everything out also keeps the promise that nothing leaves the phone.
const DOMAINS = ['root', 'file', 'database', 'sharedpref', 'external'];
const exclude = DOMAINS.map((domain) => `    <exclude domain="${domain}" path="." />`).join('\n');
const RULES = `<?xml version="1.0" encoding="utf-8"?>
<data-extraction-rules>
  <cloud-backup>
${exclude}
  </cloud-backup>
  <device-transfer>
${exclude}
  </device-transfer>
</data-extraction-rules>
`;

module.exports = (config) =>
  withDangerousMod(
    withAndroidManifest(config, (mod) => {
      mod.modResults.manifest.application[0].$['android:dataExtractionRules'] =
        '@xml/data_extraction_rules';
      return mod;
    }),
    [
      'android',
      (mod) => {
        const folder = join(mod.modRequest.platformProjectRoot, 'app/src/main/res/xml');
        mkdirSync(folder, { recursive: true });
        writeFileSync(join(folder, 'data_extraction_rules.xml'), RULES);
        return mod;
      },
    ],
  );
