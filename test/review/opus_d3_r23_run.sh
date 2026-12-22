#!/bin/sh
# ClearEvo.com DICOM Viewer - review round 23 (reviewer O): runs the opus_d3_r23_* checks (a shared place, one view at a time)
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
# Own Chrome (WebGL through SwiftShader, CDP 9640, or $CDP) and own page server (8640, or $PORT). Every check here FAILS
# on e847278: each is one review finding (the reason is at the top of its file). All data is synthetic.
#   ./opus_d3_r23_run.sh               all checks
#   ./opus_d3_r23_run.sh second_share       one check
# Needs: google-chrome/chromium, node >= 22, python3 + pydicom + numpy (PY=python3.13 where python3 lacks them).
cd "$(dirname "$0")"
PY=${PY:-python3}
[ -f ../browser/data/vol_sag_29.dcm ] || (cd ../browser && $PY gen_dicom.py)
CHROME=$(command -v google-chrome || command -v chromium-browser || command -v chromium)
PROFILE=$(mktemp -d)
"$CHROME" --headless=new --no-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader --remote-debugging-port=${CDP:-9640} --window-size=1200,800 \
  --user-data-dir="$PROFILE" about:blank >/dev/null 2>&1 &
CHROME_PID=$!
python3 ../browser/serve.py ${PORT:-8640} ../../public >/dev/null 2>&1 &
SRV_PID=$!
cleanup() { kill $CHROME_PID $SRV_PID 2>/dev/null; wait $CHROME_PID 2>/dev/null; rm -rf "$PROFILE" 2>/dev/null || { sleep 1; rm -rf "$PROFILE" 2>/dev/null; } || true; }
trap cleanup EXIT
sleep 4
export CDP=${CDP:-9640} PORT=${PORT:-8640}
rc=0
for t in ${1:-second_share same_eye detail_out flight_goes_on source_stays dialog_big_text start_wheel unread_swipe drag_out}; do
  echo "---- $t"
  node "opus_d3_r23_$t.mjs" || rc=1
done
[ $rc -eq 0 ] && echo 'review checks ok' || echo 'REVIEW CHECKS FAILED'
exit $rc
