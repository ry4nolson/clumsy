A plugin adds commands to Clumsy that talk to something outside it: a company's document system, a signing service, a tracker. Clumsy itself still does nothing on the network on your behalf. A plugin can, but only to the addresses it names up front, and only after you've said yes.

Plugins work on Mac, Windows, and Linux. They aren't available on Android, iPhone, or iPad.

## Install one

A plugin is a single file ending in `.clumsyplugin`. Get it from whoever made it, then either:

- choose **Plugins > Install Plugin…** and pick the file, or
- drop the file on a Clumsy window.

{{win: On Windows the Plugins menu is inside the menu button at the left end of the tab strip.}}

Before anything is installed, Clumsy shows the plugin's name, who published it, and what it will be allowed to do, in plain words:

| It says | Which means |
| --- | --- |
| **Send your open documents to** *an address* | A command of the plugin's can upload the document you run it on to that address |
| **Send a fingerprint of your open documents to** *an address* | It can send a short code worked out from a file, which identifies the file without containing any of it |
| **Read the names of your open documents** | Its commands see the name, page count, and a few facts about the document they're run on |
| **Connect to** *an address* | It can talk to that address, without your documents |
| **Show messages and forms** | It can ask you things and show progress |

A plugin can reach only the addresses listed, only over a secure connection, and never sees where a file is on your computer. Still: install plugins only from people you trust, the same as any other software.

Installing a newer version of a plugin you already have replaces it. If the new version wants to do more than the old one, Clumsy asks again and says what's new.

## Use it

A plugin's commands show up in:

- the **Plugins** menu, under the plugin's name
- the Command Palette ([[⇧⌘P]]), as "*Plugin name*: *Command*"
- the menu you get by right-clicking a tab, and the right-click menu on a PDF, if the plugin put them there

A command that needs a PDF is dimmed on a Markdown tab, and the other way round.

Nothing a plugin does happens by itself. It runs when you pick one of its commands, it can use only the document you ran the command on, and it can't read, send, or show anything once that command has finished. A command that runs for more than 10 minutes is stopped. A plugin's bars and sheets always carry its name. While it works you may see a small progress note in the corner of the window, a sheet asking for details, or a bar along the bottom of the document with a status and a button or two. Close a bar with its **×**.

When a command sends a document, it sends what Save would write right now, unsaved markup included, without saving the file.

## Manage plugins

**Plugins > Manage Plugins…** lists every plugin with its version, publisher, and what it's allowed to do.

- **On** turns a plugin off and back on without removing it. Its commands disappear while it's off.
- **Log** shows what the plugin has reported in this window, including any errors. It's what a plugin's author will ask for if something goes wrong.
- **Remove…** deletes the plugin and anything it had stored.

If a plugin stops responding, Clumsy stops it, turns it off, and tells you. The window keeps working. Turn it back on in Manage Plugins if you want to try again; Clumsy asks first and lists what the plugin can do.

## If Clumsy won't start

Start it with plugins off: hold Shift while Clumsy opens. On Linux, or from a terminal anywhere, start Clumsy with `--no-plugins` instead. Clumsy also does this by itself when its last start didn't finish.

Plugins stay off until you quit and open Clumsy again. Manage Plugins still works in the meantime, so you can remove the one causing trouble.

## Make your own

A plugin is a manifest and one JavaScript file. **Plugins > Load Plugin from Folder…** runs one straight from a folder while you work on it, and **Reload Plugins from Folders** picks up your changes. The sample plugin and the full reference are in the [Clumsy repository](https://github.com/ry4nolson/clumsy/blob/main/docs/plugin-api.md).
