// ClearEvo.com browser tools - review round 21 (reviewer Opus, the merge): BatRay's review runner picks up the 3D's browser checks
// Copyright (C) 2026 Kasidit Yusuf
//
// This program is free software; you can redistribute it and/or modify it
// under the terms of the GNU General Public License as published by the Free
// Software Foundation; either version 2 of the License, or (at your option)
// any later version.
//
// This program is distributed in the hope that it will be useful, but WITHOUT
// ANY WARRANTY; without even the implied warranty of MERCHANTABILITY or
// FITNESS FOR A PARTICULAR PURPOSE. See the GNU General Public License for
// more details: https://www.gnu.org/licenses/old-licenses/gpl-2.0.html
// Source: https://github.com/ykasidit/clearevo_online_tools
//
// Runner: node --test (also opus_d3_r21_run.sh).
//
// WHAT IS WRONG. test/review/run.sh, BatRay's review gate, runs every test/review/*_r[0-9]*_*.mjs. The merge put 116 DICOM
// 3D checks beside BatRay's that match it (fable_d3_r1b_lang.mjs, opus_d3_r20_no_second_engine.mjs ...). They need what
// only their own runners give (run_dicom3d.sh: a Chrome with WebGL, a server with /__data, BASE, made scans): under
// run.sh fable_d3_r1b_lang, sonnet_d3_r3_progress_live and fable_d3_r20_end_untold hang (each up to its 300 s) and
// opus_d3_r20_no_second_engine throws, so the gate is red and takes hours longer whatever BatRay does.
// WHO IT HURTS. Whoever changes BatRay (supported, live) next: its regression gate of 14 rounds no longer tells anything.
// EXPECTED. run.sh runs BatRay's browser checks only; the 3D's stay with run_dicom3d.sh.
// WHERE. test/review/run.sh, the second `for f in test/review/*_r[0-9]*_*.mjs` (skip *_d3_*; the *.test.js loop above it
// may keep them: they pass there in seconds).
// The real run.sh runs here with stand-ins for node, Chrome, python3 and sleep that only write down what they are asked.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';

test("BatRay's review runner starts its own browser checks and none of the DICOM 3D's", () => {
  const dir = mkdtempSync(join(tmpdir(), 'r21_'));
  try {
    const log = join(dir, 'asked.txt');
    writeFileSync(log, '');
    writeFileSync(join(dir, 'node'), `#!/bin/sh\necho "$@" >> '${log}'\n`, { mode: 0o755 });
    for (const f of ['google-chrome', 'python3', 'sleep']) writeFileSync(join(dir, f), '#!/bin/sh\nexit 0\n', { mode: 0o755 });
    execFileSync('sh', [fileURLToPath(new URL('run.sh', import.meta.url))], { env: { ...process.env, PATH: `${dir}:${process.env.PATH}` }, stdio: 'pipe' });
    const ran = readFileSync(log, 'utf8').split('\n').filter((l) => l.endsWith('.mjs'));
    assert.ok(ran.some((l) => /fable_r110/.test(l)), 'premise: it runs the BatRay checks');
    const d3 = ran.filter((l) => /_d3_/.test(l));
    assert.equal(d3.length, 0, `${d3.length} DICOM 3D checks of ${ran.length} run without their Chrome, server and scans, e.g. ${d3[0]}`);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});
