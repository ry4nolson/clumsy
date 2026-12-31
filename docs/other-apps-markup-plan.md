# Other apps' markup: stop losing it, count all of it

Written 2026-12-28 against `main` at 7b7f4b8 (after v0.33.1). Updated the same day with three real Bluebeam takeoffs, run through the v0.34.0 code (e53e260). Rows 11 to 14 and the phase 0 results came from those.

Open a drawing someone marked up in Bluebeam or Acrobat and Clumsy gets three things wrong. It loses some of their work when you edit, it leaves some of it out of the totals, and it changes how some of it looks. This fixes those before any new takeoff features.

## What's wrong today

"Run" means reproduced on `main` with a small generated PDF. "Read" means found in the code and not run yet.

| | Problem | Where | Checked |
|---|---|---|---|
| 1 | Deleting one grouped markup deletes the rest of the group on Save | `removeAnnotation`, `markupPdf.ts` | Run: rectangle plus a grouped length, 0 left, should be 1 |
| 2 | Editing a measurement replaces its comment with the value | `setMeasureKeys`, `measurePdf.ts` | Run: "Verify in field" became `5'-0"` |
| 3 | One malformed annotation makes all shapes and measurements in the file unreadable | `readMarkup`, `markupPdf.ts` | Run: throws on a `/LE` that's a name |
| 4 | Editing a callout with the Text tool drops its box and arrow | pdf.js's FreeText writer | Not run here |
| 5 | Grouped markup is missing from the list and totals | `assembleRows`, `markupFromDict` | Run on the reader: 1 of 2 read |
| 6 | Locked, read-only, and leadered measurements are left out of the totals | `markupFromDict`, `rowFromAnnotation` | Run on the reader: 1 of 4 lengths |
| 7 | Set Scale overrides detail scales already on the sheet | `setPageScale` | Run: the detail read "Full size (1:1)" after |
| 8 | Moving a see-through area makes its fill solid | `markupFromDict` reads only `ClumsyFillAlpha` | Read |
| 9 | Editing a measurement that hid its caption adds one | `setMeasureKeys`, `appearanceOperators` | Read |
| 10 | A `/Measure` with no `/R` label is ignored, so the length reads at the wrong scale | `scaleFromMeasure` | Read |
| 11 | Page edits fail on all three samples: rotate, delete, Set Scale, extract, combine, flatten | `flattenPageTree`, `pdfStructure.ts` | Run: "doc.catalog.Pages is not a function" |
| 12 | Moving a Bluebeam polylength fills it solid and hides the drawing under it | `markupFromDict`, `markupAppearance.ts` | Run: came out solid red |
| 13 | Whole-inch measurements turn into quarter inches | `fractionPrecisions`, `measure.ts` | Run: `40'-0"` saved as `39' 11 3/4"` |
| 14 | Bluebeam's page scale box isn't in the page's own coordinates | `viewportAt`, `measurePdf.ts` | Run: 162 of 232 and 37 of 147 markups fall outside it |

## Phase 0: real files (partly done)

Three real takeoffs, each with the count export that went with it. B's export matches the dots in the PDF exactly. A's total matches, with seven dots given new subjects after the export. C was edited months after its export, so it's one off and some names differ. Kept out of the repo. Below they're A (4 pages, 1 marked up), B (3 pages, 1 marked up), and C (4 pages, all marked up).

| | A | B | C |
|---|---|---|---|
| Count dots in the file | 205 | 141 | 335 |
| Count rows Clumsy lists | 30 | 29 | 54 |
| Leadered lengths | 21 | 6 | 14 |
| Polylengths | 0 | 0 | 2 |
| Measurements in Clumsy's totals | 0 | 0 | 2 |

**What the files contain:**

- **Counts** are `/Polygon` with `/IT /PolygonCount`, one annotation per dot. `/Subj` and `/Label` hold the name, `/CountStyle` the shape (Circle, Square, Triangle, Diamond), `/CountScale` the size. `/Contents` is the label, a carriage return, and the group's total. `/RC` repeats it.
- **Groups:** every dot after the first has `/IRT` pointing at the lead and `/RT /Group`. One level deep, lead first in `/Annots`. All 568 members have their own `/Subj`, and it always equals the lead's. The same subject can have several leads (one group per page).
- **`/GroupNesting`** is only on leads that have members: the group's name, then every member's `/NM` as a name, the lead's own included. It was right in every group.
- **The written total can't be trusted.** `/NumCounts` and the number in `/Contents` were wrong in 5 groups (6 written for 3 dots, 22 for 18, 8 for 7, 7 for 2, 15 for 13). Counting dots was right.
- **Every length is leadered:** `/LL` of 10 or -10, `/LLE 2`. So row 6 isn't an edge case. Clumsy totals none of the 41.
- **Precision** is `/F /F` with `/D 1`: whole inches. All 43 written values match the geometry at whole inches, and 20 match at quarter inches.
- **Values:** `/Contents` holds only the value, like `14'-0"`, and `/RC` repeats it. Nobody wrote a comment on a measurement.
- **Look:** counts are see-through with `/CA 0.7`. There's no `/FillOpacity` anywhere. Every measurement has `/Cap true`. Polylengths draw a value on every segment as well as the total (`/AlignOnSegment true`).
- **Scale:** one viewport per marked-up page, named by `/NM` instead of `/Name`, always with `/R` (`0.125 in = 1 ft' in"`). Its `/BBox` starts at 0,0 and uses the size of the page as displayed. In A the media box starts at -1512,-1080. In B the page is rotated 270, and the box is 3024 by 2160 on a 2160 by 3024 page.
- **Catalog:** all three have no `/Type` in the catalog. They also passed through PDF-XChange Viewer, so it isn't known which app dropped it.

**Still needed:** angles, volumes, areas, callouts, locked markup, groups that aren't counts, detail scales, a see-through area, a hidden caption, and a measurement with a comment. None of the three has any. One small test page made in Revu with one of each would cover it.

## Phase 1: stop losing people's work

**Built 2026-12-28.** Row 11 shipped first, by itself. Notes from building the rest, all checked with small generated PDFs and not yet with the real takeoffs:

- Row 4 reproduced in the app. Plain boxes with a border or fill lose their look too, so they're protected the same way as callouts. Neither can be edited or deleted in Clumsy.
- Turning `isEditable` off isn't enough. pdf.js's worker still leaves those boxes off the page while any tool is on, so `textBoxOverlay.ts` draws them.
- The `measured` result from phase 2 exists now, with only the polylengths in it. Phase 2 adds grouped, locked, and leadered measurements to it.
- Changing a text box's comment through its popup made Save fail. Those boxes no longer offer Edit or Remove.
- Arrowheads on ordinary polylengths still aren't redrawn after a move.

**Page edits on these files (11).** Ship this first, by itself. pdf-lib only makes a `PDFCatalog` when the catalog says `/Type /Catalog`. After loading in `loadCapturing` (`pdfDecrypt.ts`), if the catalog is a plain `PDFDict`, rebuild it with `PDFCatalog.fromMapWithContext`, set `/Type`, assign it to the root ref, and put it on `doc.catalog`. Prototyped: every failing edit then worked on all three samples, and the 1,570 existing tests still passed. Check the other `PDFDocument.load` calls too (`pdfSignWrite.ts`, `pdfTitle.ts`, `loadForNotes`). The fixture is a small generated PDF with the `/Type` left out.

**Polylengths (12).** `/IC` on a `/PolyLine` is the color of its line endings, not a fill. Don't read it as one for paths and angles, and don't draw or remove it. A rewrite also drops the value drawn on each segment, so polylengths with `/AlignOnSegment true` are read-only until Clumsy can draw those (decided 2026-12-28). They still have to be listed and totaled, so give them a read-only value the way phase 2 does for leadered lengths, in the same change.

**Whole inches (13).** Add 1 (and 2) to the ft-in and inch precisions, and read `/D 1` as whole inches. Until then a move changes the written value without changing the length.

**Groups (1).** In `removeAnnotation`, `/IRT` with `/RT /Group` means a group member, not a reply. Delete the chosen annotation, its popup, and its real replies. Leave group members.

If the deleted one led a group, move its `/GroupNesting` to the new lead and take the deleted `/NM` out of it. Do the same on the lead when an ordinary member is deleted.

If the deleted one led the group, the first remaining member in `/Annots` order becomes the lead: drop its `/IRT` and `/RT`, and point the others at it. A PDF reader takes a group's author, comment, color, and dates from the lead, so copy `/T`, `/Contents`, `/C`, `/M`, and `/CreationDate` to the new lead where it has none. Copy `/Subj` only when the old lead was a `/PolygonCount`. Otherwise a length grouped to a rectangle would be totaled under "Rectangle." If one member is left, it's just an ordinary markup.

Sticky notes delete through the same function, so test both.

**Comments (2).** Add `comment: string | null` to `Markup`.

- Reading: if the last line of `/Contents` equals the caption Clumsy would write, or parses as a length, area, volume, or angle (feet and inches, decimals, and metric), that line is the value and the rest is the comment. If it doesn't parse, all of it is the comment. Never throw text away.
- Writing: the comment, then the new value on its own line. Delete `/RC`, which would still hold the old value. The caption drawn on the page stays just the value.
- `markupSources.ts` blanks the comment for every measurement today. Show it, in the list and the CSV.

**Malformed annotations (3).** Wrap each annotation in `readMarkup` and `readSubjects` in its own try/catch, and `viewportsOf` too. A skipped one still shows as an ordinary row, because pdf.js reads it separately.

**Callouts (4).** Reproduce it in the app first. Then set `isEditable: false` for `/IT /FreeTextCallout` in the `AnnotationLayer` wrapper in `pdfjs.ts`, the way claimed stamps are protected. Check plain text boxes with a border or fill while there. If they lose their look too, protect them the same way.

## Phase 2: count all of it

**Built 2026-12-31.** Checked the same day against the three real takeoffs: 205, 141, and 335 counts, 41 lengths, and 2 polylengths, with every total and all 43 written values matching. The numbers were the same after saving a sticky note, rotating a page, and moving a page. Opening a saved copy in Bluebeam is still to do. Notes from building it:

- A count's text is its name and then the group's total, so neither is shown as a comment. Anything else written there is.
- A group member with no author or date of its own shows the lead's. A missing comment or color stays missing.
- Rows Clumsy totals but can't edit show a small lock (decision 2). Count rows don't, since there can be hundreds.
- A viewport whose unlabeled scale works out to full size still counts as no scale. CAD exports write those, and taking one would skip the "no scale yet" question.

**Read values for markup Clumsy won't edit (5, 6).** The refusal to edit is right. The missing value isn't.

- `readMarkup` keeps returning only what Clumsy can edit. Add a second result, `measured`: read-only values for grouped, locked, read-only, and leadered measurements, by annotation id. Hidden and NoView annotations stay out.
- A leadered line's length comes from `/L`. Checked on the samples: right for all 41.
- Pass `measured` through `MarkupStore.listAll` to `assembleRows`, and let `rowFromAnnotation` take a measurement. The rows stay `target: "annotation"`, so Delete stays off for them.
- `assembleRows` skips everything with `inReplyTo`. Skip only real replies: a record with `replyType` "Group" gets a row.
- **Take a group member's comment, author, and color from its own dictionary in the worker, not from pdf.js.** pdf.js overwrites all three with the lead's.
- A `/PolygonCount` row's type is "Count." Count the dots, and never add up the numbers in their text, which are the group's total. A dot with no subject uses its lead's subject. No other kind does.

**Scales with no label (10).** `/R` is required by the spec but not always there. When the factor and unit are good, accept the scale and build a label from them.

## Phase 3: leave the look alone

**Bluebeam's scale box (14).** Turn a viewport's `/BBox` into page coordinates before testing a point against it: if it starts at 0,0, matches the displayed page size, and isn't the page's own box, treat it as the whole page. Today Set Scale's reading works on these only because the page's center happens to land inside the box, right on its corner in A. Row 7's "covers the whole page" check needs this too. How Bluebeam writes a detail's box on a rotated or shifted page still needs a sample.

**Detail scales (7).** The last viewport containing a point wins, so order matters in `setPageScale`: first viewports with no readable scale, then other apps' viewports that cover the whole page, then Clumsy's, then scaled details. `pageScaleOf` finds Clumsy's viewport by name, so it isn't affected. The Measure tool still uses one scale per page. Measuring each detail at its own scale stays in phase 2 of `docs/measurement-plan.md`.

**Fill (8).** Read `/FillOpacity` when `ClumsyFillAlpha` is missing, and write both.

**Captions (9).** Add `showCaption` to the measurement settings. Only `/Cap false` on a line turns it off. Paths and areas with no `/Cap` keep their caption, or Clumsy's own older files would lose theirs. A "show value on drawing" switch would be easy after this, but it isn't part of it.

## Tests

One per row in the table, each written to fail on today's code first. Also:

- A group of three: delete the lead, and the other two are still grouped, with the lead's author and comment.
- A real reply and a review status on a deleted markup still go with it. The existing test for popups and replies has to keep passing.
- Comment round trips: comment and value, value only, comment only, a value in another format, metric, and two lines of comment.
- Four identical lengths (normal, locked, read-only, leadered) total 20 ft over 4 items.
- Files Clumsy wrote before this open with no comments added, no captions lost, and the same totals.
- Update "keeps other apps' viewports and replaces its own" in `tests/measurePdf.test.ts` for the new order.

**Against the samples (outside the repo):** 205, 141, and 335 counts, 41 lengths, and 2 polylengths. Length totals of 235'-8", 68'-9", and 226'-7" (polylengths included).

**By hand, with the phase 0 files:** open each, compare the totals with what the other app shows, move one measurement, delete one grouped item, save, and open it again in the other app. That last step is the one nobody has done yet.

## Docs

`CHANGELOG.md` under Unreleased. In `AGENTS.md`, the Markup, Measurement, and Markup list sections. In the website's guides, the list and measuring pages if they say what gets counted. Take the angle and volume caveat out of `docs/roadmap.md` if phase 0 settles it.

## Not in this change

- Editing grouped or locked markup.
- A callout tool, a count tool, or setting the subject on markup that's already drawn.
- A warning when Clumsy's value and the other app's written value disagree. Useful, and easier once the parser for (2) exists.
- Measurements at full size on pages with no scale being added into totals. A separate decision.

## Decisions for Ryan

1. **Deleting a group's lead: keep the rest grouped, or ungroup them?** Built that way. Lean: keep them grouped under a new lead.
2. **Show locked and grouped measurements in the totals without marking them?** Lean: yes. They're real quantities. A small lock on the row is enough to explain why they can't be edited.
3. **Callouts read-only for now?** Built that way. Lean: yes. Losing the arrow is worse than not being able to edit the text.
4. **One PR or three?** Lean: one per phase, with phase 1 shipping without waiting for more sample files, and row 11 going out ahead of it.
5. **Polylengths with a value on every segment: draw them or make them read-only?** Decided 2026-12-28: read-only.
