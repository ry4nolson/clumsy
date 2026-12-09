# Plugin phase 2 plan: documents from a service

Written 2026-12-09 against the `plugin-sign-in` branch (v0.31.0 plus phase 1b). Nothing here is built yet. It fills in the phase 2 sketch in `docs/plugin-plan.md`; `docs/plugin-api.md` is the reference for what already ships.

Phase 1 let a plugin send the open document somewhere. Phase 2 lets a plugin bring documents in: browse a service from inside Clumsy, open one as a tab, save changes back, and open one from a link on the service's site.

## What changes for a plugin

Three additions, all inside API version 1:

1. **Sources.** A plugin names a place documents come from. Clumsy shows its list in a sheet, opens what the person picks as a tab, and calls the plugin again on Save.
2. **Downloads by handle.** `clumsy.http.request` can keep a response body out of the sandbox, the way `document.content` already keeps uploads out.
3. **Links.** `clumsy://plugin/<id>/…` reaches a plugin's link handler, which can open a document from its source.

Sidebar panels are not in this phase (Decisions 7).

## Where things stand

- **Everything a plugin does happens inside a command the person ran.** `refusal` in `hostApi.ts` and `plugin_runs.rs` both hold that line. Sources and links have to fit it, not weaken it.
- **A command returns nothing.** `commands.register` handlers are called with a context and their result is dropped. Sources need answers back.
- **Responses enter the sandbox.** `http.request` returns `text()` and `json()`, capped at 8 MB. A drawing set can't come in that way and shouldn't.
- **Tabs already work without a path.** Overlay results and opened attachments are `openSource({ name, path: null, data })`. Save on one asks where to put it (`writePdfFor`).
- **Pathless tabs already survive moves and restarts** as bytes through the transfer stash (`TabTransfer`, `captureTab`).
- **A document's plugin key comes from its path** (`documentKey` in `plugins/documents.ts`), or the tab id when there's none.
- **No URL scheme.** `RunEvent::Opened` keeps only file URLs, and `launched_again` treats every argument as a path.

## Sources

### Manifest

```json
"permissions": ["sources", "auth", "ui"],
"contributes": {
  "sources": [{ "id": "docs", "title": "Example Docs" }]
}
```

At most 5 sources. `id` follows the command id rule. A plugin with sources needs `minClumsy` set to the release this ships in, since an older Clumsy refuses a permission name it doesn't know.

### Plugin side

```ts
clumsy.sources.register("docs", {
  list(request: { folder: string | null; query: string; cursor: string | null }): Promise<{
    items: Array<{ ref: string; name: string; detail?: string; folder?: boolean }>
    next?: string          // a cursor for Show More
    searchable?: boolean   // show a search field
  }>
  open(request: { ref: string }): Promise<{
    name: string           // the file name the tab shows
    content: BytesHandle   // from a request made with download: true
    version?: string       // whatever the plugin needs to notice a newer copy on save
    canSave?: boolean      // false: Save acts like Save As
  }>
  save?(request: { ref: string; version: string | null; content: BytesHandle; document: DocumentInfo }): Promise<{ version?: string } | { conflict: true }>
})

clumsy.sources.open(sourceId: string, ref: string): Promise<void>   // from a command or a link: open that document as a tab
```

- `ref` and `version` are the plugin's own strings, at most 500 characters. Clumsy stores them and hands them back, nothing more.
- Clumsy cleans what `list` returns before showing it: at most 200 items a page, names and details through `plainText` and cut at 200 characters, anything malformed dropped.
- `open` must return a PDF or a Markdown file. Clumsy checks the bytes (`%PDF-`, or valid UTF-8 with a `.md` name) and makes the name safe, like an attachment's.
- `save` gets a handle on what Save would write, the same bytes as `document.content`. It runs for one tab, and only for a tab this plugin opened.

### Handlers are runs

A source handler runs only because the person did something: opened the source's sheet, picked a document, pressed Save on a tab the plugin opened. Each of those starts a run, the same as a command does, with the same 10-minute budget, prompt limit, and Rust-side record (`plugin_run_started` with a kind). Inside one the plugin can sign in, make requests, and show a message. Nothing calls a handler on a timer or in the background.

The sheet holds one run open while it's up. Time the sheet waits on the person doesn't count, the same as a prompt.

### Downloads by handle

```ts
const response = await clumsy.http.request({ url, auth: true, download: true })
response.content   // { id, size, sha256, type }, in place of text() and json()
```

- Rust streams the body into a per-plugin store (`plugin_blobs.rs`), at most 512 MB a download and 1 GB held per plugin, and returns the handle.
- A handle can be returned from `open`, or sent as a request body. It's dropped when the run ends.
- The page takes the bytes from Rust once, when the tab opens, like `take_transfer`.

### Opening

- **File > Open From** is a submenu with one entry per source, "Example Docs (plugin)…". It isn't there when no plugin has a source.
- The Start tab gets the same entries under the recent files.
- The Command Palette gets "Open from Example Docs (plugin)…".
- All three open `SourceSheet`: the list, a search field when the source is searchable, folders you step into with a way back, Show More when there's a cursor, and Open. Rows are text only.
- Opening a `ref` that's already open in this window goes to its tab.

### The tab

A remote tab is a `DocTab` or `MarkdownDocTab` with `path: null` and a new field:

```ts
remote?: { pluginId: string; source: string; ref: string; version: string | null; canSave: boolean; from: string }   // from: the source's title
```

- The tab's tooltip says "From Example Docs (plugin)", and the tab strip shows a small mark, as it does for a locked file.
- Its plugin key is made from the plugin id, the source, and the `ref` in place of a path, so a bar or stored note follows the document across launches. Only the plugin that opened it gets that key and sees `document.remote: { source, ref }`. Another plugin sees an ordinary unsaved tab.
- `document.fingerprint` has no answer for it, as for any tab without a file.
- It isn't added to recent files, and nothing polls the service for changes (Decisions 5).

### Saving

- **Save** on a remote tab whose plugin has `save` and said `canSave`: Clumsy settles the tab, takes the bytes Save would write, starts a run, and calls `save`. On `{ version }` the tab is marked saved and keeps the new version. A thrown error is shown and the tab stays edited.
- **A conflict** (`{ conflict: true }`) asks natively: "This document changed in Example Docs since you opened it." with Save a Copy… and Cancel. There's no overwrite (Decisions 3).
- **Save without `save` or `canSave`** acts like Save As, the same fallback a read-only file gets.
- **Save As** writes a file. The tab then has a path, loses `remote`, and is an ordinary local tab (Decisions 4).
- **Save All** includes remote tabs that can save.
- A protected tab saves encrypted, as it does to disk.
- Anything that rewrites the document still works: page edits, Compress, OCR. They change the tab's bytes, not where it saves.

### Moves, restarts, and a missing plugin

- `TabTransfer` gains `remote`. Moving a remote tab to another window and Restart Now carry it with the bytes, and `modified` says whether it had edits, so an untouched remote tab doesn't come back reading as edited.
- `session.rs` keeps `remote` only for a plugin that's installed and enabled when the session is read.
- If the plugin is gone, turned off, or no longer has that source, the tab is an ordinary unsaved tab and Save asks where to put it. Nothing is lost.
- Two windows can hold the same remote document. The version check on save is what stops one overwriting the other.

## Links

### The address

`clumsy://plugin/<pluginId>/<path>?<query>`

- Rust parses it (`plugin_links.rs`) and drops anything that isn't exactly that shape: a valid plugin id, a path of at most 200 characters, a query of at most 2,000.
- The plugin must be installed, enabled, hold the `links` permission, and have registered a handler.

### What a link may do

Any web page can show a `clumsy://` link, and a browser will follow one with a single click. So a link run is the most limited kind of run:

- Requests are `GET` only.
- `document.content`, `storage.set`, `ui.form`, and `openExternal` are refused.
- It can call `clumsy.sources.open`, sign in, and show a message.
- One link run at a time per plugin, at most 10 a minute. Extra links are dropped.

The first link for a plugin asks natively, from Rust: "Open links from Example Docs (plugin) in Clumsy?" Allow or Don't Allow, remembered in `plugins/state.json` and shown in Manage Plugins, where it can be turned off (Decisions 6).

```ts
clumsy.links.register(async ({ path, query }) => {
  if (path === "open" && query.id) {
    await clumsy.sources.open("docs", query.id)
  }
})
```

`query` is a map of the first value of each name.

### Registering the scheme

`tauri-plugin-deep-link`, desktop only.

- **macOS:** the scheme goes in the bundle config, so it works only from an installed app. Links arrive as `RunEvent::Opened`, which today throws away everything but file URLs.
- **Windows:** the installer registers it, and Clumsy registers it again at launch. A link starts a second copy, and single-instance hands its arguments to the running one, so `launched_again` has to pull `clumsy:` arguments out before `launch_paths` treats them as files.
- **Linux:** the `.deb` and `.rpm` desktop entry gains `x-scheme-handler/clumsy`. The AppImage has no desktop entry, so links don't reach it.
- A link opens in the last focused document window, which comes to the front, like a file opened from Finder.
- With plugins off (safe start) links are dropped.

## Permissions

| Name | Lets the plugin | Install wording |
| --- | --- | --- |
| `sources` | List documents from its hosts, open them as tabs, and save those tabs back | Open documents from *host* in Clumsy, and save them back |
| `links` | Be opened by `clumsy://` links | Open documents when you follow a link from *host* |

`grant_lines` in `plugin_package.rs` gets a line for each, so neither is gained silently on an update.

## Code

- `src/lib/plugins/manifest.ts`: `contributes.sources`, the two permissions. `hostApi.ts`: `sources.register`, `links.register` (sandbox), `sources.open`, and a `link` flag on the methods a link run may use.
- `src/lib/plugins/bootstrap.ts`, `workerMain.ts`, `sandbox.ts`: handlers that return a value, called by name with JSON in and JSON out.
- `src/lib/plugins/host.ts`, `runScope.ts`: run kinds (`command`, `source`, `save`, `link`) and what each allows.
- `src/lib/plugins/sources.ts` (new, pure, tested): cleaning a list result, checking an opened document, the remote key.
- `src/lib/tabs.ts`, `documentWindows.ts`: `remote` on file tabs and on `TabTransfer`.
- `src/hooks/usePlugins.ts`, a new `usePluginSources.ts`: the sheet's state, opening, and saving.
- `src/hooks/useSaveDocument.ts`: Save and Save All for a remote tab, ahead of the path branch.
- `src/components/SourceSheet.tsx`, `Welcome.tsx`, `TabStrip.tsx`.
- `src/lib/commands.ts`, `menu.ts`: the generated Open From submenu and palette entries, on the same lane as plugin commands.
- Rust: `plugin_hosts.rs` (the `localhost` allowance for folder plugins), `plugin_blobs.rs`, `download` in `plugin_http.rs`, run kinds in `plugin_runs.rs`, `plugin_links.rs`, the link approval in `plugins.rs`, `remote` in `session.rs`, and the `clumsy:` branches in `lib.rs`.
- `tauri.conf.json` and `capabilities/default.json`: the deep-link plugin and its scheme.
- `docs/plugin-api.md`, `types/clumsy-plugin.d.ts`, `examples/plugins/`, `web/content/guides/plugins.md`, `AGENTS.md`.

## A second sample plugin

`examples/plugins/shelf`: a source over a small static service, so sources can be tried without any real one. `scripts/shelf-server.mjs` serves a handful of PDFs from a folder with list, get, and put, and keeps a version number per file so a conflict can be made on purpose. The plugin registers the source and a link handler. The server runs on `localhost`, which a plugin can't name today (hosts are HTTPS names with no port), so this sample depends on Decisions 9.

## Tests (Linux container)

- Manifest: sources parsed and capped, bad ids refused, `sources` and `links` known.
- List cleaning: too many items, hidden characters, long names, a missing `ref`, a folder with no name.
- Opened document checks: not a PDF, a Markdown name with bytes that aren't UTF-8, an unsafe name.
- Run kinds: a `link` run refuses `POST`, `document.content`, `storage.set`, and `ui.form`. A handler called with no run is refused.
- Remote key: stable for the same plugin, source, and `ref`; different for another plugin.
- Tab model: Save As drops `remote`; a transfer keeps it; a restore with the plugin missing drops it.
- Save routing: a remote tab that can save calls the plugin; one that can't goes to Save As; a conflict ends in Save a Copy or nothing.
- Sandbox: a handler's return value crosses, a thrown error crosses with its message, a handler that never returns is interrupted.
- Rust: link parsing (wrong host, bad id, long path, odd characters), the link rate limit, blob caps, a blob taken twice, a download to a host off the list, `launch_paths` leaving `clumsy:` arguments alone.

## Mac and Windows checklist

- Open From lists the sample source; search, folders, and Show More work; a document opens as a tab with its mark and tooltip.
- Edit and Save: the server has the new bytes and the tab reads as saved. Change the file on the server, edit, Save: the conflict question, and Save a Copy writes a local file.
- Save As a remote tab, then Save: it writes the file, not the service.
- Move a remote tab to a new window and save it there. Restart Now with a remote tab open, edited and not.
- Turn the plugin off with a remote tab open: Save asks where to put it.
- Click a `clumsy://` link in a browser with Clumsy closed, and with it open: the approval once, then the document. A link for a plugin that isn't installed does nothing.
- A link from a page that tries ten at once opens one document.
- Windows: the link works after a fresh install, and from a second user account.

## Phases

**2a, sources.** Downloads by handle, handlers with answers, run kinds, Open From and the sheet, remote tabs, Save and Save As, moves and restarts. The shelf sample.

**2b, links.** The scheme on each platform, `plugin_links.rs`, the approval, link runs. Shipped after 2a, since a link is only useful once a source can open something.

## Decisions (leans, 2026-12-09)

1. **A source handler is a run the person started,** not a background call. Lean: yes. It keeps the rule phase 1 shipped with, and costs nothing a source needs.
2. **One `sources` permission** covers listing, opening, and saving back the plugin's own documents, apart from `document.send`. Lean: yes. A plugin that only round-trips its own documents shouldn't need leave to send every open file.
3. **A save conflict offers Save a Copy or Cancel, never overwrite.** Lean: yes. Overwriting someone else's version is the one mistake here that can't be undone.
4. **Save As cuts the tie.** The tab becomes a local file. Lean: yes.
5. **Remote tabs stay out of recent files and aren't watched for changes.** Lean: yes for this phase. The version check on save covers the risk, and both can be added later.
6. **Links ask once per plugin, and a link run can only read.** Lean: yes. Asking every time would train people to click Allow, and read-only is what makes asking once safe.
7. **No sidebar panels in phase 2.** Lean: yes. A bar already shows a document's status, and the source sheet is the browse view. Build panels when a plugin needs something neither can show.
8. **2a and 2b ship separately.** Lean: yes.
9. **A plugin loaded from a folder may name `localhost` with a port, over plain http.** Lean: yes. Without it nobody can develop a source against a service running on their own machine, the sample can't exist, and the only way to test is a deployed server. It applies only to Load Plugin from Folder, never to an installed package; the confirmation says the plugin talks to a program on this computer; and sign-in tokens still go only to `auth.hosts`.

## Done when

2a: merged with the four checks and the checklist on Mac and Windows, the shelf sample in the repo, and `docs/plugin-api.md` and the plugins guide updated.

2b: a link in a browser opens a document from the sample source on Mac and Windows, from a cold start and with Clumsy running.
