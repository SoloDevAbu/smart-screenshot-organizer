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
