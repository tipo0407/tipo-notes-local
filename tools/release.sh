#!/bin/bash
# Run on macOS with Go 1.26+, Xcode command-line tools and a fresh destination.
set -euo pipefail
cd "$(dirname "$0")/.."
out="${1:?Pass an absolute directory to receive the packages}"
[[ "$out" == /* ]] || { echo "Expected an absolute output path" >&2; exit 2; }
mkdir -p "$out"
temp="$(mktemp -d /private/tmp/tipo-notes-release.XXXXXXXX)"
trap 'rm -rf "$temp"' EXIT
export CGO_ENABLED=0 COPYFILE_DISABLE=1
export GOTOOLCHAIN=local
build_server() {
  GOOS="$1" GOARCH="$2" go build -buildvcs=false -trimpath -ldflags="-s -w" -o "$3" .
}
build_server darwin arm64 "$temp/arm"
build_server darwin amd64 "$temp/intel"
lipo -create "$temp/arm" "$temp/intel" -output "$temp/server"
bash mac/build.sh "$temp/server" "$temp"
for platform in windows linux; do
  mkdir -p "$temp/$platform"
  cp THIRD_PARTY_NOTICES.md "$temp/$platform/"
done
build_server windows amd64 "$temp/windows/tipo-notes-local.exe"
build_server linux amd64 "$temp/linux/tipo-notes-local"
(
  cd "$temp/windows"
  zip -q -X "$temp/Tipo-Notes-Local-Windows-x64.zip" tipo-notes-local.exe THIRD_PARTY_NOTICES.md
)
(
  cd "$temp/linux"
  tar --uid 0 --gid 0 --uname root --gname root -czf "$temp/Tipo-Notes-Local-Linux-x64.tar.gz" tipo-notes-local THIRD_PARTY_NOTICES.md
)
(
  cd "$temp"
  shasum -a 256 Tipo-Notes-Local-* > SHA256SUMS.txt
  shasum -a 256 -c SHA256SUMS.txt
  cp Tipo-Notes-Local-* SHA256SUMS.txt "$out/"
)
