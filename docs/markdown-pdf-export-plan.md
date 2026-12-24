# Export Markdown as PDF

Written 2026-12-23 against v0.33.1. Phase 0 passed on macOS, Windows, and Linux on 2026-12-23, and phase 1 is built.

## Why

Clumsy can already turn a Markdown file into a PDF: Print, then Save as PDF in the system's print dialog. Nothing in the app says so, and it reads as a missing feature. This adds a direct command that asks for a file name and writes the PDF, with no print dialog.

## What it does

- **File > Export as PDF…**, on Markdown tabs only. Also in the tab menu and the Command Palette. No shortcut.
- The save dialog suggests the document's name with `.pdf`, and asks before replacing a file, as it does now.
- The PDF looks like what Print makes: light background, wrapped code, tables fitted to the page, half-inch margins, local images loaded.
- It exports what's in the tab, unsaved edits included. It doesn't save the Markdown file or change its edited mark.
- It works from the rendered view and from source view.
- The finished PDF opens in a new tab. If that file is already open, go to its tab and let it reload.
- Cancelling the save dialog does nothing. A failure says what went wrong and leaves any existing file as it was.
- macOS, Windows, and Linux. Hidden on phones, where Android's print screen already has Save as PDF.

Out of scope: page size and margin settings, headers and footers, page numbers, a table of contents, exporting several files at once, and other formats.

## How it fits the code

Everything up to the last step exists. `handle.printable()` returns the article for either view, and `printArticle` (`src/lib/markdownPrint.ts`) mounts it as `.markdown-print`, waits for images, runs a callback, and cleans up. Export passes a callback that writes a file where Print passes one that opens the panel.

**Front end**

- `commands.ts`: `exportAsPdf`, label "Export as PDF…", menu File, `needsMarkdown: true`, `needsDesktop: true`. `needsDesktop` already hides commands on phones (`desktopShell: !isMobile` in `App.tsx`).
- `menu.ts`: next to `exportPagesAsImages`. `tabMenu.ts`: in the Markdown branch, after Print.
- `platform.ts`: `exportWebviewPdf(path, name)`, which calls the new Rust command.
- `usePrint.ts` or a small `useMarkdownExport.ts`: pick the path with `pickSavePath`, then `printArticle`, then open the result. It must share `usePrint`'s `running` guard. Print and export both mount `.markdown-print`, so they can't overlap.
- Pick the path before mounting the print layout, so the layout isn't live while the dialog is up.

**Rust**

One command, `export_webview_pdf(webview, path, name)`, in `print.rs`:

1. Check `path` with `allowed_path(app, path, is_pdf)`. `pick_save_path` already adds the picked path to the allowlist, so the page can't choose a path itself.
2. Have the platform code print to a temporary file in the app cache's `print` folder (`spool_path` has the pattern).
3. Read it back, and refuse it if it's empty or doesn't start with `%PDF-`.
4. Write it with `documents::write`, which gives the atomic replace and handles network drives.
5. Delete the temporary file, on failure too.

Going through a temporary file means a failed export never damages the PDF it was replacing.

**macOS** (`print/macos.rs`)

- Same `printOperationWithPrintInfo:` as `print_webview`, with the job disposition set to `NSPrintSaveJob`, the temporary file's URL under `NSPrintJobSavingURL`, and both `showsPrintPanel` and `showsProgressPanel` off.
- Keep `runOperationModalForWindow:` and the view frame fix. Expect `runOperation` to hang or give blank pages with a WKWebView, because it prints asynchronously.
- `PrintDelegate` ignores `success` today. Export needs it, so send the bool through the channel.
- Don't use `createPDFWithConfiguration:`. It captures the view as one long page instead of paginating.
- `sharedPrintInfo` carries the user's default paper, which can be a label printer's. Set the paper explicitly too (Letter for US, Canada, and Mexico, A4 elsewhere, `paper_for` in `print_layout.rs`, the same rule as Windows), along with scaling, orientation, and page range.
- A sheet already on the window makes the export answer `busy`.

**Windows** (new `print/windows.rs`)

- `ICoreWebView2_7::PrintToPdf`, reached through `with_webview` and the controller. It prints the current page in print media, which is what `.markdown-print` is built for.
- Needs `webview2-com` (0.39.1 in `Cargo.lock`) and `windows` as direct dependencies, at the versions wry uses, or the COM types won't match.
- Through `ICoreWebView2PrintSettings`: half-inch margins (the unit is inches), backgrounds on so code blocks keep their shading, header and footer off, scale 1.
- The default page is Letter. Use Letter for US, Canada, and Mexico locales and A4 elsewhere.
- The completion handler reports an error code and a success bool. Check both.
- An older WebView2 may lack the interface. Show an error that points to Print > Save as PDF.

**Linux** (`print/linux.rs`)

- Same `PrintOperation` and page setup as `print_webview`, calling `print()` instead of `run_dialog()`. The settings carry `output-uri` for the temporary file and `output-file-format` of `pdf`.
- GTK's file printer is named "Print to File", and that name is translated. Look it up in GTK's own translations (`dgettext`, domain `gtk30`), so it's found in any language.
- WebKitGTK can fire both `failed` and `finished`. Take the first and keep the operation alive until then, as `RUNNING` does now.
- Don't touch `LAST_SETTINGS`. An export shouldn't change what the next Print starts with.

## Phase 0: check the unknowns

Do this in built apps, not `tauri dev`. Each platform passes if a three-page Markdown file with an image, a wide table, and long code lines comes out paginated, with no dialog, and with selectable text.

Also write down for each platform:

- whether web links stay clickable
- whether `#heading` links work
- whether headings become PDF bookmarks

Links matter for a document people send around. If a platform drops them, record it as a known gap and decide on a follow-up. Don't hold the release for it.

If one platform fails, ship the others and hide the command there. Print still works.

### macOS result

Passed in a release build on macOS 26.6: three Letter pages, selectable text, no dialog, about a quarter second or less, and no temporary file left.

- **Web and mail links:** stay clickable.
- **`#heading` links:** broken as the print copy stands. The sanitizer prefixes ids with `user-content-` but leaves the links alone, so WebKit finds no target and writes a dead `tauri://localhost#heading` link. Giving the print copy its own ids (the live article has the same ones) and pointing its links at them makes real jumps to the right spot. Do this in the print copy in phase 1.
- **Heading bookmarks:** none. WebKit doesn't write an outline.
- **Code block shading:** missing. WebKit drops backgrounds in print unless the CSS sets `print-color-adjust: exact`.
- **Tables:** a row can split across two pages, despite `break-inside: avoid` on `tr`.

### Windows result

Passed in the installed release build on Windows 11 (10.0.26100, WebView2 159): three Letter pages, selectable text, no dialog, 377 ms, and no temporary file left. Web, mail, and `#heading` links all work (with the same fix to the print copy). Code shading is there and table rows stay whole. No heading bookmarks.

### Linux result

Passed in the release `.deb` on Ubuntu 24.04 (WebKitGTK 2.52.6): three Letter pages, selectable text, no dialog, 615 ms, and no temporary file left. Also passed with a German locale on Ubuntu 22.04 (WebKitGTK 2.50.4), where the file printer is called "In Datei drucken" and pages come out A4. Code shading is there.

- **Links:** none. WebKitGTK writes no link annotations, so web, mail, and `#heading` links are plain text. Known gap.
- **Heading bookmarks:** none.
- **Tables:** a row can split across two pages, as on macOS.

## Phase 1: build it

Added while building: links to other local files lose their address in the print copy, which would otherwise come out as a dead `tauri://` link, and the PDF's title drops the `.md`.

The command, the Rust side for each platform that passed, opening the result, and error messages. Then:

- **Tests:** the command shows for Markdown and not for PDFs or phones; the suggested name; print and export can't overlap; cancel does nothing; the Rust check for empty or non-PDF output; the temporary file is removed on success and failure.
- **Docs:** `CHANGELOG.md` under Unreleased, the Printing and Markdown tabs sections of `AGENTS.md`, `web/content/guides/markdown.md` (its Printing section sends people to the print dialog today), and `docs/roadmap.md`.

## Checklist before merging

Run in a built app on macOS 26.6 on 2026-12-24. Windows and Linux each passed the phase 0 export from a built app (the three-page test file), but this list wasn't repeated there: phase 1 is shared TypeScript on top of the same native export. Clippy passes for all three.

- [x] Export from rendered view and from source view with unsaved edits. The edits are in the PDF and the tab still shows as edited.
- [ ] Every dark theme exports on a white page. Only the default dark theme was exported; the print colors don't depend on the theme.
- [x] Local and web images show up. A missing image doesn't stall the export past the 5-second wait.
- [x] Emoji, accents, Chinese or Japanese text, and highlighted code look right.
- [x] Replace an existing PDF, including one open in another tab.
- [x] Export to a folder that can't be written. The error is clear, the old PDF is unchanged, and nothing is left behind.
- [x] Export the 2 MB Markdown fixture. The window recovers and the PDF is complete (1,626 pages, all 1,682 sections, about 10 seconds).
- [x] A PDF open in the other split pane keeps its page and zoom.
- [x] Print still works right after an export, with the same printer and paper as before.

Found on the way, and not caused by this: with the 2 MB Markdown file and its 1,626-page PDF open in the same window, Print's preview for a small Markdown tab stays blank. The released 0.33.1 does the same. Export from that same window came out right.
