# Tipo Notes Local 1.6.6

[简体中文](README.md) · [Get the latest release](https://github.com/tipo0407/tipo-notes-local/releases/latest)

![An outdoor journal in the warm paper theme](docs/editor-en.png)

**Your notes stay on your computer.** Open the same encrypted library in the Mac app and your browser. A minimal interface includes Markdown formatting, search, tags and image annotation. No registration or hosted service required.

Organize notes with folders and tags. Switch between compact titles and rich previews, search text, highlight a selection, annotate inline images and adjust each pane’s font size. Import Markdown files or format selected Markdown source as note content.

## Manual order

Drag a note to the top or bottom edge of another note in the middle column. Release when the line appears to switch to manual order. Use Command-click (Ctrl-click on Windows and Linux) or Shift-click to select multiple notes, then drag any of them. They keep their relative order. Subpages travel with their parent and pinned notes stay in a separate group. You can also choose Move up or Move down from a note’s ellipsis menu. Choose Undo to reverse the last move.

Each folder, All Notes, and Unfiled remember separate manual orders. Windows using the same encrypted local library share these orders. Sort by date or title at any time and choose Manual order to return.

After an upgrade, Tipo Notes brings your previous manual order into the local library. If the library already has a different order, choose Use saved device manual order in the original window’s sort menu. Choose Undo to reverse that choice. The local edition does not sync between devices.

## Move notes

Open a folder to see its immediate subfolders above its own notes. Click one to open it. Drag notes onto a sidebar folder or a subfolder in the list. Select individual notes with Command-click (Ctrl-click on Windows or Linux), or a range with Shift-click. Drag any selected note to move the group. On touchscreens, choose Select notes from a note’s ellipsis menu, pick notes and choose a destination. Moving a page includes its descendants. Moving a subpage on its own separates it from its parent. Use Undo in the confirmation to reverse a move.

## Arrange folders

Drag a folder by its name in the sidebar. A line marks where it will go in the list. A highlighted row means it will become a subfolder. Drop it on the Folders heading to return it to the top level. You can also right-click or open the ellipsis menu and choose Move up, Move down, or Move folder.

Notes and subfolders move with their folder. Groups keep their original name order until you arrange them. Unfiled stays at the bottom. Each folder lists and counts only its direct notes. Search still spans folders.

## Import and read documents

Choose “Import documents, PDFs or backup…” from Settings or a folder menu to select multiple Markdown, text and PDF files. You can also drag files onto the note list or a folder in the sidebar. Dropping onto a folder saves them there. A document and PDF with the same filename stem are paired into one note, with the PDF kept as a separate original. Repeated filenames remain separate and do not overwrite one another. Choose “Paste document…” to create a note from a full pasted document.

Notes with PDFs have Original, Read and Edit modes. Original displays the PDF, Read lays out the note body, and Edit lets you change that body. Choose a reading template for one note, or set a default in a folder menu. Notes without their own template inherit the setting from their parent folder. The original file is stored separately, so editing note text does not change the PDF. PDF import keeps the original and does not recognize or extract scanned text.

A document body can be up to 16 MiB. A PDF or other attachment can be up to 256 MiB, with up to 500 attachments per note. The Mac app and browser share the same encrypted library on this computer and work offline. In Read mode, export a styled PDF. The Mac app opens the system save panel. In a browser, use the print dialog and choose Save as PDF.

![Fictional reading view and styled PDF example](docs/reading.png)

![Fictional phone-sized reading example](docs/phone.png)

## Pages and collections

In 1.6.2, folders and All Notes show each parent above its indented subpages in chapter order. Pinning a subpage brings the whole group to the top. Search and tag filters show only matching pages, with their paths.

![Nested pages in a fictional travel journal](docs/nested-pages.png)

Version 1.6.0 adds a page tree for long-form work. Create an empty collection, add pages and subpages, and drag them to arrange the hierarchy. Mark a page as a template to copy its structure into a new year. The copy keeps titles, hierarchy, order, and styles, with empty bodies and attachments. Years can be inherited down the tree, and a reading style can be set as the default for child pages. Page links work in a page that has opened the same local notes library.

A collection offers Contents, Read this page, and Read all pages continuously. Export it as a styled PDF, Markdown, or a full backup with page hierarchy and attachments. Batch import of Markdown, text, PDFs, images, or a manifest shows new items, duplicates, existing items, and conflict copies for review before confirmation. Undoing the last batch moves unchanged pages to Trash. It keeps edited pages and parents with new subpages. Native full backups use a separate restore confirmation and protect against existing page ID conflicts, so they do not use batch preview or undo. Markdown exports embed images and list other attachments by name. Use a native full backup to preserve non-image originals. Review the preview, file assignments, and PDF layout yourself.

Use `manifest.json` to describe pages, parent-child relationships, styles, and attachments. File references are relative to the manifest’s directory. Different page IDs may have the same sibling title and will import as separate pages. Start with the [manifest example](docs/manifest.example.json).

![Fictional desktop page tree and collection contents](docs/collections.png)

## Downloads

- [macOS · Tipo-Notes-Local-macOS.zip](https://github.com/tipo0407/tipo-notes-local/releases/latest/download/Tipo-Notes-Local-macOS.zip) (macOS 13+, Intel and Apple Silicon)
- [Windows · Tipo-Notes-Local-Windows-x64.zip](https://github.com/tipo0407/tipo-notes-local/releases/latest/download/Tipo-Notes-Local-Windows-x64.zip)
- [Linux · Tipo-Notes-Local-Linux-x64.tar.gz](https://github.com/tipo0407/tipo-notes-local/releases/latest/download/Tipo-Notes-Local-Linux-x64.tar.gz)
- [SHA256SUMS.txt](https://github.com/tipo0407/tipo-notes-local/releases/latest/download/SHA256SUMS.txt)

The macOS app has a temporary local signature and is not notarized by Apple. If macOS does not allow it to open, keep system security protections enabled and consider building from source. The Windows and Linux releases are local web programs. They are compiled for those platforms but have not been run on the respective operating systems.

To check a published release, download all five assets into the same directory and check out the corresponding source tag. Run the following command with Node.js 20 or later to verify all checksums and the Ed25519 signature on the Mac update manifest.

```sh
node tools/verify-release.mjs /path/to/downloads
```

## Get started

### Mac app

Unzip Tipo Notes Local, move it into a writable Applications folder and launch it. On first launch, create a local password in the app (at least 10 characters). Your library is then stored on this device. Choose **Notes → Open in Local Browser…** (⌘O) and unlock with the same password. Lost passwords cannot be recovered. Keep the app running while using the browser. Quitting the app stops the local service used by the browser.

For your first upgrade from 1.0.0, download the latest release above, quit the old app and replace it with the new one. The library stays in its existing location. Back it up before upgrading. Later, choose **Check for Updates…** in the app menu. Automatic checks are off by default. When enabled, the app contacts GitHub at launch. A manual check also contacts GitHub. Before installing, the app asks for confirmation, verifies the download, backs up the current app, then installs and restarts. Save edits, finish file operations, unlock the library and lock other browser sessions before updating.

### Windows / Linux browser version

Windows and Linux use separate browser releases and do not have in-app updates. Download the matching archive above or from the [GitHub releases page](https://github.com/tipo0407/tipo-notes-local/releases/latest). After extracting the archive, open `tipo-notes-local.exe` from `Tipo-Notes-Local-Windows-x64.zip`, or run `./tipo-notes-local` from the Linux archive. Keep the terminal open while the service runs. Add `--no-open` to print the launch URL without opening a browser automatically:

```sh
./tipo-notes-local --no-open
```

Open `http://127.0.0.1:47831/` in a browser on the same device. For initial setup, use the page opened by the launcher or its private link from `--no-open`. Do not share the setup link. The default language is Chinese. Switch to English in Settings. Passwords must be at least 10 characters. A lost password cannot be recovered.

## Privacy and limits

- Designed for one local user. The service listens only on `127.0.0.1`. There is no vendor cloud storage.
- Notes and attachments are encrypted on disk. While unlocked, the contents are readable in memory. File sizes, counts and timestamps are visible on disk. There is no encryption for exported `.json` / `.tiponotes` files. Keep exports somewhere safe.
- This does not protect data on a device that is already under someone else’s control. Removed attachments may remain in the local library files.
- Locking ends the session in the current window only. Each unlocked session lasts up to 12 hours. If multiple windows edit the same item, Tipo Notes Local keeps a conflict copy.
- Changing the password replaces the encryption wrapper for the library key. You still need the original password for older full-library backups.

## Back up and restore

Choose “Export all notes” in the app to create a backup. You get `.json` when there are no attachments, or `.tiponotes` when attachments are included. Both formats are unencrypted. You can also quit the app or browser service and copy the entire library directory from its default location.

- macOS: `~/Library/Application Support/Tipo Notes Local/`
- Windows: `%LOCALAPPDATA%\Tipo Notes Local\`
- Linux: `${XDG_DATA_HOME:-~/.local/share}/Tipo Notes Local/`

To restore a full library backup, first quit the program. Put every backed-up item in an **empty directory**, then start the program with `TIPO_NOTES_DATA_DIR` pointing to that directory. Do not mix a full-library backup with an existing library. Import `.json` and `.tiponotes` through “Import text or backup” in the app. Imports add notes. Repeating an import can create duplicates.

## Screenshots

All screenshots use fictional sample notes.

Select a phrase to change its text color or highlight it from the floating toolbar.

![Floating toolbar and highlight palette](docs/highlight.png)

![Compact list in the ink theme](docs/notebooks.png)

![Initial setup example](docs/setup.png)

## Build from source

Requires Go 1.26.0 or later. Build release packages on macOS with the Xcode command-line tools installed. The script builds a universal macOS app (Intel and Apple Silicon), Windows x64 and Linux x64 packages, then creates SHA-256 checksums.

```sh
go test ./...
go build -trimpath -o tipo-notes-local .
```

To package all three builds and their checksums on macOS, install the Xcode command-line tools and run the following script.

```sh
bash tools/release.sh /absolute/path/to/output-directory
```
