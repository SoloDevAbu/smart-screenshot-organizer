# Releasing the app

The "Release" workflow builds the files for Google Play and the App Store. It never sends anything to a
store: you download the files and upload them yourself.

## What only you can do

In this order. Steps 1 to 3 take the longest, because others have to check you.

1. **Google Play developer account**, US$25 once, at
   [play.google.com/console](https://play.google.com/console/signup). Google checks your identity. New
   personal accounts need a closed test with at least 12 testers for 14 days without a break before the
   app can go public. Ask a few more than 12, because the count drops if someone leaves.
2. **Apple Developer account**, US$99 a year, at
   [developer.apple.com](https://developer.apple.com/programs/enroll/).
3. **Test on real phones.** Computers in the cloud cannot test these:
   - fingerprint and face unlock, and a phone with Android 10 or older
   - reading a large library overnight, and what it costs in battery
   - sharing, exporting and deleting hundreds of screenshots at once
   - sharing images into the app from the apps you use
   - on an iPhone, a reminder after a restart, and tapping one in the list of notifications
   - similar screenshots under Settings: the suggestions were only tested with invented ones
4. **Protect the release step** in GitHub, see [below](#1-protect-the-release-step).
5. **Create the keys** and store them in GitHub, see [below](#2-android-upload-key).
6. **Fill in the store pages** with [listing.md](store/listing.md) and [answers.md](store/answers.md).
   Decide on trader status in the EU and on distribution in France.
7. **Check the name.** Only App Store Connect can tell whether "Smart Screenshot Organizer" is free.
8. **Press submit** in both stores.

You do not need an Expo account, and you do not need a Mac to build the app: that happens on GitHub's
machines. Uploading the iPhone app is the one step that is easiest on a Mac, see
[Make a release](#make-a-release).

## Set up once

### 1. Protect the release step

Do this before adding any key. In the repository: Settings → Environments → New environment.

- Name: `release`
- Required reviewers: yourself
- Allow administrators to bypass: off
- Deployment branches and tags: Selected, then add the **tag** rule `v*`

Without a reviewer, the workflow refuses to use the keys and builds unsigned files only.

### 2. Android upload key

Run this on your computer, outside the repository. It needs Java. Choose a password and keep the file and the password
somewhere safe outside GitHub.

```sh
keytool -genkeypair -keystore upload.keystore -storetype PKCS12 -alias upload \
  -keyalg RSA -keysize 4096 -validity 10000
base64 < upload.keystore
```

Add these as **environment secrets** of `release`, not as repository secrets:

| Secret                             | Value                                    |
| ---------------------------------- | ---------------------------------------- |
| `ANDROID_UPLOAD_KEYSTORE`          | The text that the second command printed |
| `ANDROID_UPLOAD_KEYSTORE_PASSWORD` | The password                             |
| `ANDROID_UPLOAD_KEY_ALIAS`         | `upload`                                 |

Google keeps the final signing key (Play App Signing). If you lose the upload key, Google can replace it.

### 3. Apple key

In App Store Connect: Users and Access → Integrations → App Store Connect API → Team Keys. Create a key
with the role **Admin**. Developers report that lower roles cannot sign for the store this way. Such a
key can do a lot, so it belongs only in the protected environment. Then create the app in App Store
Connect with the bundle ID `com.solodevabu.screenshotorganizer`.

| Secret                | Value                                                |
| --------------------- | ---------------------------------------------------- |
| `APPLE_API_KEY`       | The whole text of the downloaded `.p8` file          |
| `APPLE_API_KEY_ID`    | The key's ID                                         |
| `APPLE_API_ISSUER_ID` | The issuer ID, shown above the list of keys          |
| `APPLE_TEAM_ID`       | The team ID, under Membership on developer.apple.com |

The app has a second part, the entry in the iPhone's share menu. The signing step asks Apple to register
both parts and the folder they share by itself. If it reports a missing profile or App Group, register
them once on developer.apple.com under Identifiers: `com.solodevabu.screenshotorganizer.ShareExtension`
and the App Group `group.com.solodevabu.screenshotorganizer`, and switch the group on for both parts.

## Make a release

1. Set `version` in `app.json`, and merge it into `main`.
2. When CI has passed there, tag that commit: `git tag v1.0.0 && git push origin v1.0.0`
3. The workflow checks the tag, then builds both apps. It stops if the tag does not match `app.json`, is
   not on `main`, or if CI has not passed for that commit.
4. GitHub asks you to approve. Only then are the keys used.
5. Download `android-signed` and `ios-signed` from the run's page.
6. Upload the `.aab` file in the Play Console. Upload the `.ipa` file with Apple's
   [Transporter](https://apps.apple.com/app/transporter/id1450874784), which needs a Mac. Without one,
   Apple also offers a command-line Transporter for Windows and Linux. We have not tried it. The workflow
   could also upload for you, which is left out on purpose for now.

A build that was uploaded once cannot be uploaded again. Use a new version and tag instead of running the
old workflow again.

Anyone who is signed in to GitHub can download these files, because the repository is public. They
contain no keys.

## Store screenshots

Actions → Store screenshots → Run workflow. It opens the real app with the invented screenshots in
`scripts/store/demo` and makes seven pictures each for an Android phone and tablet, two iPhone sizes and
the iPad. Download them from the run's page.
