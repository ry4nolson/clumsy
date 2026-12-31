# Clumsy: roadmap and status

Last updated 2026-12-28, through v0.33.1 and what's merged since. The "Next" order was last reset 2026-12-28. With overlay, the three Bluebeam Core features on this list (specialty markup, measurement, overlay and compare) are built.

The idea: give away the PDF features other apps put behind a paid subscription. Free readers cover viewing, comments, and filling and signing forms. People pay $15–20 a month for combining, organizing, compressing, password protection, OCR, and redaction. Common complaints about the big subscription app: it's slow, it nags with upsells and AI popups, and it charges monthly just to combine and sign files. Preview users complain that it chokes on huge PDFs, exports one page at a time, and doesn't calculate form fields.

## Shipped

- **v0.2.2 hardening (PR #1):**
  - ⌘Q asks before discarding unsaved changes.
  - The webview can only read files you handed it, and there's a CSP.
  - File reads and writes run off the main thread.
  - One window per file.
  - Clumsy notices when another app changed a file, saves through symlinks, and reloads unedited tabs when the file changes on disk.
- **v0.2.3 organize pages (PR #2):**
  - Reorder, select, delete, rotate (saved to the file), and extract to a new tab.
  - Insert pages from a file, or by dropping a PDF on the thumbnails. Combine Files.
  - Per-tab page undo and redo.
  - Delete and extract scrub the removed pages completely: content, structure-tree alt text, field values, XFA, and bookmarks and links (including named ones).
- **v0.2.4 shortcuts and navigation (PR #3):**
  - Shortcuts remapped to VS Code's defaults: ⌘B sidebar, ⇧⌘E thumbnails, ⇧⌘O outline, ⌘N new tab, ⇧⌘N new window, ⌃G go to page, ⌘↑ / ⌘↓ first and last page.
  - Command Palette (⇧⌘P).
  - Go to File (⌘P), over open tabs and recent files.
  - Reopen Closed Tab (⇧⌘T) and Save All (⌥⌘S).
- **v0.2.5–0.2.10 release polish:**
  - Help and About links open in the browser again.
  - Version files stay in sync on release.
  - Branded DMG window, built with Homebrew's `create-dmg`.
  - Update check on startup and on window focus, showing release notes for every version since the installed one.
- **v0.2.11–0.2.13 find:**
  - Find works in the packaged app again. The real fix (0.2.12) polyfills `ReadableStream` async iteration so pdf.js can hand find the page text in WebKit.
  - Regular expression search: the .* toggle in the find bar.
- **v0.3.0–0.3.2 compare documents** (phase 1 of `docs/pdf-diffing-plan.md`):
  - Compare With File… and Compare Split Panes, highlighted as DOM overlays so nothing reaches Save.
  - Changes sidebar tab, Next / Previous Change (⌥F5 / ⇧⌥F5), linked scrolling, Swap Sides, End Comparison.
  - Change filters, word counts, list follows the document.
  - Export Comparison Report.
- **v0.4.0 Document Map:** minimap pane with the viewport highlighted, find/compare/selection marks, ⌥⌘B.
- **v0.4.1–0.4.2 pdf.js viewer parity:**
  - Vertical, horizontal, wrapped, and page scrolling. No, odd, and even spreads. Per tab, last choice remembered.
  - Go Back / Go Forward (⌃- / ⌃⇧-, mouse buttons), per-tab history that survives page edits.
  - Page labels in the page box, thumbnails, Go to Page, and the palette's `:label`.
  - Documents' own open action, page mode, and page layout on first open.
  - Hand tool, hold Space to pan.
  - Thickness, opacity, and font size for Draw, Text Note, and freehand highlights.
  - Match Diacritics. Caret Browsing (F7).
  - Page labels now move with their pages through edits (was a known gap).
- **v0.5.0 images in and out:**
  - Export Pages as Images: PNG or JPEG, 72/150/300 dpi, all/current/selected/range, prints markup and form values, overwrite check, cancel, Show in Finder.
  - New PDF from Images and image drops. JPEGs embedded untouched with EXIF orientation.
  - Insert images as pages, undoable.
  - About and Shortcuts became in-window sheets.
- **v0.6.0 Page Labels editor:** Pages > Page Labels…, undoable page edit.
- **v0.7.0 Markdown files:** rendered by default, ⇧⌘V CodeMirror source toggle that keeps your place, outline, minimap, find, live reload, default Markdown app. Navigation guard and a read-only allowlist for linked files.
- **v0.8.0–0.8.3 in-app updates and restart sessions:**
  - Signed in-place install through `tauri-plugin-updater`, with `requireSignedVersion`.
  - Restart Now brings back every window, split, tab, page, zoom, and unsaved change. Window positions restored.
- **v0.9.0–0.9.1 pdf.js's newer editors:**
  - Comments with a Comments sidebar tab. Sticky notes, written by Clumsy as incremental updates since pdf.js can't write `/Text`.
  - Typed, drawn, or uploaded signatures as vector ink, up to five saved. The old PNG signature converts on first use.
  - Alt text, undo bar, show/hide highlights.
  - 0.9.1: Draw cursor fixed, lost strokes fixed, settings changes no longer restyle old strokes, Other Color picker.
- **v0.10.0 form tools (PR #10):**
  - Tab / ⇧Tab through fields in order across pages, even ones not drawn yet. Go > Next/Previous Form Field.
  - Reset Form and Flatten Form, both undoable.
  - View > Highlight Form Fields toggles field shading and required-field outlines.
  - Fill In marks for paper forms: checkmark, cross, dot, today's date. Vector, movable, resizable.
- **v0.10.1–0.10.9 hardening and performance** (`hardening` branch; numbers in `docs/perf-baseline.md`):
  - 0.10.1: closed tabs free their memory; thumbnails and the Document Map let go of far-away pages; hidden tabs stop rendering; scans scroll about twice as smoothly; a 300-page scan opens in about 400 MB instead of 2.3 GB; the WebKit stream deadlock that left pages stuck loading is worked around.
  - 0.10.2: thumbnails and the map keep photos on dark pages.
  - 0.10.3: Markdown minimap drawn on a canvas (half the DOM), find about ten times faster on long files, no freeze switching a 2 MB file to source.
  - 0.10.4: pdf-lib and the Markdown stack load on first use; the main bundle went from 2.0 MB to 1.1 MB.
  - 0.10.5: one 256 MB page-undo budget per window instead of per tab; damaged PDFs say so.
  - 0.10.6: page edits, Flatten, and sticky notes survive page trees and form fields that loop; notes saved into files with a broken cross-reference table are no longer lost.
  - 0.10.7: comparing long documents anchors on unique runs of words, so a 1,200-page revision compares in about 3 s (9 s in WebKit) with the real changes instead of 27 s with nearly everything marked; WebKit memory for that comparison halved (3.5 GB to 1.74 GB); the Changes list shows 400 rows at a time and the map merges its marks.
  - 0.10.8: page edits run pdf-lib in a worker, so an edit on an object-heavy file takes ~15 ms of main-thread time instead of ~95–125 ms.
  - 0.10.9: the three review seams. Markdown links and images are confined to their folder, or their repository when they're in one. Picked and dropped images are read-only. The export Replace prompt comes from Rust and only overwrites the files you agreed to. Windows can't navigate to other local servers. Slow network volumes in recent files no longer freeze the window. Right-click Back/Reload and links on Markdown math no longer reload the window and drop unsaved tabs. Markdown can't cover the toolbar or pop boxes over the window. Links only open web and mail addresses. pdf.js is pinned at 6.4.299 with a contract test (`tests/pdfjsContract.test.ts`) and an upgrade checklist (`docs/pdfjs-upgrade.md`). Clumsy now requires macOS 15.4.

- **v0.11.0 print (PR #12, plan in `docs/print-plan.md`):**
  - Print (⌘P) and Print Selected Pages through the system print panel. Go to File moved to ⌥⌘P.
  - PDFs print through PDFKit from `viewer.save(true)`'s bytes, so unsaved markup, typed form values, and sticky notes print. Drawn by Clumsy's own print view (`ClumsyPrintView` in `print.rs`) so pages re-fit when the printer or paper changes, at actual size when they fit.
  - Encrypted and print-restricted files are decrypted in the worker (`pdfDecrypt.ts`) and print at full quality; permissions are ignored.
- **v0.12.0 right-click menu and print phase 2 (plan in `docs/context-menu-plan.md`):**
  - Native right-click menu on the page, built in Rust: a palette row of tools (picked from the toolbar by right-clicking a tool), Copy/Highlight/Comment for selected text, Open/Copy Link, Add Comment Here, Back/Forward, a Zoom submenu, and the thumbnail menu's page commands for the clicked page or selection, without scrolling.
  - Print phase 2 (PR #13): Markdown prints the rendered document, light colors in dark mode, long code lines wrapped; Save as PDF turns any Markdown file into a PDF. Damaged PDFs and files that can't be decrypted print as page images, with progress and Cancel.
- **v0.13.0 passwords (plan in `docs/password-plan.md`):**
  - Set Password… and Remove Password in the File menu, AES-256, undoable like page edits, nothing written until Save. Lock icon on protected tabs.
  - Page edits and sticky notes work on password-protected files; the file keeps its password on Save. Owner-only files lose their restrictions when Clumsy rewrites them.
  - Clumsy doesn't ask again for a password it already has (reloads, undo, outside changes, tab moves).
- **v0.13.1 toolbar dropdowns:** tool settings moved into dropdowns next to Highlight, Text, Draw, Sign, and Fill In; the toolbar stays on one row and overflows into a More menu.
- **v0.14.0 markup (PR #15, plan in `docs/markup-plan.md`):**
  - Shapes: rectangles, ellipses, revision clouds, lines, and arrows, with stroke, fill, thickness, and opacity.
  - Stamps: review stamps with today's date, icons, and about 40 electrical plan symbols.
  - Underline and Strikethrough, as Highlight modes or on selected text.
  - Select, move, resize, nudge, restyle, and delete, all undoable, including the same kinds of markup from other apps.
  - Saved as standard annotations with their own appearance streams, so they look the same everywhere.
- **v0.14.1–0.14.2 full code review and signature fonts (PR #16):**
  - 0.14.1: data-loss fixes. A document stays marked as edited when Save is cancelled or fails, when pages are extracted, and when a tab move fails; deleting markup after a save marks it edited. Plus about twenty correctness fixes across page edits, passwords, Markdown, find, and compare. Saving keeps Finder tags and other extended attributes. Update checks repeat every few hours.
  - 0.14.2: sixteen handwriting fonts for typed signatures; the saved-signature list fills in right away.
- **v0.15.0 digital signatures (plan in `docs/digital-signatures-plan.md`, contract in `docs/digital-signatures-contract.md`):**
  - Validation: a status bar over signed documents, a Signatures sidebar tab, a details sheet with the certificate, timestamp, and revocation status, View Signed Version, and Trust Signer in Clumsy.
  - Sign Digitally with an identity you already have (Keychain, smart card, security key), in a field, a corner, a drawn box, or invisibly. Timestamped, with revocation data embedded.
  - Certify Document, Add Validation Data, and Seal with Timestamp.
  - Anything that rewrites a signed PDF asks first, since it removes the signatures.

- **v0.15.1–0.15.2 sidebar resize and the first Windows build (PRs #17–#20):**
  - 0.15.1: the sidebar resizes by dragging its edge, with the width remembered.
  - Windows: tabs in the title bar and the menu in a dropdown, a local cross-build script, and a Windows CI job.
  - The release is split into build and publish jobs that run in parallel, builds the Windows installer, and attaches it. Downloads have plain names, and the website offers Windows.

- **v0.16.0 form calculations (PR #21):**
  - A PDF's own scripts (totals, number and date formats, validation) run in pdf.js's QuickJS sandbox, one worker per document, through Clumsy's own scripting manager scoped to each viewer. A watchdog turns off a script that hangs.
  - Script Print and Save As (only after the user has clicked or typed in that viewer), yes/no questions through the `formask` protocol, will-save and will-print actions, and View > Run Form Scripts to turn it all off.
  - Windows fixes: no browser menu on the tab bar and toolbar, and saving to shared or network drives that can't flush.
- **v0.16.1 Chrome hint:** after Clumsy becomes the default PDF app, it points out that Chrome still opens PDFs itself and offers Open Chrome Settings (`chrome://settings/content/pdfDocuments`).
- **v0.16.2 Compress (PR #22):**
  - File > Compress… shrinks a PDF's images (JPEG and lossless, gray and RGB) to 200, 150, or 96 dpi (High quality, Balanced, Smallest) at the size each is actually drawn, shows the size before and after, and applies as one undoable page edit.
  - PR #23 added `scripts/check-changelog.mjs`: CI and the release fail when a released changelog section gains entries.
- **v0.17.0 Android, experimental (PR #29):** `Clumsy-Android.apk`. Open, mark up, fill in, save (through the system document picker), and print PDFs and Markdown files, with a phone layout, pinch to zoom, touch editing, and a selection bar for highlighting. Files open from other apps. No in-app updates.
- **v0.18.0 Linux (PR #30):** x64 AppImage, `.deb`, and `.rpm`, built in Docker by `scripts/build-linux.sh` locally and in CI. Default PDF and Markdown app when installed from a package. On Windows and Linux, opening a file adds a tab to the running copy (`tauri-plugin-single-instance`) instead of a second process, and updates offer Download right away. The website gained feature guides with a Mac/Windows chooser.
- **v0.18.1 speed (PR #34):** toolbar clicks no longer restyle every thumbnail and Document Map page; a large Markdown file shows its tab with "Rendering…" and fills in its minimap afterwards. iOS App Store build jobs (CI compile check, TestFlight release) landed in the same PR.
- **v0.19.0 iPad and iPhone, experimental (PRs #34, #36):** builds with Xcode 26 and ships through TestFlight, with the Android touch layout; opens files from the Files app. Not on the App Store yet.
- **v0.20.0 measurement and the Markups list (PR #31, with #35 merged into it; plans in `docs/measurement-plan.md` and `docs/markup-list-plan.md`):**
  - Measure tool: Length, Path, and Area with live readings and captions. Pages > Set Scale… with architectural, engineering, and metric presets or calibration from a known dimension, written as the page's `/VP` (a page edit, undoable). Measuring on a page with no scale asks first. Drag vertices; Option/Alt-click adds or removes one. Saved as standard `/Line`, `/PolyLine`, and `/Polygon` measurement annotations with `/IT` and `/Measure`. A Measure guide on the website.
  - Markups tab (View > Markups, ⇧⌘M): every markup, including other apps', grouped by subject with a count and total length and area per subject, so stamping a symbol on every fixture is a takeoff. Filters (type, subject, author, status, pages), search, and sort. Review status on one or several markups, through the spec's `/StateModel /Review` replies. Copy or export the list or a per-subject summary as CSV. Opt-in author name written as `/T` on new markup.
  - State replies from other apps no longer show as stray note icons.
- **v0.21.0 tool chest, custom stamps, and the tab menu (PR #42, which combined the `tool-chest`, `custom-stamps`, `tab-menu`, and `xref-kind` branches; plans in `docs/tool-chest-plan.md` and `docs/custom-stamps-plan.md`):**
  - Tool chest: a tool, its style, and a name, armed from the Tool Chest sidebar tab, the palette, or the right-click tools row, without touching your everyday style. The name is written as `/Subj`, so the Markups tab counts each saved tool on its own. Save as Tool… at the bottom of a tool's menu, or Add to Tool Chest on a selected markup. Rename, regroup, restyle, duplicate, delete, drag to reorder. Export the chest or a group as `.clumsytools`, import it or drop it on a window. A starter set fills the tab at first. Custom stamp tools survive relaunches.
  - Custom stamps: image stamps (PNG, JPEG, SVG) and text stamps with optional date, in a Custom section of the Stamps picker, shared by every window, saved as standard stamps other apps draw.
  - Tab menu: Close / Close Others / Close to the Right, Save, Save As, Copy Path, Show in Finder, Compare With, Split Right, Move Tab to New Window, Print, Export Pages as Images, Compress, Set Password. The webview's own Reload menu is blocked on the toolbar, tab bar, sidebar, and Document Map on macOS.
  - Fix: appended annotation updates match the file's existing xref kind, so comments, shapes, and stamps no longer go missing in some other PDF apps or in Mac printing.
- **v0.22.0 document info (PR #43, plan in `docs/document-info-plan.md`):**
  - Info sidebar tab and File > Document Properties (⌘D): title, author, subject, keywords, producer, dates, PDF version, page count, page size with paper name, tagged, password, and whether it has a form, signatures, attachments, or layers.
  - Attachments tab (View > Attachments) when a PDF has any, including page-level file attachments. Open attached PDFs and Markdown in a tab or save anything. Clumsy never runs an attachment.
  - Layers tab (View > Layers) for optional content: show and hide, Show All, Hide All, Reset. Thumbnails and the Document Map follow, the state survives page edits and reloads, and the file isn't changed.
  - The website offers the Linux download (PR #44).
- **v0.22.1 BER signatures (PR #46):** DocuSign and other services that write BER-encoded CMS validate instead of failing with "not DER". An expired certificate without a timestamp says nothing proves it was signed in time, instead of claiming it had expired. Signature details stop repeating the organization and the digest.
- **v0.22.2 sidebar icons (PR #45):** Pages, Outline, and Markups tabs are icons like Tool Chest, with the name on hover, so every tab fits.
- **v0.23.0–0.23.1 Markdown compare (PRs #47, #48):**
  - Compare With File and Compare Split Panes work on two Markdown files: both open in source view with changed, added, and removed lines marked, changed words highlighted, linked scrolling, Next / Previous Change, and minimap marks that update as either side is edited.
  - 0.23.1: the Markdown minimap narrows with the document and keeps its proportions, like the PDF Document Map.
- **v0.23.2–0.23.4 title bar polish:** a Print button next to Save, the first toolbar divider gone, and the window buttons lined up with the toolbar icons (`src-tauri/src/title_bar.rs`), holding through AppKit re-layouts and in downloaded builds on macOS 15. The Mac release builds on `macos-26`. The release script moves misplaced changelog entries instead of failing.
- **v0.24.0 Recognize Text (OCR):**
  - File > Recognize Text (OCR)… adds invisible, searchable text over scanned pages, as one undoable page edit. All pages, the current page, a selection, or a range, in 26 languages. Runs locally with `tesseract-wasm` in a worker (about 2 s a page); each language downloads once from a pinned `tessdata_fast` commit and is kept in IndexedDB.
  - Text that's already there is left alone: typed pages are skipped, and a typed page with a scanned picture gets text for the picture only.
  - Offered by a bar over a document with no text, a button on scanned pages of a mixed document, and the right-click menus for pages, thumbnails, and tabs.
  - Dark pages now turn scanned pages dark too; photos still stay as they are.
  - Started as a spike on the `ocr-spike` branch (Tesseract in WKWebView under the shipping CSP, and an invisible text layer pdf.js and PDFKit both read), then built on it. A subagent code review before release found no blockers and eight smaller issues, all fixed in the same release: text placement when the crop box overhangs the media box, a page button that could go missing, a run started during a page edit, a silent close when the document changed, lost line breaks, invisible text mode leaking, a bad download staying cached, and a blank canvas per scanned page in dark mode.
- **v0.25.0 overlay drawings (plan in `docs/overlay-plan.md`):** File > Overlay Drawings… builds a new vector PDF tab with the previous revision in red and the current one in blue (or red/green, magenta/green), multiplied so shared linework stays dark, each side on its own layer. One sheet or a whole set paired by label or number with a correctable list, added and removed sheets at the end. Align by Points (two points, or three for skew) with one alignment for the set. Optional change clouds from a 75 dpi pixel diff, written as markup with the subject "Overlay change". This was the last of the three Bluebeam Core features on the list. A subagent review before shipping caught four bugs, all fixed: hidden source layers turning visible, `/UserUnit` ignored, a tab reloading under the open sheet, and clouds computed from a different picture than the one built. Not yet checked: a real drawing set, Acrobat and Preview, printing an overlay, Windows. Left for later: per-pair alignment, auto-align, overlaying two pages of one file, updating an overlay when a source changes, slip sheets.
- **v0.26.0 themes (plan in `docs/themes-plan.md`):** nine choices from a palette button on the toolbar, View > Theme, and the Command Palette with live preview: Match System, Clumsy Light, Clumsy Dark, and Metrom's Ember, Ice, Forest, Paper, Snow, and Bloom. Match System uses Ember in dark mode. `styles.css` is split into `src/styles/` by area and every chrome color is one of 13 slots. Pages, markup, comparison, and find colors don't change with the theme. Left: the mobile status and navigation bars still follow the system, and custom themes (the plan's phase 2) aren't built.
- **v0.27.0 Crop Pages:** Pages > Crop Pages… with a preview, Fit to Content, Whole Page, and an optional page size (4 × 6 and 4 × 4 labels, A6, Letter, A4) that centers the crop on that paper at actual size. Print on macOS opens on the printer's paper that matches the first page, so a 4 × 6 label opens on 4 × 6.
- **v0.28.0 measurement extras:** Measure Angle and Measure Volume (an area times a depth, in cu ft, cu yd, or m³), Dynamic Fill (one click inside a closed space traces it into an Area), Align and Distribute for markup, and the Select Markups marquee tool. The `PolyLineAngle` and `PolygonVolume` intent names still need checking against a real Bluebeam file, and Dynamic Fill hasn't been tried on a real drawing set.
- **v0.29.0 printing on Windows and Linux (PR #52):** Windows prints through a hidden frame in WebView2's own PDF viewer and Chromium's print preview; Linux hands the PDF to CUPS through GTK's print dialog, which starts on paper matching the first page. Checked in the Windows 11 ARM and Ubuntu VMs, including a real 4 × 6 label printer on both.
- **v0.30.0 printing on iPhone and iPad (PRs #53, #54):** UIKit's print sheet with a preview and a share button; Markdown through the web view's print formatter. Only tried in the simulator. Android now starts its print screen on paper matching the first page; Android printing (PDF, unsaved markup, Markdown) was checked on a Pixel 10 Pro XL on Android 17.
- **v0.31.0–0.32.2 plugins (plan in `docs/plugin-plan.md` and `docs/plugin-phase-2-plan.md`, author reference in `docs/plugin-api.md`):** installable `.clumsyplugin` packages that run sandboxed and show what they'll be allowed to do before installing. Plugins can add commands, sign in to a service, add a place to open documents from (File > Open From) and save back to, and answer `clumsy://` links. Desktop only. 0.32.0 also trims the Sign Digitally list to certificates that can sign.
- **v0.33.0 slideshow, phase 1 (plan in `docs/slideshow-plan.md`):** Start Slideshow (F5), from the current page (⇧F5), or in a window for sharing on a call. Clicker keys, overview grid, black and white screens, links, and a presenter view with the next slide, notes from sticky notes, a timer, and Swap Displays.
- **Merged after v0.33.1, still under Unreleased in the changelog:** Export Markdown as PDF (PR #70, plan in `docs/markdown-pdf-export-plan.md`) on macOS, Windows, and Linux, and the toolbar's Rotate button now rotates the pages so Save keeps it (PR #69).

## Website and distribution

- The site is https://getclumsy.app (`web/`). README, docs, and the repo homepage point there.
- The site's tour is the infomercial video (`docs/media/clumsy-infomercial.mp4`), updated for digital signatures, form math, Windows, and Compress.
- Optional $5 support checkout through Stripe.
- `/download` and `/download/windows` redirect to the latest release's `Clumsy-MacOS-Universal.dmg` (signed and notarized) and `Clumsy-Windows-Installer.exe` (unsigned, no in-app updates). The site offers the Linux packages too (PR #44).
- Install snag seen 2026-11-14 (fixed by the `/install` page, PR #25): Chrome held a fresh DMG download as `Unconfirmed NNNNNN.crdownload` behind its "not commonly downloaded" warning, and double-clicking that file in Finder fails. The fix is Keep in chrome://downloads. It's download reputation for a new domain and file, and should fade as downloads grow. The `/install` page now walks people through it.

## Next, in order

Order reset 2026-12-28: two bug-fix plans go ahead of new features. Slideshow (v0.33.0) and Markdown export (merged) are done and off the list.

1. **Deleted pages leave their images behind** (`docs/deleted-page-images-plan.md`). When a PDF's pages share one `/Resources` dictionary, deleting or extracting pages leaves the removed pages' images in the file, which breaks what `AGENTS.md` and the page edits guide promise. Prototyped. Ships by itself. Redaction reuses it.
2. **Other apps' markup** (`docs/other-apps-markup-plan.md`). Stop losing grouped markup and measurement comments on edit, count grouped and locked measurements in the totals, and keep detail scales, see-through fills, and hidden captions as they were. Three real Bluebeam takeoffs checked 2026-12-28: page edits fail on all of them (small fix, prototyped, ships first), 681 counted items show as 113 rows, and none of the 41 lengths are totaled. Phases 1 and 2 are built; the counts and totals still need checking against those three takeoffs. Parts of phase 3 still need a Revu test page with callouts, angles, volumes, and detail scales.
3. **Measurement snapping.** Angle, Volume, and Dynamic Fill shipped in v0.28.0. Still to do: snapping to drawing geometry, from the measurement plan's phase 2, which gets its own plan. Counts already work through subjects in the Markups tab and saved tools in the Tool Chest.
4. **Real redaction.** Has to remove what's under the box. On a scan that means the pixels and, since 0.24.0, the OCR text layer over them; the OCR word boxes also give search and pattern presets something to match in scans. Start from `pdfStructure.ts` / `pdfStructTree.ts`. Checklist borrowed from KillerPDF's design: remove the content, verify the result before saving, report leftover matches in bookmarks, scripts, and metadata, always strip metadata and embedded thumbnails, ask before falling back to a rasterized page, and offer pattern presets (email, phone, SSN, card numbers with checksum) alongside search and manual boxes.
5. **Mobile out of experimental** (`docs/mobile-release-plan.md`): the four features hidden on phones (markup CSV exports, tool chest import and export, Export Pages as Images, OCR), required mobile release jobs, a real-device checklist, the Play Store and App Store, and the site and guides. The Android 15 floor and the App Store encryption declaration are done.
6. **XFA.** Phase 2 of `docs/document-info-plan.md`, waiting on test files (`enableXfa` is still false). Not small: pdf.js lays dynamic forms out as HTML pages with no editors, a different page count, and blank canvases, so tools, page edits, thumbnails, and printing all need XFA paths.

Cleanup, whenever: prune the merged remote branches (`android-print-paper`, `claude/ios-printing-6f85b5`, and older ones), and the local `ocr-spike` and `overlay` branches and their `.claude/worktrees/` worktrees.

## From the KillerPDF review (2026-11-23), not scheduled

Reviewed https://killerpdf.net (v1.9.5, Windows-only, GPLv3, C#/WPF with its own engine). It's an Acrobat clone with a very wide feature list. It has nothing like the tool chest, overlay, or takeoff, so the Bluebeam lane is still Clumsy's. It's GPLv3: read it for ideas, don't copy code.

Candidates it surfaced, none of them placed in the order above:

- **Page dressing:** page numbers, headers and footers, Bates numbering, text watermark, and crop. All fit the undoable page-edit model.
- **Windows catch-up:** code signing, in-app updates, and print. Already in Known gaps. KillerPDF ships through winget, Chocolatey, and the Microsoft Store.
- **A small CLI,** and maybe an MCP server after it: merge, split, compress, export images, comparison report.
- **FDF/XFDF** import and export for form data.
- **Small ones:** single-letter tool keys, editing metadata (the Info tab only reads it).

Looked at and still skipped: in-place text editing, Office export, prepress and preflight, EPUB and DjVu, TWAIN scanning, macros and watch folders, a custom PDF engine.

## Hardening pass (done)

Plan in `docs/hardening-plan.md`, measurements and every round's results in `docs/perf-baseline.md`.

Done:
- **Performance**, measured on text-1200, scanned-300, form-550, annotations-5000, markdown-2mb, and the hostile set, in Chromium and in WKWebView. Every ranked finding is fixed (0.10.1–0.10.5), plus the comparison fix in 0.10.7 and page edits in a worker in 0.10.8.
- **Lifecycle and leaks:** closed tabs, hidden tabs, canvas release, decoded scan images (0.10.1).
- **PDF write paths:** rotate, delete, move, insert, relabel, flatten, extract, combine, and sticky notes run against every hostile fixture, with every output reopened in pdf.js (0.10.6).
- **Rust IPC surface, webview security, and pdf.js coupling reviews:** merged to `main` after 0.10.8. pdf.js pinned exactly, with a contract test and `docs/pdfjs-upgrade.md`.

Leftovers, not blocking:
- **Housekeeping:** prune the remote branches. `markdown-compare`, `ber-signatures`, `sidebar-icons`, and `document-info` are merged, and the `.claude/worktrees/document-info` worktree is prunable. Before those, git showed `code-review-fixes`, `markup`, `password-protect`, `print-phase-2`, `print-plan`, `split-release`, `windows-download`, and `windows-titlebar` as merged into `main`. `changelog-versioning`, `docs-new-features`, `feature/organize-pages`, `form-tools`, `images-in-and-out`, `page-labels-editor`, `pdfjs-parity-1`, `pdfjs-parity-fixes`, and `vscode-shortcuts` shipped but aren't ancestors of `main`, so confirm each before deleting. `fix/review-safety` isn't merged.
- **Performance leads:** comparing two 1,200-page files holds about 1.2 GB in WebKit, mostly the text of every page. Every command on text-1200 used to block the main thread for about 95 ms; page edits are fixed by the worker, so check whether Undo and the palette still do.

## pdf.js parity

Goal: every feature pdf.js 6.4.299 offers is reachable in Clumsy.

Done: everything from the old "viewer flags and wiring" list (0.4.1), comments, signatures (moved onto pdf.js's `SignatureEditor`), alt text, and the undo bar (0.9.0), and print (0.11.0, through PDFKit rather than pdf.js's print service). `enableDetailCanvas` stays off on purpose; AGENTS.md explains the image-restore conflict.

Left:
- **XFA.** Item 6 in Next, phase 2 of `docs/document-info-plan.md`. Document Properties, Attachments, and Layers shipped in 0.22.0.
- **Presentation mode: done** as the slideshow (0.33.0).
- **Form scripting: done**, with Clumsy's own scripting manager. A script's text prompt (`app.response`) is the one thing left unanswered.
- **Copy and print permissions: decided, ignored** (2026-11-06). Every file can be copied from and printed, like Firefox's pdf.js and Evince. `TextLayerMode.ENABLE_PERMISSIONS` stays off.

## Slideshow, later phases

From `docs/slideshow-plan.md`. Not scheduled against the list above.

- **Phase 2:** laser pointer, pen, and keeping the drawings as markup; the PDF's own transitions with a default; auto-advance and loop.
- **Phase 3:** build steps grouped by page label, and Beamer note pages.

## OCR, later

Shipped in 0.24.0 as searchable text only. Not scheduled against the list above.

- **Try it where it hasn't been tried:** a real, messy scan (accuracy was only measured on clean pages, 99.9%), a long scan for memory and time, a language other than English, and the Windows and Linux builds.
- **Phones:** the command is hidden on Android and iOS (`needsDesktop`). It should work in both webviews; check memory on a long scan before turning it on.
- **Right-to-left scripts:** Arabic and Hebrew need the words laid out right to left in the text layer, the way Tesseract's own PDF output does it.
- **Sideways and skewed scans:** detect the orientation (`getOrientation` in tesseract-wasm) and read the page turned, or offer to rotate it.
- **Copy text from a region:** drag a box on a scan and copy what's in it, without changing the file.
- **Replace a bad text layer:** today turning off "Leave text that's already there alone" adds a second layer over the old one. Removing the old invisible text first needs content-stream editing, which redaction also needs.
- **More than one language at a time,** and the `tessdata_best` models as a slower, more accurate choice.
- **Pictures on typed pages:** nothing offers OCR for a clipping or screenshot inside a typed page; you have to know to run it. A hint there would have to read the picture first to know it holds words.
- **Scans stored as strips:** dark pages only treats a single page-covering image as a scan, so strip scans stay light unless Invert images is on.
- **Size:** the SIMD and fallback engine builds add about 3.7 MB. Every supported webview has SIMD, so the fallback (1.8 MB) could go.
- **Where the models come from:** `raw.githubusercontent.com` at a pinned commit, fetched by the webview and kept in IndexedDB. Hosting them on a Clumsy release or downloading from Rust into app data are the alternatives if that host is ever blocked for someone.

## Compare, later phases

From `docs/pdf-diffing-plan.md`. Not scheduled against the list above.

- **Phase 2:** pixel diff for pages with no text (scans, drawings; overlay's change clouds shipped the diffing in 0.25.0: `changeBoxes` in `src/lib/overlayChanges.ts` and the rendering in `overlayRender.ts`, ready to reuse), plus a Visual Diff toggle for layout and image changes. Compare with Saved. Options to ignore case, whitespace, and punctuation. Notices when page sizes differ.
- **Phase 3:** annotation and form-field differences, matched by type and rect. Metadata differences.

## Small asks

- A hide button in the sidebar header. The toolbar's first button and ⌘B already toggle the sidebar, but it's easy to miss. Low priority.

## Skip for now

- Editing existing text and converting to Word. Hard, and every competitor does it badly.

## Known gaps

- OCR: Arabic and Hebrew aren't offered, pages scanned sideways need rotating first, handwriting mostly doesn't work, and it's hidden on Android and iOS until tried there. Only tried in English and on clean scans so far. Scans stored as several strips per page stay light in dark pages.

- Compress leaves CMYK, indexed, 1-bit, JBIG2, CCITT, and JPEG 2000 images, inline images, and images under 16 KB as they are, and doesn't subset fonts or recompress page content. A gray image comes out as an RGB JPEG.

- Quitting from the Dock or logging out skips the unsaved-changes prompt, because tao lacks `applicationShouldTerminate`. Quitting doesn't save a session either.
- Releasing a thumbnail drag outside the sidebar still moves the pages, and the drag doesn't autoscroll while the pointer is held still.
- A form script's text prompt (`app.response`) is always cancelled. Yes/no questions aren't asked on Windows until the `formask` protocol is checked there.
- After typing into a form field, ⌘Z won't undo the last page edit until another page edit happens. On purpose, so Undo can't take the typed values with it.
- Pages pulled in from another file keep their annotations, but their form fields stop working.
- Clicking Go > First/Last Page in the menu bar while a text field has focus moves the caret instead of changing pages. The palette always changes pages.
- ⌃G (Go to Page) and ⌃- / ⌃⇧- (Back/Forward) are macOS-only. Windows needs other combos.
- `LSSetDefaultRoleHandlerForContentType` has been deprecated since macOS 12. Replace it with `NSWorkspace.setDefaultApplication(at:toOpenContentType:)` eventually.
- The comparison report uses standard Helvetica (WinAnsi only). Accents get stripped, CJK and emoji print as `?`.
- Compare only sees text. Scanned or image-only pages get a "no text to compare" notice until phase 2, unless you run Recognize Text (OCR) on them first.
- Comparing two long documents with little in common stops diffing after the worker's 12 s budget; everything past that point shows as one change. The Changes list shows 400 changes at a time.
- Closing a tab mid-drawing logs one harmless unhandled rejection from pdf.js.
- Picking any editing tool on a file with existing markup marks it edited, because pdf.js turns that markup into editors.
- Restart sessions: edits made after a window answers but before the last one does aren't kept, and a crash before the windows finish restoring loses the session.
- Comments on shapes, underlines, and strikeouts from other apps don't show a popup in Clumsy. They stay in the file (phase 2 of `docs/markup-plan.md`).
- Unsaved shapes, stamps, and sticky notes don't appear in thumbnails or the Document Map until saved.
- Digital signing is macOS-only, and encrypted files can't be signed.
- Quick page edits on a 1,200-page file log "Transport destroyed" for pages pdf.js hadn't set up yet. pdf.js's own logging; the new version loads fine.
- Clumsy requires macOS 15.4 or later, Android 15 or later, and iOS 18.4 or later.
- Windows and Linux don't update themselves.
- iOS printing has only been tried in the simulator, and picking 4 × 6 paper on a real AirPrint printer hasn't been tried.
- Android and iOS are experimental: no in-app updates, iOS ships only through TestFlight, and four features are hidden on phones. What it takes to change that is in `docs/mobile-release-plan.md`.
