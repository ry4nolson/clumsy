# Mobile release plan

Written 2026-12-08, after v0.30.0. Phase 0 is done (PR #56); nothing else here has shipped yet. The plan covered iOS too until iOS was dropped after v0.35.0.

## What this is

What it takes to drop "experimental" from the Android app. The label lives only in AGENTS.md, `docs/roadmap.md`, and the 0.17.0 changelog entry; neither the app nor the website says it. So the work is earning it, not deleting it.

It stops being experimental when all of these hold:

- People can install it and get updates.
- A release can't ship with the Android build broken.
- No feature a phone or tablet can reasonably do is hidden from it.
- It passed the device checklist below on real hardware, not just an emulator.
- The website offers it and the guides cover it.

Decided already:

- **Floors are current minus two.** Android 15 (API 35), macOS 15.4. macOS was already there; Android was Tauri's default of Android 7 until PR #56.
- **Digital signing stays macOS-only.** It's macOS-only on Windows and Linux too, so it isn't a mobile gap.
- **No multiple windows, drag and drop, or default-app commands on mobile.** Those are hidden on purpose and stay hidden.

## Where things stand (v0.30.0)

- **Android:** `Clumsy-Android.apk` on each GitHub release, arm64, signed with the release keystore (`ANDROID_KEYSTORE` and friends), so it installs over earlier copies. Sideloaded only, with no way to update itself. On 2026-12-08 a Pixel 10 Pro XL on Android 17 printed a PDF, unsaved markup (flattened), and Markdown through Save as PDF, and the paper fix in v0.30.0 was checked on it.
- **Release workflow:** the `android` job has `continue-on-error: true`, so a release goes out fine with it broken.
- **Tests:** the only mobile-specific automated test is `tests/touchEdit.test.ts`. Pull request CI builds the Android app.

## Phase 0: floor (done, PR #56)

Android 15 is set in both `bundle.android.minSdkVersion` (`tauri.conf.json`) and `minSdk` (`app/build.gradle.kts`). It's a draft so it doesn't cut a release by itself: stack the next change that releases on top of it.

## Phase 1: the hidden features

Seven commands carry `needsDesktop` for a reason that no longer holds. Most of the work is saving a file somewhere other than the open document, which Android already does for Save As through `create_document` (`createProvided` in `platform.ts`).

| Command | What's missing | Approach |
|---|---|---|
| Export Markups…, Export Markup Summary… | `pick_csv_save_path` / `write_text_export` are path-based | `createProvided("<doc>.csv")` and a descriptor write like `write_markdown`'s. |
| Export Tool Chest… | `pick_tool_chest_save_path` / `write_tool_chest` are path-based | Same as CSV, `.clumsytools`. |
| Import Tool Chest… | `pick_tool_chest` | `pickProvided` with `application/json` and `*/*`, since `.clumsytools` has no MIME type. |
| Export Pages as Images (and Export Selected Pages as Images) | One page is a save dialog; several go into a picked folder (`pick_folder`) | One page: a provided document, like CSV. Several: `ACTION_OPEN_DOCUMENT_TREE` and `DocumentsContract.createDocument` per page, or one ZIP. Decide after trying the tree picker. |
| Recognize Text (OCR)… | Never tried on a phone | Should just work: the worker, `tesseract-wasm`, and the IndexedDB model cache are all webview features. Check memory on `scanned-300.pdf` from the fixtures (300 dpi pages) on the floor device, and lower `pageForOcr`'s dpi on mobile if it runs out. |

Done means each one works on Android and loses `needsDesktop`.

## Phase 2: a required release job

1. Watch the `android` job across a few releases. If it fails for flaky reasons (runner images, signing), fix that first.
2. Remove `continue-on-error: true` from `android` in `release.yml`.
3. For the Play Store, also build an AAB (`pnpm tauri android build --target aarch64 --aab`) and upload it as an artifact; keep the APK on GitHub releases for sideloading.
4. Update the Releases section of AGENTS.md, which says that job may fail.

## Phase 3: device checklist

Run on real hardware before dropping the label, and again whenever pdf.js or Tauri moves a major version:

- an Android phone on the newest release (the Pixel 10 Pro XL)
- an Android device or emulator on the floor, Android 15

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
11. Open `scanned-300.pdf` and page through it while watching memory (Android Studio's profiler).
12. The phase 1 exports and OCR, once they exist.

Write the results into this file with the date and device, like the spike results in the other plans.

## Phase 4: the store

Most of this needs Ryan's accounts and can't be done from the repo.

- A Play Console developer account.
- Play App Signing, with the existing release keystore as the upload key, so the sideloaded APK and the Play build stay compatible.
- Store listing: name, short and full description (no other companies' product names), icon, phone and tablet screenshots.
- Data safety form: Clumsy collects nothing. It downloads OCR language data from GitHub on first use; say so.
- A privacy policy URL (see phase 5).
- Internal testing track first, then production.

Play Store copies update from the store, so the app doesn't need its own updater. Sideloaded APK users still have no update path; a later, optional step is to let the existing GitHub releases check (`src/lib/updates.ts`) run on Android and offer the download page, the way Windows and Linux do.

## Phase 5: website, guides, docs

- A privacy page on the site (`web/app/routes/privacy.tsx`): no accounts, no analytics in the app, files never leave the device, the OCR download, and the website's Stripe checkout. The store needs its URL.
- A store badge or link next to the existing downloads on the home and install pages.
- Guides: the platform chooser (`PlatformChooser`, `app/lib/platform.ts`) only knows Mac and Windows. Either add Android, or add a short "On a phone or tablet" section to the guides where touch differs (pinch, the ⋮ button for the Command Palette instead of shortcuts, Back). The second is much less work; start there.
- README: mention the Android app.
- Drop "experimental" from AGENTS.md (the Android heading still says `android-spike` branch, which is long gone) and from the roadmap's known limits.

## Order

1. Phase 1, the hidden features. Code only, no accounts needed.
2. Phase 3, then phases 4 and 5. Drop the label.
3. Phase 2 once the job has been reliable for a while.

## Open questions for Ryan

- Play Store, or keep Android to the sideloaded APK? Without a store it can't really leave experimental, since it has no updates.
- Free on the Play Store? (Assumed yes.)
- Are tablets in scope from the start? The touch layout already handles them, and there's a `Clumsy_Tablet` AVD, so probably.
