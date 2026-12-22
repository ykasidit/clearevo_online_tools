#!/bin/sh
# ClearEvo.com DICOM Viewer - review round 15 (reviewer Opus): runs the opus_d3_r15_* checks
# Copyright (C) 2026 Kasidit Yusuf
#
# This program is free software; you can redistribute it and/or modify it
# under the terms of the GNU General Public License as published by the Free
# Software Foundation; either version 2 of the License, or (at your option)
# any later version.
#
# This program is distributed in the hope that it will be useful, but WITHOUT
# ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or
# FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for
# more details: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
# Source: https://github.com/ykasidit/clearevo_online_tools
#
# Every check here FAILS on a2b8d55: each is one review finding (the reason is at the top of its file).
#   face_tilt        node check of the engine (the WebAssembly build the page loads); no browser
#   aim_unoriented   browser checks: own headless Chrome (WebGL through SwiftShader, CDP 9490) and page server (8490)
#   aim_in_detail
#   press_still
#   ./opus_d3_r15_run.sh                 all checks
#   ./opus_d3_r15_run.sh aim_in_detail   one check
# Needs: node >= 22; for the browser checks google-chrome/chromium and python3 + pydicom + numpy (PY=python3.13
# where python3 lacks them). No patient data.
cd "$(dirname "$0")"
PY=${PY:-python3}
CHECKS=${1:-face_tilt aim_unoriented aim_in_detail press_still}
rc=0
browser=0
for t in $CHECKS; do case "$t" in face_*) ;; *) browser=1;; esac; done
if [ $browser -eq 1 ]; then
  [ -f ../browser/data/vol_ax_00.dcm ] && [ -f ../browser/data/ct1.dcm ] || (cd ../browser && $PY gen_dicom.py) || exit 1
  CHROME=$(command -v google-chrome || command -v chromium-browser || command -v chromium)
  PROFILE=$(mktemp -d)
  SERVED=$(mktemp -d)
  "$CHROME" --headless=new --no-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader --remote-debugging-port=9490 --window-size=1200,800 \
    --user-data-dir="$PROFILE" about:blank >/dev/null 2>&1 &
  CHROME_PID=$!
  python3 fable_d3_r1b_serve.py 8490 ../../public "$SERVED" >/dev/null 2>&1 &
  SRV_PID=$!
  cleanup() { kill $CHROME_PID $SRV_PID 2>/dev/null; wait $CHROME_PID 2>/dev/null; rm -rf "$SERVED"; rm -rf "$PROFILE" 2>/dev/null || { sleep 1; rm -rf "$PROFILE" 2>/dev/null; } || true; }
  trap cleanup EXIT
  sleep 4
fi
export CDP=9490 PORT=8490 BASE=http://127.0.0.1:8490
for t in $CHECKS; do
  echo "---- $t"
  case "$t" in
    face_*) node --test "opus_d3_r15_$t.test.js" || rc=1 ;;
    *) node "opus_d3_r15_$t.mjs" || rc=1 ;;
  esac
done
[ $rc -eq 0 ] && echo 'review checks ok' || echo 'REVIEW CHECKS FAILED'
exit $rc
