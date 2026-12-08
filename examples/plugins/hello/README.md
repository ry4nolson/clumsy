# Hello

The sample Clumsy plugin. It adds four commands that between them use every part of the plugin API a plugin can use without a server: the document's details, a message, a form, a bar on the document, a progress note, and the plugin's own storage.

Try it without packing: in Clumsy choose Plugins > Load Plugin from Folder… and pick this folder. After editing `main.js`, choose Plugins > Reload Plugins from Folders.

Pack it into `hello.clumsyplugin` with:

```bash
node scripts/pack-plugin.mjs examples/plugins/hello
```

See `docs/plugin-api.md` for the whole API.
