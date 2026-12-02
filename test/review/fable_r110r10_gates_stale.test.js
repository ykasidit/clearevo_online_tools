// BatRay by ClearEvo.com - review test (Fable, round 10 of 0.9.110): the standing gates do not pass on the round 9 commit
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
// S2a. `./test.sh` (which build.sh runs first: "a build cannot hash what the analyzers reject") fails on f683405.
// Round 9 added `from` to the tvReqDecision call in app.js; the house-rules gate of round 2 (test/rules/batray.mjs,
// "the request and idle clocks are monotonic (F12)") matches the call with /tvReqDecision\(tvReqS, \{[^}]*now \}/ -
// `now` as the LAST field. The app is still right (now = performance.now()); the gate is stale, so the suite is red
// and nothing can be built or deployed from this commit. The first test shows the app's side holds; the second runs
// the gate as test.sh does and fails until the gate's pattern accepts the new field.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../..', import.meta.url));

test('control: tvRequest still takes its clock from performance.now() (the app is right, F12 holds)', () => {
  const app = readFileSync(`${root}public/batray/app.js`, 'utf8');
  const fn = app.slice(app.indexOf('async function tvRequest('), app.indexOf('async function tvRequest(') + 600);
  assert.match(fn, /const now = performance\.now\(\)/);
  assert.match(fn, /tvReqDecision\(tvReqS, \{[^}]*\bnow\b[^}]*\}\)/);
});

test('S2a: the house-rules gate that ./test.sh and build.sh run passes on this commit', () => {
  const env = { ...process.env }; delete env.NODE_TEST_CONTEXT;            // a test runner of its own, not a child of this one
  const r = spawnSync(process.execPath, ['--test', 'test/batray_house_rules.test.js'], { cwd: root, encoding: 'utf8', env });
  const failed = (r.stdout || '').split('\n').filter((l) => /^not ok/.test(l) || /^\s+error:/.test(l)).map((l) => l.trim()).slice(0, 6);
  assert.equal(r.status, 0, `test/batray_house_rules.test.js fails:\n${failed.join('\n')}`);
});
