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
    ],
    "sources": [{ "id": "docs", "title": "Example Docs" }]
  }
}
```

- `id`: lowercase letters, digits, and hyphens in at least two dot-separated parts, at most 64 characters. It names the plugin's storage and its installed copy, so never change it.
- `version`: `1.2.3`. Installing the same id again replaces the old copy.
- `api`: `1`. A plugin asking for a newer API than Clumsy has is refused.
- `minClumsy`: optional. The plugin is listed but won't run on an older Clumsy.
- `permissions`: any of the names in the table below. An unknown name makes Clumsy refuse the plugin, so a plugin can't quietly ask for something a later version adds.
- `hosts`: exact host names the plugin may send requests to and open in the browser. Lowercase, at least two labels, no wildcards, ports, or IP addresses. HTTPS only. One exception, for development: a plugin loaded from a folder may also name `localhost:<port>`, a program on this computer reached over plain `http`. The approval says so, a packed `.clumsyplugin` that names one is refused, and it can't be one of the sign-in `hosts`.
- `auth`: how the plugin signs in, needed with the `auth` permission and ignored without it. See Signing in.
- `contributes.commands`: at most 50. A command `id` is letters, digits, `-`, and `_`, starting with a letter.
  - `menus`: where it appears: `plugins` (the Plugins menu), `tab` (the tab's right-click menu), `document` (the right-click menu on a PDF). Left out, it is `["plugins"]`. An empty list keeps it out of the menus; it is still in the Command Palette and usable from a bar.
  - `when`: `pdf`, `markdown`, `any` (any document tab, the default), or `always`.
- `contributes.sources`: at most 5 places to open documents from, each an `id` (the same rule as a command's) and a `title`. Needs the `sources` permission. See Sources.

### Permissions

| Name | Lets the plugin |
| --- | --- |
| `document.read` | See the name, page count, and details of the document a command runs on |
| `document.fingerprint` | Get a document's SHA-256 digest |
| `document.send` | Get a document's content to send to its hosts |
| `auth` | Sign the person in and send requests as them |
| `sources` | Open documents from its hosts as tabs, and save them back |
| `links` | Be opened by `clumsy://` links, once the person allows it |
| `ui` | Show messages, forms, progress, and a bar on a document |
| `storage` | Keep up to 1 MB of its own settings |

`hosts` isn't a permission name: listing a host is what allows `clumsy.http.request` and `clumsy.openExternal` to reach it.

The person installing sees these as plain sentences and approves them once. If a later version asks for more, Clumsy asks again and names what's new. What a plugin may do is always the overlap of what its manifest asks for and what was approved.

## The sandbox

`main.js` runs in QuickJS, a small JavaScript engine, inside its own worker. There is no `window`, `document`, `fetch`, `XMLHttpRequest`, `setTimeout`, `localStorage`, or `import`. The globals are the language itself, `console` (`log`, `info`, `debug`, `warn`, `error`), and `clumsy`.

- The script runs the first time one of the plugin's commands is used, in each window that uses it, and stays loaded until the plugin is turned off, reloaded, or the window closes. Top-level code should only register commands.
- Limits: 64 MB of memory, a 1 MB stack, and five seconds of uninterrupted running. A plugin that spins past that is stopped, turned off, and the person is told. Waiting on a `clumsy` call doesn't count.
- An error a command throws is shown to the person and written to the log. The person sees only its message (`throw new Error("No file yet.")` shows “No file yet.”); the log keeps the error's name and the `main.js` lines it came from.
- **Everything happens inside a command.** `clumsy` calls that reach outside the sandbox (documents, requests, the interface, storage, `openExternal`) only work while a command the person ran is in progress, and fail outside one. Code left running after a command returns can wait and compute, and nothing else.
- A command can use only the document it was started on: the `key` in its context stops working when the command ends, and a key from an earlier command or another tab is refused.
- A plugin's commands may run for 10 minutes in all before they must all finish, not counting time a message, question, or form waits on the person. Past that the plugin is stopped (not turned off) and the person is told.
- Other limits: 20 messages, questions, and forms while commands run; 8 requests at a time; the last 4 different `document.content` results are held (asking again for an unchanged document returns the same handle); 5 progress notes; 50 log lines a second, each cut to 4,000 characters; 4 MB of arguments a call.
- A bar's buttons can only run commands the manifest lists. A multipart file part needs `document.send` or `sources`.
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
  auth: true,
  body: { multipart: [{ name: "title", value: document.name }, { name: "file", file: content, filename: document.name }] },
});
if (response.status !== 200) { … }
const data = response.json();
```

- `url` must be `https`, on one of the manifest's hosts, with no port and no user name. Redirects are followed only to the manifest's hosts.
- `method`: `GET` (the default), `POST`, `PUT`, `PATCH`, or `DELETE`.
- `body`: a string, `{ json }` (sets `content-type: application/json` unless you set one), a content handle, or `{ multipart }` of text parts and file parts.
- `download: true` keeps the response body out of the sandbox: `text()` is empty and `response.content` is a handle, `{ id, size, sha256, type }` (`type` is the response's content type). Up to 512 MB a download and 1 GB held per plugin. Return it from a source's `open`, or pass it as the whole `body` of a later request. It's dropped when the plugin has nothing running.
- The response has `status`, `headers` (lowercase names), `text()`, and `json()`. A response over 8 MB fails, as does a request that takes over five minutes. A status such as 404 is a response, not an error.
- `host`, `content-length`, `transfer-encoding`, `connection`, `upgrade`, and `proxy-authorization` can't be set.
- Requests carry no cookies and no credentials of the person's. With `auth: true`, Clumsy adds the signed-in token as `authorization: Bearer …`; see Signing in.

### Sources

A source is a place the person can open documents from: File > Open From > *Title* (plugin)…, the same entry on the Start tab and in the Command Palette. Needs the `sources` permission and an entry in `contributes.sources`.

```js
clumsy.sources.register("docs", {
  async list({ folder, query, cursor }) {
    const response = await clumsy.http.request({ url: `https://api.example.com/documents?${…}`, auth: true });
    return { items: response.json().map((entry) => ({ ref: entry.id, name: entry.name, detail: entry.modified })), searchable: true };
  },
  async open({ ref }) {
    const response = await clumsy.http.request({ url: `https://api.example.com/documents/${ref}/file`, auth: true, download: true });
    return { name: "Plan.pdf", content: response.content, version: response.headers.etag, canSave: true };
  },
  async save({ ref, version, content, document }) {
    const response = await clumsy.http.request({ url: `https://api.example.com/documents/${ref}/file`, method: "PUT", auth: true, headers: { "if-match": version }, body: content });
    if (response.status === 412) {
      return { conflict: true };
    }
    if (response.status !== 200) {
      throw new Error(`The server answered ${response.status}.`);
    }
    return { version: response.headers.etag ?? null };
  },
});
```

- `list` fills the sheet. `folder` is the `ref` of the folder the person opened (`null` at the top), `query` what they searched for (empty when nothing), `cursor` the `next` you returned when they chose Show More. Return `items` of `{ ref, name, detail?, folder? }`, optionally `next`, and `searchable: true` to show a search field (a search runs when the person presses Return, not as they type). Clumsy keeps the first 200 items, drops any without a `ref` and a `name`, and shows names and details as one line of plain text of at most 200 characters. A `ref` is your own identifier, at most 500 characters.
- `open` returns the document: a `name`, the `content` of a request made with `download: true`, and optionally a `version` (at most 500 characters) and `canSave: false`. It must be a PDF, or Markdown with a `.md` or `.markdown` name. The name is cleaned like an attachment's.
- `save` is optional. Without it, or with `canSave: false`, Save on the tab asks where to put a file. With it, Save calls it with the `ref`, the `version` the tab holds, a `content` handle on what Save would write (encrypted, for a protected PDF), and the document's details (`null` without `document.read`). Return `{ version }` (`null` when the source keeps no versions) and the tab is saved; any other answer is an error and the tab stays edited; return `{ conflict: true }` when the document changed on your side and Clumsy offers Save a Copy… and never replaces the newer one. Throw to show an error.
- Each call is its own run, started by something the person did in the sheet or by Save, with the same limits as a command. Handlers may call the rest of the API (sign in first, show a message).
- A tab opened this way shows where it came from in its tooltip, isn't in recent files, and has no `fingerprint`. The plugin that opened it sees `document.remote: { source, ref }` in its commands; other plugins see an ordinary unsaved tab. Its `key` is the same every time that `ref` is open. Save As turns it into an ordinary file. It survives moving between windows and a restart with the session kept, as long as the plugin is still installed and on.
- `await clumsy.sources.open("docs", ref)` opens a document from one of your sources inside a command, or goes to its tab when it's already open. A command may open at most 10 documents this way.

The sample is `examples/plugins/shelf`, with `scripts/shelf-server.mjs` as its server.

### Links

Needs the `links` permission. A link has this shape, and Clumsy ignores anything else:

```
clumsy://plugin/<plugin id>/<path>?<query>
```

```js
clumsy.links.register(async ({ path, query }) => {
  if (path === "open" && query.id) {
    await clumsy.sources.open("docs", query.id);
  }
});
```

- `path` is the rest of the address after the plugin id, decoded, at most 200 characters. `query` holds the first value of each name; the whole query is at most 2,000 characters.
- Any web page can show a link and a browser follows one with a single click, so a link is the most limited kind of run. It can make `GET` requests with no body, read storage, check whether you're signed in, show a message or progress, and call `clumsy.sources.open` (whose `open` handler then runs with the same limits). Everything else, including `auth.signIn`, `document.content`, `storage.set`, `ui.form`, `ui.confirm`, and `openExternal`, is refused.
- A link runs only while the plugin has nothing else running, one at a time, and waits its turn otherwise. If you start one of the plugin's commands, or open or save through one of its sources, while a link is opening, Clumsy stops the link. When a link finishes, Clumsy restarts the plugin, so nothing a link handler left behind (a timer, a promise it didn't wait for) keeps running.
- The first link for a plugin asks the person, natively, whether to open links from it. The answer is kept, and Manage Plugins shows it and can change it. Links for a plugin that's off, missing, or not allowed do nothing, and so do links while plugins are off for safe start.
- Each plugin handles one link at a time, in order, and at most 10 a minute; links past that are dropped. Links that arrive while the first one's question is showing wait for the answer. A link opens in the last focused window, which comes to the front; one for a plugin that window doesn't list yet waits up to a minute for it.
- When a link handler throws, the first failure for a plugin shows a message and every one is written to the plugin's log in Manage Plugins.
- macOS needs Clumsy installed (an app bundle) for links to reach it. Windows registers the scheme when the installer runs and again each time Clumsy starts. On Linux the `.deb` and `.rpm` register it; the AppImage doesn't receive links.

### Signing in

Needs the `auth` permission and an `auth` block in the manifest. Clumsy does the signing in, keeps the token in the computer's password store (Keychain, Windows Credential Manager, or the Secret Service on Linux), and adds it to requests to the hosts the `auth` block names. Clumsy never hands plugin code the token or a password. The hosts that receive the token are the service's to run, so name only hosts that belong to it: a host that sent the token back in a response would be giving it to the plugin, which is why the install confirmation names each one.

```json
"permissions": ["auth", "document.send", "ui"],
"hosts": ["api.example.com"],
"auth": {
  "kind": "oauth-pkce",
  "authorizeUrl": "https://id.example.com/oauth/authorize",
  "tokenUrl": "https://id.example.com/oauth/token",
  "clientId": "clumsy",
  "scopes": ["documents.write"],
  "hosts": ["api.example.com"]
}
```

```js
if ((await clumsy.auth.status()) === "signedOut") {
  await clumsy.auth.signIn();
}
const response = await clumsy.http.request({ url: "https://api.example.com/documents", method: "POST", auth: true, body: content });
if (response.status === 401) {
  await clumsy.auth.signOut();
}
```

Two kinds:

- `oauth-pkce`, the one to use when the service has it: the standard sign-in for desktop apps (RFC 8252). `signIn()` opens `authorizeUrl` in the person's browser with a PKCE challenge and a redirect to `http://127.0.0.1:<port>/callback`, where the port changes each time, so register Clumsy with the identity provider as a public client that may use a loopback redirect on any port. Clumsy then trades the code at `tokenUrl`. Nothing is typed into Clumsy. `authorizeUrl`, `tokenUrl`, and `clientId` are required.
- `password`: `signIn()` shows a prompt drawn by the operating system, not by the page, that names the plugin and the host of `tokenUrl`, and sends what's typed to `tokenUrl` as a password grant (`grant_type=password`, `username`, `password`, plus `client_id` and `scope` when the manifest has them). Only the token that comes back is kept. `tokenUrl` is required; `clientId` is optional.

Both:

- `auth.hosts` is required: the hosts, each also in the manifest's `hosts`, that signed-in requests go to. A request with `auth: true` to any other host is refused.
- The addresses are `https`, with no port, user name, or fragment. They don't have to be in `hosts`, and the install confirmation names their hosts. `authorizeUrl` may carry a query of its own (a tenant or policy), but not `response_type`, `client_id`, `redirect_uri`, `state`, `code_challenge`, `code_challenge_method`, or `scope`, which Clumsy fills in. `clientId` and each of up to 20 `scopes` are 1 to 200 visible characters with no spaces, quotes, or backslashes.
- The token address must answer with JSON holding `access_token`, and may add `expires_in` (a number, or a number as a string) and `refresh_token`. A `token_type` other than `Bearer` is refused. Clumsy is a public client and sends no client secret.
- Opening the browser to sign in counts as one of the 3 pages a command may open.
- `signIn()` resolves once the person is signed in and rejects when they cancel, when the service refuses, or after five minutes of waiting on the browser. While the browser is open a note with Cancel shows in the window. It counts as one of the 20 questions a plugin may ask while its commands run, and the time it waits isn't counted against the 10 minutes.
- `status()` resolves to `"signedIn"` or `"signedOut"`. A token that has expired and can't be renewed reads as signed out.
- A token with a refresh token is renewed by Clumsy shortly before it expires, at `tokenUrl`. When that fails, or a token without one expires, the next `auth: true` request fails with a message saying to sign in again, and the plugin is signed out.
- Clumsy doesn't look at a response's status. On a 401, call `signOut()` and then `signIn()`.
- A request with `auth: true` can't set its own `authorization` header. The token goes only to a host in `auth.hosts`, and isn't sent on to another host by a redirect.
- Like every other call, all three only work while a command the person ran is in progress. The person can also sign out in Plugins > Manage Plugins.
- Changing the `auth` block in an update signs the plugin out, and a plugin loaded from a folder can't sign in with a changed block until Reload Plugins from Folders has asked about it, which it does for any change to the block. Removing a plugin removes its sign-in.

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

Other ways to sign in (a single-use token handed over by a page on the service's site, a pasted API key), sidebar panels, keyboard shortcuts from a manifest, and plugins on Android and iOS.
