# Redaction

Written 2026-12-31. Built in one go: drawing boxes, search with presets, black box and blur. This is what it does and why, plus what it can't do.

## Decisions

- **There is one kind of redaction, the real one.** Black Box and Blur are two looks for the same removal. A cover that leaves the text under it isn't offered; a black highlight or a filled rectangle already does that.
- **The blur is not a blur of what was there.** It is random noise tinted with colors sampled around the box, drawn after the content is gone. Blurred or pixelated text can be guessed back; this can't, because nothing in it comes from the text.
- **Nothing is written until everything is checked.** Any step that fails leaves the document as it was.
- **Ideas borrowed from KillerPDF's checklist, no code** (it's GPLv3).

## How it runs

1. The user collects boxes: dragging, Redact Selected Text, a text search, or a preset (email, phone, Social Security, card numbers with a checksum). On a recognized scan the text layer only roughly matches the ink, so boxes from a search, a preset, or a selection grow until they reach a clear gap around the ink, and a search takes the whole word. Boxes are kept in page space and aren't annotations, so nothing about them reaches a save. Saving with boxes waiting asks first.
2. `runRedaction` (`src/lib/redactRun.ts`) notes the words under the boxes, then sends the document to the page-edit worker's `redact` job.
3. The job rewrites the content under each box: glyphs are dropped from text operators with the gap kept, so nothing after them moves (OCR text layers included); paths are cut; pictures are decoded, wiped, and encoded again; form XObjects and patterns get their own copy per use; comments, links, and form fields that touch a box go. `/Alt` and `/ActualText` on affected content go too. Then `/Info`, XMP, page thumbnails, and other apps' private data are stripped from the whole file, and unreachable objects are dropped by the full rewrite.
4. Content the job can't take apart (a font it can't measure, a color mesh, an unknown picture format) stops that page. The app asks, renders the page without annotations at 200 dpi, paints the boxes white in the pixels, and the job replaces the page's content with that picture.
5. The result, still without covers, is opened again with pdf.js. No glyph may remain under a box, and the rendered page may have no sharp edges inside one. A page that fails is offered the picture; a picture that fails stops with an error.
6. The `cover` job draws the black boxes or the noise, and the bytes go into the tab as one undoable page edit.
7. The report says what was removed and what still holds the same words: other pages, bookmarks, comments, form fields, scripts, links. Attached files are counted, not opened.

## Limits

- The width of a box says something about how long the text was.
- An embedded font keeps the shapes of letters used only under a box, though not where or in what order.
- A JPEG scan keeps faint compression noise right outside a box. Cover a little past the ink.
- Undo works until the redacted document is saved, so the original stays in memory until then. Saving drops it, along with every older version, so Undo and another Save can't put the content back into the redacted file.
- Search only sees page text. Comments and form values are covered by the leftover report. Scans need Recognize Text first, and a word it misread isn't found. A search that meets a scanned page says so under the bar and again in the report.
- A page turned into a picture loses its text, links, and fields.
- A picture used in several places is only wiped where a box covers it; the report says so.

## Not checked yet

A real scan, a large set where every sheet is different (the 55-sheet set repeats 11 sheets), and phones. A built Mac app has run drawn boxes, text search, Redact Selected Text, undo, both looks, and that set; the presets ran in the browser version.

A made-up set of 55 large sheets (36 MB, the same title block picture on each, one box per sheet) went from a 5.9 GB peak to 1.5 GB in Chromium, and its redacted copy from 47 MB to 36 MB. WebKit counts memory its own way, so the Mac app needs its own measurement.
