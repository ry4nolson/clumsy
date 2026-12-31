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
| **Open documents from** *an address* **in Clumsy, and save them back** | It adds a place to open documents from. Saving one of those documents sends it back to that address |
| **Talk to a program on this computer** | It reaches a program running on your own computer. Only a plugin loaded from a folder, for development, can ask for this |
| **Sign you in at** *an address* **and make requests as you** | It can open that address in your browser for you to sign in, and then act with your account at the addresses it lists |
| **Ask for your user name and password, send them to** *an address* | It signs in by asking for your user name and password in Clumsy. Only say yes if that address belongs to the service the plugin is for |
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

## Open documents from a service

A plugin can add a place to open documents from, such as your company's document system. It appears under **File > Open From**, on the Start tab under your recent files, and in the Command Palette as "Open from *Name* (plugin)…".

Choosing it opens a sheet with the documents the plugin lists. Click a folder to go into it and use the trail above the list to go back. If there's a search field, type and press Return. **Show More** loads the next batch. Click a document to open it in a tab.

The tab works like any other, with a few differences:

- Its icon is a cloud, and its tooltip says where it came from.
- **Save** sends your changes back to the service, if the plugin supports that. If the document changed there since you opened it, Clumsy doesn't replace the newer version: it tells you and offers **Save a Copy…**, which saves yours as a file on your computer.
- If the plugin can't save back, **Save** asks where to put a file, like Save As.
- **Save As** always makes an ordinary file on your computer, and the tab stops being connected to the service.
- It isn't added to your recent files. Opening the same document again goes to the tab that already has it.

If you turn the plugin off or remove it while one of its documents is open, the tab stays open and Save asks where to put a file.

### Links to documents

A plugin can also be opened by a link on a web page that starts with `clumsy://`, such as an "Open in Clumsy" button on your document system's site. The first time you follow one of a plugin's links, Clumsy asks whether to open links from it. Choose **Allow** and later links open the document straight away; choose **Don't Allow** and they do nothing. A link can only open documents and show a message: it can't sign you in or change your files or the plugin's settings. If you run one of the plugin's commands while a link is still opening, Clumsy stops the link.

To change your answer, open **Plugins > Manage Plugins…** and use **Allow Links…** or **Stop Opening Links** on the plugin.

::: mac
Links reach Clumsy once it's in your Applications folder.
:::

::: win
Links work once Clumsy is installed with the installer.
:::

## Signing in

Some plugins need your account with their service. A command that needs it signs you in the first time, in one of two ways, and the install sheet says which:

- **In your browser.** Clumsy opens the service's own sign-in page. Sign in there the way you always do. When you're done, the page says you're signed in and Clumsy comes back to the front, so you can close the browser tab. Nothing is typed into Clumsy. While it waits, a note in the corner of the window has a **Cancel** button; it gives up by itself after five minutes.
- **With a user name and password.** A small sign-in window from {{mac: macOS}}{{win: Windows}} names the plugin and the address your details go to. Check that address before you type. Clumsy sends them there once and doesn't keep the password.

Either way Clumsy keeps only the sign-in the service hands back, in {{mac: your Keychain}}{{win: Windows Credential Manager}} (on Linux, your desktop's password store), so you normally sign in once. Clumsy never hands the plugin the sign-in or your password: it adds the sign-in to the plugin's requests itself, and only to the addresses the install sheet named after "make requests as you to". Those addresses should all belong to the service you're signing in to.

To sign out, open **Plugins > Manage Plugins…** and click **Sign Out** beside the plugin. Removing a plugin signs it out too.

## Manage plugins

**Plugins > Manage Plugins…** lists every plugin with its version, publisher, and what it's allowed to do.

- **On** turns a plugin off and back on without removing it. Its commands disappear while it's off.
- **Log** shows what the plugin has reported in this window, including any errors. It's what a plugin's author will ask for if something goes wrong.
- **Sign Out** is there when a plugin is signed in to its service.
- **Remove…** deletes the plugin, anything it had stored, and its sign-in.

If a plugin stops responding, Clumsy stops it, turns it off, and tells you. The window keeps working. Turn it back on in Manage Plugins if you want to try again; Clumsy asks first and lists what the plugin can do.

## If Clumsy won't start

Start it with plugins off: hold Shift while Clumsy opens. On Linux, or from a terminal anywhere, start Clumsy with `--no-plugins` instead. Clumsy also does this by itself when its last start didn't finish.

Plugins stay off until you quit and open Clumsy again. Manage Plugins still works in the meantime, so you can remove the one causing trouble.

## Make your own

A plugin is a manifest and one JavaScript file. **Plugins > Load Plugin from Folder…** runs one straight from a folder while you work on it, and **Reload Plugins from Folders** picks up your changes. The sample plugin and the full reference are in the [Clumsy repository](https://github.com/ry4nolson/clumsy/blob/main/docs/plugin-api.md).
