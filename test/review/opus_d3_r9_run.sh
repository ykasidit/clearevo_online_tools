#!/bin/sh
# ClearEvo.com DICOM Viewer - review round 9 (geometry, reviewer Opus): runs the opus_d3_r9_* checks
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
# Every check here FAILS on 4e2d6f1: each is one review finding. All three are node checks of the engine (the
# WebAssembly build the page loads, through public/dicom/vol-logic.js); no browser, no patient data.
#   ./opus_d3_r9_run.sh                    all checks
#   ./opus_d3_r9_run.sh pass_length        one check (opus_d3_r9_pass_length.test.js)
# Needs: node >= 22.
cd "$(dirname "$0")"
rc=0
for t in ${1:-pass_length mixed_volume one_kind_order}; do
  echo "---- $t"
  node --test "opus_d3_r9_$t.test.js" || rc=1
done
[ $rc -eq 0 ] && echo 'review checks ok' || echo 'REVIEW CHECKS FAILED'
exit $rc
