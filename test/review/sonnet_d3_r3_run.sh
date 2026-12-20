#!/bin/sh
# ClearEvo.com DICOM Viewer - review round 3 (reviewer S): runs the sonnet_d3_r3_*.mjs browser checks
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
# Own Chrome (WebGL through SwiftShader, CDP 9500) and own page server with HTTP Range (8500). Every check here FAILS on
# e7250ec: each is one review finding (the reason is at the top of its file).
#   ./sonnet_d3_r3_run.sh                 all checks
#   ./sonnet_d3_r3_run.sh phone_controls  one check (sonnet_d3_r3_phone_controls.mjs)
# Needs: google-chrome/chromium, node >= 22, python3 + pydicom + numpy (PY=python3.13 where python3 lacks them).
cd "$(dirname "$0")"
PY=${PY:-python3}
[ -f ../browser/data/vol_sag_29.dcm ] || (cd ../browser && $PY gen_dicom.py)
CHROME=$(command -v google-chrome || command -v chromium-browser || command -v chromium)
PROFILE=$(mktemp -d)
"$CHROME" --headless=new --use-angle=swiftshader --enable-unsafe-swiftshader --remote-debugging-port=9500 --window-size=1200,800 \
  --user-data-dir="$PROFILE" about:blank >/dev/null 2>&1 &
CHROME_PID=$!
python3 fable_d3_r1b_serve.py 8500 ../../public ../browser/data >/dev/null 2>&1 &
SRV_PID=$!
cleanup() { kill $CHROME_PID $SRV_PID 2>/dev/null; wait $CHROME_PID 2>/dev/null; [ -n "$PROFILE" ] && { rm -rf "$PROFILE" 2>/dev/null || { sleep 1; rm -rf "$PROFILE" 2>/dev/null; } || true; }; }
trap cleanup EXIT
sleep 4
rc=0
for t in ${1:-phone_controls cut_inert progress_live wheel_line_mode pad_covers_progress th_level_clip cancel_target cancel_focus}; do
  echo "---- $t"
  node "sonnet_d3_r3_$t.mjs" || rc=1
done
[ $rc -eq 0 ] && echo 'review checks ok' || echo 'REVIEW CHECKS FAILED'
exit $rc
