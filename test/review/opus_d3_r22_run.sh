#!/bin/sh
# ClearEvo.com DICOM Viewer - review round 22 (reviewer O): runs the opus_d3_r22_* checks (a shared place, one view at a time)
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
# Own Chrome (WebGL through SwiftShader, CDP 9610, or $CDP) and own page server (8610, or $PORT). Every check here FAILS
# on ea3fe23: each is one review finding (the reason is at the top of its file). All data is synthetic.
#   ./opus_d3_r22_run.sh               all checks
#   ./opus_d3_r22_run.sh turned_aim       one check
# Needs: google-chrome/chromium, node >= 22, python3 + pydicom + numpy (PY=python3.13 where python3 lacks them).
cd "$(dirname "$0")"
PY=${PY:-python3}
[ -f ../browser/data/vol_sag_29.dcm ] || (cd ../browser && $PY gen_dicom.py)
CHROME=$(command -v google-chrome || command -v chromium-browser || command -v chromium)
PROFILE=$(mktemp -d)
"$CHROME" --headless=new --no-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader --remote-debugging-port=${CDP:-9610} --window-size=1200,800 \
  --user-data-dir="$PROFILE" about:blank >/dev/null 2>&1 &
CHROME_PID=$!
python3 ../browser/serve.py ${PORT:-8610} ../../public >/dev/null 2>&1 &
SRV_PID=$!
cleanup() { kill $CHROME_PID $SRV_PID 2>/dev/null; wait $CHROME_PID 2>/dev/null; rm -rf "$PROFILE" 2>/dev/null || { sleep 1; rm -rf "$PROFILE" 2>/dev/null; } || true; }
trap cleanup EXIT
sleep 4
export CDP=${CDP:-9610} PORT=${PORT:-8610}
rc=0
[ -n "$1" ] || node --test opus_d3_r22_*.test.js || rc=1
for t in ${1:-turned_aim detail_box all_series other_series start_goto rotate_flight button_3d unread_image dialog_keys png_as prefetch_spin}; do
  echo "---- $t"
  node "opus_d3_r22_$t.mjs" || rc=1
done
[ $rc -eq 0 ] && echo 'review checks ok' || echo 'REVIEW CHECKS FAILED'
exit $rc
