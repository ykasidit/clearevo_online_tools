#!/bin/sh
# The DICOM 3D panel's review tests (Fable rounds): the node ones, then the browser ones on their own Chrome
# (WebGL 2 through SwiftShader) and page server, ports 9440 / 8440 so they never meet test/browser/run.sh.
set -e
cd "$(dirname "$0")/../.."
node --test test/review/fable_d3_*.test.js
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
trap 'kill $CHROME_PID $SRV_PID 2>/dev/null; wait $CHROME_PID 2>/dev/null; rm -rf "$PROFILE"' EXIT
sleep 3
rc=0
for t in test/review/fable_d3_r1a_*.mjs; do
  case "$t" in *_lib.mjs) continue;; esac
  echo "== $t"
  CDP=9440 PORT=8440 node "$t" || rc=1
done
kill $CHROME_PID $SRV_PID 2>/dev/null || true
# round 1 reviewer B brings its own Chrome and Range server (9460 / 8460)
PY=${PYTHON:-python3} test/review/fable_d3_r1b_run.sh || rc=1
exit $rc
