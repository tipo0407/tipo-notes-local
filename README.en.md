# Tipo Notes Local 1.0.0

[简体中文](README.md) · [Get the latest release](https://github.com/tipo0407/tipo-notes-local/releases/latest)

![An outdoor journal in the warm paper theme](docs/editor-en.png)

**Your notes stay on your computer.** Open the same encrypted library in the Mac app and your browser. No registration, internet connection or hosted service required.

Organize notes with folders and tags. Switch between compact titles and rich previews, search text, highlight a selection, annotate inline images and adjust each pane’s font size.

## Downloads

- [macOS · Tipo-Notes-Local-macOS.zip](https://github.com/tipo0407/tipo-notes-local/releases/latest/download/Tipo-Notes-Local-macOS.zip) (macOS 13+, Intel and Apple Silicon)
- [Windows · Tipo-Notes-Local-Windows-x64.zip](https://github.com/tipo0407/tipo-notes-local/releases/latest/download/Tipo-Notes-Local-Windows-x64.zip)
- [Linux · Tipo-Notes-Local-Linux-x64.tar.gz](https://github.com/tipo0407/tipo-notes-local/releases/latest/download/Tipo-Notes-Local-Linux-x64.tar.gz)
- [SHA256SUMS.txt](https://github.com/tipo0407/tipo-notes-local/releases/latest/download/SHA256SUMS.txt)

The macOS app has a temporary local signature and is not notarized by Apple. If macOS does not allow it to open, keep system security protections enabled and consider building from source. The Windows and Linux releases are local web programs. They are compiled for those platforms but have not been run on the respective operating systems.

## Get started

### Mac app

Unzip and launch Tipo Notes Local. On first launch, create a local password in the app (at least 10 characters). Your library is then stored on this device. Choose **Notes → Open in Local Browser…** (⌘O) and unlock with the same password. Lost passwords cannot be recovered. Keep the app running while using the browser. Quitting the app stops the local service used by the browser.

### Windows / Linux browser version

After extracting the archive, open `tipo-notes-local.exe` from `Tipo-Notes-Local-Windows-x64.zip`, or run `./tipo-notes-local` from the Linux archive. Keep the terminal open while the service runs. Add `--no-open` to print the launch URL without opening a browser automatically:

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

Requires Go 1.26.0 or later.

```sh
go test ./...
go build -trimpath -o tipo-notes-local .
```

To package all three builds and their checksums on macOS, install the Xcode command-line tools and run the following script.

```sh
bash tools/release.sh /absolute/path/to/output-directory
```
