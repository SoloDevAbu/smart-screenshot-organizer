# Store texts

Ready to paste. Limits are in brackets. The texts describe the finished app, so check them against the
app once more before you submit: a store can reject an app for a feature that is not there.

**Not in the app yet** when this was written on December 29, 2026: collections, tags, favorites,
importing from other apps, batch actions (Phase 4), quick actions and reminders (Phase 5), duplicates,
cleanup and storage insights (Phase 6). Their lines are marked with ◇. Remove the mark when a feature
is merged, or the line if it is dropped.

## Both stores

- **App name** (30): Smart Screenshot Organizer
- **Privacy policy:**
  https://github.com/SoloDevAbu/smart-screenshot-organizer/blob/main/docs/privacy-policy.md
- **Support address (URL):** https://github.com/SoloDevAbu/smart-screenshot-organizer/issues
- **Language:** English (United States)
- **Price:** free, without ads or purchases

### Description (4,000)

```text
Find any screenshot by what it says. Smart Screenshot Organizer reads the text in your screenshots, sorts them into categories and makes them searchable. Everything happens on your phone.

FIND IT FAST
• Search by the words inside a screenshot, by date, by category or all at once, for example "payments last month"
• Categories are chosen for you: shopping, payments, conversations, travel, documents, social media and more
• Change a category whenever you like

USE WHAT IS IN IT
• Copy the text of any screenshot
• See the links, phone numbers, email addresses, dates, prices and addresses found in it
◇ • Open a link, call a number, write an email or add an event to your calendar
◇ • Set a reminder for a screenshot

KEEP ORDER
◇ • Create collections, add tags, and mark favorites
◇ • Organize, share or delete many screenshots at once
◇ • Bring in images from other apps
◇ • Find duplicates and similar screenshots
◇ • See how much space screenshots take, and review the ones you may not need

KEEP PRIVATE THINGS PRIVATE
• Move sensitive screenshots into an encrypted vault that opens with your fingerprint, face or screen lock
• Save an encrypted backup of the vault wherever you choose

NOTHING LEAVES YOUR PHONE
• Works completely offline
• No account, no ads, no tracking
• No server: your screenshots and their text are never uploaded

The app asks for access to your photos, because that is where screenshots are. You can share all photos or only some, and change that at any time. The app never deletes anything unless you ask it to.

Text recognition is made for English. Automatic categories and detected details can be wrong now and then, and you can always change the category.
```

## Google Play

- **Short description** (80): Find any screenshot by the words in it. Sorted for you, private and offline.
- **App or game:** app
- **Category:** Productivity
- **Tags:** choose from Google's list what fits, such as photo organizer or productivity
- **App icon:** `docs/store/graphics/icon-512.png` (512 × 512)
- **Feature graphic:** `docs/store/graphics/feature-graphic.png` (1024 × 500)
- **Phone and tablet screenshots:** from the "Store screenshots" workflow, see [release.md](../release.md)

## App Store

- **Subtitle** (30): Search the text, keep it local
- **Category:** Productivity. Second category: Photo & Video
- **Keywords** (100 bytes): `ocr,photo,text,scan,sort,find,gallery,vault,receipt,album,offline,private,copy,cleaner,picture`
- **Promotional text** (170): Your screenshots, sorted and searchable by the words inside them. No account, no ads, and nothing ever leaves your phone.
- **Copyright:** the year and the name on your developer account, such as "2027 SoloDevAbu"
- **Screenshots:** from the same workflow, in the sizes that Apple asks for

### Notes for App Review

```text
The app needs no account and no internet connection. To try it:

1. Take a few screenshots on the device, or use ones that are already there.
2. Open the app, tap Continue and allow access to photos.
3. Wait until the screenshots have been read. The top of the library shows the progress.
4. Open Search and type a word that appears in one of the screenshots.

The private vault is under Collections. It needs a device passcode and uses Face ID or Touch ID.

Photo access: the app finds screenshots by their type in the photo library and opens only those. It also works if only some photos are shared.
Background processing (BGProcessingTask): reads the text of new screenshots while the device is charging or idle. Everything is processed on the device.
Encryption: the vault uses AES-GCM and HKDF from Apple's CryptoKit. The app contains no encryption of its own.
```
