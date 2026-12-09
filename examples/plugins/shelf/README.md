# Shelf

The sample Clumsy source plugin. It adds File > Open From > Shelf (plugin)…, which lists the PDF and Markdown files in a folder served by a small program on this computer, opens them as tabs, and saves them back.

Start the server on a folder of documents:

```bash
node scripts/shelf-server.mjs ~/Documents/shelf
```

Then in Clumsy choose Plugins > Load Plugin from Folder… and pick this folder. A plugin may only talk to a program on this computer (`localhost` with a port) when it's loaded from a folder; a packed `.clumsyplugin` that names one is refused.

To see a conflict, open a document from the shelf, change the same file on disk, then edit and save in Clumsy: the server answers 409, the plugin returns `{ conflict: true }`, and Clumsy offers Save a Copy instead of replacing the newer version.

It also handles links. With an installed Clumsy, open `clumsy://plugin/app.getclumsy.shelf/open?ref=Plan.pdf` (any file name the server lists) from a browser or with `open` in a terminal. Clumsy asks once whether to open links from Shelf, then opens the document.

See `docs/plugin-api.md` for the whole API.
