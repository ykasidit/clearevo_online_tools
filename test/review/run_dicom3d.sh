#!/bin/sh
# The DICOM 3D panel's review tests (Fable rounds): the node ones, then the browser ones on their own Chrome
# (WebGL 2 through SwiftShader) and page server, ports 9440 / 8440 so they never meet test/browser/run.sh.
set -e
cd "$(dirname "$0")/../.."
node --test test/review/fable_d3_*.test.js test/review/opus_d3_r*.test.js
cd test/browser
[ -f data/vol_sag_29.dcm ] || ${PYTHON:-python3} gen_dicom.py
cd ../..
${PYTHON:-python3} test/review/fable_d3_r1a_gen.py >/dev/null
CHROME=$(command -v google-chrome || command -v chromium-browser || command -v chromium)
PROFILE=$(mktemp -d)
"$CHROME" --headless=new --use-angle=swiftshader --enable-unsafe-swiftshader --remote-debugging-port=9440 --window-size=1200,800 \
  --user-data-dir="$PROFILE" about:blank >/dev/null 2>&1 &
CHROME_PID=$!
python3 test/browser/serve.py 8440 public >/dev/null 2>&1 &
SRV_PID=$!
trap 'kill $CHROME_PID $SRV_PID 2>/dev/null || true; wait $CHROME_PID 2>/dev/null || true; rm -rf "$PROFILE" 2>/dev/null || { sleep 1; rm -rf "$PROFILE" 2>/dev/null; } || true' EXIT
sleep 3
rc=0
for t in test/review/fable_d3_r1a_*.mjs; do
  case "$t" in *_lib.mjs) continue;; esac
  echo "== $t"
  CDP=9440 PORT=8440 node "$t" || rc=1
done
# the other rounds bring their own Chrome and server (r1b 9460 / 8460, r2a 9470 / 8470, r2b 9480 / 8480, r3 sonnet
# 9500 / 8500, r3 opus 9490 / 8490)
for r in fable_d3_r1b fable_d3_r2a fable_d3_r2b sonnet_d3_r3 opus_d3_r3 sonnet_d3_r4 opus_d3_r4 sonnet_d3_r5 opus_d3_r5 sonnet_d3_r6 opus_d3_r6 sonnet_d3_r7 opus_d3_r7 sonnet_d3_r8 opus_d3_r8 sonnet_d3_r9 sonnet_d3_r10 fable_d3_r11 fable_d3_r12 opus_d3_r12 opus_d3_r13 fable_d3_r13 opus_d3_r14 fable_d3_r14 opus_d3_r15 fable_d3_r15 opus_d3_r16 fable_d3_r16 opus_d3_r17 fable_d3_r17 opus_d3_r18 opus_d3_r19 fable_d3_r19 fable_d3_r20 opus_d3_r20 opus_d3_r21 fable_d3_r21 opus_d3_r22 fable_d3_r22 opus_d3_r23 fable_d3_r23 opus_d3_r24 fable_d3_r24; do PY=${PYTHON:-python3} test/review/${r}_run.sh || rc=1; done
exit $rc
