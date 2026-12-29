const fs = require('node:fs');
const path = require('node:path');
const plist = require('@expo/plist').default;
const {
  withDangerousMod,
  withEntitlementsPlist,
  withInfoPlist,
  withXcodeProject,
} = require('expo/config-plugins');

const TARGET = 'ShareExtension';
const MODULE = path.join(__dirname, '../modules/screenshot-engine');
const SOURCES = [
  path.join(MODULE, 'share-extension/ShareViewController.swift'),
  path.join(MODULE, 'ios/SharedInbox.swift'),
];
const GROUPS = 'com.apple.security.application-groups';
/** Both programs find their shared folder through this entry of their Info.plist. */
const GROUP_KEY = 'SharedAppGroup';

const infoPlist = (config, group) => ({
  CFBundleDevelopmentRegion: '$(DEVELOPMENT_LANGUAGE)',
  CFBundleDisplayName: config.name,
  CFBundleExecutable: '$(EXECUTABLE_NAME)',
  CFBundleIdentifier: '$(PRODUCT_BUNDLE_IDENTIFIER)',
  CFBundleInfoDictionaryVersion: '6.0',
  CFBundleName: '$(PRODUCT_NAME)',
  CFBundlePackageType: '$(PRODUCT_BUNDLE_PACKAGE_TYPE)',
  // Apple requires the same versions as in the app.
  CFBundleShortVersionString: config.version,
  CFBundleVersion: config.ios.buildNumber ?? '1',
  [GROUP_KEY]: group,
  NSExtension: {
    NSExtensionAttributes: {
      NSExtensionActivationRule: { NSExtensionActivationSupportsImageWithMaxCount: 500 },
    },
    NSExtensionPointIdentifier: 'com.apple.share-services',
    NSExtensionPrincipalClass: '$(PRODUCT_MODULE_NAME).ShareViewController',
  },
});

const PRIVACY = 'PrivacyInfo.xcprivacy';
/** The extension sets the date of files in the shared folder. Apple wants a reason for that. */
const privacyInfo = {
  NSPrivacyTracking: false,
  NSPrivacyTrackingDomains: [],
  NSPrivacyCollectedDataTypes: [],
  NSPrivacyAccessedAPITypes: [
    {
      NSPrivacyAccessedAPIType: 'NSPrivacyAccessedAPICategoryFileTimestamp',
      NSPrivacyAccessedAPITypeReasons: ['C617.1'],
    },
  ],
};

/** Adds the program behind this app's icon in the iPhone's share sheet. */
module.exports = function withShareExtension(config) {
  const bundleId = `${config.ios.bundleIdentifier}.${TARGET}`;
  const group = `group.${config.ios.bundleIdentifier}`;
  const entitlements = { [GROUPS]: [group] };

  // Expo's build service creates the signing profile of the extension from this.
  config.extra = {
    ...config.extra,
    eas: {
      ...config.extra?.eas,
      build: {
        experimental: {
          ios: {
            appExtensions: [{ targetName: TARGET, bundleIdentifier: bundleId, entitlements }],
          },
        },
      },
    },
  };
  config = withEntitlementsPlist(config, (mod) => {
    mod.modResults[GROUPS] = [group];
    return mod;
  });
  config = withInfoPlist(config, (mod) => {
    mod.modResults[GROUP_KEY] = group;
    return mod;
  });
  config = withDangerousMod(config, [
    'ios',
    (mod) => {
      const folder = path.join(mod.modRequest.platformProjectRoot, TARGET);
      fs.mkdirSync(folder, { recursive: true });
      for (const file of SOURCES) fs.copyFileSync(file, path.join(folder, path.basename(file)));
      fs.writeFileSync(path.join(folder, 'Info.plist'), plist.build(infoPlist(mod, group)));
      fs.writeFileSync(path.join(folder, PRIVACY), plist.build(privacyInfo));
      fs.writeFileSync(path.join(folder, `${TARGET}.entitlements`), plist.build(entitlements));
      return mod;
    },
  ]);
  return withXcodeProject(config, (mod) => {
    addTarget(mod.modResults, bundleId, mod.modResults.getFirstTarget());
    return mod;
  });
};

function addTarget(project, bundleId, app) {
  if (project.pbxTargetByName(TARGET)) return;
  const { objects } = project.hash.project;
  // The library adds a dependency only if these sections exist, and the app has none before.
  objects.PBXTargetDependency ??= {};
  objects.PBXContainerItemProxy ??= {};

  const { uuid } = project.addTarget(TARGET, 'app_extension', TARGET, bundleId);
  const names = SOURCES.map((file) => path.basename(file));
  project.addBuildPhase(names, 'PBXSourcesBuildPhase', 'Sources', uuid);
  project.addBuildPhase([], 'PBXFrameworksBuildPhase', 'Frameworks', uuid);
  project.addBuildPhase([PRIVACY], 'PBXResourcesBuildPhase', 'Resources', uuid);
  const folder = project.addPbxGroup(
    [...names, PRIVACY, 'Info.plist', `${TARGET}.entitlements`],
    TARGET,
    TARGET,
  );
  project.addToPbxGroup(folder.uuid, project.getFirstProject().firstProject.mainGroup);

  const configurations = project.pbxXCBuildConfigurationSection();
  const settingsOf = (target) =>
    project
      .pbxXCConfigurationList()
      [target.buildConfigurationList].buildConfigurations.map(({ value }) => configurations[value])
      .map(({ buildSettings }) => buildSettings);
  const [appSettings] = settingsOf(app.firstTarget);
  for (const settings of settingsOf(project.pbxNativeTargetSection()[uuid])) {
    Object.assign(settings, {
      APPLICATION_EXTENSION_API_ONLY: 'YES',
      CODE_SIGN_ENTITLEMENTS: `"${TARGET}/${TARGET}.entitlements"`,
      CODE_SIGN_STYLE: 'Automatic',
      GENERATE_INFOPLIST_FILE: 'NO',
      INFOPLIST_FILE: `"${TARGET}/Info.plist"`,
      IPHONEOS_DEPLOYMENT_TARGET: appSettings.IPHONEOS_DEPLOYMENT_TARGET ?? '16.4',
      SWIFT_VERSION: '5.0',
      TARGETED_DEVICE_FAMILY: '"1,2"',
    });
  }
}
