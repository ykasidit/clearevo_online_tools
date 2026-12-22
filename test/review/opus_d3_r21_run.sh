#!/bin/sh
# ClearEvo.com DICOM Viewer - review round 21 (reviewer Opus, the merge): runs the opus_d3_r21_* checks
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
# Every check here FAILS on ce57520: each is one review finding (the reason is at the top of its file).
#   batray_runner      node test (no browser)
#   engine_file_late   browser check: own headless Chrome (WebGL through SwiftShader, CDP 9560) and page server (8560)
#   ./opus_d3_r21_run.sh              all checks
#   ./opus_d3_r21_run.sh engine_file_late  one check
# Needs: node >= 22; google-chrome/chromium and python3 + pydicom + numpy (PY=python3.13
# where python3 lacks them). No patient data.
cd "$(dirname "$0")"
PY=${PY:-python3}
CHECKS=${1:-batray_runner engine_file_late}
rc=0
case " $CHECKS " in *' batray_runner '*) echo '---- batray_runner'; node --test opus_d3_r21_batray_runner.test.js || rc=1;; esac
CHECKS=$(echo " $CHECKS " | sed 's/ batray_runner / /')
if [ -z "$(echo $CHECKS)" ]; then exit $rc; fi
[ -f ../browser/data/vol_sag_29.dcm ] || $PY ../browser/gen_dicom.py >/dev/null || exit 1
CHROME=$(command -v google-chrome || command -v chromium-browser || command -v chromium)
PROFILE=$(mktemp -d)
SERVED=$(mktemp -d)
"$CHROME" --headless=new --no-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader --remote-debugging-port=9560 --window-size=1200,800 \
  --user-data-dir="$PROFILE" about:blank >/dev/null 2>&1 &
CHROME_PID=$!
python3 fable_d3_r1b_serve.py 8560 ../../public "$SERVED" >/dev/null 2>&1 &
SRV_PID=$!
cleanup() { kill $CHROME_PID $SRV_PID 2>/dev/null; wait $CHROME_PID 2>/dev/null; rm -rf "$SERVED"; rm -rf "$PROFILE" 2>/dev/null || { sleep 1; rm -rf "$PROFILE" 2>/dev/null; } || true; }
trap cleanup EXIT
sleep 4
export CDP=9560 PORT=8560 BASE=http://127.0.0.1:8560
for t in $CHECKS; do
  echo "---- $t"
  node "opus_d3_r21_$t.mjs" || rc=1
done
[ $rc -eq 0 ] && echo 'review checks ok' || echo 'REVIEW CHECKS FAILED'
exit $rc
