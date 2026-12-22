#!/bin/sh
# ClearEvo.com DICOM Viewer - review round 2 (reviewer A): runs the fable_d3_r2a_*.mjs browser checks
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
# Own Chrome (WebGL through SwiftShader, CDP 9470) and own page server (8470). The node checks of this round
# (fable_d3_r2a_*.test.js) run with plain `node --test`. Every check here FAILS on commit 5435fe0.
#   ./fable_d3_r2a_run.sh            all checks
#   ./fable_d3_r2a_run.sh data_edge  one check (fable_d3_r2a_data_edge.mjs)
# Needs: google-chrome/chromium, node >= 22, python3 + pydicom + numpy (PY=python3.13 where python3 lacks them).
cd "$(dirname "$0")"
PY=${PY:-python3}
[ -f ../browser/data/r2a_pad_00.dcm ] || $PY fable_d3_r2a_gen.py
CHROME=$(command -v google-chrome || command -v chromium-browser || command -v chromium)
PROFILE=$(mktemp -d)
"$CHROME" --headless=new --use-angle=swiftshader --enable-unsafe-swiftshader --remote-debugging-port=9470 --window-size=1200,800 \
  --user-data-dir="$PROFILE" about:blank >/dev/null 2>&1 &
CHROME_PID=$!
$PY -m http.server 8470 --bind 127.0.0.1 --directory ../../public >/dev/null 2>&1 &
SRV_PID=$!
cleanup() { kill $CHROME_PID $SRV_PID 2>/dev/null; wait $CHROME_PID 2>/dev/null; [ -n "$PROFILE" ] && { rm -rf "$PROFILE" 2>/dev/null || { sleep 1; rm -rf "$PROFILE" 2>/dev/null; } || true; }; }
trap cleanup EXIT
sleep 4
rc=0
for t in ${1:-data_edge}; do
  echo "---- $t"
  PORT=8470 CDP=9470 node "fable_d3_r2a_$t.mjs" || rc=1
done
[ $rc -eq 0 ] && echo 'review checks ok' || echo 'REVIEW CHECKS FAILED'
exit $rc
