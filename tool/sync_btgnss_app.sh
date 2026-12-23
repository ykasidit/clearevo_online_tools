#!/bin/sh
# The live viewer (public/btgnss/) shows the Bluetooth GNSS app's own screen: this copies the app's page
# (bluetooth_gnss/panels, what its copyWeb gradle task puts into the APK) to public/btgnss/app/, unchanged.
# Run after a change of panels/; test/btgnss_viewer.test.js fails while the two differ (when the app's repo is there).
# Usage: tool/sync_btgnss_app.sh [bluetooth_gnss checkout, default ../bluetooth_gnss]
set -e
cd "$(dirname "$0")/.."
SRC="${1:-../bluetooth_gnss}/panels"
[ -f "$SRC/viewer-bridge.js" ] || { echo "no app screen with viewer-bridge.js in $SRC"; exit 1; }
rm -rf public/btgnss/app
mkdir -p public/btgnss/app
(cd "$SRC" && find . \( -name node_modules -o -name test \) -prune -o -type f ! -name 'package*.json' ! -name tsconfig.json ! -name 'eslint.config.*' -print) | while read -r f; do
	mkdir -p "public/btgnss/app/$(dirname "$f")"
	cp "$SRC/$f" "public/btgnss/app/$f"
done
echo "public/btgnss/app: $(find public/btgnss/app -type f | wc -l) files"
