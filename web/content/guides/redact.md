Putting a black rectangle over a name hides it from a person and nobody else. The text is still in the file, and anyone can copy it out. Clumsy's **Redact** takes out what's under the box, then draws the box.

## Redact something

1. Choose **Tools > Redact**. A bar opens across the top of the document.
2. Drag a box over what should go. Draw as many as you like, on any page. They show as red outlines until you apply them.
3. Pick **Black Box** or **Blur**.
4. Press **Redact**.
5. Read the report, then save. Use **Save As** to keep the original too.

Point at a box and press its × to remove it, or press **Clear** to remove them all. Until you press **Redact**, nothing has changed, and Clumsy asks before saving a file with boxes still waiting.

Already have the words selected? Right-click them and choose **Redact Selected Text**.

## Find every copy

Type a name into **Box every…** and press [[Enter]]. Clumsy puts a box on each match, on every page. The arrows on the bar step through the pages that have boxes, so you can check them before you redact.

**Find a kind** does the same for things that have a shape rather than a spelling:

- Email addresses
- Phone numbers
- Social Security numbers
- Card numbers. The digits have to pass the checksum real card numbers use, so most long part numbers are left out.

These are good at finding the usual formats and can miss odd ones. Look the pages over yourself.

> A scan is a picture, so there's no text to find in it. Run **File > Recognize Text (OCR)** first, or draw the boxes by hand.

## Black box or blur

Both remove the same things. The blur is drawn from random noise, tinted to match the page around it. It isn't made from what was there, so nobody can sharpen it back into words.

## What gets removed

- Text under the box, including the invisible text on a recognized scan.
- The covered part of pictures and scans, down to the pixels.
- Lines and shapes, cut at the edge of the box.
- Comments, links, and form fields the box touches.
- The whole document's hidden information: title, author, the program that made it, and stored page previews.

Clumsy then opens the result and checks that nothing is left under any box before it gives it to you.

Some pages are built in a way that can't be taken apart safely. Clumsy asks before turning one of those into a picture with the covered parts gone. It looks the same, but its text can't be selected until you run Recognize Text on it.

## Read the report

The report lists places that still have the same words: other pages, bookmarks, comments, form fields, scripts, and links. Clumsy tells you about those and leaves them alone. It also says when the PDF has files attached, which it doesn't look inside.

## Good to know

- A redaction can be undone with [[⌘Z]] until you save. After that it's final, so an undo can't put the words back into a file you've already redacted. Use **Save As** if you want to keep the original.
- The size of a box gives away roughly how long the words were. Draw it wider if that matters.
- On a scan, cover a little past the edge of the ink when you draw a box. Boxes from a search do that themselves, and they always take the whole word.
- Text recognition misreads words now and then, and a search misses those. Clumsy warns you when some of the pages you searched are scans. Look those over and draw the boxes it skipped.
- Redacting a digitally signed PDF removes the signatures. Clumsy asks first.
