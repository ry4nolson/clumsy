Open the thumbnails with [[⇧⌘E]]. Nearly everything here starts with selecting pages there.

## Selecting pages

Click a thumbnail to select it. [[⌘]]-click adds or removes one, [[⇧]]-click selects a run, and [[⇧]] with the arrow keys extends the selection from the keyboard.

Page commands act on the selection. With nothing selected, they act on the page you're on. Right-click a thumbnail, or the page itself, and the commands act on the page you clicked.

## Reorder

Drag a thumbnail, or a whole selection, up or down. A line shows where it will land.

## Rotate, delete, extract

All three are in the Pages menu and the right-click menu.

- **Rotate Pages Left** and **Right** turn the pages a quarter turn and save that with the file. This is the fix for a scan that came in sideways. The toolbar's Rotate button is Rotate Pages Right. (The View menu's Rotate View only changes how you're looking at it.)
- **Delete Pages** removes them.
- **Extract Pages to New Tab** copies the selection into a new, unsaved document and leaves the original alone. Save the new tab wherever you like.

## Crop and resize

**Pages > Crop Pages** trims pages down to the part you want, and can fit that part onto a label or sheet of a set size. It's also in the right-click menu.

The sheet shows the page with a box over it. When it opens, the box already hugs the page's content. Drag the box to move it, drag a corner or edge to resize it, or drag on the page to draw a new one. The arrow keys nudge it ([[⇧]] for bigger steps). **Fit to Content** snaps it back around everything on the page, and **Whole Page** takes the full page.

**Page size** decides how big the result is:

- **Same as the crop** makes each page exactly the size of the box.
- **4 × 6 in label**, **4 × 4 in label**, **A6**, **Letter**, or **A4** puts the crop on a page of that size, turned to match the crop. A crop that fits is centered at actual size. One that's bigger is shrunk to fit, along with its comments, markup, and [scale](/guides/measure), so measurements still read true. Clumsy remembers the size you picked last.

The crop applies to the selected pages, or choose **All pages** to crop every page the same way.

A shipping label from a marketplace is the classic case: a 4 × 6 label sitting in the corner of a letter-size page. Open Crop Pages, choose **4 × 6 in label**, and click **Crop**. Printed on a 4 × 6 label printer, it comes out at full size, and the print panel opens on the 4 × 6 paper for you.

> Cropping hides what's outside the box; it doesn't remove it. Someone with the right tool could still find it in the file. Drawing a shape over something doesn't remove it either. To get rid of what you cropped away, crop first, then use **File > Export Pages as Images** and **File > New PDF from Images**. The new file holds only what was inside the box, as pictures, so you lose selectable text, links, and form fields.

## Insert and combine

- **Pages > Insert Pages from File** ([[⌥⌘I]]) adds pages after the current one. Pick PDFs, images, or a mix, several at once.
- **Drag files onto the thumbnails** and they're inserted where you drop them.
- **File > Combine Files** joins several PDFs into one new document, in the order you picked them.

Images become one page each. Links and bookmarks inside the pages you bring in keep working.

## Page labels

Books number their front matter i, ii, iii and start again at 1. Appendices go A-1, A-2. PDFs can carry those labels, and Clumsy shows them in the page box.

**Pages > Page Labels** sets them. Choose a range of pages, a style (numbers, roman numerals, letters, or no number at all), an optional prefix like `A-`, and the number to start at. A preview shows the result before you apply it.

Labels follow their pages. Move chapter 3 ahead of chapter 2 and each page keeps the label it had.

## Page scale

**Pages > Set Scale** tells Clumsy a drawing's scale, such as 1/4" = 1'-0", so [measurements](/guides/measure) read in real feet and inches. Like other page edits, it can be undone.

## Undo

Every page edit can be undone with [[⌘Z]] and redone with [[⇧⌘Z]], going back 20 steps per document. Nothing touches the file on disk until you save.

## What deleting removes

When you delete a page and save, Clumsy rewrites the file without it. The page's text and images, its links, its form fields, its comments, and any bookmarks that pointed at it go with it. So do earlier versions of the document that some PDFs carry around inside them. Extracting pages works the same way: the new document leaves out what was on the others.

Images are the one thing to watch. Some PDFs share one list of images between all their pages, and Clumsy has to work out which ones the remaining pages still use. If it can't read part of a page that stayed, it keeps the images it isn't sure about and tells you **Images may remain**. In rare cases an image can stay behind without that message.

> Sharing something sensitive? Use **File > Export Pages as Images** on the pages you're keeping, then **File > New PDF from Images**. The new file holds only pictures of those pages, so nothing from a deleted page can come along. You lose selectable text, links, and form fields.

## Protected and signed files

Page edits work on password-protected PDFs. The file stays protected with the same password when you save.

They don't mix with digital signatures. Changing pages rewrites the document, which a signature exists to detect, so on a signed file Clumsy asks before going ahead.
