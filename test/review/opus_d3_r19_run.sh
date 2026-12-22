#!/bin/sh
# ClearEvo.com DICOM Viewer - review round 19 (reviewer Opus): runs the opus_d3_r19_* checks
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
# Every check here FAILS on a0fd819: each is one review finding (the reason is at the top of its file).
#   engine_credits   node check (the About box against the shipped engine); no browser
#   no_wasm, engine_oom, pause_detail, minus_below   browser checks: own headless Chrome (WebGL through SwiftShader,
#   CDP 9520) and page server (8520)
#   ./opus_d3_r19_run.sh              all checks
#   ./opus_d3_r19_run.sh no_wasm  one check
# Needs: node >= 22; for the browser checks google-chrome/chromium and python3 + pydicom + numpy (PY=python3.13
# where python3 lacks them). No patient data.
cd "$(dirname "$0")"
PY=${PY:-python3}
CHECKS=${1:-engine_credits no_wasm engine_oom pause_detail minus_below}
rc=0
browser=0
for t in $CHECKS; do case "$t" in engine_credits) ;; *) browser=1;; esac; done
if [ $browser -eq 1 ]; then
  [ -f ../browser/data/vol_ax_00.dcm ] || (cd ../browser && $PY gen_dicom.py) || exit 1
  R19_DATA=$(mktemp -d); export R19_DATA
  $PY opus_d3_r19_gen.py "$R19_DATA" >/dev/null || exit 1
  CHROME=$(command -v google-chrome || command -v chromium-browser || command -v chromium)
  PROFILE=$(mktemp -d)
  SERVED=$(mktemp -d)
  "$CHROME" --headless=new --no-sandbox --use-angle=swiftshader --enable-unsafe-swiftshader --remote-debugging-port=9520 --window-size=1200,800 \
    --user-data-dir="$PROFILE" about:blank >/dev/null 2>&1 &
  CHROME_PID=$!
  python3 fable_d3_r1b_serve.py 8520 ../../public "$SERVED" >/dev/null 2>&1 &
  SRV_PID=$!
  cleanup() { kill $CHROME_PID $SRV_PID 2>/dev/null; wait $CHROME_PID 2>/dev/null; rm -rf "$SERVED" "$R19_DATA"; rm -rf "$PROFILE" 2>/dev/null || { sleep 1; rm -rf "$PROFILE" 2>/dev/null; } || true; }
  trap cleanup EXIT
  sleep 4
fi
export CDP=9520 PORT=8520 BASE=http://127.0.0.1:8520
for t in $CHECKS; do
  echo "---- $t"
  case "$t" in
    engine_credits) node --test "opus_d3_r19_$t.test.js" || rc=1 ;;
    *) node "opus_d3_r19_$t.mjs" || rc=1 ;;
  esac
done
[ $rc -eq 0 ] && echo 'review checks ok' || echo 'REVIEW CHECKS FAILED'
exit $rc
