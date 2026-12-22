#!/bin/sh
# ClearEvo.com DICOM Viewer - review round 7 (geometry, reviewer Opus): runs the opus_d3_r7_* checks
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
# Own Chrome (WebGL through SwiftShader, CDP 9490) and own page server (8490); its temp profile is removed at the end.
# Every check here FAILS on 14ae363: each is one review finding (phantoms: opus_d3_r7_gen.py, no patient data).
#   ./opus_d3_r7_run.sh                 all checks
#   ./opus_d3_r7_run.sh halfslice_cut   one browser check (opus_d3_r7_halfslice_cut.mjs)
#   ./opus_d3_r7_run.sh rank_gap        the node check (opus_d3_r7_rank_gap.test.js)
# Needs: google-chrome/chromium, node >= 22, python3 + pydicom + numpy for the phantom (PY=python3.13 where python3 lacks them).
cd "$(dirname "$0")"
PY=${PY:-python3}
rc=0
for t in ${1:-rank_gap halfslice_cut}; do
  if [ "$t" = rank_gap ]; then
    echo "---- $t"
    node --test opus_d3_r7_rank_gap.test.js || rc=1
  fi
done
case " ${1:-halfslice_cut} " in
  *" halfslice_cut "*)
    [ -f ../browser/data/r7_noisy_10.dcm ] || $PY opus_d3_r7_gen.py
    CHROME=$(command -v google-chrome || command -v chromium-browser || command -v chromium)
    PROFILE=$(mktemp -d)
    "$CHROME" --headless=new --no-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader --remote-debugging-port=9490 --window-size=1200,800 \
      --user-data-dir="$PROFILE" about:blank >/dev/null 2>&1 &
    CHROME_PID=$!
    python3 ../browser/serve.py 8490 ../../public >/dev/null 2>&1 &
    SRV_PID=$!
    cleanup() { kill $CHROME_PID $SRV_PID 2>/dev/null; wait $CHROME_PID 2>/dev/null; [ -n "$PROFILE" ] && { rm -rf "$PROFILE" 2>/dev/null || { sleep 1; rm -rf "$PROFILE" 2>/dev/null; } || true; }; }
    trap cleanup EXIT
    sleep 4
    echo "---- halfslice_cut"
    CDP=9490 PORT=8490 node opus_d3_r7_halfslice_cut.mjs || rc=1
    ;;
esac
[ $rc -eq 0 ] && echo 'review checks ok' || echo 'REVIEW CHECKS FAILED'
exit $rc
