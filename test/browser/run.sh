#!/bin/sh
# Browser test harness for the fun tools - drives REAL pages in headless Chrome
# via CDP (real mouse/touch/wheel input, screenshot-verified drawing):
#   smoke.mjs     - every tool page loads with no console errors / failed requests
#   batray_freeze.mjs - BatRay over a fake BLE device: a frozen tab must not
#                   replay queued readings or sit on a dead "connected"
#   batray_history.mjs - stored history: OPFS day files survive a reload, gzip compaction, uPlot card, delete sheet
#   batray_tv.mjs   - Show on TV: real encode, stubbed relay, ffmpeg decodes the stream
#   batray_ui.mjs   - UI_GUIDELINES.md on the real page: 48 px targets, sheets, Back, tabs, low power
#   batray_log.mjs  - the debug log header, error capture and Upload log
#   batray_compat.mjs - the browser gate (old Chrome / Firefox reader / old Firefox viewer) and the time lines under "updated"
#   batray_status.mjs - the reader status and last words, the viewer's offline box and sheet, the boot trail, Browse upload
#   batray_resume.mjs - a reopened reader resumes after the 30 s countdown (Now / Cancel / run out / no getDevices), the setup checklist and its sign
#   batray_tone.mjs  - the quiet tone (0.9.106): plays while a reader reads or shares, audible to Chrome, browser pause retried, autoplay waits for a tap, off in Notes / the media notification
#   batray_push.mjs  - the "reader stopped" push: sign-up while sharing (stubbed push service), the real service worker shows it, a stop forgets it
#   batray_histoff.mjs - no location ever (header, zero calls, nothing sent) and the greyed History card when nothing can be kept
#   batray_tabs.mjs - one store per tab: two tabs store at once, a reopened reader adopts its closed store, Browse lists and deletes every tab's
#   btgnss_viewer.mjs - the Bluetooth GNSS live viewer over its own fake relay and Chrome: several phones, retained ages, wrong key
#   btgnss_open.mjs - the live viewer opened from a link, looked at frame by frame: one calm Opening, then the whole screen (--measure: a timeline)
#   dicom_place.mjs - a place shared as a link and opened by somebody else; one view at a time on a phone
#   dicom_3d.mjs  - the DICOM viewer's 3D panel: layout (left / alone on a phone), orientation, tap-to-slice, All series,
#                   Cancel / Continue, the 3D button, a series switch mid-build, not-a-stack
#   clinician.mjs - 24-scenario DICOM viewer suite (measure landing under
#                   zoom/pan/rotate/flip/hi-DPI, wheel/keys/slider, cine,
#                   multi-frame US, tags, capture-with-overlay)
#   probe.mjs     - trackpad pinch (ctrl+wheel), touch-pinch during measure, slider (diagnostic)
#   repro.mjs     - measure landing incl. persisted A-/A+ body zoom (diagnostic)
# clinician_real.mjs (not run here - needs the ~150MB SCDS demo download) runs the
# data-agnostic scenarios on the REAL demo scan CD:
#   BASE=https://www.clearevo.com node clinician_real.mjs
#
# Local (default, serves public/ on :8077):  ./run.sh
# Against the deployed site:                 BASE=https://www.clearevo.com ./run.sh
# Against the hashed build:                  ./build.sh && SERVE_DIR=dist ./run.sh
# Needs: google-chrome/chromium, node >= 22, python3 + pydicom + numpy (test data gen).
set -e
cd "$(dirname "$0")"
[ -f data/vol_sag_29.dcm ] || python3 gen_dicom.py
CHROME=$(command -v google-chrome || command -v chromium-browser || command -v chromium)
PROFILE=""; CHROME_PID=""
# a fresh Chrome profile: the tab-store tests (resume, tabs, log) read every tab record and store on the origin, and
# earlier suites leave theirs behind - each of those gets a clean browser of its own
fresh_chrome() {
  [ -n "$CHROME_PID" ] && { kill $CHROME_PID 2>/dev/null; wait $CHROME_PID 2>/dev/null; }
  [ -n "$PROFILE" ] && rm -rf "$PROFILE"
  PROFILE=$(mktemp -d)
  "$CHROME" --headless=new --disable-gpu --remote-debugging-port=9333 --window-size=1200,800 --autoplay-policy=no-user-gesture-required \
    --user-data-dir="$PROFILE" about:blank >/dev/null 2>&1 &
  CHROME_PID=$!
  sleep 3
}
fresh_chrome
SRV_PID=""
if [ -z "$BASE" ]; then
  python3 serve.py 8077 "../../${SERVE_DIR:-public}" >/dev/null 2>&1 &   # the live site's COOP/COEP headers (serve.py)
  SRV_PID=$!
fi
cleanup() { kill $CHROME_PID $SRV_PID 2>/dev/null; wait $CHROME_PID 2>/dev/null; [ -n "$PROFILE" ] && rm -rf "$PROFILE"; }
trap cleanup EXIT
sleep 3
rc=0
node smoke.mjs || rc=1
node clinician.mjs || rc=1
node dicom_3d.mjs || rc=1
node dicom_place.mjs || rc=1
node batray_freeze.mjs || rc=1
node batray_history.mjs || rc=1
node batray_tv.mjs || rc=1
node batray_ui.mjs || rc=1
node batray_compat.mjs || rc=1
node batray_status.mjs || rc=1
node batray_as_the_app.mjs || rc=1
for t in two_packs row_lost; do node review9_sonnet_$t.mjs || rc=1; done   # stored rows to viewers, review 9
fresh_chrome; node batray_resume.mjs || rc=1
node batray_push.mjs || rc=1
node batray_tone.mjs || rc=1
node batray_histoff.mjs || rc=1
node batray_app_page.mjs || rc=1          # the page as the Android app's screen: its own server and browser
node review5_fable_app_page.mjs || rc=1
node review7_fable_app_page.mjs || rc=1
for t in steps rename_viewer; do [ $t = steps ] && f=review6_fable_upgrade_steps.mjs || f=review6_fable_rename_viewer.mjs; node review6_fable_upgrade.mjs $f || rc=1; done   # the deployed page beside this one
node btgnss_viewer.mjs || rc=1             # its own server and Chrome (port 9471)
node btgnss_open.mjs || rc=1               # its own server and browser: what is seen while a link opens
for t in review_share1_*.mjs review_share2_*.mjs; do node "$t" || rc=1; done   # the live viewer, review rounds 1 and 2
if [ -f ../../../bluetooth_gnss/panels/viewer-bridge.js ]; then node btgnss_live.mjs --secs=12 || rc=1; fi   # needs the app beside this repo
fresh_chrome; node batray_tabs.mjs || rc=1
fresh_chrome; node batray_log.mjs || rc=1      # last: it throws deliberate errors that Chrome replays to the next Runtime.enable
node probe.mjs
node repro.mjs
[ $rc -eq 0 ] && echo 'browser tests ok' || echo 'BROWSER TESTS FAILED'
exit $rc
