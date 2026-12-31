# Mobile release plan

Written 2026-12-08, after v0.30.0. Phase 0 and the App Store encryption declaration from phase 4 are done (PR #56); nothing else here has shipped yet.

## What this is

What it takes to drop "experimental" from the Android and iOS apps. The label lives only in AGENTS.md, `docs/roadmap.md`, and the 0.17.0 and 0.19.0 changelog entries; neither the app nor the website says it. So the work is earning it, not deleting it.

A platform stops being experimental when all of these hold:

- People can install it from its store and get updates from there.
- A release can't ship with that platform's build broken.
- No feature a phone or tablet can reasonably do is hidden from it.
- It passed the device checklist below on real hardware, not just an emulator or simulator.
- The website offers it and the guides cover it.

Android and iOS are judged separately. Android will likely get there first: the Play Store's review is lighter, and we've already tested on a real Pixel.

Decided already:

- **Floors are current minus two.** Android 15 (API 35), iOS 18.4, macOS 15.4. iOS and macOS are already there; Android was Tauri's default of Android 7 until PR #56.
- **Digital signing stays macOS-only.** It's macOS-only on Windows and Linux too, so it isn't a mobile gap.
- **No multiple windows, drag and drop, or default-app commands on mobile.** Those are hidden on purpose and stay hidden.

## Where things stand (v0.30.0)

- **Android:** `Clumsy-Android.apk` on each GitHub release, arm64, signed with the release keystore (`ANDROID_KEYSTORE` and friends), so it installs over earlier copies. Sideloaded only, with no way to update itself. On 2026-12-08 a Pixel 10 Pro XL on Android 17 printed a PDF, unsaved markup (flattened), and Markdown through Save as PDF, and the paper fix in v0.30.0 was checked on it.
- **iOS:** TestFlight builds from the release workflow's `ios` job. iOS printing has only run in the simulator.
- **Release workflow:** the `android` and `ios` jobs have `continue-on-error: true`, so a release goes out fine with either one broken.
- **Tests:** the only mobile-specific automated test is `tests/touchEdit.test.ts`. Pull request CI builds both platforms.

## Phase 0: floor (done, PR #56)

Android 15 is set in both `bundle.android.minSdkVersion` (`tauri.conf.json`) and `minSdk` (`app/build.gradle.kts`). It's a draft so it doesn't cut a release by itself: stack the next change that releases on top of it.

## Phase 1: the hidden features

Seven commands carry `needsDesktop` for a reason that no longer holds. Most of the work is saving a file somewhere other than the open document, which Android already does for Save As through `create_document` (`createProvided` in `platform.ts`) and iOS does through the dialog plugin's `blocking_save_file`.

| Command | What's missing | Approach |
|---|---|---|
| Export Markups…, Export Markup Summary… | `pick_csv_save_path` / `write_text_export` are path-based | Android: `createProvided("<doc>.csv")` and a descriptor write like `write_markdown`'s. iOS: check `blocking_save_file` hands back a writable path; if not, the share sheet. |
| Export Tool Chest… | `pick_tool_chest_save_path` / `write_tool_chest` are path-based | Same as CSV, `.clumsytools`. |
| Import Tool Chest… | `pick_tool_chest` | Android: `pickProvided` with `application/json` and `*/*`, since `.clumsytools` has no MIME type. iOS: the dialog plugin, or declare the type in `Info.ios.plist`. |
| Export Pages as Images (and Export Selected Pages as Images) | One page is a save dialog; several go into a picked folder (`pick_folder`) | One page: a provided document, like CSV. Several: Android `ACTION_OPEN_DOCUMENT_TREE` and `DocumentsContract.createDocument` per page, or one ZIP. iOS: the share sheet with every image, which also offers Save to Photos. Decide after trying the tree picker. |
| Recognize Text (OCR)… | Never tried on a phone | Should just work: the worker, `tesseract-wasm`, and the IndexedDB model cache are all webview features. Check memory on `scanned-300.pdf` from the fixtures (300 dpi pages) on the floor device, and lower `pageForOcr`'s dpi on mobile if it runs out. |

Done means each one works on both platforms and loses `needsDesktop`, with the `canX` checks in `platform.ts` where a platform still can't.

## Phase 2: required release jobs

1. Watch the `android` and `ios` jobs across a few releases. If either fails for flaky reasons (runner images, signing, App Store Connect timeouts), fix that first.
2. Remove `continue-on-error: true` from `android` (line 265 area) and `ios` (line 415 area) in `release.yml`, and make `publish` need them.
3. For the Play Store, also build an AAB (`pnpm tauri android build --target aarch64 --aab`) and upload it as an artifact; keep the APK on GitHub releases for sideloading.
4. Update the Releases section of AGENTS.md, which says those jobs may fail.

## Phase 3: device checklist

Run on real hardware before dropping the label, and again whenever pdf.js or Tauri moves a major version:

- an Android phone on the newest release (the Pixel 10 Pro XL)
- an Android device or emulator on the floor, Android 15
- an iPhone on the newest iOS
- an iPad, with and without a hardware keyboard

On each:

1. Open a PDF and a Markdown file from the Files app, and from another app's Share or Open In.
2. Pinch to zoom, scroll a 1,200-page file (`text-1200.pdf`), and open the Document Map.
3. Highlight, draw, add a text box, a shape, a stamp, a measurement, and a sticky note; undo and redo each.
4. Fill a form (`form-calc.pdf`), including a calculated field.
5. Save, then reopen and check everything stayed. Save As to a new file. Open a read-only file and check Save falls back to Save As.
6. Open a password-protected file (`encrypted-user-password.pdf`), edit it, save, and reopen with the password.
7. Print a PDF, the 4 × 6 label, and a Markdown file to Save as PDF (and to a real printer where one is handy); check the paper, the markup, and the file name.
8. Rotate the device mid-document; check the page and zoom hold.
9. Back button or gesture: closes a popover, then a sheet, then the drawer, then leaves the app without losing the open tabs.
10. Background the app for a few minutes with unsaved markup, come back, and check it's still there.
11. Open `scanned-300.pdf` and page through it while watching memory (Android Studio's profiler, Xcode's memory gauge).
12. The phase 1 exports and OCR, once they exist.

Write the results into this file with the date and device, like the spike results in the other plans.

## Phase 4: stores

Most of this needs Ryan's accounts and can't be done from the repo.

**Google Play**

- A Play Console developer account.
- Play App Signing, with the existing release keystore as the upload key, so the sideloaded APK and the Play build stay compatible.
- Store listing: name, short and full description (no other companies' product names), icon, phone and tablet screenshots.
- Data safety form: Clumsy collects nothing. It downloads OCR language data from GitHub on first use; say so.
- A privacy policy URL (see phase 5).
- Internal testing track first, then production.

**App Store**

- An App Store listing in App Store Connect (the TestFlight app record already exists).
- Screenshots for iPhone and iPad sizes.
- Privacy labels: no data collected.
- Export compliance: Clumsy encrypts PDFs with AES-256 in its own code (pdf-lib) when a user sets a password, so the answer is "standard encryption algorithms instead of, or in addition to, Apple's". That needs no documentation outside France, so `ITSAppUsesNonExemptEncryption` is `false` in `src-tauri/Info.ios.plist`. Distributing in France means filing its encryption declaration first, then setting the key to `true` with the `ITSEncryptionExportComplianceCode` Apple issues.
- App Review. Things likely to come up: the app must work without a sign-in (it does), and it can't point people to outside payment for digital goods (the website's optional support checkout isn't in the app; keep it that way).

Updates come from the stores, so neither app needs its own updater. Sideloaded APK users still have no update path; a later, optional step is to let the existing GitHub releases check (`src/lib/updates.ts`) run on Android and offer the download page, the way Windows and Linux do.

## Phase 5: website, guides, docs

- A privacy page on the site (`web/app/routes/privacy.tsx`): no accounts, no analytics in the app, files never leave the device, the OCR download, and the website's Stripe checkout. Both stores need its URL.
- Store badges or links next to the existing downloads on the home and install pages.
- Guides: the platform chooser (`PlatformChooser`, `app/lib/platform.ts`) only knows Mac and Windows. Either add iPhone/iPad and Android, or add a short "On a phone or tablet" section to the guides where touch differs (pinch, the ⋮ button for the Command Palette instead of shortcuts, Back). The second is much less work; start there.
- README: mention the phone and tablet apps.
- Drop "experimental" from AGENTS.md (the Android heading still says `android-spike` branch, which is long gone) and from the roadmap's known limits.

## Order

1. Phase 1, the hidden features. Code only, no accounts needed.
2. Phase 3 on Android, then phase 4 for Play and phase 5. Drop the label from Android.
3. Phase 2 once both jobs have been reliable for a while.
4. Phase 3 on iPhone and iPad, then App Review. Drop the label from iOS.

## Open questions for Ryan

- Play Store, or keep Android to the sideloaded APK? Without a store it can't really leave experimental, since it has no updates.
- Free on both stores? (Assumed yes.)
- Which iPhone and iPad are available for the checklist?
- Are tablets in scope from the start? The touch layout already handles them, and there's a `Clumsy_Tablet` AVD, so probably.
