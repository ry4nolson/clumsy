# Plugin plan

Written 2026-12-08 against v0.30.0. Phase 1a shipped in v0.31.0; phase 1b's sign-in (`oauth-pkce` and `password`) is built, and the FSG Docs plugin's Send for Signing is not. Revised the same day after reading FSG Docs' own code: what the first plugin does, two more API calls it needs, and where sign-in stands.

What started it: a request for plugin support, with an FSG-only plugin that sends the open document to FSG Docs for signing. Decided the same day: the widest audience for writing plugins is FSG's developers, and the first version is real scripted plugins, not just links or config files. Past "send for signing", the FSG plugin should later let you browse FSG Docs from inside Clumsy and let FSG Docs open a document in Clumsy.

## What a plugin is

A small package: a manifest and one JavaScript file. The manifest says what the plugin adds (commands first, panels and document sources later) and what it may touch. The JavaScript runs in a sandbox with no browser, no files, and no network of its own. Everything it does goes through an API Clumsy hands it, and every call is checked against the manifest.

Three rules the rest follows from:

1. **Nothing FSG-specific goes in Clumsy.** The FSG plugin lives in FSG's own repo. Clumsy's repo gets the runtime, the API contract, and a sample plugin.
2. **A plugin never holds what it doesn't need.** Sign-in tokens stay in Rust and the OS credential store. Document bytes move by handle, so a plugin can send a document without the bytes ever entering its sandbox.
3. **The API is small and grows by demand.** Version 1 has what the first plugin needs and nothing else. Every method added is a promise to keep.

## Where things stand

What in the code helps, and what's in the way:

- **The CSP blocks third-party code today**, which is the right starting point. `frame-src 'none'`, `script-src 'self' 'wasm-unsafe-eval'`, and `connect-src` lists only IPC, `formask`, and two GitHub hosts. So plugin code can't be loaded as a script or an iframe, and can't reach a server from the webview. Workers from `blob:` and WebAssembly are allowed.
- **File access is an allowlist in Rust** (`files.rs`). The webview only reads and writes paths Rust handed out. Plugins must not widen that.
- **Commands are a static table.** `CommandId` is a closed union in `commands.ts`, and the tests require every menu command to be placed exactly once in `menuLayout`. There's already a second lane for generated entries: the palette's per-tool commands and the context menu's `saved:<id>` rows.
- **Sidebar tabs are a closed union** (`SidebarTab` in `Sidebar.tsx`).
- **Clumsy has no URL scheme.** `RunEvent::Opened` in `lib.rs` keeps only file URLs. Windows and Linux already run `tauri-plugin-single-instance`.
- **QuickJS already ships**, but only as pdf.js's `pdf.sandbox.mjs`, which is built around the form-scripting API and isn't a general runtime. What carries over is the pattern in `scripting.worker.ts`: one worker per document, a ping watchdog that kills a script that never returns, and a cap on prompts.
- **`reqwest` is a macOS-only dependency** (digital signatures). A plugin that talks to a server needs it on Windows and Linux too.
- **Tabs already open from raw bytes.** `PdfSource.path` can be `null`, and overlay results open as unsaved tabs with `carriedChanges`.
- **`.clumsytools` is the install precedent:** a file you drop on a window, sorted by extension, confirmed, read through its own Rust commands with a size cap.

## How other apps do it

- **VS Code.** A manifest declares contribution points (commands, menus, views) and activation events, so the app knows what an extension adds without running it, and only starts it when needed. Extensions run in a separate host process. Taken: declarative contributions and lazy activation.
- **Figma.** Plugin logic runs in QuickJS compiled to WebAssembly, and plugin UI runs in an iframe. They shipped a Realms-based sandbox first, had escapes reported, and moved to QuickJS. Taken: QuickJS for logic.
- **Obsidian.** No sandbox. A plugin inherits everything the app can do, and the only control is Restricted mode, which turns all community plugins off. Taken: the off switch. Not the model.
- **Acrobat.** C/C++ plug-ins, folder-level JavaScript with trusted functions, and interapplication communication. Nothing taken.
- **Bluebeam bFX.** A website generates a small file, Revu downloads the PDFs it names, and saving posts the markups back to the site. This is the document-management integration FSG's users sit next to already. Taken: remote-backed documents with save-back (phase 2's document sources).
- **WOPI.** The host issues an access token the editor passes back without understanding it, and the editor needs three calls: file info, get file, put file. Taken: that three-call shape for document sources.
- **Tauri.** Its own plugins are Rust, compiled in. The isolation pattern is a gatekeeper for IPC messages, not a plugin host. `tauri-plugin-deep-link` registers URL schemes: on macOS they come from the bundle config, and Windows and Linux need the single-instance plugin so a second launch hands its URL to the running copy.

## Design

### Package and install

- A plugin is a `.clumsyplugin` file: a zip holding `manifest.json`, `main.js`, and optionally `icon.svg` and `README.md`.
- Install by dropping it on a window or with Plugins > Install Plugin…. Rust unpacks it into `<app data>/plugins/<id>/` after checking: 2 MB cap, only those file names, no nested paths, a valid id, and an `api` version this Clumsy speaks.
- A native confirmation comes from Rust (like `confirm_replace`), so the page can't fake it. It names the plugin and publisher and lists what it may do in plain words: "Send your open documents to docs.fsg.example", "Sign in to docs.fsg.example", "Add commands to the Plugins menu".
- Updating is installing a newer file. If the new version asks for more permissions or hosts, the confirmation shows only what changed.
- For plugin authors: Plugins > Load Plugin Folder… runs an unpacked folder, with a Reload Plugins command.

### Manifest

```json
{
  "id": "com.fsg.docs",
  "name": "FSG Docs",
  "version": "0.1.0",
  "publisher": "Facility Solutions Group",
  "api": 1,
  "minClumsy": "0.32.0",
  "main": "main.js",
  "permissions": ["document.read", "document.fingerprint", "document.send", "ui", "storage", "auth"],
  "hosts": ["api.fsg.example", "docs.fsg.example"],
  "auth": {
    "kind": "oauth-pkce",
    "authorizeUrl": "https://id.fsg.example/oauth/authorize",
    "tokenUrl": "https://id.fsg.example/oauth/token",
    "clientId": "clumsy",
    "scopes": ["documents.write"]
  },
  "contributes": {
    "commands": [
      { "id": "checkCopy", "title": "Check This Copy with FSG Docs", "menus": ["plugins", "tab"], "when": "pdf" },
      { "id": "sendForSigning", "title": "Send to FSG Docs for Signing…", "menus": ["plugins", "tab", "document"], "when": "pdf" }
    ]
  }
}
```

Parsed by a cleaner like the tool chest's: unknown keys dropped, bad values refused with a readable reason.

The addresses in the `auth` block are placeholders. See Network and sign-in for the kinds.

### Runtime

- One module worker per enabled plugin (`src/workers/plugin.worker.ts`), holding a QuickJS runtime from `quickjs-emscripten` (MIT; the release wasm build is about 650 KB unpacked). It loads the first time any plugin activates, so Clumsy with no plugins pays nothing.
- **Lazy activation.** Commands appear in menus from the manifest alone. The worker starts the first time one runs (later: on a URL or a document-source call).
- **Limits.** 64 MB of memory and a stack cap set on the QuickJS runtime, an interrupt handler for a command that spins, and the form-scripting watchdog on top: a ping every 2 seconds, and after four misses the worker is terminated, the plugin is turned off until re-enabled, and a native message says so.
- **Async.** Host functions return promises. The worker resumes QuickJS's pending jobs when a host call settles.
- **Debugging.** There are no dev tools inside QuickJS. `console.log` and uncaught errors (with the plugin's own line numbers) go to a per-plugin log shown in the Plugins sheet. This has to be good or FSG's developers will hate writing plugins.
- **Why not a plain worker.** A worker made from the app's page shares its origin, so plugin code could open the app's IndexedDB (the OCR models live there), call `fetch` on whatever the CSP allows, and ask `formask` questions. Whatever it can reach becomes API nobody designed. Inside QuickJS the plugin can reach exactly what's handed to it.

### Host API, version 1

```ts
// commands
clumsy.commands.register(id: string, run: (ctx: { document: DocumentInfo | null }) => Promise<void> | void): void

// the document the command was run on
type DocumentInfo = {
  key: string; name: string; kind: "pdf" | "markdown"; pageCount: number; edited: boolean
  signed: boolean; protected: boolean; hasForm: boolean; hasAttachments: boolean; hasScripts: boolean
}
type BytesHandle = { id: string; size: number; sha256: string }
clumsy.document.content(key: string): Promise<BytesHandle>   // needs document.send; what Save would write, unsaved markup included
clumsy.document.fingerprint(key: string): Promise<string>    // needs document.fingerprint; SHA-256 of the file as it is on disk, hex; an unsaved tab has none

// small things a sandbox doesn't have
clumsy.wait(ms: number): Promise<void>      // for polling a service that checks an upload before accepting it
clumsy.randomId(): string                   // for retry-safe request keys

// network, through Rust
clumsy.http.request(options: {
  url: string                      // https, host must be in the manifest's hosts
  method?: "GET" | "POST" | "PUT" | "PATCH" | "DELETE"
  headers?: Record<string, string>
  auth?: boolean                   // Rust attaches the signed-in token
  body?: string | { json: unknown } | BytesHandle | { multipart: Array<{ name: string; value: string } | { name: string; file: BytesHandle; filename: string }> }
}): Promise<{ status: number; headers: Record<string, string>; text(): string; json(): unknown }>

// sign-in
clumsy.auth.status(): Promise<"signedIn" | "signedOut">
clumsy.auth.signIn(): Promise<void>
clumsy.auth.signOut(): Promise<void>

// interface
clumsy.ui.message(text: string): Promise<void>
clumsy.ui.confirm(text: string, action: string): Promise<boolean>
clumsy.ui.form(spec: FormSpec): Promise<Record<string, unknown> | null>   // null when cancelled
clumsy.ui.progress(label: string): { done(): void }
clumsy.ui.bar(key: string, bar: { text: string; actions?: Array<{ title: string; command: string }> } | null): void

// the plugin's own settings and notes
clumsy.storage.get(name: string): Promise<unknown>
clumsy.storage.set(name: string, value: unknown): Promise<void>

clumsy.openExternal(url: string): Promise<void>   // https, the plugin's hosts only
```

- `DocumentInfo.key` is an opaque id that stays the same for a file across launches. A plugin never sees a path.
- `BytesHandle` is an id with a size and a digest. The bytes stay in the page and go to Rust over the existing chunked upload path (`uploads.rs`), so a 200 MB drawing set never passes through QuickJS. The size lets a plugin refuse a file its service won't take before uploading it.
- `DocumentInfo` carries what a strict service refuses (a password, a form, attachments, scripts, an earlier digital signature, too many pages), so the plugin can say why in plain words instead of uploading and relaying an error. Clumsy already knows all of these for its own menus.
- `fingerprint` hashes the saved file, not what Save would write, because the question it answers is "is this exact file one the service knows". A tab with unsaved edits gets asked to save first.
- `ui.form` takes a description, not HTML: text, email, multiline, select, checkbox, and a repeating row group (for signers). Clumsy draws it as one of its own sheets, in the current theme.
- Prompts (`message`, `confirm`, `form`) only work while a command the user ran is in flight. Anything else may only set a bar. Same idea as a form script's Print and Save As working only after a click.

### Permissions

| Permission | Lets the plugin | Install wording |
| --- | --- | --- |
| `document.read` | See the name, page count, and state of the document a command ran on | Read the names of your open documents |
| `document.fingerprint` | Get a document's SHA-256 digest and send it to its hosts | Send a fingerprint of your open documents to *host* |
| `document.send` | Get a handle to a document's content and send it to its hosts | Send your open documents to *host* |
| `auth` | Start sign-in and make signed-in requests | Sign in to *host* |
| `ui` | Show messages, forms, and a bar over a document | Show messages and forms |
| `storage` | Keep up to 1 MB of its own data | (not shown) |

`hosts` is its own list: https only, exact host names, no wildcards in version 1. Later phases add `document.open`, `document.save`, `markups.read`, `markups.write`, `panel`, and `url`.

### Contributions

- **Commands** in version 1. A command id inside Clumsy is `plugin:<pluginId>/<id>`, on the generated lane next to the palette's per-tool entries: not in `menuLayout`, not in the `CommandId` union.
- Placement: `plugins` (a section of the new Plugins menu), `tab` (the tab menu), `document` (the right-click menu). All plugin commands are in the Command Palette.
- `when` is `pdf`, `markdown`, `any` (a document tab), or `always`.
- No keyboard shortcuts from manifests in version 1, so a plugin can't collide with Clumsy's or another plugin's.
- Later: `documentSources`, `panels` (a sidebar tab drawn from a list description), `urlHandler`, and `settings`.

### Network and sign-in (Rust)

- `plugin_http.rs`: `reqwest` moves to all desktop targets. Each request is checked against the calling plugin's approved hosts in Rust, not in the page. Https only, redirects followed only to approved hosts, a timeout, and a response size cap.
- `plugin_auth.rs`: sign-in happens in the system browser and comes back to a loopback address (`http://127.0.0.1:<port>/callback`), so phase 1 needs no URL scheme. Tokens go in the OS credential store (Keychain, Windows Credential Manager, Secret Service) under the plugin's id, and refresh happens in Rust. With `auth: true` on a request, Rust adds the header. Plugin code can't read the token.
- Sign-in kinds, built as plugins need them: `oauth-pkce` (the standard for desktop apps, RFC 8252: the system browser, an authorization code with PKCE, a loopback redirect, then an access token and a refresh token), `password` (a user name and password exchanged at the service's token address for a token), `browser-token` (a page on the service's own site, where the person is already signed in, hands a token to the loopback address; a single-use token is used and thrown away, never stored), `api-key` (pasted once into a native prompt), or none.
- With `oauth-pkce` nothing is typed into Clumsy. The refresh token goes in the OS credential store and Rust renews the access token on its own, so people sign in once. Clumsy is a public client: it holds no secret, which is what PKCE is for. The loopback listener takes one request, checks `state`, and closes.
- The `password` prompt is native, drawn by Rust, and names the host it will send to. The password goes to the manifest's token address on an approved host over https and nowhere else: not to plugin code, not to the page, not to disk. Only the token is kept, and when it expires Clumsy asks again.
- **Where the first plugin stands.** FSG Docs' web app signs in through the browser, and a desktop app can't use a browser's sign-in, so Clumsy needs a credential of its own. Decisions 11 has three ways to get one. Clumsy must not borrow the browser's cookie or pose as the web app to get around any of them. The details are in the project's private notes.
- The webview's CSP doesn't change.

### Document sources and remote tabs (phase 2)

The bFX and WOPI shape. A plugin with `documentSources` implements three calls:

```ts
list(folder: string | null): Promise<Array<{ ref: string; name: string; folder?: boolean; detail?: string }>>
open(ref: string): Promise<{ name: string; content: BytesHandle; version: string }>
save(ref: string, content: BytesHandle, version: string): Promise<{ version: string } | { conflict: true }>
```

- File > Open From > FSG Docs…, and a section on the Start tab, list what `list` returns.
- An opened document is a tab with `path: null` and a new `source: { pluginId, ref, version }`. Save calls the plugin's `save`. Save As writes to disk and drops the source.
- A conflict goes through the same flow as `CHANGED_ON_DISK`.
- Restart sessions keep the source with the tab. If the plugin is gone, it comes back as an ordinary unsaved tab.

### Opening from a link (phase 2)

- `clumsy://plugin/<pluginId>/<route>?<query>`, through `tauri-plugin-deep-link`.
- A link only reaches a plugin that is installed, enabled, and declares `urlHandler`. The first link for a plugin asks: "Open this from FSG Docs?" The handler still can only talk to its approved hosts.
- There is no general `clumsy://open?url=…`. Any web page can produce a `clumsy://` link, so a link must never be able to make Clumsy fetch an arbitrary address with someone's sign-in.
- macOS takes the scheme from the bundle config. Windows registers it in the installer and gets the link through single-instance, which is already there.

### Managing plugins

- Plugins > Manage Plugins… opens a sheet: each plugin with its version, publisher, permissions, hosts, sign-in state, on/off switch, log, and Remove.
- **Safe start.** Holding Shift at launch, or `--no-plugins`, starts with every plugin off. If the last launch with plugins on never finished starting, the next one starts with them off and says so.
- Off on Android and iOS in version 1 (`needsDesktop`). iOS store rules on downloaded code need reading before that changes.

### Versioning

- `api: 1` in the manifest. Within version 1 the API only gains things. A breaking change is version 2, with both served for a while.
- `tests/pluginApi.test.ts` snapshots the API surface, like `pdfjsContract.test.ts`, so a refactor can't change it quietly.
- `docs/plugin-api.md` is the contract. `types/clumsy-plugin.d.ts` gives plugin authors types. `examples/plugins/hello/` is the sample.

## The first plugin: FSG Docs

Lives in FSG's repo. It's the reason for every API above, so it gets written alongside phase 1. FSG Docs is FSG's own signing service: upload a PDF, place fields, people sign, and a completed copy comes back. Its routes and limits are in the project's private notes, not here.

**Check This Copy** needs no sign-in, so it ships first.

1. Plugins > Check This Copy with FSG Docs.
2. The plugin asks for the file's fingerprint and posts only that. The file never leaves the machine.
3. A bar over the document: "FSG Docs completed this document on 3 December 2026." or "FSG Docs doesn't know this file."
4. It runs only when asked, never on open. Opening a PDF shouldn't tell a server about it, and the service limits how often one address may ask.

**Send for Signing** needs sign-in.

1. Plugins > Send to FSG Docs for Signing… (also on the tab menu and right-click).
2. Before anything goes up, the plugin checks what FSG Docs would refuse and says so in plain words: over its size or page limit, a password, attachments, scripts, or an earlier digital signature. A form is fine; FSG Docs keeps the original and works from a copy without it.
3. Not signed in: Clumsy signs in first (Decisions 11).
4. A sheet asks for a title (the file name by default).
5. The plugin creates the document and uploads the content. What goes up is what Save would write, unsaved markup included, the same rule as Print.
6. FSG Docs scans and inspects every upload before accepting it, so the plugin waits with a progress note and reports a refusal with the service's reason.
7. The browser opens the new document's signature page in FSG Docs, where the signers and their fields are placed. Fields are positions on a page, and that's the web app's job, so the plugin collects no signers.
8. A bar over the document: "Sent to FSG Docs." with Open in FSG Docs. The plugin remembers the document under its key, so the bar is there next time.

Phase 2 adds browsing FSG Docs inside Clumsy (it already lists what's waiting on you, what's out, and what's completed), opening a completed copy, and an Open in Clumsy link in the FSG Docs web app. A completed copy from FSG Docs is vouched for by a digest the service records, and may carry no certificate signature, so Check This Copy is how Clumsy vouches for one, not the Signatures tab.

What the plugin needed to know about FSG Docs, answered from its code on 2026-12-08:

- **An API that turns an uploaded PDF into a signing request:** yes. Create a document, upload the file, wait for the check, then create and send the request.
- **An address that opens a request in the browser:** yes, by document id.
- **Signers through the API or the web app:** both work. The plan uses the web app.
- **How a desktop app signs in:** answered on 2026-12-08. Decisions 11 has the ways, and the private notes have the one FSG Docs will use.

## Phases

**Phase 0, spike.** Succeeds if all of these hold in a built app (not `tauri dev`, since `devCsp` is null):
- `quickjs-emscripten` runs in a module worker under the shipping CSP in WKWebView and WebView2, with an async host call, the memory limit, and the interrupt handler all working.
- Code in a worker can't reach Tauri IPC. Believed true because a call needs the invoke key the page holds, but prove it.
- A Rust request with a host allowlist and a body sent through `uploads.rs` works on Windows.
- A token stored in the OS credential store and attached by Rust works on Windows and macOS.
- A PDF saved by Clumsy with markup on it passes FSG Docs' inspection. It opens the file with no repair allowed and refuses anything its syntax check complains about, and Clumsy saves markup as an appended update. Run the service's own inspector over files from Save, from a page edit, and from Flatten Form. If appended saves fail, `document.content` gains an option to send a full rewrite.

**Phase 1a, commands without sign-in.** Package, install, the confirmation, the Plugins menu and sheet, the runtime, and the API except `auth`. The sample plugin. FSG Docs: Check This Copy.

**Phase 1b, sign-in.** `plugin_auth.rs` with the sign-in kind Decisions 11 settles on, the credential store, `auth: true` on requests, upload by handle. FSG Docs: Send for Signing.

**Phase 2, documents.** Document sources, remote tabs with save-back, the URL scheme, sidebar panels. FSG Docs: browse, open, save back, Open in Clumsy.

**Phase 3, the rest.** Markups (read the list, add a stamp or status), events (document opened, saved), a settings form, signed packages with trusted publishers, and a machine-wide plugins folder so IT can pre-install on FSG's Windows machines.

**Later, if ever:** plugin-drawn UI in a sandboxed iframe, phones, a public directory.

## Code

- `src/lib/plugins/manifest.ts`: the model and cleaner. `permissions.ts`: the table and install wording. `hostApi.ts`: one table of methods, each tagged with the permission it needs, so the check is in one place. `registry.ts`: installed plugins, enabled state, generated commands.
- `src/workers/plugin.worker.ts`: QuickJS, the API shim, the watchdog's ping.
- `src/hooks/usePlugins.ts`: the registry for a window, activation, command routing from `runCommand`.
- `src/components/PluginsDialog.tsx`, `PluginFormSheet.tsx`, `PluginBar.tsx` (next to `ScanBar` and `SignatureBar` in `ViewerBars.tsx`).
- `commands.ts`, `menu.ts`: the Plugins menu (Manage Plugins…, Install Plugin…, then generated sections). `useTabMenu.ts`, `documentMenu.ts`, `context_menu.rs`: a plugin section.
- `dropTarget.ts`: `.clumsyplugin` next to `.clumsytools`.
- Rust: `plugins.rs` (pick, unpack, list, remove, read `main.js`, the install confirmation), `plugin_http.rs`, `plugin_auth.rs`. `lib.rs`: the new commands, and in phase 2 the `clumsy:` branch of `RunEvent::Opened` and `launched_again`.
- `tauri.conf.json`: the deep-link scheme in phase 2. No CSP change.
- `AGENTS.md`: a Plugins note under Architecture notes.

## Tests (Linux container)

- Manifest cleaner: garbage, missing fields, unknown permissions, bad ids, http hosts, wildcards, an `api` from the future.
- Host API: every method refuses without its permission, and prompts refuse outside a user-run command.
- Generated commands: ids are namespaced, placed where the manifest says, absent when the plugin is off, and never in `menuLayout`.
- The worker under WebKitGTK: a plugin registers a command and runs it, an endless loop is interrupted, a memory hog is stopped, a thrown error lands in the log with a line number.
- API surface snapshot.
- Rust: unpack refuses path traversal, extra files, and oversize packages. The host check refuses other hosts, plain http, and redirects off the list. Neither a token nor a password ever appears in anything returned to the page, and a password is never written to disk.

## Mac and Windows checklist

FSG's users are on Windows, so phase 1 isn't done until it's been clicked through there, not just on the Mac.

- Drop the sample plugin on a window: the confirmation lists the right permissions, and its command shows in the Plugins menu, the palette, the tab menu, and right-click.
- Run a command in two windows at once.
- A plugin with an endless loop gets turned off with a message, and the window never hangs.
- Sign in, quit, relaunch: still signed in. Sign out: the token is gone from the credential store.
- Send a large drawing set: progress shows, the window stays responsive.
- Remove a plugin: its commands, storage, and token are gone.
- Shift-launch starts with plugins off.

## Decisions (leans, 2026-12-08)

1. **Sandbox: QuickJS in a worker, not a plain worker.** Lean: QuickJS. It costs about 650 KB and makes debugging harder, but the API stays exactly what's designed, and opening plugins to more authors later needs no rewrite.
2. **Plugin UI is described, not drawn.** Lean: yes for version 1. Plugins match the theme for free and can't add chrome.
3. **Tokens never reach plugin code.** Lean: yes.
4. **Package is a zip named `.clumsyplugin`.** Lean: yes. The other choice is one JSON file with the script inside, like `.clumsytools`, which is simpler to read in Rust and worse to write.
5. **A Plugins menu, plus the tab and right-click menus.** Lean: yes. Plugin commands don't go into File or Tools, so the static menu tests stay as they are.
6. **Unsigned packages in phase 1,** with the install confirmation as the gate. Lean: yes, signing in phase 3.
7. **Send for signing before browsing and links.** Lean: yes. It's what was asked for and needs the least from FSG Docs.
8. **Desktop only.** Lean: yes.
9. **Check This Copy ships first.** Lean: yes. It needs no sign-in, so the whole runtime gets proven on a real plugin while the sign-in question is open.
10. **Signers are placed in the FSG Docs web app, not in a Clumsy sheet.** Lean: yes. The plugin uploads and opens the browser.
11. **How Send for Signing signs in.** Three ways:
    - **A user name and password.** Clumsy asks in a native prompt and trades them for a token. Works with any service that issues tokens that way, with nothing new built on the service's side, and the token is a real session, so it covers phase 2's browsing too. The cost is that people type a work password into Clumsy, and some won't know theirs if they normally sign in another way.
    - **An upload ticket.** Clumsy opens a page in the service's web app, where the person is already signed in. The page shows what's about to be sent and, on a click, asks the service for a ticket good for creating one document and uploading one file, once, for a few minutes. It hands the ticket to Clumsy's loopback address. Nothing is stored and the ticket can't read anything.
    - **The standard desktop sign-in (`oauth-pkce`).** The system browser, PKCE, and a loopback redirect. Nothing is typed into Clumsy, the person signs in the way they always do, and a refresh token means they do it once. Needs the service's identity provider to support it and to register Clumsy as a public client.

    Lean: `oauth-pkce` wherever the service has it. `password` only as a bridge for a service that doesn't yet, and the ticket only if neither is possible. All three sit behind the same `auth` calls, so changing kinds changes one line of the plugin's manifest. Which one FSG Docs uses is in the private notes.

## Done when

Phase 1a: merged with the four checks and the checklist on both Mac and Windows, the sample plugin in the repo, `docs/plugin-api.md` written, and the FSG Docs plugin checking a real completed copy from a Windows machine.

Phase 1b: the FSG Docs plugin sending a real document from a Windows machine and landing on its signature page.

## Sources

- VS Code: [Contribution Points](https://code.visualstudio.com/api/references/contribution-points), [Activation Events](https://code.visualstudio.com/api/references/activation-events), [Extension Anatomy](https://code.visualstudio.com/api/get-started/extension-anatomy)
- Figma: [How to build a plugin system on the web and also sleep well at night](https://www.figma.com/blog/how-we-built-the-figma-plugin-system/), [How Plugins Run](https://developers.figma.com/docs/plugins/how-plugins-run)
- Obsidian: [Plugin security](https://obsidian.md/help/plugin-security)
- Acrobat: [Acrobat SDK technologies](https://opensource.adobe.com/dc-acrobat-sdk-docs/acrobatsdk/choose.html)
- Bluebeam: [Bluebeam File Exchange](https://support.bluebeam.com/revu/resources/bfx-guide.html), [bFX guide (PDF)](https://support.bluebeam.com/resources/pdfs/bfx-guide.pdf)
- WOPI: [Key concepts](https://learn.microsoft.com/microsoft-365/cloud-storage-partner-program/rest/concepts), [Endpoints](https://learn.microsoft.com/en-us/microsoft-365/cloud-storage-partner-program/rest/endpoints)
- Tauri: [Capabilities](https://v2.tauri.app/security/capabilities/), [Deep Linking](https://v2.tauri.app/plugin/deep-linking/)
- QuickJS: [quickjs-emscripten](https://github.com/justjake/quickjs-emscripten)
