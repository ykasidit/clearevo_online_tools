#!/bin/sh
# ClearEvo.com DICOM Viewer - review round 20 (reviewer Opus): runs the opus_d3_r20_* checks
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
# Every check here FAILS on 47a44d6: each is one review finding (the reason is at the top of its file).
#   no_second_engine   browser check: own headless Chrome (WebGL through SwiftShader, CDP 9540) and page server (8540)
#   ./opus_d3_r20_run.sh              all checks
#   ./opus_d3_r20_run.sh no_second_engine  one check
# Needs: node >= 22; google-chrome/chromium and python3 + pydicom + numpy (PY=python3.13
# where python3 lacks them). No patient data.
cd "$(dirname "$0")"
PY=${PY:-python3}
CHECKS=${1:-no_second_engine}
rc=0
R20_DATA=$(mktemp -d); export R20_DATA
$PY opus_d3_r20_gen.py "$R20_DATA" >/dev/null || exit 1
CHROME=$(command -v google-chrome || command -v chromium-browser || command -v chromium)
PROFILE=$(mktemp -d)
SERVED=$(mktemp -d)
"$CHROME" --headless=new --no-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader --remote-debugging-port=9540 --window-size=1200,800 \
  --user-data-dir="$PROFILE" about:blank >/dev/null 2>&1 &
CHROME_PID=$!
python3 fable_d3_r1b_serve.py 8540 ../../public "$SERVED" >/dev/null 2>&1 &
SRV_PID=$!
cleanup() { kill $CHROME_PID $SRV_PID 2>/dev/null; wait $CHROME_PID 2>/dev/null; rm -rf "$SERVED" "$R20_DATA"; rm -rf "$PROFILE" 2>/dev/null || { sleep 1; rm -rf "$PROFILE" 2>/dev/null; } || true; }
trap cleanup EXIT
sleep 4
export CDP=9540 PORT=8540 BASE=http://127.0.0.1:8540
for t in $CHECKS; do
  echo "---- $t"
  node "opus_d3_r20_$t.mjs" || rc=1
done
[ $rc -eq 0 ] && echo 'review checks ok' || echo 'REVIEW CHECKS FAILED'
exit $rc
