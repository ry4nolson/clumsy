# Clumsy

No tricks, no acrobatics.

Clumsy is a small, fast PDF (and Markdown) viewer. It opens PDFs in tabs and lets you search, highlight, annotate, fill forms, and sign, saving everything straight back into the file. Signed PDFs show whether their digital signatures hold, and you can sign with your own certificate, no signing service required. Dark mode inverts the text while leaving images alone. Markdown files open formatted too, with their source one shortcut away.

[![Watch Clumsy in a minute](docs/media/clumsy-infomercial.jpg)](docs/media/clumsy-infomercial.mp4)

## Features

**Reading PDFs**
- Tabs, split panes (⌘\), and multiple windows. Drag a tab between panes or windows, or out of the window to give it its own.
- Thumbnails, the document's outline, and a Document Map beside each page showing where you are (⌥⌘B).
- Find with match case, whole words, regular expressions, and accent-insensitive matching.
- Vertical, horizontal, wrapped, or page scrolling, with odd or even spreads.
- Go Back and Go Forward (⌃- / ⌃⇧-) through link, outline, and search jumps.
- Page labels like "iv" or "A-3" in the page box and Go to Page.
- Dark pages that invert the text and leave photos alone, the Hand tool (hold Space), and Caret Browsing (F7).

**Marking up**
- Highlight, text notes, freehand drawing, images, and signatures (typed, drawn, or from a photo, up to five saved), with colors, thickness, opacity, and font size.
- Comments on any markup or selected text, or as sticky notes anywhere on a page, with a Comments list in the sidebar that also shows the comments already in a file. Alt text for images and signatures.
- Fill in forms: Tab moves through every field in order, even across pages, Reset Form puts back the defaults, and Flatten Form bakes the answers into the page. On paper forms with no fields, click to drop a checkmark, cross, dot, or today's date.
- Everything saves straight back into the PDF, and Clumsy asks first if another app changed the file since you opened it.

**Digital signatures**
- Signed PDFs open with a bar saying who signed them and whether the signature is valid, and the Signatures sidebar tab lists every one. Details shows the certificate, when it was signed and whether a timestamp proves that time, whether the certificate was revoked, and anything wrong with it.
- Changes made after signing are flagged, while signatures, timestamps, and validation data added later aren't. View Signed Version opens exactly what a signer signed.
- Trust Signer accepts a signer your Mac can't verify (a self-signed certificate, say), for Clumsy only.
- Sign Digitally (Tools menu) signs with a certificate you already have, in your Keychain, on a smart card, or on a security key: into an empty signature field, the corner of the page, a box you draw, or invisibly, with your saved signature or just your name. The private key stays where it is, and every signature asks first.
- Signatures are timestamped and carry their revocation data (PAdES B-LT), so they keep verifying after the certificate expires. Certify Document signs as the author and sets which changes others can make, Add Validation Data fills in revocation data for existing signatures, and Seal with Timestamp covers the whole file for documents that need to stay verifiable for years.
- Page edits, passwords, and flattening would remove a document's signatures, so Clumsy asks first.

**Changing pages**
- Reorder pages by dragging thumbnails, and rotate, delete, or extract them.
- Insert pages from other PDFs or images, and combine several PDFs into one.
- Make a new PDF from images, with phone photos right side up and JPEGs at their original quality.
- Set page labels (Pages > Page Labels…).
- Every page change can be undone.

**Comparing and exporting**
- Compare two PDFs side by side. Changed, added, and removed text is highlighted on both, with a list of every change, linked scrolling, and an exportable report.
- Export pages as PNG or JPEG at 72, 150, or 300 dpi.
- Print (⌘P) the whole document or just the selected pages, with unsaved markup and form answers, through the system print panel (preview, page ranges, Save as PDF).

**Markdown**
- `.md` files open formatted: tables, task lists, footnotes, code highlighting, images next to the file, and links to other Markdown files and PDFs.
- ⇧⌘V switches to the source to edit it and back, keeping your place.
- An outline of the headings, a minimap (⌥⌘B), find in both views, and zoom.
- Export as PDF writes a PDF in one step, with no print dialog.
- Files reload on their own when another app changes them, as long as you haven't edited them.

**Getting around**
- Command Palette (⇧⌘P) and Go to File (⌥⌘P), with shortcuts that follow VS Code's where they can. ⌘K lists them all.
- Recent files, Reopen Closed Tab (⇧⌘T), and Save All (⌥⌘S).
- Can be your default app for PDFs and Markdown files (Clumsy menu).
- Updates install from inside the app, and restarting brings every window and tab back where it was.

## Download

Download it from [getclumsy.app](https://getclumsy.app), or grab a build from the [latest release](https://github.com/ry4nolson/clumsy/releases/latest):

- **Mac:** `Clumsy-MacOS-Universal.dmg`, for macOS 15.4 or later on Apple Silicon and Intel, signed and notarized. After that, Clumsy updates itself: it offers each new version and installs it in place.
- **Windows:** `Clumsy-Windows-Installer.exe`, for Windows 10 and 11. It isn't code-signed yet, so Windows warns before running it (More info, then Run anyway), and it doesn't update itself yet. Printing and digital signatures are Mac-only for now.
- **Linux:** `Clumsy-Linux-x64.AppImage`, `Clumsy-Linux-x64.deb` (Debian, Ubuntu 22.04 or later), or `Clumsy-Linux-x64.rpm` (Fedora, openSUSE), for x64. It doesn't update itself yet, and printing and digital signatures aren't there yet either.

## Development

```bash
pnpm install
pnpm tauri dev
```

Architecture, release process, and conventions are documented in [AGENTS.md](AGENTS.md).

## License

Clumsy's source code is released under the [MIT License](LICENSE).

The Clumsy name and app icon, the Texas Beard Company name and logos, and the Facility Solutions Group name and logos, are not covered by the license. Forks are welcome; please ship them under a different name and icon.

Sponsored by [Texas Beard Company](https://www.texasbeardcompany.com) and [Facility Solutions Group](https://www.fsg.com).
