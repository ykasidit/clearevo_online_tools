// ClearEvo.com DICOM Viewer - review round 19 (reviewer Opus): third-party code in the 3D engine without its credit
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
// WHAT IS WRONG. The page ships the 3D engine as WebAssembly (vol-logic-wasm-bytes.js). It is not all our own code: the
// serde / serde_json crates (and what they use: itoa, memchr, zmij) are compiled into it, as the paths left in the binary
// say. They are offered under MIT or Apache-2.0; the MIT licence (the one that goes with GPL v2) asks for its copyright
// and permission notice in every copy. The About box's "Open-source components" lists the JavaScript libraries with
// their licence and names the 3D view only under "no third-party code: ... WebGL 2 (the 3D view, our own ray-marching
// shader)"; neither it, the app's README nor the generated file names serde.
// WHO IT HURTS. The authors whose work is used, and the owner, whose About box tells visitors what is in the page: the
// list is incomplete from the first public deploy on.
// EXPECTED. A line in the About list like the others (serde, serde_json and their helpers - MIT License) and the notice
// in the shipped file's header or the README.
// WHERE. public/dicom/index.html ("Open-source components"), rust/dicom3d_wasm/build_wasm.sh (the header), README.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (f) => readFileSync(new URL(`../../public/dicom/${f}`, import.meta.url), 'utf8');

test('every third-party crate found in the shipped 3D engine is credited where the visitor can see it', () => {
  const js = read('vol-logic-wasm-bytes.js');
  const bin = Buffer.from(/'([^']+)'/.exec(js)[1], 'base64').toString('latin1');
  const crates = new Set([...bin.matchAll(/registry\/src\/[^/]+\/([a-z][\w-]*?)-\d+\.\d+/g)].map((m) => m[1]));
  assert.ok(crates.has('serde_json'), 'premise: the binary carries serde_json (its own source paths are in it)');
  const said = read('index.html') + read('README.md') + js.slice(0, js.indexOf('export const'));
  const missing = [...crates].filter((c) => !said.includes(c));
  assert.deepEqual(missing, [], `shipped in the page, named neither in the About box, the README nor the file's header: ${missing.join(', ')}`);
});
