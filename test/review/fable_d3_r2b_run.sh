#!/bin/sh
# ClearEvo.com DICOM Viewer - review round 2 (reviewer B): runs the fable_d3_r2b_*.mjs browser checks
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
# Own Chrome (WebGL through SwiftShader, CDP 9480) and own Range server with a byte counter, a delay and a fault
# switch (8480). Every check here FAILS on 5435fe0: each is one review finding.
#   ./fable_d3_r2b_run.sh               all checks
#   ./fable_d3_r2b_run.sh arrow_keys    one check (fable_d3_r2b_arrow_keys.mjs)
# Needs: google-chrome/chromium, node >= 22, python3 + pydicom + numpy (PY=python3.13 where python3 lacks them).
cd "$(dirname "$0")"
PY=${PY:-python3}
[ -f ../browser/data/vol_sag_29.dcm ] || (cd ../browser && $PY gen_dicom.py)
[ -f ../browser/data/r1b_vol.zip ] || $PY fable_d3_r1b_gen.py
[ -f ../browser/data/r2b_gap.zip ] || $PY fable_d3_r2b_gen.py
CHROME=$(command -v google-chrome || command -v chromium-browser || command -v chromium)
PROFILE=$(mktemp -d)
"$CHROME" --headless=new --no-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader --remote-debugging-port=9480 --window-size=1200,800 \
  --user-data-dir="$PROFILE" about:blank >/dev/null 2>&1 &
CHROME_PID=$!
$PY fable_d3_r2b_serve.py 8480 ../../public ../browser/data >/dev/null 2>&1 &
SRV_PID=$!
cleanup() { kill $CHROME_PID $SRV_PID 2>/dev/null; wait $CHROME_PID 2>/dev/null; [ -n "$PROFILE" ] && { rm -rf "$PROFILE" 2>/dev/null || { sleep 1; rm -rf "$PROFILE" 2>/dev/null; } || true; }; }
trap cleanup EXIT
sleep 4
export BASE=http://127.0.0.1:8480 CDP=9480
rc=0
for t in ${1:-remote_positions failed_read arrow_keys double_tap save_blank a11y_names keyboard_turn}; do
  echo "---- $t"
  node "fable_d3_r2b_$t.mjs" || rc=1
done
[ $rc -eq 0 ] && echo 'review checks ok' || echo 'REVIEW CHECKS FAILED'
exit $rc
