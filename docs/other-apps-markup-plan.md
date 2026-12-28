# Other apps' markup: stop losing it, count all of it

Written 2026-12-28 against `main` at 7b7f4b8 (after v0.33.1).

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

## Phase 0: real files

Everything above was checked on generated PDFs. Before phase 2, get three or four real ones: a Bluebeam takeoff with counts and grouped items, one with locked measurements, one with callouts, and one with angles and volumes. Keep them out of the repo.

For each, write down what the file really contains:

- `/IT` for counts, angles, and volumes. `PolyLineAngle` and `PolygonVolume` are still from memory.
- How groups are written: `/IRT`, `/RT`, `/GroupNesting`, and which members have their own `/Subj`.
- Whether see-through fills use `/FillOpacity`, and whether hidden captions show up as `/Cap false`.
- How `/Contents` lays out a comment and a value together, and whether `/RC` repeats it.

Phase 1 doesn't have to wait for this. Phases 2 and 3 do.

## Phase 1: stop losing people's work

**Groups (1).** In `removeAnnotation`, `/IRT` with `/RT /Group` means a group member, not a reply. Delete the chosen annotation, its popup, and its real replies. Leave group members.

If the deleted one led the group, the first remaining member in `/Annots` order becomes the lead: drop its `/IRT` and `/RT`, and point the others at it. A PDF reader takes a group's author, comment, color, and dates from the lead, so copy `/T`, `/Contents`, `/C`, `/M`, and `/CreationDate` to the new lead where it has none. Copy `/Subj` only when the old lead was a `/PolygonCount`. Otherwise a length grouped to a rectangle would be totaled under "Rectangle." If one member is left, it's just an ordinary markup.

Sticky notes delete through the same function, so test both.

**Comments (2).** Add `comment: string | null` to `Markup`.

- Reading: if the last line of `/Contents` equals the caption Clumsy would write, or parses as a length, area, volume, or angle (feet and inches, decimals, and metric), that line is the value and the rest is the comment. If it doesn't parse, all of it is the comment. Never throw text away.
- Writing: the comment, then the new value on its own line. Delete `/RC`, which would still hold the old value. The caption drawn on the page stays just the value.
- `markupSources.ts` blanks the comment for every measurement today. Show it, in the list and the CSV.

**Malformed annotations (3).** Wrap each annotation in `readMarkup` and `readSubjects` in its own try/catch, and `viewportsOf` too. A skipped one still shows as an ordinary row, because pdf.js reads it separately.

**Callouts (4).** Reproduce it in the app first. Then set `isEditable: false` for `/IT /FreeTextCallout` in the `AnnotationLayer` wrapper in `pdfjs.ts`, the way claimed stamps are protected. Check plain text boxes with a border or fill while there. If they lose their look too, protect them the same way.

## Phase 2: count all of it

**Read values for markup Clumsy won't edit (5, 6).** The refusal to edit is right. The missing value isn't.

- `readMarkup` keeps returning only what Clumsy can edit. Add a second result, `measured`: read-only values for grouped, locked, read-only, and leadered measurements, by annotation id. Hidden and NoView annotations stay out.
- A leadered line's length comes from `/L`.
- Pass `measured` through `MarkupStore.listAll` to `assembleRows`, and let `rowFromAnnotation` take a measurement. The rows stay `target: "annotation"`, so Delete stays off for them.
- `assembleRows` skips everything with `inReplyTo`. Skip only real replies: a record with `replyType` "Group" gets a row.
- **Take a group member's comment, author, and color from its own dictionary in the worker, not from pdf.js.** pdf.js overwrites all three with the lead's.
- A `/PolygonCount` row's type is "Count." Count the dots, and never add up the numbers in their text, which are the group's total. A dot with no subject uses its lead's subject. No other kind does.

**Scales with no label (10).** `/R` is required by the spec but not always there. When the factor and unit are good, accept the scale and build a label from them.

## Phase 3: leave the look alone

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

**By hand, with the phase 0 files:** open each, compare the totals with what the other app shows, move one measurement, delete one grouped item, save, and open it again in the other app. That last step is the one nobody has done yet.

## Docs

`CHANGELOG.md` under Unreleased. In `AGENTS.md`, the Markup, Measurement, and Markup list sections. In the website's guides, the list and measuring pages if they say what gets counted. Take the angle and volume caveat out of `docs/roadmap.md` if phase 0 settles it.

## Not in this change

- Editing grouped or locked markup.
- A callout tool, a count tool, or setting the subject on markup that's already drawn.
- A warning when Clumsy's value and the other app's written value disagree. Useful, and easier once the parser for (2) exists.
- Measurements at full size on pages with no scale being added into totals. A separate decision.

## Decisions for Ryan

1. **Deleting a group's lead: keep the rest grouped, or ungroup them?** Lean: keep them grouped under a new lead.
2. **Show locked and grouped measurements in the totals without marking them?** Lean: yes. They're real quantities. A small lock on the row is enough to explain why they can't be edited.
3. **Callouts read-only for now?** Lean: yes. Losing the arrow is worse than not being able to edit the text.
4. **One PR or three?** Lean: one per phase, with phase 1 shipping without waiting for the sample files.
