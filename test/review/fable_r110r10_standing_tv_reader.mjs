// BatRay by ClearEvo.com - review test (Fable, round 10 of 0.9.110): the standing browser test of the reader-made stream fails on the round 9 commit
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
// S2b. test/browser/batray_tv_reader.mjs (run by test/browser/run.sh, the browser suite before a deploy) reads the
// reader's answers as the `d` messages with `slot === 'tv'`. Since round 9 a refusal or a plain answer goes to the
// asker only, not retained: it has `to` and no slot. Three checks no longer see their answer ("refused (why: other)",
// "refused (why: off)", "refused (why: reader)") and the suite is red; its flood check ("one answered, the rest
// ignored") now passes without looking at anything. The app does what round 9 meant (the same file with the filter
// widened to `slot === 'tv' || to` passes); the standing test was not run with the fix.
// This runs that file against this round's Chrome and page server and passes when it does.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const dir = fileURLToPath(new URL('../browser/', import.meta.url));
const r = spawnSync(process.execPath, ['batray_tv_reader.mjs'], { cwd: dir, encoding: 'utf8', env: { ...process.env, CDP: process.env.CDP || '9460', PORT: process.env.PORT || '8460' }, timeout: 280000 });
const out = `${r.stdout || ''}${r.stderr || ''}`.split('\n');
for (const l of out.filter((x) => /^FAIL/.test(x))) console.log(l.slice(0, 260));
const ok = r.status === 0;
console.log(`${ok ? 'PASS' : 'FAIL'}  test/browser/batray_tv_reader.mjs passes on this commit${ok ? '' : ` - got exit ${r.status}: ${out.filter((x) => /FAILED|Error/.test(x)).join(' | ').slice(0, 300)}`}`);
console.log(ok ? 'fable r110r10 standing-tv-reader test ok' : 'fable r110r10 standing-tv-reader test: 1 FAILED');
process.exit(ok ? 0 : 1);
