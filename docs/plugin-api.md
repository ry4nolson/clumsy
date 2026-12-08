# Writing a Clumsy plugin

A plugin adds commands to Clumsy. It is a small JavaScript file that runs in a sandbox and can reach only what this page lists. The plan behind it is `docs/plugin-plan.md`; this page is the reference for plugin API version 1 as it ships today.

Plugins work on macOS, Windows, and Linux. They are off on Android and iOS.

## Start with the sample

`examples/plugins/hello` is a working plugin that uses most of the API.

1. In Clumsy choose **Plugins > Load Plugin from Folder…** and pick `examples/plugins/hello`. Clumsy asks before it runs anything, listing what the plugin may do.
2. Its commands appear in the Plugins menu, the Command Palette, and (where the manifest says so) the tab menu and the right-click menu.
3. Edit `main.js`, then choose **Plugins > Reload Plugins from Folders**. A manifest change that asks for more permissions or hosts asks you again.
4. `console.log` output and errors, with line numbers in your `main.js`, are in **Plugins > Manage Plugins…** under the plugin's Log. The log belongs to the window the command ran in.

To hand a plugin to someone, pack it:

```bash
node scripts/pack-plugin.mjs path/to/plugin
```

That writes `<folder>.clumsyplugin`, which installs from **Plugins > Install Plugin…** or by dropping it on a window.

## The package

A `.clumsyplugin` file is a zip, at most 2 MB, holding only these files at its top level:

| File | |
| --- | --- |
| `manifest.json` | Required. |
| `main.js` | Required. One UTF-8 script, no imports. Bundle first if you write modules. |
| `icon.svg` | Optional. Kept for later use. |
| `README.md` | Optional. |

Anything else, including folders, makes Clumsy refuse the package.

## The manifest

```json
{
  "id": "com.example.hello",
  "name": "Hello",
  "version": "1.0.0",
  "publisher": "Example Co.",
  "api": 1,
  "minClumsy": "0.31.0",
  "permissions": ["document.read", "ui", "storage"],
  "hosts": ["api.example.com"],
  "contributes": {
    "commands": [
      { "id": "describe", "title": "Describe This Document", "menus": ["plugins", "tab", "document"], "when": "any" }
    ]
  }
}
```

- `id`: lowercase letters, digits, and hyphens in at least two dot-separated parts, at most 64 characters. It names the plugin's storage and its installed copy, so never change it.
- `version`: `1.2.3`. Installing the same id again replaces the old copy.
- `api`: `1`. A plugin asking for a newer API than Clumsy has is refused.
- `minClumsy`: optional. The plugin is listed but won't run on an older Clumsy.
- `permissions`: any of the names in the table below. An unknown name makes Clumsy refuse the plugin, so a plugin can't quietly ask for something a later version adds.
- `hosts`: exact host names the plugin may send requests to and open in the browser. Lowercase, at least two labels, no wildcards, ports, or IP addresses. HTTPS only.
- `contributes.commands`: at most 50. A command `id` is letters, digits, `-`, and `_`, starting with a letter.
  - `menus`: where it appears: `plugins` (the Plugins menu), `tab` (the tab's right-click menu), `document` (the right-click menu on a PDF). Left out, it is `["plugins"]`. An empty list keeps it out of the menus; it is still in the Command Palette and usable from a bar.
  - `when`: `pdf`, `markdown`, `any` (any document tab, the default), or `always`.

### Permissions

| Name | Lets the plugin |
| --- | --- |
| `document.read` | See the name, page count, and details of the document a command runs on |
| `document.fingerprint` | Get a document's SHA-256 digest |
| `document.send` | Get a document's content to send to its hosts |
| `ui` | Show messages, forms, progress, and a bar on a document |
| `storage` | Keep up to 1 MB of its own settings |

`hosts` isn't a permission name: listing a host is what allows `clumsy.http.request` and `clumsy.openExternal` to reach it.

The person installing sees these as plain sentences and approves them once. If a later version asks for more, Clumsy asks again and names what's new. What a plugin may do is always the overlap of what its manifest asks for and what was approved.

## The sandbox

`main.js` runs in QuickJS, a small JavaScript engine, inside its own worker. There is no `window`, `document`, `fetch`, `XMLHttpRequest`, `setTimeout`, `localStorage`, or `import`. The globals are the language itself, `console` (`log`, `info`, `debug`, `warn`, `error`), and `clumsy`.

- The script runs the first time one of the plugin's commands is used, in each window that uses it, and stays loaded until the plugin is turned off, reloaded, or the window closes. Top-level code should only register commands.
- Limits: 64 MB of memory, a 1 MB stack, and five seconds of uninterrupted running. A plugin that spins past that is stopped, turned off, and the person is told. Waiting on a `clumsy` call doesn't count.
- An error a command throws is shown to the person and written to the log.
- **Everything happens inside a command.** `clumsy` calls that reach outside the sandbox (documents, requests, the interface, storage, `openExternal`) only work while a command the person ran is in progress, and fail outside one. Code left running after a command returns can wait and compute, and nothing else.
- A command can use only the document it was started on: the `key` in its context stops working when the command ends, and a key from an earlier command or another tab is refused.
- A plugin's commands may run for 10 minutes in all before they must all finish, not counting time a message, question, or form waits on the person. Past that the plugin is stopped (not turned off) and the person is told.
- Other limits: 20 messages, questions, and forms while commands run; 8 requests at a time; the last 4 different `document.content` results are held (asking again for an unchanged document returns the same handle); 5 progress notes; 50 log lines a second, each cut to 4,000 characters; 4 MB of arguments a call.
- A bar's buttons can only run commands the manifest lists. A multipart file part needs `document.send`.
- A plugin's name can't include “Clumsy”. Its dialogs are titled “Name (plugin)”, the Command Palette lists its commands as “Name (plugin): Title”, and an error a command throws is shown under “This plugin's command failed.”

## The API

TypeScript declarations are in `types/clumsy-plugin.d.ts`.

### Commands

```js
clumsy.commands.register("describe", async ({ document }) => { … });
```

Register every command the manifest lists. The handler gets `{ document }`: the document in the tab the command was run on, or `null` when there is none or the plugin lacks `document.read`.

```ts
type DocumentInfo = {
  key: string            // opaque, the same for a file across launches; never a path
  name: string           // the file name
  kind: "pdf" | "markdown"
  pageCount: number      // 0 for Markdown
  edited: boolean        // has unsaved changes
  signed: boolean        // carries a digital signature
  protected: boolean     // has a password or restrictions
  hasForm: boolean
  hasAttachments: boolean
  hasScripts: boolean
}
```

A tab that has never been saved has a key that lasts only while it's open.

### Documents

```js
const content = await clumsy.document.content(document.key);   // needs document.send
const digest = await clumsy.document.fingerprint(document.key); // needs document.fingerprint
```

- `content` returns `{ id, size, sha256 }`, a handle on what Save would write right now, unsaved markup included (and encrypted, for a password-protected PDF). The bytes never enter the sandbox: pass the handle as a request body. Handles are dropped when the plugin has no command running.
- `fingerprint` returns the SHA-256, in hex, of the file as it is on disk. A tab that has never been saved has none, and the call fails. Check `document.edited` first if the difference matters.

### Requests

```js
const response = await clumsy.http.request({
  url: "https://api.example.com/documents",
  method: "POST",
  headers: { authorization: `Bearer ${token}` },
  body: { multipart: [{ name: "title", value: document.name }, { name: "file", file: content, filename: document.name }] },
});
if (response.status !== 200) { … }
const data = response.json();
```

- `url` must be `https`, on one of the manifest's hosts, with no port and no user name. Redirects are followed only to the manifest's hosts.
- `method`: `GET` (the default), `POST`, `PUT`, `PATCH`, or `DELETE`.
- `body`: a string, `{ json }` (sets `content-type: application/json` unless you set one), a content handle, or `{ multipart }` of text parts and file parts.
- The response has `status`, `headers` (lowercase names), `text()`, and `json()`. A response over 8 MB fails, as does a request that takes over five minutes. A status such as 404 is a response, not an error.
- `host`, `content-length`, `transfer-encoding`, `connection`, `upgrade`, and `proxy-authorization` can't be set.
- Requests carry no cookies and no credentials of the person's. Signing in through Clumsy (`auth: true`) is planned and refused for now.

### Interface

Needs the `ui` permission.

```js
await clumsy.ui.message("Sent.");
if (await clumsy.ui.confirm("Send this drawing set for signing?", "Send")) { … }
const answer = await clumsy.ui.form({ title: "Send for Signing", submit: "Send", fields: [ … ] });
const progress = clumsy.ui.progress("Uploading");
try { … } finally { progress.done(); }
clumsy.ui.bar(document.key, { text: "Waiting on 2 signers", actions: [{ title: "Check Now", command: "check" }] });
```

- Like every other call, these only work while a command the person ran is in progress. Set a bar before the command returns.
- A bar and a form always show the plugin's name, and messages are titled with it, so a plugin can't pass its text off as Clumsy's. Characters that hide or reorder text are removed, messages are cut at 4,000 characters, and button titles at 40.
- `confirm` resolves to `true` when the person presses the button named by its second argument.
- `form` shows one of Clumsy's sheets and resolves to the values by field name, or `null` when cancelled. Field types:
  - `text`, `email`, `multiline`: `{ type, name, label, value?, placeholder?, required? }` → a string
  - `select`: `{ type, name, label, options: [{ value, label }], value? }` → a string
  - `checkbox`: `{ type, name, label, value? }` → a boolean
  - `rows`: `{ type, name, label, fields, min?, max?, addLabel? }`, a group the person can add and remove rows of (signers, for example); `fields` are the simple types above, at most six → an array of objects
  
  Field names are letters, digits, and underscores. A form has at most 40 fields.
- `progress` shows a small note in the corner until `done()` is called or the command ends.
- `bar` puts a line of text with up to three buttons under a document in the window the command ran in, or removes it with `null`. A button runs one of the plugin's own commands on that document. The person can dismiss a bar. Bars don't survive closing the tab or the window.

### Storage

Needs the `storage` permission.

```js
const settings = (await clumsy.storage.get("settings")) ?? {};
await clumsy.storage.set("settings", { ...settings, team: "north" });
```

JSON values by name, 1 MB in all, kept with the plugin and deleted when it's removed. `set(name, null)` removes a value.

### Small things

```js
await clumsy.wait(2000);            // at most 60 seconds a call
const key = clumsy.randomId();      // a UUID
await clumsy.openExternal("https://app.example.com/documents/42"); // https, the manifest's hosts only, at most 3 pages a command
```

## Safe start

If a plugin keeps Clumsy from starting, start it with plugins off: hold Shift while it opens (macOS and Windows), or pass `--no-plugins`. Clumsy also does this by itself when its last start with plugins on never finished. Plugins stay off until Clumsy is quit and opened again, and Manage Plugins still works so the plugin can be removed.

## What isn't here yet

Signing in through Clumsy with a token it keeps, opening documents from a service as tabs, sidebar panels, `clumsy:` links, keyboard shortcuts from a manifest, and plugins on Android and iOS.
