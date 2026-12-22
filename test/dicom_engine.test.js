// ClearEvo.com DICOM Viewer - the 3D engine going down (out of memory) or missing never takes the slice view with it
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
import test from 'node:test';
import assert from 'node:assert/strict';
import { dsNums } from '../public/dicom/logic.js';

// the engine with a memory it may not grow past `max` pages: the wasm's memory section rewritten before it is made
function capped(b, max) {
  const leb = (p) => { let v = 0, s = 0, x; do { x = b[p++]; v |= (x & 127) << s; s += 7; } while (x & 128); return [v, p]; };
  const enc = (v) => { const o = []; do { o.push((v & 127) | (v > 127 ? 128 : 0)); v >>>= 7; } while (v); return o; };
  for (let p = 8; p < b.length;) {
    const [len, body] = leb(p + 1);
    if (b[p] === 5) {
      const sec = [1, 1, ...enc(leb(body + 2)[0]), ...enc(max)];
      return Uint8Array.from([...b.subarray(0, p), 5, ...enc(sec.length), ...sec, ...b.subarray(body + len)]);
    }
    p = body + len;
  }
  throw new Error('no memory section');
}
async function engineWith(instantiate, tag) {
  const real = WebAssembly.instantiate;
  WebAssembly.instantiate = /** @type {any} */ (instantiate(real));
  try { return await import(`../public/dicom/vol-logic.js?${tag}`); } finally { WebAssembly.instantiate = real; }
}

test('the slice view reads DICOM decimals without the engine, as the engine does', async () => {
  const v = await import('../public/dicom/vol-logic.js');
  for (const s of ['1\\0.5\\-2', '1\\2\\3\\4', ' 1 \\ 2.5e1\\+3', '1\\x\\3', '1\\2', '', '\\\\', '1e3\\.5\\5.', 'NaN\\1\\2', null])
    for (const n of [1, 2, 3]) assert.deepEqual(dsNums(s, n), v.dsNums(s, n), `${s} / ${n}`);
  assert.equal(dsNums(undefined, 1), null);
});

test('no WebAssembly: the module loads, says so, and a 3D call is an error, not a crash at load', async () => {
  const v = await engineWith(() => () => Promise.reject(new Error('blocked')), 'none');
  assert.equal(v.engineReady(), false);
  assert.throws(() => v.volumeBuffers({ nx: 2, ny: 2, nz: 2 }), /could not start/);
});

test('a volume the memory cannot hold is refused; an engine that crashes is replaced and its volumes are gone', async () => {
  const v = await engineWith((real) => (src) => real.call(WebAssembly, capped(src, 40)), 'capped');
  const small = v.volumeBuffers({ nx: 8, ny: 8, nz: 8 });
  assert.throws(() => v.volumeBuffers({ nx: 256, ny: 256, nz: 256 }), /not enough memory/);
  assert.ok(v.volumeLive(small) && small.vol.length === 512, 'a refusal leaves the engine and its volumes as they were');
  assert.throws(() => v.histogram(new Uint8Array(16 << 20)), /engine stopped/);
  assert.ok(v.engineReady() && !v.volumeLive(small) && small.vol.length === 0);
  assert.throws(() => v.finishVolume(small), /gone/);
  v.volumeFree(small);
  const next = v.volumeBuffers({ nx: 4, ny: 4, nz: 4 });
  assert.ok(v.volumeLive(next) && next.qual.every((q) => q === 255), 'the fresh engine works');
});

test('a page that may not make an instance at once (an older Chrome) gets its fresh engine a moment later', async () => {
  const v = await engineWith((real) => (src) => real.call(WebAssembly, capped(src, 40)), 'late');
  const Real = WebAssembly.Instance;
  // @ts-ignore - a stand-in that refuses
  WebAssembly.Instance = function () { throw new RangeError('disallowed on the main thread'); };
  try {
    assert.throws(() => v.histogram(new Uint8Array(16 << 20)), /engine stopped/);
    assert.equal(v.engineReady(), false);
    for (let k = 0; k < 100 && !v.engineReady(); k++) await new Promise((r) => { setTimeout(r, 10); });
  } finally { WebAssembly.Instance = Real; }
  assert.ok(v.engineReady() && v.volumeLive(v.volumeBuffers({ nx: 2, ny: 2, nz: 2 })));
});
