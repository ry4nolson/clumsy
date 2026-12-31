# Changelog

All notable changes to Clumsy are documented here.

The format is based on [Keep a Changelog](https://keepachangelog.com/),
and this project uses [Semantic Versioning](https://semver.org/).

## [Unreleased]

### Fixed

- **Takeoffs from other apps are counted in full.** A set of count markups used to show as one row per group in the Markups tab. Now every count is listed under its subject, and Clumsy counts the marks themselves instead of trusting the number written on them. Grouped shapes and measurements are listed too, each with its own author, color, and comment
- **Lengths with leader lines, and locked or grouped measurements, are in the totals.** They used to be left out without a word. Clumsy still won't change them, and a small lock on the row says so
- **Drawing scales with no name are used.** Some apps save a scale without writing out what it's called, and Clumsy ignored it and measured at the wrong size. It now reads the scale and names it itself

## [0.36.0] - 2026-12-31

### Added

- **iPhone and iPad, again.** So, about last night. We said some things. We said we were seeing other platforms, and we meant it for almost a whole day. The iPhone and iPad version is back in TestFlight with everything it had before, and this time it answers Apple's encryption questions up front instead of getting stopped at the door. Is this healthy? No. Android, Mac, Windows, and Linux have been told and would rather not discuss it

### Fixed

- **Printing a Markdown file no longer shows blank previews when large documents are open in other tabs.** On a Mac, the print panel could stay blank for a small file while a long Markdown file full of links and a long PDF were open in the same window. The preview now appears about as fast as it does with nothing else open

## [0.35.1] - 2026-12-31

### Removed

- **iPhone and iPad.** We need to talk. It's not you, it's the paperwork. The iPhone and iPad version spent its whole life in TestFlight, never set foot in the App Store, and build after build got stopped at the door for questioning about encryption. So we're seeing other platforms. There won't be any more test builds. Android is still one APK on the releases page: no store, no interview. Mac, Windows, and Linux never made it weird, and they're staying right where they are

## [0.35.0] - 2026-12-30

### Added

- **Print a page as a poster.** File > Print Poster (also in the right-click menu on a page) splits a page across as many sheets as you want, ready to trim and tape together. Set the size by sheets across or down, finished width or height, or scale, on any paper up to A2 or a size you type in, with your own overlap and margins. The preview shows every sheet: click one to leave it out, or print just the one that jammed. Sheets get cut marks and numbers, blank ones can be skipped, and an assembly guide shows how it all goes together. Open as PDF gives you the sheets as a file instead

### Changed

- **One shape at a time by touch.** On phones and tablets, drawing a shape or placing a stamp with your finger switches back to Select, so the next one-finger drag scrolls the page instead of drawing another. Tap the tool again to add one more
- **Measure by touch.** On phones and tablets, a point lands where you lift your finger, so you can slide it into place first. While you're measuring, a bar at the bottom has Done, Undo Point, and Cancel, and tapping near the first corner closes an area. Measure a Known Length has a Cancel button too

### Fixed

- **Ctrl+A selects the document and nothing else.** On Windows and Linux it also highlighted the toolbar, the sidebar, and open dialogs
- **Printing to a PDF no longer leaves a Downloads panel open.** On Windows it covered the top right corner of the window after every Save as PDF
- **Shapes resize by touch.** On phones and tablets, the corner handles were too small for a finger, so a near miss moved the shape or drew a new one on top of it. Handles are bigger now and grab from well outside the dot, and dragging inside a selected shape moves it instead of drawing another. Tap empty space, or inside the shape, to let go of it
- **No more stray marks from scrolling and zooming by touch.** Scrolling with the Text tool on left an empty text box behind, and pinching to zoom left stray highlights, measurement points, or fill-in marks. With the Select tool, dragging across a shape you haven't selected now scrolls the page instead of moving the shape
- **Tool bars fit on phones.** The Align bar ran off both sides of the screen and sat under the Delete button, and deleting a shape briefly put the Highlight and Underline buttons under your finger. Choosing a Measure tool on a phone no longer opens the sidebar over the drawing, and picking a tool from the Tool Chest closes it
- **Deleting one markup no longer deletes its whole group.** In a drawing marked up in another app, deleting one item of a group, such as one dot of a count, removed the rest of the group when you saved. Now only the one you deleted goes. If it was the group's first item, the next one takes its place and keeps the group's author, comment, and color
- **Comments on measurements stay put.** Moving or changing a measurement replaced any comment on it with the new reading. Now the comment stays and only the reading changes. The Markups list and its exports show those comments too
- **Moving a polylength doesn't fill it in.** Moving a polylength from another app could turn it into a solid shape that hid the drawing under it. Polylengths that show a value on every segment can't be changed in Clumsy for now, because moving one would lose those values, but they're still listed and totaled
- **Text boxes keep their box, fill, and arrow.** Editing a file with the Text tool on could strip the border, fill, or arrow from callouts and boxed text made in other apps. Those are now left exactly as they were. Plain text boxes can still be edited
- **Whole-inch measurements stay whole inches.** A 40'-0" length from another app could turn into 39' 11 3/4" after you moved it. Clumsy now keeps its precision, and Set Scale offers the nearest 1/2" and 1" too
- **One damaged markup doesn't hide the rest.** A single malformed markup in a file kept Clumsy from reading any of its shapes and measurements. Now it skips that one and reads the others
- **A text box's comment can't block saving.** Changing the comment that some text boxes showed made the next save fail. Those comments are the box's own text, so they no longer offer Edit or Remove

## [0.34.4] - 2026-12-29

### Fixed

- **Saving never misses an edit you make while it runs.** Changes made while a save, a page edit, or a digital signature was still working could be left out or thrown away, and some edits to comments, notes, and markup didn't mark the document as edited, so closing it didn't ask. Both are fixed, and undoing back to what you saved now reads as saved
- **Page edits hit the page you picked.** In PDFs that list the same page twice, deleting or rotating one could change the other. Deleting a page no longer removes comments it shares with a page you keep. Pages brought in from another file keep that file's layers, with hidden ones still hidden, and Clumsy edits the newest version of a file that holds several
- **Scale and measurements stay right.** Cropping pages onto a smaller size now adjusts their scale and measurements along with them, and drawings that define their own page unit measure correctly. Zooming or scrolling halfway through Measure a Known Length no longer throws the length off
- **Signature checks are stricter.** Clumsy catches more kinds of changes made after signing, ignores revocation answers that have expired or don't cover the certificate, only accepts timestamps from certificates meant for timestamping, and still says when a signer you trust used an expired certificate or a weak algorithm
- **Forms in two tabs keep to themselves.** Filling in a field or picking an option could change the same-named field on screen in another open form
- **Undo and redo keys work for markup on Windows and Linux.** Ctrl+Z and Ctrl+Shift+Z did nothing there unless you were typing
- **Safer links and files.** A Markdown file can't point Clumsy at a network share, and on a Mac a window whose page crashes reloads instead of staying blank. Print copies are kept in a private folder and cleared at the next launch. If the name you save under gets an extension added and that file already exists, Clumsy asks before replacing it
- **Plugins behave.** A replaced plugin runs its new code even when the version number didn't change, one that hangs while starting is turned off, an update that changes how it signs in says so, and picking a second file while the first is still opening opens the one you picked last
- **Markdown keeps its place.** Zooming at the largest or smallest size, or switching back from source after an edit, could jump somewhere else in the document. Headings that run over two lines read correctly in the outline
- **Smaller fixes.** Compress keeps a picture sharp when a stamp or comment also shows it larger, spreadsheets open exported markup lists with accents and symbols intact, and the Markups tab shows the newest status when another app answered a status with a status

## [0.34.3] - 2026-12-29

### Fixed

- **Moving or deleting a lot of markups at once no longer freezes Clumsy.** With hundreds of shapes or stamps selected on one page, nudging, aligning, recoloring, or deleting them could lock the window for many seconds. It's now close to instant. Undo and deleting many sticky notes from the Markups tab got the same fix
- **Turning pages is lighter in long documents.** Every page turn redrew the whole thumbnail list, in every open tab. Now only the thumbnails that change are updated

## [0.34.2] - 2026-12-29

### Fixed

- **The ⋮ button fits on phones again.** In portrait on Android and iPhone, the toolbar had one button too many and pushed ⋮ (All commands) off the edge of the screen. Now buttons that don't fit, such as Theme, Dark Pages, and Print, move to the end of the tools row under it, and ⋮ always stays in view
- **Deleting or rotating a page keeps you in the right place.** Deleting a page you had just rotated could skip past the page that took its place, and deleting one while scrolled partway down it left you partway down the next. You now land at the top of the page that took its place. Rotate Pages Left, and undoing a rotation, could also jump to the next page; both now stay on the page you turned
- **Page edits work on PDFs that used to refuse them.** Some PDFs, including drawings marked up in other apps, leave out a small label that Clumsy relied on. They opened fine, but rotating, deleting, reordering, inserting, extracting, or combining pages failed, and so did Set Scale, Crop Pages, Page Labels, Overlay Drawings, Recognize Text, and Flatten Form. All of them now work on these files, password-protected ones included

## [0.34.1] - 2026-12-28

### Fixed

- **Deleted pages take their images with them.** In some PDFs every page points at one shared list of the file's images. Deleting or extracting pages from one of those could leave the removed pages' images inside the saved file, where someone with the right tool could find them. Now they're removed. Files you saved with an earlier version may still hold those images: to fix one, go back to the original and delete or extract the pages again. If Clumsy can't read part of a page that stayed, it tells you some images may remain

## [0.34.0] - 2026-12-28

### Added

- **Export Markdown as PDF.** File > Export as PDF… on a Markdown tab asks for a name, writes the PDF, and opens it in a new tab, with no print dialog. It's also in the tab's right-click menu and the Command Palette. The PDF looks like the printed document: a white page whatever your theme, wrapped code, tables fitted to the page, and images included, with unsaved edits in it. On macOS and Windows, web links and links to headings work in the PDF; on Linux they come out as plain text. Pages are Letter in the US, Canada, and Mexico and A4 elsewhere; on Linux they follow the system's paper setting

### Changed

- **Printed Markdown keeps its code block shading.** On macOS the gray behind code was missing on paper and in PDFs saved from the print panel

- **The toolbar's Rotate button now rotates the pages, and Save keeps it.** It used to turn only the view, so a page you rotated and saved came back the old way round. The button is now Rotate Pages Right: it turns the selected pages, or the current page, and can be undone. Turning just the view is still in the View menu and on ⌘R and ⌘L, now named Rotate View Right and Rotate View Left

## [0.33.0] - 2026-12-21

### Added

- **Slideshows.** View > Start Slideshow (F5) presents the PDF one page at a time, full screen, fitted to the display with the next slides drawn ahead so moving on is instant. Start Slideshow from Current Page (⇧F5) starts where you are, and there's a play button in the toolbar and an entry in the page's right-click menu. Arrow keys, Space, Page Up and Page Down, and a click step through, so clickers work; a number and Return jumps to a slide; B and W blank the screen; G shows every slide as a grid; ? lists the keys; Esc ends the show and leaves the document on the slide you stopped at. Links on a slide work, the pointer hides when it's still, and the display stays awake. A one-minute demo: https://getclumsy.app/guides/slideshow
- **Present in Window.** View > Present in Window puts the slides in a plain window sized to them, made for sharing on a video call, while your document window becomes the presenter view
- **Presenter view.** With a second display, or with Present in Window, the document window shows the current slide, the next one, your notes, a timer with an optional target length, the clock, and the slide counter. A slide's sticky notes are its speaker notes: they show in the presenter view and never on the slides. Swap Displays flips which display gets the slides and is remembered for that pair of displays

## [0.32.2] - 2026-12-16

### Changed

- **Plugin errors read as plain sentences.** When a plugin can't do something, such as opening a document that has no file yet, Clumsy shows just the plugin's message, without the error's name and the plugin's code lines after it. Those stay in the plugin's log in Plugins > Manage Plugins…

## [0.32.1] - 2026-12-14

### Changed

- **Signing in to a plugin in your browser ends more clearly.** The page you land on after signing in now says so plainly, and Clumsy comes back to the front so you can carry on. If the sign-in was refused or cancelled, the page says why

## [0.32.0] - 2026-12-09

### Added

- **Open documents from a service, through a plugin.** A plugin can now add a place to open documents from: it appears under the new File > Open From submenu, on the Start tab, and in the Command Palette. Pick a document from the plugin's list (with folders, search, and Show More) and it opens as a tab marked with where it came from. Save sends your changes back when the plugin supports it, and if the document changed on the service since you opened it, Clumsy won't replace the newer version and offers Save a Copy instead; Save As makes an ordinary file. These tabs survive moving between windows and a restart that keeps your session. For plugin authors: the `sources` permission, `contributes.sources`, `clumsy.sources`, and `download: true` on requests, in `docs/plugin-api.md`, with a sample in `examples/plugins/shelf`. A plugin loaded from a folder may also talk to a program on this computer (`localhost` with a port) while you develop it
- **Plugins can sign you in.** A plugin for a service that needs your account can now sign in, either on the service's own page in your browser or, where a service only takes a user name and password, in a sign-in window from the operating system that names where your details go. The install sheet says which, and where. Clumsy keeps the sign-in in your computer's password store and adds it to the plugin's requests itself, only to the addresses the install sheet names, and never hands the plugin the sign-in or your password. Plugins > Manage Plugins… shows whether a plugin is signed in and has Sign Out. For plugin authors: the `auth` permission, the manifest's `auth` block, `clumsy.auth`, and `auth: true` on requests, in `docs/plugin-api.md`
- **Links that open documents through a plugin.** A web page can link to a document with a `clumsy://` address, such as an "Open in Clumsy" button on your document system's site, and following it opens the document from the plugin's source. The first link for each plugin asks whether to allow links from it, and Plugins > Manage Plugins… shows and changes that answer. A link can only open documents and show messages; it can't change files or the plugin's settings. Links work in the installed app on macOS, after installing on Windows, and from the `.deb` and `.rpm` on Linux. For plugin authors: the `links` permission and `clumsy.links.register`, in `docs/plugin-api.md`

### Changed

- **Sign Digitally only offers certificates that can sign.** With one usable certificate the sheet shows it as a single line, “Sign as” and your name; with several, it lists just those. Certificates that can't sign are tucked under one line below, which opens to show each one's name, issuer, and the reason

## [0.31.0] - 2026-12-08

### Added

- **Plugins.** A plugin adds commands that connect Clumsy to a service you use, such as a document system or a signing service. Install a `.clumsyplugin` file from Plugins > Install Plugin… or by dropping it on a window: Clumsy first shows who it says published it and everything it will be allowed to do, in plain words, and a plugin can only reach the addresses it names. A plugin works only while a command you ran is in progress and only on the document you ran it on, and its bars and sheets always carry its name. Its commands appear in the new Plugins menu, the Command Palette, and the tab and right-click menus. Plugins > Manage Plugins… turns each one on or off, shows its log, and removes it. A plugin that stops responding is stopped and turned off without freezing the window, and holding Shift while Clumsy opens (or `--no-plugins`) starts with every plugin off. Plugins run on macOS, Windows, and Linux; for writing one, see `docs/plugin-api.md` and the sample in `examples/plugins/hello`

### Changed

- The Android app now needs Android 15 or later.

## [0.30.0] - 2026-12-08

### Added

- **Printing on iPhone and iPad.** Print and Print Selected Pages open the system's print sheet with a preview of the pages: pick a printer, pages, and copies, or share or save the preview as a PDF. What prints is what Save would write, markup and form answers included, without saving first, and the sheet starts on the printer's paper that best fits the document's page size. Markdown files print from the rendered view.

### Fixed

- Printing on Android now starts on paper that matches the document's first page, so a 4 × 6 label prints and saves as a 4 × 6 page instead of being enlarged onto Letter, and a landscape page starts in landscape.

## [0.29.0] - 2026-12-08

### Added

- **Printing on Windows and Linux.** Print and Print Selected Pages work on Windows, through the system's print preview, and on Linux, through the desktop's print dialog: pick a printer, paper, pages, and copies, or save a PDF instead. What prints is what Save would write, markup and form answers included, without saving first, and pages go to the printer as PDF, not as pictures. Markdown files print from the rendered view.

## [0.28.0] - 2026-12-07

### Added

- **Measure Angle** and **Measure Volume** join Length, Path, and Area in the Measure menu. An angle is three clicks: one arm, the corner, the other arm. A volume is an area with a depth: click the corners like an area, and Clumsy multiplies by the depth you set in the Measure menu, in cubic yards or cubic feet (cubic meters on a metric drawing). Type the depth as `4"`, `1' 6"`, or `150 mm`; change it with a volume selected to correct that one. Volumes get their own total in the Markups tab and their own columns in the summary export, and a saved Volume tool keeps its depth, so a "4 in. slab" tool and a "Footing" tool each count on their own
- **Align and Distribute** for shapes, stamps, and measurements. Select several markups on a page, by Shift-clicking them with the Select tool or by dragging a box around them with the new **Select Markups** tool on the toolbar, and a small bar of align and distribute buttons appears at the bottom of the document (the same commands are in Tools > Align and Distribute and on right-click): Align Left, Center, Right, Top, Middle, or Bottom lines them up with each other, and Distribute Horizontally or Vertically keeps the two at the ends where they are and evens out the space between the rest. The markups glide into place, and each move is a single Undo. A selection of several also drags, nudges, restyles, and deletes together
- **Dynamic Fill** in the Measure menu measures a room with one click. Click inside any space that's closed off by lines and Clumsy traces its edge into an Area you can adjust, restyle, and total like one you drew by hand. Small breaks in the linework are bridged, columns inside the room are ignored, and markup already on the page doesn't get in the way. A space with a doorway drawn open fills through it into the next room, and a space that isn't closed at all says so

## [0.27.0] - 2026-12-06

### Added

- **Crop Pages** in the Pages menu and the right-click menu trims pages to the part you want. The box starts around the page's content; drag it, resize it, or use **Fit to Content** and **Whole Page**. Pick a **page size** such as a **4 × 6 in label**, A6, Letter, or A4 to put the crop on a page of that size, centered at actual size or shrunk to fit. Made for shipping labels that arrive on a letter-size page: choose 4 × 6, click Crop, and print. It can be undone like any page edit

### Changed

- **Print** opens on the paper that matches the document's page size when the printer has it, so a 4 × 6 label opens on 4 × 6 paper instead of the last paper used, and a landscape page opens turned

## [0.26.0] - 2026-11-23

### Added

- **Themes** recolor the toolbar, tabs, sidebar, and sheets. Pick one from the palette button on the toolbar, or from View > Theme. Besides **Match System** and the two looks Clumsy already had, there are six: **Ember**, **Ice**, and **Forest** are dark, and **Paper**, **Snow**, and **Bloom** are light. Point at a theme in the toolbar menu, or arrow through them in the Command Palette, to see it before you pick. The choice applies to every window and is remembered. Your documents keep their own colors in every theme, and printing and exporting are unchanged

### Changed

- When your computer is in dark mode, Clumsy now uses the **Ember** theme. The dark look it had before is still there as **Clumsy Dark**

## [0.25.0] - 2026-11-23

### Added

- **Overlay Drawings** in the File menu lays two revisions of a drawing on top of each other in a new PDF: lines only in the previous one are red, lines only in the current one are blue, and what they share stays dark, so anything that moved stands out. It stays vector, so it's sharp at any zoom, and it's an ordinary PDF you can mark up, measure, print, and send. Overlay one sheet or a whole set, matched by page label or page number, with added and removed sheets at the end. **Align by Points** lines up a revision that was re-plotted shifted, scaled, or turned. Clouds around what changed are optional, each drawing is on its own layer you can hide, and red and green or magenta and green are there if red and blue aren't for you

## [0.24.0] - 2026-11-23

### Added

- **Recognize Text (OCR)** in the File menu reads the words in scanned pages and adds them as invisible text over the scan, so you can search, select, copy, and compare them. It runs on your computer and nothing is uploaded. Pick all pages, the current page, a selection, or a range, in one of 26 languages; each language downloads once, the first time you use it. Text that's already there is left alone: typed pages are skipped, and a typed page with a scanned picture in it gets text for the picture only. The whole thing is one undo. A bar over a document with no text offers it, scanned pages in a mixed document get their own button, and it's in the right-click menu for pages, thumbnails, and tabs

### Changed

- Dark pages now turn scanned pages dark too. A scan is one picture of paper covering the page, so "Keep images" used to leave it bright; photos, including full-page ones, still stay as they are

## [0.23.4] - 2026-11-20

### Fixed

- The window buttons stay lined up with the toolbar's icons after opening a document, instead of jumping back to macOS's default spot.

## [0.23.3] - 2026-11-20

### Fixed
- The window buttons line up with the toolbar's icons in downloaded copies and on macOS 15, not only in local builds

## [0.23.2] - 2026-11-20

### Changed
- The toolbar has a Print button next to Save, and the window buttons line up with the toolbar's icons

## [0.23.1] - 2026-11-19

### Fixed
- The minimap beside a Markdown file no longer stretches its contents when the window gets narrower. Like the Document Map on a long PDF, it now narrows with the document and keeps its proportions

## [0.23.0] - 2026-11-19

### Added
- **Compare Markdown files**: Compare With File and Compare Split Panes now work on two Markdown files. Both open in source view side by side with changed, added, and removed lines marked, the changed words highlighted inside them, linked scrolling, Next and Previous Change, and every change marked on the minimap. The marks update as you edit either side

## [0.22.2] - 2026-11-18

### Changed
- The sidebar's Pages, Outline, and Markups tabs are icons now, like Tool Chest, so every tab fits without its name being cut off. Hover over one to see its name

## [0.22.1] - 2026-11-18

### Fixed
- Signatures from DocuSign and other services that write their signature data in BER no longer read as invalid with "The signature's /Contents is empty or not DER"
- A signature whose certificate has since expired no longer says the certificate had expired when it was used, unless a timestamp proves it. Without one, it says nothing in the file proves it was signed before the certificate expired
- Signature details no longer repeat the signer's organization when it matches their name, or the digest in the algorithm ("RSA with SHA-256 with SHA-256")

## [0.22.0] - 2026-11-17

### Added
- **Document info.** A new Info tab in the sidebar shows what a PDF says about itself: title, author, subject, keywords, the app that made it, when it was created and modified, its PDF version, page count, page size with its paper name, whether it's tagged or needs a password, and whether it has a form, signatures, attachments, or layers. File > Document Properties (⌘D) opens it
- **Attachments.** When a PDF has files attached, an Attachments tab appears in the sidebar (View > Attachments) listing them, including files attached to a spot on a page. Open an attached PDF or Markdown file in a new tab, or save any attachment where you choose. Double-clicking an attachment's icon on the page does the same. Clumsy never runs an attachment or hands it to another app
- **Layers.** When a PDF has layers, as many drawings exported from CAD do, a Layers tab appears in the sidebar (View > Layers) to show and hide them, with Show All, Hide All, and Reset. Thumbnails and the Document Map follow, the layers stay as you set them through page edits and reloads, and the file itself isn't changed

## [0.21.0] - 2026-11-17

### Added
- **Tool chest.** Save a tool with its style and a name, like "Drywall" as a blue Area or "Type A fixture" as an electrical stamp, and pick it from the new Tool Chest tab in the sidebar, the Command Palette, or the right-click tools row. Markup made with a saved tool is named after it, so the Markups tab counts each one on its own. Using a saved tool leaves your everyday colors alone. Save one with Save as Tool… at the bottom of a tool's menu, or right-click a selected markup and choose Add to Tool Chest. Rename, regroup, restyle, duplicate, delete, and drag tools to reorder them. Export the chest or one group as a `.clumsytools` file and import it on another computer, or drop the file on a window, so a whole team uses the same names and colors. A starter set (review stamps, a revision cloud, a highlight, and Length and Area) fills the tab at first
- **Custom stamps.** Make your own stamps in the Stamps picker: an image stamp from a PNG, JPEG, or SVG (a logo, a seal, a signature block) or a text stamp in your own words and color, with or without the date. They sit in a new Custom section, show up in Recently Used and search, can be renamed and deleted, and are shared by every window. They save as standard PDF stamps that other PDF apps draw, and stay movable in Clumsy on any computer
- **Tab menu.** Right-click a tab for the things you do to a whole file: Close Tab, Close Other Tabs, Close Tabs to the Right, Save, Save As, Copy Path, Show in Finder, Compare With (another open PDF or a file), Split Right, Move Tab to New Window, Print, Export Pages as Images, Compress, and Set Password

### Changed
- Right-clicking the toolbar, tab bar, sidebar, or Document Map on a Mac no longer shows the web view's own menu with Reload

### Fixed
- Comments, shapes, and stamps saved into many PDFs no longer go missing in some other PDF apps, or when printing from Clumsy on a Mac. Clumsy showed them, but the update was indexed in a form those apps couldn't read

## [0.20.0] - 2026-11-16

### Added
- **Measure.** A new Measure tool measures lengths, paths, and areas on drawings, with a live reading as you click. Pages > Set Scale sets a drawing's scale from architectural, engineering, or metric presets, or by measuring a dimension you know. Measuring on a page with no scale asks first. Drag any corner to adjust a measurement, and Option-click (Alt-click on Windows) to add or remove a point. Measurements save as standard PDF measurements, so other PDF apps show them too
- **Markups.** A new Markups tab in the sidebar (View > Markups, ⇧⌘M) lists every markup in the document: shapes, stamps, measurements, highlights, drawings, text boxes, and notes, including ones made in other apps. It groups them by subject with a count and total length and area for each, so stamping a symbol on every fixture or outlet is a takeoff. Filter by type, subject, author, status, or pages, search, and sort. Set a review status (Accepted, Rejected, Completed, and so on) on one or several at once; statuses are saved the standard way, so other PDF apps show them. Copy or export the list or a one-row-per-subject summary as CSV for a spreadsheet. Add your name in the tab to have it saved as the author of new markup

### Fixed
- Review statuses set in other PDF apps no longer show up as stray note icons on the page

## [0.19.0] - 2026-11-16

### Added
- **iPad and iPhone (experimental).** Clumsy now builds for iPad and iPhone: open PDFs and Markdown files from the Files app and mark them up, with the same touch layout as Android. Test builds go out through TestFlight; it isn't on the App Store yet

## [0.18.1] - 2026-11-16

### Changed
- Toolbar buttons and menus respond faster in long documents. Each click used to restyle every thumbnail and Document Map page.
- A large Markdown file shows its tab right away with "Rendering…" instead of freezing the window until it's drawn, and its minimap fills in afterwards without blocking.

## [0.18.0] - 2026-11-16

### Added
- **Linux.** Clumsy now runs on Linux (x64), as an AppImage, a `.deb`, or an `.rpm`. Installed from a package, it can be your default app for PDFs and Markdown files. Like the Windows build, it doesn't update itself yet, and printing and digital signatures are Mac-only for now

### Changed
- On Windows and Linux, opening a file while Clumsy is running adds a tab to the window you already have instead of starting a second copy
- Where Clumsy can't update itself (Windows and Linux), a new version offers **Download** right away instead of an Install button that couldn't work

### Fixed
- The Windows menu no longer lists **Make Clumsy the Default PDF App**, which did nothing there

## [0.17.0] - 2026-11-15

### Added
- **Android (experimental).** Clumsy now builds for Android phones and tablets as `Clumsy-Android.apk`: open, mark up, fill in, save, and print PDFs and Markdown files, with a phone layout, pinch to zoom, and a bar for highlighting selected text. There are no in-app updates on Android yet

## [0.16.2] - 2026-11-13

### Added
- **Compress.** File > Compress makes a PDF smaller by shrinking its images, for files that are too big to email. Pick High quality, Balanced, or Smallest and see the size before and after before anything changes. Text and line drawings stay sharp, it can be undone, and nothing is written until you save

## [0.16.1] - 2026-11-13

### Changed
- After Clumsy becomes your default PDF app, it points out that Chrome still opens PDFs in its own tab and offers **Open Chrome Settings**, where you can choose Download PDFs so they open in Clumsy instead

## [0.16.0] - 2026-11-13

### Fixed
- On Windows, right-clicking the tab bar or toolbar no longer shows a browser menu whose Print and Save as acted on the whole window
- Saving to a shared or network drive on Windows that reported "A device attached to the system is not functioning"

### Added
- **Form calculations.** Forms that add up totals, format numbers, money, and dates, or check what you type now do so as you fill them in. A form's scripts run on their own, away from your files and the rest of the app, and a script that gets stuck is turned off instead of freezing the window. A form's own Print and Save buttons work, its yes or no questions are asked, and anything it does just before saving or printing happens. View > Run Form Scripts turns all of this off

## [0.15.1] - 2026-11-13

### Changed
- The sidebar can be resized by dragging its right edge; double-click the edge to go back to the default width. Clumsy remembers the width

## [0.15.0] - 2026-11-12

### Added
- **Digital signatures.** Signed PDFs show who signed them and whether the signature is valid in a bar over the document, with every signature listed in the new Signatures sidebar tab. Details shows the certificate, when it was signed and whether that time is proven by a timestamp, whether the certificate was revoked, and anything wrong with it
- View Signed Version opens exactly what a signer signed in a new tab, so you can compare it with what the document says now
- Trust Signer in Clumsy accepts a signer your system can't verify, for Clumsy only
- Tools > Sign Digitally signs a PDF with a certificate you already have, on this computer, a smart card, or a security key, in an empty signature field, the corner of the page, a box you draw, or invisibly, with your saved signature or just your name. Signatures are timestamped and carry their revocation data, so they keep verifying after the certificate expires
- Tools > Certify Document signs a PDF as its author and sets which changes others can make: none, filling in forms, or filling in forms and commenting
- Tools > Add Validation Data adds revocation data to the signatures in a PDF, and Tools > Seal with Timestamp adds a timestamp over the whole file, for documents that need to stay verifiable for years

### Changed
- Changing the pages of a digitally signed PDF, setting its password, or flattening its form now asks first, since it removes the signatures

## [0.14.2] - 2026-11-12

### Changed
- Typed signatures offer sixteen handwriting fonts to pick from, shown with your name in each. Clumsy remembers the last one you used

### Fixed
- Clicking Sign with saved signatures opens the list of them, and the list is filled in right away instead of showing only New Signature the first time
- Checkmarks, crosses, and dots no longer offer Edit description

## [0.14.1] - 2026-11-12

### Changed
- Saving keeps a file's Finder tags, comments, and other extended attributes
- Clumsy checks for updates on its own every few hours while it stays open, and tries again sooner after a check that failed

### Fixed
- A document stays marked as edited when Save is cancelled or fails, when pages are extracted from it, and when moving it to another window fails. Before, it could read as saved and then close without asking or reload from disk and lose the changes
- Deleting a comment, shape, stamp, underline, or strikethrough after saving now marks the document as edited, so the deletion is saved
- Page edits no longer drop a page from PDFs whose pages are missing their type entry
- Setting a password on a PDF/A file no longer stops it from saving. The saved file is no longer marked as PDF/A, which doesn't allow passwords
- Pages inserted into a PDF no longer pick up a rotation or crop from the document they're added to
- A PDF opened with its owner password still asks before saving after its tab moves to another window
- Changing the opacity or thickness of a filled shape from another app no longer replaces its fill color
- Page Labels from a right-clicked page or thumbnail starts on that page, not the current one
- Opening a recent file from a drive that was connected after Clumsy started
- Find in a Markdown file with a regular expression that matches line breaks
- Markdown headings with the same text as a numbered duplicate get their own link
- Links in Markdown files that hide a phone or message link behind stray characters are removed, and middle-clicking a link no longer follows it
- The comment box no longer dims the page behind it
- Shortcuts without a modifier, like H for the Hand tool, no longer act on the document while a sheet is open
- A new window that finishes opening in the background no longer takes over the menu bar
- The password prompt starts empty for each file when several protected files open at once
- Holding Space to pan no longer stays on after a document reloads mid-press
- Underline and Strikethrough across two columns no longer draw one line over the gap, and right-clicking no longer marks text
- Deleting a comment also removes its replies
- Today's Date in languages whose dates include letters
- Dark pages keep their images while zooming
- The find bar keeps what you typed after a page edit or a reload, where it used to go back to an earlier search
- Compare Split Panes works again after a comparison fails
- Deleting pages no longer expands collapsed bookmarks

## [0.14.0] - 2026-11-09

### Added
- **Shapes**: rectangles, ellipses, revision clouds, lines, and arrows from the new Shapes button. Drag to draw; hold Shift for squares, circles, and 45° lines. Pick a stroke color, fill, thickness, and opacity from its dropdown
- **Stamps**: Approved, Rejected, Reviewed, For Review, Draft, Confidential, and Void with today's date, a set of icons, and about 40 electrical plan symbols. Click the page to place one, or drag to size it
- **Underline** and **Strikethrough**: pick them from the Highlight dropdown so selecting text marks it, or use Underline Selected Text and Strike Through Selected Text in the Tools menu and the right-click menu
- Click any shape, line, stamp, underline, or strikethrough to select it: drag to move it, drag a corner or end to resize it, use the arrow keys to nudge it, press Delete to remove it, or change its color and thickness from the toolbar. Every change can be undone. This works on the same kinds of markup made in other apps, which keep their author and comment
- Everything saves into the PDF as standard annotations with their own appearance, so it looks the same in other PDF apps and browsers, which can still select and move it

### Changed
- About now lists Facility Solutions Group as a sponsor alongside Texas Beard Company

### Fixed
- Export Pages as Images, and printing a file that can only print as images, now include unsaved sticky notes

## [0.13.1] - 2026-11-07

### Changed
- Tool settings live in dropdowns: the arrow next to Highlight, Text, Draw, Sign, and Fill In opens that tool's colors, sizes, saved signatures, or marks, so picking a tool no longer widens the toolbar
- The toolbar stays on one row. In a narrow window, the controls that don't fit move into a **More** (…) menu next to dark pages and Find

### Fixed
- The sidebar no longer has rounded corners and a border on every side, and the first tab sits flush with the window's edge

## [0.13.0] - 2026-11-07

### Added
- **Set Password** and **Remove Password** in the File menu. A password-protected PDF asks for its password before it opens, in Clumsy and in any other app; Clumsy writes it with AES-256. Setting, changing, and removing a password can be undone like a page edit, and nothing touches the file until you save. A lock on the tab shows which documents will be saved with a password

### Changed
- Pages in password-protected PDFs can now be moved, rotated, deleted, inserted, and extracted, and their sticky notes can be added, edited, and moved. The file keeps its password when you save. Files that only restrict printing or copying lose those restrictions when Clumsy rewrites them (page changes and sticky notes), and keep them when you only add other markup or fill in fields. If you opened a file with its owner password, Clumsy asks before a save that would make it the only password
- Clumsy no longer asks again for a password it already has when a protected file reloads after a page edit, an undo, or a change made by another app, or when you move its tab to another window

## [0.12.0] - 2026-11-07

### Added
- **Right-click menu on the page.** A row of tools across the top, then Copy, Highlight, and Comment for selected text, Open and Copy Link for web links, Add Comment Here, Go Back and Forward, a Zoom submenu, and everything the thumbnail menu does for the page you clicked (or the selected pages, if it's one of them), without scrolling to it. Right-click a tool on the toolbar to add it to the menu's row or take it out

### Changed
- **Print** works for Markdown files too. It prints the rendered document, with its images, in light colors even in dark mode, with long code lines wrapped instead of cut off. Source view prints the rendered version of what's in the editor, unsaved edits included. Save as PDF in the print panel turns any Markdown file into a PDF
- PDFs that are damaged in a way the system print panel can't read, and encrypted files that can't be decrypted for printing, now print as images instead of showing an error. Clumsy shows progress while it renders the pages, with Cancel

## [0.11.0] - 2026-11-06

### Added
- **Print** (⌘P) in the File menu, and **Print Selected Pages** in the Pages menu and the thumbnail menu. Unsaved markup, typed form values, and sticky notes print with the page, and the system print panel brings the preview, page ranges, copies, paper size, and Save as PDF. Password-protected files print once they're open, and files that restrict printing print normally, at full quality

### Changed
- **Go to File** moves to ⌥⌘P, since ⌘P now prints

## [0.10.9] - 2026-11-06

### Changed
- Clumsy now requires macOS 15.4 or later, the oldest version whose built-in web engine has what the PDF renderer needs. Macs on macOS 15.4 through 26.1 no longer depend on a newer Safari update to run it

### Fixed
- Markdown files can no longer load images or open files outside their own folder, or outside their repository when they're in one, through absolute paths, `..`, or symlinks
- Images picked for New PDF from Images, Insert Pages, or a signature, and images dropped on the window, are now only ever read, never written
- The Replace prompt when exporting pages into a folder now comes from Clumsy itself, and only the files you agreed to replace can be overwritten
- Windows can no longer be navigated to other local web servers
- The recent files list no longer freezes the window while a network volume in it is slow to respond
- Clicking math in a Markdown file that carries a link, or choosing Open Link, Back, or Reload from the right-click menu, no longer reloads the window and throws away every unsaved tab in it
- Markdown files can no longer cover the toolbar and tabs with fixed-position content, pop up boxes over the whole window, or clash with the app's own element names
- Links in a PDF or Markdown file only open web and mail addresses. A PDF link to a phone number (`tel:`) or another app no longer starts a call or opens that app

## [0.10.8] - 2026-11-05

### Changed
- Rotating, deleting, moving, inserting, extracting, and combining pages, flattening forms, and editing page labels now run in the background, so the window stays responsive while a very large PDF is rewritten

## [0.10.7] - 2026-11-05

### Fixed
- Comparing long documents (hundreds of pages) where pages were added or removed no longer marks nearly everything after the first such page as changed. Comparing two revisions of a 1,200-page file now takes about 3 seconds instead of 27 and finds the real changes
- Comparing two very different long documents no longer builds a sidebar and Document Map with over a million elements. The Changes list shows 400 changes at a time around the one in view, with buttons to show more

## [0.10.6] - 2026-11-05

### Fixed
- Page edits, flattening a form, and saving sticky notes no longer fail with "Maximum call stack size exceeded" on PDFs whose page tree or form fields loop back on themselves
- Sticky notes saved into a PDF with a missing or broken cross-reference table are no longer lost when the file is reopened. Clumsy rewrites such a file in full instead of appending to it

## [0.10.5] - 2026-11-05

### Changed
- Undo history for page edits now shares one 256 MB budget across all of a window's tabs, instead of 256 MB per tab, so editing many large files no longer piles up gigabytes of earlier versions. Each tab always keeps its most recent step
- Opening a damaged or incomplete PDF now says so, instead of showing pdf.js's "Invalid PDF structure"

## [0.10.4] - 2026-11-05

### Changed
- Each window starts with about 18 MB less memory. The code for editing pages, saving notes, comparison reports, and Markdown files now loads the first time you use it instead of at launch

## [0.10.3] - 2026-11-04

### Fixed
- Large Markdown files use about a third less memory. The minimap beside a Markdown file is now drawn instead of keeping a second copy of the whole document
- Switching a large Markdown file to its source no longer freezes the window
- Finding text in long Markdown files is about ten times faster, and typing a search no longer freezes the window on the first letter. A 2 MB file went from 11 seconds per search to about one

## [0.10.2] - 2026-11-04

### Fixed
- With Dark Pages on and Keep images chosen, page thumbnails and the Document Map show photos in their real colors, like the page itself, instead of as negatives

## [0.10.1] - 2026-11-04

### Fixed
- Closing a tab now frees everything it used. Before, each closed PDF kept its pages, thumbnails, and editing tools in memory until you quit, so long sessions slowly used more and more
- Long documents no longer pile up memory as you scroll. Page thumbnails and the Document Map let go of pages that are far from view and draw them again when you come back; one pass through a 1,200-page file used to keep about 500 MB of them
- Scrolling through scanned documents is about twice as smooth. Thumbnails and the Document Map wait until you stop scrolling to draw, and reuse the page the viewer just drew instead of decoding each scan again
- With Dark Pages off, pages with pictures no longer keep a second full-size copy of themselves in memory
- Tabs you're not looking at stop drawing thumbnails and the Document Map, and after 30 seconds out of view they let go of their rendered pages until you switch back
- After you jump to a page, the Document Map draws the pages around it first instead of working down from the top, and reuses page thumbnails that are already drawn
- Pages no longer get stuck loading. Scrolling quickly through a long document could leave every page, thumbnail, and the Document Map spinning until you closed the tab
- Opening a large scanned PDF uses about a fifth of the memory it did. Thumbnails and the Document Map now let go of each page's full-size scan once they've drawn their small copy; a 300-page scan went from about 2.3 GB to 400 MB

## [0.10.0] - 2026-11-03

### Added
- **Form tools**: Tab and ⇧Tab move through a form's fields in order, top to bottom, and carry on to the next page even when it hasn't been drawn yet (also Go > Next Form Field and Previous Form Field). Tools > Reset Form puts every field back to its default, and Undo brings your answers back. Tools > Flatten Form draws the answers into the page so they can't be changed, the way you'd send a finished form; Undo turns it back into a form. View > Highlight Form Fields turns the blue field shading and the red outline on required fields on or off
- **Fill in paper forms**: the new Fill In button in the toolbar (also Tools > Checkmark, Cross, Dot, and Today's Date) drops a mark wherever you click, for scanned or printed forms that have no fields. Marks are sharp at any zoom and can be moved, resized, or removed like a signature; the date is an ordinary text box you can edit

## [0.9.1] - 2026-11-03

### Changed
- The Text and Draw tools have an Other Color swatch next to the preset colors in the toolbar, which opens the system color picker for any color you like

### Fixed
- The Draw tool shows its pencil cursor again, and the line starts at the pencil's tip instead of above it. The Text tool's cursor shows again on high-resolution displays too
- Changing the Draw tool's color, thickness, or opacity no longer restyles what you just drew. The strokes so far become one drawing and the next stroke starts a new one with the new settings
- A Draw stroke is no longer sometimes lost: after a stroke that ended off the page, or after closing a tab you'd been drawing in, the next stroke drew nothing

## [0.9.0] - 2026-11-02

### Added
- **Comments**: add a comment to any highlight, note, drawing, image, or signature from its toolbar, or select text and click Comment (also Tools > Comment on Selected Text, ⌥⌘M). Comments show as a small bubble on the page; click it to read, edit, or remove the comment. Tools > Comments (C) lists every comment in the document, including ones already in the file, in a Comments tab in the sidebar; click one to jump to it. While Comments is on, click anywhere on a page to leave a sticky note there. Drag a sticky note to move it. Sticky notes already in a file can be moved, edited, and removed too
- **Signatures you can type, draw, or upload**: Sign… now asks for your name in a handwriting font, a drawing, or a photo of your signature on paper, and places it as sharp vector ink instead of a picture. Save up to five signatures and place them again from the toolbar with one click. Each signature has a description that screen readers read out
- **Alt text** for images and signatures: describe what they show, or mark them as decorative, from the Alt text button on the image
- **Undo bar**: removing a highlight, note, drawing, image, signature, or comment shows a bar with Undo
- **Show or hide highlights**: the eye button next to the highlight colors hides every highlight while you read and shows them again

### Changed
- A signature saved by an earlier version is converted the first time you sign, so it shows up with your saved signatures

### Fixed
- Sticky notes in PDFs show their note icon instead of a broken image
- Dropping files on the window while a sheet is open (like Add Signature) no longer opens them behind it
- Esc closes sheets like About, Keyboard Shortcuts, and Export Pages as Images
- The color menu on a selected highlight closes when you click away from it
- Pointing at a text box no longer pops up its own text as a comment

## [0.8.3] - 2026-10-30

### Fixed
- Restarting after an update puts each window back where it was and focuses the one you were using, and still names any document it couldn't reopen
- An unsaved document whose folder was moved or renamed comes back after a restart as an unsaved copy instead of being left out

## [0.8.2] - 2026-10-30

### Changed
- **About** also lists exporting pages as images and making PDFs from images

## [0.8.1] - 2026-10-30

### Changed
- **About** lists more of what Clumsy does: page changes, comparing documents, Markdown, and tabs, splits, and windows

## [0.8.0] - 2026-10-30

### Added
- **Automatic updates**: when a new version is out, Install Update downloads and installs it from inside Clumsy, then Restart Now opens the new version (or it opens the next time you launch). Restarting brings back every window where it was, with its splits, tabs, pages, and zoom, and unsaved changes come back unsaved, so nothing has to be saved or discarded first. If an update can't install in place (for example when Clumsy runs straight from the disk image or Downloads), Download opens the release page as before

## [0.7.0] - 2026-10-30

### Added
- **Markdown files**: open `.md` files from Finder, the Open dialog, recent files, or by dropping them on the window, and they show up formatted, not as raw text. Press ⇧⌘V (View > Markdown Source) to edit the source and again to go back, and you stay on the same spot either way. Images next to the file, links to other Markdown files and PDFs, code highlighting, tables, task lists, and footnotes all work. The sidebar outlines the headings, a minimap beside the document shows where you are (⌥⌘B, like the Document Map for PDFs), Find works in both views, and the file reloads in place when another app changes it. Clumsy > Make Clumsy the Default Markdown App… makes double-clicking a `.md` file open it here

## [0.6.0] - 2026-10-30

### Added
- **Page Labels** (Pages > Page Labels…, or right-click a thumbnail): name a range of pages with 1, 2, 3, roman numerals, or letters, an optional prefix like "A-", and a starting number, with a preview. Pages outside the range keep their labels, Remove All Labels goes back to plain page numbers, and Undo works like any other page edit

## [0.5.0] - 2026-10-30

### Added
- **Export Pages as Images**: File > Export Pages as Images… (also Pages > Export Selected Pages as Images… and the thumbnail menu) saves pages as PNG or JPEG at 72, 150, or 300 dpi. Export every page, the current page, the selected pages, or a range like “1-3, 5”. Highlights, notes, and filled-in forms come out the way they'd print, even before you save. Several pages go into a folder you choose, named “Report - page 01.png” and so on, and Clumsy asks before replacing any files already there. Longer exports show progress and can be cancelled, and when an export finishes you can jump to the files in Finder
- **New PDF from Images**: File > New PDF from Images… makes a PDF with one page per image and opens it in a new tab. Dropping images on the window does the same, and dropping PDFs and images together opens the PDFs and puts the images in one new PDF. Works with PNG, JPEG, HEIC, WebP, GIF, TIFF, BMP, and AVIF. Phone photos come out right side up, and JPEGs keep their original quality
- **Insert images as pages**: drop images on the page thumbnails to insert them where you drop, or pick them in Pages > Insert Pages from File…, which now takes several files at once. Undo works like any other page change

### Changed
- **About** and **Keyboard Shortcuts** open as sheets in the window instead of separate windows. Press Esc or ⌘W to close them

### Fixed
- The **Highlight** button that appears over selected text now highlights it. Before, it only cleared the selection unless the Highlight tool was already on

## [0.4.2] - 2026-10-30

### Fixed
- Undo and Redo from the Command Palette work again; they acted on the palette's search field instead of the document
- The Document Map toggle no longer shows in the Command Palette or responds to ⌥⌘B while scrolling horizontally or by page, where the map can't show

## [0.4.1] - 2026-10-30

### Added
- **Scrolling and spreads**: View > Vertical, Horizontal, Wrapped, or Page Scrolling, and No, Odd, or Even Spreads. Each tab keeps its own, and new tabs start with your last choice. The Document Map shows spreads side by side; it hides in horizontal and page scrolling, and linked scrolling in a comparison pauses until both sides scroll up and down again
- **Go Back and Go Forward** (⌃- / ⌃⇧-, or the mouse's back and forward buttons) retrace jumps from links, the outline, Go to Page, first and last page, search results, and comparison changes. Each tab keeps its own history, even when it moves to another window
- **Page labels**: documents that number their pages "iv" or "A-3" show that label in the page box, with the page number beside it, and on thumbnails. Go to Page takes a label or a number, and so do the Command Palette and Go to File after a colon (`:iv`)
- Documents can choose how they open: the page or spot to start on, Outline or Pages in the sidebar, and one or two pages at a time. This only applies the first time you open a file; after that, your own settings win
- **Hand tool** (Tools > Hand) drags the page around. Hold Space to use it for a moment from any tool; a quick tap of Space still scrolls a screen
- **Drawing options**: thickness and opacity for Draw, font size for Text Note, and thickness for freehand highlights sit next to the colors. They change the selected markup, or the next one you add, and are remembered
- **Match Diacritics** in the find bar: off by default, so "cafe" finds "café". Works with regular expressions too
- **Caret Browsing** (View > Caret Browsing, F7) puts a text cursor in the page so the arrow keys, Home, and End move through the text and Shift selects it

### Fixed
- Moving, deleting, inserting, or extracting pages keeps each page's label with it, instead of leaving labels where the old pages were
- Regular-expression search now finds accented words typed with accents

## [0.4.0] - 2026-10-30

### Added
- **Document Map**: a narrow pane beside each document shows every page with the part you're looking at highlighted. Click to jump, drag the highlight to scroll, or scroll over the map. Search matches, comparison changes, and selected pages are marked on it. Long documents shrink to fit, then scroll with the viewer. Toggle it with View > Document Map (⌥⌘B)

## [0.3.2] - 2026-10-29

### Changed
- The **Changes** list follows the document as you scroll, keeping the change you're reading centered and marked

## [0.3.1] - 2026-10-29

### Added
- **Export Comparison Report**: File > Export Comparison Report… (or the export button on the comparison bar) saves a PDF listing both file names, the date, how many changes of each kind and how many words were added and removed, then every change with its pages in each document and its full before and after text
- The **Changes** list can show only added, removed, or changed text, and counts how many words were added and removed

## [0.3.0] - 2026-10-29

### Added
- **Compare documents** side by side: File > Compare With File… or View > Compare Split Panes highlights removed, added, and changed text on both pages, lists every change in a new **Changes** sidebar tab, and scrolls the two panes together. Next Change and Previous Change (⌥F5 / ⇧⌥F5) step through them

## [0.2.13] - 2026-10-29

### Added
- **Regular expression search**: turn on the .* button in the find bar to search with a pattern. Match Case and Whole Words still apply, and an invalid pattern says so instead of searching

## [0.2.12] - 2026-10-29

### Fixed
- **Find** finds text in the app now; the 0.2.11 fix wasn't enough, and searches still came back with no matches

## [0.2.11] - 2026-10-29

### Fixed
- **Find** now finds text; every search had been coming back with no matches

## [0.2.10] - 2026-10-21

### Fixed
- Download disk image shows the branded background again (icon layout alone had been making it through)

## [0.2.9] - 2026-10-21

### Added
- Checks for updates on startup and when the window is focused again (not on a background timer), and shows release notes for every version since the one you have installed

## [0.2.8] - 2026-10-21

### Changed
- The download disk image opens to a branded window (drag Clumsy onto Applications)

## [0.2.6] - 2026-10-21

### Changed
- Releases keep `package.json`, `tauri.conf.json`, and `Cargo.toml` on the same version (they had drifted to 0.1.0 / 0.2.0)

## [0.2.5] - 2026-10-21

### Fixed
- About (and Help menu) links open in the browser again; the opener permission was missing its URL allowlist

## [0.2.4] - 2026-10-21

### Added
- **Command Palette** (⇧⌘P): search every command by name and run it, with its shortcut shown next to it
- **Go to File…** (⌘P): jump to an open tab or a recent file by typing part of its name
- **Reopen Closed Tab** (⇧⌘T) brings back the last tab you closed, on the same page and zoom
- **Save All** (⌥⌘S) saves every edited document in the window

### Changed
- Keyboard shortcuts now follow the popular code editor layout: **Toggle Sidebar** is ⌘B, **Page Thumbnails** ⇧⌘E, **Outline** ⇧⌘O, **New Tab** ⌘N (⌘T still works), **New Window** ⇧⌘N, **Go to Page** ⌃G, and **First Page** / **Last Page** ⌘↑ / ⌘↓

## [0.2.3] - 2026-10-21

### Added
- **Organize pages** from the sidebar: drag thumbnails to reorder, ⌘-click or ⇧-click to select several, Delete to remove, and right-click to rotate, delete, extract, or insert pages; the new **Pages** menu has the same commands
- **Insert Pages from File…** (⌥⌘I), or drop PDFs onto the page thumbnails to insert them right where you drop
- **Extract Pages to New Tab** turns the selected pages into their own document
- **Combine Files…** in the File menu merges several PDFs into one new document
- Page changes can be undone and redone with ⌘Z / ⇧⌘Z
- Deleting pages removes them from the file completely, along with their form fields and any links or bookmarks that pointed to them

## [0.2.2] - 2026-10-20

### Added
- PDFs reload automatically when another app changes them, keeping your page, zoom, and scroll position, as long as you haven't edited them in Clumsy

### Fixed
- Clicking a menu item acted on the most recently opened window instead of the one in front
- **Quit** (⌘Q) asks before discarding unsaved changes in any window instead of quitting right away
- Opening a PDF that's already open in another window switches to it there instead of opening a second, separately saved copy
- Saving warns when the file was changed by another app since you opened it, instead of silently replacing those changes
- Saving a PDF through a symlink updates the linked file and keeps its permissions instead of replacing the link
- Opening and saving large PDFs no longer freezes menus and the window while the file is read or written

### Changed
- Clumsy only reads and writes files you opened, dropped, picked, or recently used, and pages run under a content security policy

## [0.2.0] - 2026-10-20

### Added
- **Multiple windows**: **New Window** (⌘N), **Move Tab to New Window** (⌥⌘N), drag a tab out of the window to open it in its own window, or drop it on another Clumsy window to move it there; a window whose last tab moves away closes
- Moved documents keep their page, scroll position, zoom, rotation, and unsaved changes; menus and shortcuts always act on the window in front, and PDFs opened from Finder go to the most recently used window
- **Keyboard Shortcuts** also opens with ⌘K

### Fixed
- A drawing still in progress, or a text note still being typed, is now included when you save, and closing a tab or window with one asks before discarding it

## [0.1.8] - 2026-10-20

### Added
- **Split view**: show documents side by side, each pane with its own tabs. **Split Right** (⌘\) opens the current PDF again beside itself, drag a tab onto another pane to move it or onto a pane's right edge to split, drag the divider to resize, and **Close Split** (⇧⌘\) merges everything back
- Move tabs between panes (⌃⌘← / ⌃⌘→) and switch the focused pane (⌥⌘← / ⌥⌘→); the focused pane drives the toolbar, menus, and window title
- Drag tabs to reorder them

### Changed
- **Toggle Sidebar** moved to ⌥⌘S so ⌘\ can split

## [0.1.7] - 2026-10-20

### Changed
- New tagline: "No tricks, no acrobatics."

## [0.1.6] - 2026-10-19

### Fixed
- Pages no longer shake when a document's fitted height lands right at the scroll threshold with always-visible scrollbars; the page also no longer shifts sideways when the scrollbar appears

### Removed
- Two sample PDFs that were accidentally bundled into the v0.1.4 and v0.1.5 apps; those releases have been withdrawn

## [0.1.5] - 2026-10-19

### Changed
- **About** (with What's New and Licenses) and **Keyboard Shortcuts** open in their own windows instead of popups; they can sit beside your document, and reopening one brings it to the front
- The default PDF app prompt is a native macOS alert
- Password and signature prompts slide down from the toolbar like macOS sheets
- About and Keyboard Shortcuts open centered over the Clumsy window, on whichever display it's on

## [0.1.4] - 2026-10-19

### Added
- **Licenses** tab in the About window with Clumsy's license and the licenses of every bundled open source package
- Full menu bar with every command and its shortcut: **Go** and **Tools** menus, a **Help** menu with **Keyboard Shortcuts** (⌘/), **What's New**, **Clumsy on GitHub**, and **Report an Issue…**; macOS Help search now finds Clumsy commands
- New shortcuts: Rotate Left (⌘L), Fit Page (⌥⌘9), Page Thumbnails / Outline (⌥⌘1 / ⌥⌘2), Go to Page (⌥⌘G), previous / next / first / last page (⌥⌘↑ / ⌥⌘↓ / ⇧⌥⌘↑ / ⇧⌥⌘↓), Dark Pages (⇧⌘D), Use Selection for Find (⌘E), Show in Finder (⌥⌘R), and ⌃⌘ shortcuts for the markup tools
- Menu items for document commands are disabled when no PDF is open, and Dark Pages / Invert Images show checkmarks

### Fixed
- ⌘Z / ⇧⌘Z now undo and redo highlights, notes, and drawings instead of only text edits

## [0.1.3] - 2026-10-19

### Changed
- What's New now shows every release under its own version instead of an ever-growing Unreleased section
- Clumsy is now open source under the MIT License

## [0.1.2] - 2026-10-19

### Added
- **Tabs**: open several PDFs at once, each keeping its own scroll position, zoom, sidebar, search, and unsaved markup; **New Tab** (⌘T) opens the start screen, **Close Tab** (⌘W) warns about unsaved changes, and ⌃Tab, ⇧⌘[ / ⇧⌘], and ⌘1–8 switch tabs
- **Open Recent** in the File menu and a recent files list on the start screen, with relative times, per-file removal, and missing-file cleanup
- Opening several PDFs from Finder or by drag-and-drop opens each one in its own tab, and reopening a file that's already open switches to its tab

### Changed
- Fit width and fit page now re-fit when the window is resized

## [0.1.1] - 2026-10-19

### Added
- **About** window with version, feature overview, project links, and Texas Beard Company sponsorship
- **What's New** release history built from the bundled changelog
- **About Clumsy** and **Check for Updates…** in the app menu, backed by GitHub releases
- Offers to become the default PDF app on launch, with **Not Now** and **Don’t ask again**; also available from the app menu and the About window

### Changed
- New app icon: a PDF sent flying by a banana peel, replacing the Tauri placeholder

## [0.1.0] - 2026-10-19

### Added
- Tauri + pdf.js PDF viewer that opens from Finder, ⌘O, or drag-and-drop
- Continuous scrolling, zoom (presets, ⌘+/−, pinch), rotation, and page jump
- Sidebar with page thumbnails and document outline
- Find in document with match count, case-sensitive and whole-word options
- Dark pages that invert text while keeping images untouched, with an option to invert images too
- Markup: highlights, text notes, freehand drawing, images, form filling, and a reusable drawn signature
- Saves markup and form values back into the PDF (⌘S / ⇧⌘S) with unsaved-change protection
- Toolbar integrated into the macOS title bar
