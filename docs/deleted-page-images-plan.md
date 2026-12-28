# Deleted pages leave their images behind

Written 2026-12-28 against `main` at 7b7f4b8 (after v0.33.1). A bug fix, not a feature. Ship it by itself, before anything else.

## The bug

Some PDFs give every page the same `/Resources` dictionary, listing every image in the file. Delete or extract a page from one of those and the pages that stay still point at that dictionary, so every image is still reachable. `collectGarbage` keeps all of it.

Reproduced with a 20-page file, one 100 KB image per page:

| | Extract page 4 | Images from other pages still in the file |
|---|---|---|
| Shared `/Resources`, today | 2.0 MB | 19 of 19 |
| Each page has its own `/Resources`, today | 101 KB | 0 |

Deleting page 4 from the shared file also leaves page 4's image in it.

`AGENTS.md` ("a deleted page's content is really gone") and the "Deleted means deleted" section of `web/content/guides/page-edits.md` both promise otherwise. For these files the promise is false. This makes it true.

## The fix

Before removing pages, give each page that stays its own `/Resources`, holding only what its content uses. The unused images then have nothing pointing at them, and `collectGarbage` drops them as it already does for everything else.

Prototyped on Clumsy's own `@cantoo/pdf-lib`. One page extracted from the 20-page file, in all four ways a page can reach an image:

| How the page draws its image | Today | Fixed | Other pages' images left |
|---|---|---|---|
| Directly | 2,011,797 bytes | 101,236 | 0 |
| Through a form that points at the shared dictionary | 2,011,783 | 101,481 | 0 |
| Through a form with no `/Resources` of its own | 2,011,443 | 101,432 | 0 |
| Through a soft mask in `/ExtGState` | 2,011,793 | 101,601 | 0 |

In each case the page's own image stayed, and pdf.js produced the same number of drawing operations before and after.

### Rules

New file `src/lib/pdfResources.ts`, pure pdf-lib, exporting `trimResources(doc, pageRefs)`.

- **Trim these categories:** `XObject`, `Pattern`, `Font`, `Shading`, `ExtGState`, `Properties`. Leave the rest alone.
- **Find names with a tokenizer.** `contentPlacements.ts` already skips strings, comments, and inline images and decodes `#xx` in names. Pull its scanning loop out so `placementsIn` and a new `namesIn` share it. A name counts as used wherever it appears as an operand, whatever the operator. That can keep something extra, but it can't drop something that's needed.
- **Never edit the shared dictionary.** Clone it for each page and put the trimmed clone on the page.
- **Follow nested content:** form XObjects, tiling patterns, Type 3 font glyphs, and the `/G` form of a soft mask. Content with its own `/Resources` gets that trimmed too. Content without its own uses the page's, so its names count as the page's. Repeat until nothing new turns up.
- **Annotation appearances too.** `/AP` streams on kept pages can point at the shared dictionary. Trim theirs the same way, including appearance states (`/N` as a dictionary of streams). Form fields' default resources in `/AcroForm` `/DR` stay as they are, except that any appearance pointing at the page's shared dictionary gets its own copy.
- **Guard against loops.** Reuse the `MAX_FORM_DEPTH` and `MAX_STREAMS_WALKED` approach from `pdfCompress.ts`.
- **If a stream can't be decoded, keep everything it could use** and report it. Never guess.

### Where it runs

- `applyPageEdit`, the `delete` case, after `flattenPageTree` and before `removePageRefs`, on the pages that stay.
- `keepPages`, the same way. That covers Extract Pages, and printing selected pages through `flattenedPdf`.

Not on move, rotate, insert, or label. Nothing is removed there.

### When it can't finish

`trimResources` returns whether any page had to keep everything. Carry that through `PageEditResult`, the way `removedSignatures` travels, and show a message after the edit: "Some images from the removed pages may still be in this file. Clumsy couldn't read part of a page that stayed." Staying quiet would repeat today's bug.

## Tests

In `tests/pageCleanup.test.ts`, which already searches the decoded objects of the saved file:

- Shared `/Resources`: delete and extract, and the removed image is gone while the kept one is there. Run all four cases in the table above.
- An annotation appearance that points at the shared dictionary.
- A shared dictionary inherited from the page tree rather than set on each page.
- A name written with `#20` in it, and a name that only appears inside a text string.
- A form that draws itself, and two forms that draw each other.
- An undecodable stream keeps everything and reports it.
- The original file's bytes are unchanged, and undo brings the page back with its image.
- The hostile fixtures still reopen in pdf.js after delete and extract.

Render check, by eye: a few real files with shared resources, before and after deleting a page. Kept pages should look identical.

**Speed.** The prototype took 5 seconds on 1,200 pages that shared one dictionary of 1,200 images, because it read the whole dictionary for every page. Look up only the names a page uses instead. Target under 1 second on that file, in the worker, and add the result to `docs/perf-baseline.md`.

## Docs

- `CHANGELOG.md` under Unreleased, in plain words: deleting or extracting pages could leave the removed pages' images inside the saved file when the pages shared resources. Say that files saved by earlier versions may still hold them, and that deleting the pages again from the original fixes it.
- `AGENTS.md`, the Page edits section.
- The page edits guide needs no change once this ships.

## Not in this change

- **Cleaning files already saved.** The pages are gone, so there's no edit to hang it on. A one-time cleanup command is possible later with the same function.
- **Real redaction** (roadmap). It needs this step too and should reuse `pdfResources.ts`.
- **Radio groups spread over several pages** keep the removed choice's text in `/Opt`. It's a smaller leak in `pruneFields`, and worth its own small fix right after this.

## Decisions for Ryan

1. **Tell people when a page couldn't be read?** Lean: yes, with the message above.
2. **Say in the changelog that older saves may be affected?** Lean: yes. People delete pages to hide things, so they should know.
