# Answers for the store forms

Checked against the app and the store rules on December 29, 2026. Phases 4 to 6 were not merged yet.
Go through the [last check](#last-check-before-submitting) before you submit.

## Google Play Console

### App access, ads, audience

| Question                                       | Answer                                             |
| ---------------------------------------------- | -------------------------------------------------- |
| Is any part of the app restricted (login)?     | No, everything is available without special access |
| Does the app contain ads?                      | No                                                 |
| Target age                                     | 13 and over (see below)                            |
| Does the app use an advertising ID?            | No                                                 |
| Government, financial or health app, news app? | No to each                                         |
| Can users create an account?                   | No, so no account deletion address is needed       |

Choosing an age under 13 brings the app under Google's Families policy, with more rules and checks. The
app is harmless for children, but it is not made for them.

### Content rating (IARC questionnaire)

Category: utility, productivity, communication or other. Answer **No** to every question about
violence, fear, sexuality, language, drugs, gambling, contact between users, sharing of location and
purchases. Expected result: suitable for everyone.

### Data safety

| Question                                                            | Answer |
| ------------------------------------------------------------------- | ------ |
| Does your app collect or share any of the required user data types? | **No** |

Google asks nothing further after that, but the form and the privacy policy are still required. Why
"No" is right:

- Google counts data as collected only when it leaves the phone. Processing on the phone does not
  count.
- The release build has no `INTERNET` permission. CI fails if it ever appears
  (`scripts/ci/check-permissions.sh`), and the release build checks it again.
- Google's ML Kit normally reports usage figures, and Google's guide asks apps to declare them. Its
  only way out is an upload by the app itself (`CctTransportBackend` in
  `transport-backend-cct` 2.3.3), which Android blocks here. If the app ever gets internet
  permission, this answer becomes wrong.
- When a user shares an image with another app, that is their own action, which Google does not count
  as sharing by the app.

### Photo and video permissions

Google allows `READ_MEDIA_IMAGES` only if broad access is essential to the app, and reviews the reason.
Apps that manage all of a user's photos, such as galleries, are its own example of a valid case. If
Google refuses, the app can still work with photos the user selects.

**Describe your app's use of READ_MEDIA_IMAGES**

```text
Smart Screenshot Organizer is a gallery and organizer for screenshots. Its core feature is to find all screenshots on the device, read their text on the device, sort them into categories and make them searchable. New screenshots are added automatically, also in the background. The app shows, organizes and, at the user's request, deletes them.
```

**Why is the Android photo picker not enough?**

```text
The picker gives access only to images that the user selects one by one. A person with hundreds or thousands of screenshots would have to select each of them, and again after every new screenshot. The app could not find new screenshots, keep its search complete, notice deleted ones or find duplicates. Users who prefer to share only some photos can do so with Android's "Select photos" option, and the app works with that selection. All processing happens on the device, and the app has no internet permission.
```

The app does not ask for `READ_MEDIA_VIDEO`. Google may ask for a short video of the feature: open the
app, tap Continue, allow access, show the library filling up, then search for a word.

### Every permission in the Android app

| Permission                        | Asks the user | Why                                                   |
| --------------------------------- | ------------- | ----------------------------------------------------- |
| `READ_MEDIA_IMAGES`               | Yes           | Find and show screenshots, Android 13 and later       |
| `READ_MEDIA_VISUAL_USER_SELECTED` | Yes           | Share only some photos, Android 14 and later          |
| `READ_EXTERNAL_STORAGE`           | Yes           | Find and show screenshots, up to Android 12           |
| `WRITE_EXTERNAL_STORAGE`          | Yes           | Delete screenshots, up to Android 10                  |
| `USE_BIOMETRIC`                   | No            | Open the vault with the phone's own prompt            |
| `RECEIVE_BOOT_COMPLETED`          | No            | Continue reading screenshots after a restart          |
| `WAKE_LOCK`                       | No            | Finish the current image in the background            |
| `ACCESS_NETWORK_STATE`            | No            | Part of Android's scheduler. Gives no internet access |
| `FOREGROUND_SERVICE`              | No            | Declared by Android's scheduler, never used           |

`FOREGROUND_SERVICE` alone needs no declaration. Google asks for one only when an app declares a type of
foreground service, which this app does not.

## App Store Connect

### App Privacy

**Do you or your third-party partners collect data from this app? No.** The page then shows "Data Not
Collected". Apple counts data as collected only when it is sent off the device. On the iPhone the app
contains no analytics, advertising or tracking code, and reads text with Apple's own Vision.

### Age rating

Answer **None** or **No** to everything: parental controls, age assurance, unrestricted web access,
user-generated content, social media, messaging, shared location, advertising, mature themes, medical
topics, sexuality, violence, gambling and loot boxes. Expected result: 4+. "Messaging" means chat inside
the app. Showing a screenshot of a chat is not that.

### Encryption

The app sets `ITSAppUsesNonExemptEncryption` to `NO`, so App Store Connect does not ask at every upload.
The vault uses standard encryption (AES-GCM, HKDF, SHA-256) and only through Apple's CryptoKit, which is
part of iOS.

**France:** Apple's help page names secure storage among the things France controls. If App Store Connect
asks for a French declaration, either file it or leave France out at first. Please decide this one
yourself, because it is a legal question.

### Permission texts in the app

| When                               | Text                                                                                                                                                                |
| ---------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Access to photos                   | Your screenshots appear in the app, and their text is read so that you can search it. The app deletes one only when you ask for it. Everything stays on this phone. |
| Adding a photo (leaving the vault) | Needed to put screenshots from your private vault back into Photos. Nothing leaves this iPhone.                                                                     |
| Face ID                            | Face ID opens your private vault. Your face data never reaches the app.                                                                                             |

### Other questions

| Question                      | Answer                                                                            |
| ----------------------------- | --------------------------------------------------------------------------------- |
| Sign-in required for review?  | No                                                                                |
| Advertising identifier (IDFA) | No                                                                                |
| Third-party content           | No                                                                                |
| Trader status (EU law, DSA)   | Your decision. Without an answer, the app cannot be offered in the European Union |

## Rules that were checked

| Rule                                                                       | State of the app                                              | Source                                                                                                                                                          |
| -------------------------------------------------------------------------- | ------------------------------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| New Android apps must target Android 16 (API 36) since August 31, 2026     | Targets 36. The release build checks it                       | [Android](https://developer.android.com/google/play/requirements/target-sdk)                                                                                    |
| Android 17 (API 37) from August 2027                                       | To do when Expo supports it                                   | [Android](https://developer.android.com/blog/posts/google-play-adaptive-quality-standards)                                                                      |
| Broad photo access only for apps that need it, with a declaration          | Text above                                                    | [Google Play](https://support.google.com/googleplay/android-developer/answer/16558241)                                                                          |
| Data safety form and privacy policy, even without collecting data          | Answers above                                                 | [Google Play](https://support.google.com/googleplay/android-developer/answer/10787469)                                                                          |
| Privacy policy on the store page and inside the app, both stores           | The page exists. The link in Settings is on its way (Phase 8) | [Apple 5.1.1](https://developer.apple.com/app-store/review/guidelines/), [Google Play](https://support.google.com/googleplay/android-developer/answer/10144311) |
| Build with Xcode 26 and the iOS 26 SDK since April 28, 2026                | The release build checks it                                   | [Apple](https://developer.apple.com/news/upcoming-requirements/)                                                                                                |
| Reasons for certain system functions in the privacy file                   | In `app.json`. The release build checks it                    | [Apple](https://developer.apple.com/news/upcoming-requirements/)                                                                                                |
| Processing on the device is not "collected"                                | Answer above                                                  | [Apple](https://developer.apple.com/app-store/app-privacy-details/)                                                                                             |
| Screenshots for a 6.3-inch iPhone, a 13-inch iPad and a large iPhone       | Made by the "Store screenshots" workflow                      | [Apple](https://developer.apple.com/help/app-store-connect/reference/app-information/screenshot-specifications/)                                                |
| Screenshots for the foldable iPhone, from April 2027 with the iOS 27.1 SDK | Not needed yet                                                | same page                                                                                                                                                       |
| New personal Google accounts: 12 testers for 14 days without a break       | Yours to do, see [release.md](../release.md)                  | [Google Play](https://support.google.com/googleplay/android-developer/answer/14151465)                                                                          |

The Apple and Android developer pages were read directly. Google's Play Console help pages could not be
opened from the build machine and were read through search results, so compare their wording once in the
Play Console.

## Last check before submitting

- [ ] Compare the permission table with the output of the release build. Each new permission needs a line
      here and in the privacy policy.
- [ ] Reminders and quick actions (Phase 5, pull request 13) add: - `POST_NOTIFICATIONS` on Android, asked with the first reminder. - `SCHEDULE_EXACT_ALARM` on Android. Off by default since Android 14, and it only makes reminders
      punctual. Google Play has its own rules for exact alarms: check in the Play Console whether it asks
      for a declaration. - `NSCalendarsUsageDescription` on iPhone, used only on iOS 16 to show the system's form for a new
      event. - Notifications are made on the phone. There is no push service, so the privacy answers stay the same.
- [ ] Update the privacy policy for reminders, the calendar and images shared from other apps.
- [ ] Go through the lines marked ◇ in [listing.md](listing.md).
- [ ] Take the store screenshots again.
- [ ] Settings links to the privacy policy.
