#!/bin/bash
# Sign a Developer ID DMG with the release certificate, then notarize and staple it.
# Tauri notarizes the .app during the build and drops its temporary keychain
# afterwards, so the disk image still has to be signed here. An unsigned DMG
# is rejected by the notary service.
set -euo pipefail

if [[ $# -ne 1 || ! -f "$1" ]]; then
  echo "usage: notarize-macos-dmg.sh <dmg>" >&2
  exit 1
fi

dmg="$1"
for var in APPLE_CERTIFICATE APPLE_CERTIFICATE_PASSWORD APPLE_SIGNING_IDENTITY APPLE_ID APPLE_PASSWORD APPLE_TEAM_ID; do
  if [[ -z "${!var:-}" ]]; then
    echo "$var is required to notarize the DMG." >&2
    exit 1
  fi
done

work="$(mktemp -d)"
cert="$work/certificate.p12"
keychain="$work/notarize.keychain-db"
keychain_password="$(openssl rand -base64 32)"
previous=()

cleanup() {
  if [[ -f "$keychain" ]]; then
    security delete-keychain "$keychain" >/dev/null 2>&1 || true
  fi
  rm -rf "$work"
}
trap cleanup EXIT

printf '%s' "$APPLE_CERTIFICATE" | base64 -D > "$cert"
security create-keychain -p "$keychain_password" "$keychain" >/dev/null
security set-keychain-settings -lut 21600 "$keychain"
security unlock-keychain -p "$keychain_password" "$keychain"
security import "$cert" -k "$keychain" -P "$APPLE_CERTIFICATE_PASSWORD" -T /usr/bin/codesign >/dev/null
security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$keychain_password" "$keychain" >/dev/null

while IFS= read -r line; do
  line="${line#"${line%%[![:space:]]*}"}"
  line="${line%"${line##*[![:space:]]}"}"
  line="${line#\"}"
  line="${line%\"}"
  if [[ -n "$line" && "$line" != "$keychain" ]]; then
    previous+=("$line")
  fi
done < <(security list-keychains -d user)
# Bash 3.2 (the macOS /bin/bash) errors on an empty array under `set -u`.
if [[ ${#previous[@]} -eq 0 ]]; then
  security list-keychains -d user -s "$keychain" >/dev/null
else
  security list-keychains -d user -s "$keychain" "${previous[@]}" >/dev/null
fi

identity="$(security find-identity -v -p codesigning "$keychain" | sed -n 's/.*"\(.*\)"/\1/p' | head -1)"
if [[ -z "$identity" ]]; then
  echo "The Apple certificate did not yield a codesigning identity." >&2
  exit 1
fi
if [[ "$identity" != *"$APPLE_SIGNING_IDENTITY"* ]]; then
  echo "Imported identity does not match APPLE_SIGNING_IDENTITY." >&2
  exit 1
fi

codesign --force --sign "$identity" --timestamp --keychain "$keychain" "$dmg"
codesign --verify --verbose=2 "$dmg"
xcrun notarytool submit "$dmg" \
  --apple-id "$APPLE_ID" --password "$APPLE_PASSWORD" \
  --team-id "$APPLE_TEAM_ID" --wait
xcrun stapler staple "$dmg"
xcrun stapler validate "$dmg"
