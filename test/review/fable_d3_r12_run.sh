#!/bin/sh
# ClearEvo.com DICOM Viewer - review round 12 (reviewer F): runs the fable_d3_r12_*.mjs browser checks (the fly-through)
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
# Own Chrome (WebGL through SwiftShader, CDP 9500) and own page server (8500). Every check here FAILS on 1d091c5: each
# is one review finding (the reason is at the top of its file). All data is synthetic.
#   ./fable_d3_r12_run.sh               all checks
#   ./fable_d3_r12_run.sh pause_wall    one check
# Needs: google-chrome/chromium, node >= 22, python3 + pydicom + numpy (PY=python3.13 where python3 lacks them).
cd "$(dirname "$0")"
PY=${PY:-python3}
[ -f ../browser/data/vol_sag_29.dcm ] || (cd ../browser && $PY gen_dicom.py)
[ -f ../browser/data/r1b_vol.zip ] || $PY fable_d3_r1b_gen.py
[ -f ../browser/data/r12_fine_09.dcm ] || $PY fable_d3_r12_gen.py
CHROME=$(command -v google-chrome || command -v chromium-browser || command -v chromium)
PROFILE=$(mktemp -d)
SERVED=$(mktemp -d)
ln -s "$(pwd)/../browser/data/r1b_vol.zip" "$SERVED/r1b_vol.zip"
"$CHROME" --headless=new --no-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader --remote-debugging-port=9500 --window-size=1200,800 \
  --user-data-dir="$PROFILE" about:blank >/dev/null 2>&1 &
CHROME_PID=$!
python3 fable_d3_r1b_serve.py 8500 ../../public "$SERVED" >/dev/null 2>&1 &
SRV_PID=$!
cleanup() { kill $CHROME_PID $SRV_PID 2>/dev/null; wait $CHROME_PID 2>/dev/null; rm -rf "$SERVED"; [ -n "$PROFILE" ] && { rm -rf "$PROFILE" 2>/dev/null || { sleep 1; rm -rf "$PROFILE" 2>/dev/null; } || true; }; }
trap cleanup EXIT
sleep 4
export CDP=9500 PORT=8500
rc=0
for t in ${1:-pause_wall aside_note voxel_said}; do
  echo "---- $t"
  node "fable_d3_r12_$t.mjs" || rc=1
done
[ $rc -eq 0 ] && echo 'review checks ok' || echo 'REVIEW CHECKS FAILED'
exit $rc
