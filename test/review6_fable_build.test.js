// BatRay by ClearEvo.com - tests: review round 6 (Fable), the hashed build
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
// One failing test per finding.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';

const repo = path.resolve(import.meta.dirname, '..');

// R6-1. ./build.sh ends with "batray: circular references among ['i18n.js', 'app.js']" and makes no dist/batray, so
// the page cannot be deployed (the site's refresh_tools.sh runs it). The hashing takes a file name that stands right
// after a quote, a slash or an opening bracket for a reference, in comments too: a comment in one of the two files
// names the other one after "(", and that other one imports it. The unit tests and the browser tests run on public/,
// where nothing is hashed, so none of them sees it. This test runs build.sh's own hashing step on public/batray.
test('R6-1: the hashing step of build.sh finishes for public/batray', () => {
  const sh = fs.readFileSync(path.join(repo, 'build.sh'), 'utf8');
  const step = /\npython3 - <<'PY'\n([\s\S]*?)\nPY\n/.exec(sh);
  assert.ok(step && step[1].includes('circular references'), 'premise: the hashing step is the first python block of build.sh');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'batray-review6-build-'));
  try {
    fs.mkdirSync(path.join(dir, 'public'));
    fs.symlinkSync(path.join(repo, 'public/batray'), path.join(dir, 'public/batray'));   // copied by the step, never written
    const r = spawnSync('python3', ['-'], { cwd: dir, input: step[1], encoding: 'utf8' });
    assert.equal(r.status, 0, `the step ended with: ${(r.stderr || r.stdout).trim().split('\n').pop()}`);
    assert.ok(fs.readdirSync(path.join(dir, 'dist/batray')).some((f) => /^app\.[0-9a-f]{8}\.js$/.test(f)), 'app.js was hashed');
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
});
