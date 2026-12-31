#!/bin/bash
set -euo pipefail

server="${1:?Specify the absolute path to the universal server executable}"
dest="${2:?Specify the absolute output directory}"
[[ "$server" = /* && "$dest" = /* && -f "$server" ]] || {
  echo "Expected an existing server and absolute paths." >&2
  exit 1
}

cd "$(dirname "$0")"
lipo "$server" -verify_arch arm64 x86_64

temp="$(mktemp -d /private/tmp/tipo-notes-local-build.XXXXXXXX)"
trap 'rm -rf "$temp"' EXIT
app="$temp/拾页本地版.app"
icons="$temp/TipoNotes.iconset"
cache="$temp/cache"
mkdir -p "$dest" "$app/Contents/MacOS" "$app/Contents/Resources" "$icons" "$cache"
cp Info.plist "$app/Contents/"
[[ -s UpdatePublicKey.txt ]] || { echo "Update public key missing" >&2; exit 1; }
cp UpdatePublicKey.txt "$app/Contents/Resources/"
cp ../THIRD_PARTY_NOTICES.md "$app/Contents/Resources/"
cp "$server" "$app/Contents/MacOS/notes-server"
chmod 755 "$app/Contents/MacOS/notes-server"

swiftc -module-cache-path "$cache" Icon.swift -o "$temp/icon"
"$temp/icon" "$temp/icon.png"
for n in 16 32 128 256 512; do
  sips -z "$n" "$n" "$temp/icon.png" --out "$icons/icon_${n}x${n}.png" >/dev/null
  sips -z "$((n*2))" "$((n*2))" "$temp/icon.png" --out "$icons/icon_${n}x${n}@2x.png" >/dev/null
done
iconutil -c icns "$icons" -o "$app/Contents/Resources/TipoNotes.icns"

for arch in arm64 x86_64; do
  swiftc -parse-as-library -swift-version 5 -O -target "$arch-apple-macos13.0" \
    -module-cache-path "$cache" Main.swift DocumentPDF.swift LocalUpdate.swift UpdateInstaller.swift -o "$temp/$arch"
done
lipo -create "$temp/arm64" "$temp/x86_64" -output "$app/Contents/MacOS/TipoNotesLocal"
lipo "$app/Contents/MacOS/TipoNotesLocal" -verify_arch arm64 x86_64
codesign --force --sign - --timestamp=none "$app/Contents/MacOS/notes-server"
codesign --force --sign - --timestamp=none "$app"
codesign --verify --deep --strict "$app"

# The signed zip is self-contained. The build never runs either executable.
ditto -c -k --norsrc --keepParent "$app" "$dest/Tipo-Notes-Local-macOS.zip"
