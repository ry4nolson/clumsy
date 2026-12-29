{{mac: Three ways}}{{win: Ways}} to get a document out of Clumsy in a different shape.

## Compress

**File > Compress** makes a PDF smaller by shrinking the images inside it. It's built for scans and photo-heavy files, where the images are nearly all of the size.

The sheet starts working as soon as it opens and shows the size before and after. There are three levels:

| Level | Images at | Good for |
| --- | --- | --- |
| High quality | 200 dpi | Still fine for printing |
| Balanced | 150 dpi | Email and reading on screen |
| Smallest | 96 dpi | When size is all that matters. Small print in scans may get hard to read |

Switch levels to see what each would save. Nothing changes until you press **Compress**, and after that [[⌘Z]] puts the original back. The file on disk isn't touched until you save.

It's careful about what it changes. Text and line art stay exactly as sharp, because they aren't images. An image is only scaled down if it has more resolution than the level calls for at the size it's drawn on the page, and it's only replaced if the new version is meaningfully smaller.

If a file is already about as small as it's going to get, Clumsy says so rather than handing you a 1% saving.

## Export pages as images

**File > Export Pages as Images** turns pages into PNG or JPEG files.

- **Pages**: all of them, the current page, the pages you've selected in the thumbnails, or a range you type. Ranges look like `1-3, 5, 8-`, where `8-` means page 8 to the end.
- **Format**: PNG for crisp text and anything with flat color, JPEG for photos. JPEG has a quality slider.
- **Resolution**: 72, 150, or 300 dpi. The sheet shows the pixel size you'll get.

One page goes through a normal save dialog. Several go into a folder you choose, named like `Report - page 01.png`, numbered so they sort correctly.

Your unsaved markup and form answers are in the images. If any of the files already exist, Clumsy asks once before replacing anything.

::: mac
## Print

[[⌘P]] or the printer button next to Save prints the document. **Pages > Print Selected Pages** prints only the thumbnails you've selected, and it's in the right-click menu too.

What comes out is what Save would write: the pages, your markup, your form answers, sticky notes. You don't need to save first. What doesn't print is anything that's only on your screen: find highlights, comparison marks, and dark pages.

Pages print at actual size whenever they fit the paper, and are scaled down only when they don't. A Letter page on Letter paper comes out at 100%, not shrunk to clear the printer's margins.

The print panel starts on the paper that matches the first page when the printer offers one, so a 4 × 6 label opens on 4 × 6 paper and a landscape page opens turned. When the printer has nothing that size, the panel keeps the paper you used last. Picking a different printer in the panel doesn't choose the paper again, so check **Paper Size** after switching.

The print panel's **PDF** button saves a copy instead of printing, with your markup baked in.

Markdown files print too, from the rendered view, on a light background whatever your theme. To turn one into a PDF, use [Export as PDF](/guides/markdown#saving-as-a-pdf).
:::

::: win
## Print

[[⌘P]] or the printer button next to Save prints the document. **Pages > Print Selected Pages** prints only the thumbnails you've selected, and it's in the right-click menu too.

What comes out is what Save would write: the pages, your markup, your form answers, sticky notes. You don't need to save first. What doesn't print is anything that's only on your screen: find highlights, comparison marks, and dark pages.

The print preview lets you pick the printer, paper, pages, and scale. To fit a page to the paper or print it at actual size, open **More settings** and choose under **Scale**.

Choose **Microsoft Print to PDF** or **Save as PDF** as the printer to save a copy instead of printing, with your markup baked in.

Markdown files print too, from the rendered view, on a light background whatever your theme. To turn one into a PDF, use [Export as PDF](/guides/markdown#saving-as-a-pdf).
:::

## Print a poster

**File > Print Poster** prints one page across several sheets of ordinary paper, which you trim and tape into one big one. It's in the right-click menu on a page too. It uses the current page, or the pages you've selected in the thumbnails, and **Pages** in the sheet switches to the whole document.

Pick how big it should be under **Size**: sheets across, sheets down, finished width, finished height, or a scale. For a drawing that's too big for your printer, use a scale of 100% and it comes out at its true size.

The preview shows where every sheet lands, with the overlaps shaded. Click a sheet to leave it out. If one sheet jams or smears, press **Include None**, click that sheet, and print only it.

- **Paper**: a standard size or **Custom**. **Auto** picks the direction for you: whichever takes fewer sheets, or the page's own direction when you size by sheet count.
- **Overlap**: how much neighboring sheets share, so there's something to tape to and a crooked cut doesn't show.
- **Margin**: the edge your printer can't reach. If the outer edges come out clipped, make it bigger. Set it to 0 only for a borderless printer.
- **Position**: center the page on the sheets, or start at the top left so the spare paper is all on one side.
- **Cut marks**: trim along the solid marks, then lay that edge on the dashed marks of the sheet before it.
- **Sheet numbers**: the number, row, and column, printed in the top margin.
- **Assembly guide**: an extra first sheet with a small picture of the whole poster and its numbers.
- **Skip blank sheets**: leaves out sheets with nothing on them. Click one in the preview to print it anyway.
- **Only split pages bigger than the paper**: with several pages, the ones that already fit print whole on one sheet.

Your markup and form answers are on the poster, saved or not. **Open as PDF** puts the sheets in a new tab instead of printing them, to check first or to send to someone else.

Keep the scale at 100% or actual size in the print {{mac: panel}}{{win: preview}}, or the sheets won't line up at the size you chose.
