# Smart Screenshot Organizer

An offline-first Android and iOS app that sorts screenshots, reads their text and makes them
searchable. Everything happens on the phone: there is no server, no account and no tracking, and the
Android app does not even have internet permission.

## Development

Needs Node 22.13 or later, plus Android Studio or Xcode 26.4 or later.

```sh
npm ci
npm run android   # or: npm run ios
npm run verify    # types, lint, formatting and tests
```

| Folder                      | What is in it                                                                            |
| --------------------------- | ---------------------------------------------------------------------------------------- |
| `src/app`                   | Screens (Expo Router)                                                                    |
| `src/features`              | One folder per feature                                                                   |
| `src/db`                    | SQLite schema, upgrades and queries                                                      |
| `modules/screenshot-engine` | Kotlin and Swift: text recognition, image hashing, background worker, sharing in and out |
| `modules/private-vault`     | Kotlin and Swift: encrypted storage for private screenshots                              |
| `modules/phone-actions`     | Kotlin and Swift: reminders and the form for calendar events                             |
| `scripts/ci`                | What CI runs. Each script also works locally                                             |

The `android` and `ios` folders are generated from `app.json` and are not committed.

## Rules

- Nothing may use the network. Lint and a permission check in CI enforce this.
- Database changes are new entries in `src/db/migrations.ts`. Merged entries never change.
- `modules/screenshot-engine/share-extension` is a program of its own on the iPhone. `plugins/with-share-extension.js`
  adds it to the Xcode project. It meets the app only in the folder of their app group.
- The vault's file format exists in Kotlin and in Swift. Change both together: their tests open the same
  sample backup.
- A new Android permission needs an entry, with its reason, in `scripts/ci/check-permissions.sh`.

## Accessibility

Every screen has to work with a screen reader, with the largest text, in dark mode and for unsteady
hands. Most of it is checked without extra work:

- After each test in a `.tsx` file, `src/test/accessibility.ts` checks what is on the screen: names
  and roles, touch targets of 48, contrast in light and dark mode, and text that can grow. Give every
  new screen, and each of its states, a test that shows it. Call `expectAccessible()` for what a test
  shows only in between.
- `scripts/ci/accessibility-android.sh` measures the real screens on the emulator and takes pictures
  with the largest text in dark mode. Add new screens to its list, and look at the pictures.

What no test can see:

- Use `Title`, `Card`, `Body`, `Button`, `Chip` and `LinkButton`. They have the right sizes and colors.
- Text that changes by itself, such as a result or an error, is a `LiveText`. After an action without
  a visible result nearby, call `announce`.
- Do not put a button inside something that can be tapped. Place them side by side.
- Color alone must not carry a meaning, and nothing may work only with a swipe, a long press or a
  pinch. Offer a button or `accessibilityActions` as well.
