// ClearEvo.com DICOM Viewer - review round 19 (reviewer Opus): a 3D volume that does not fit kills the slice view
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
// Runner: test/review/opus_d3_r19_run.sh (own Chrome with WebGL on CDP 9520, own page server on 8520).
//
// WHAT IS WRONG. The volume (two bytes a voxel: 24 MB on a 4 GB phone, 67 MB on a PC) lives in the engine's own
// WebAssembly memory. When the browser refuses to grow it (a phone short of memory, a 32-bit browser without that much
// free in one piece), Rust's `vec![0; n]` (volume_buffers) aborts: the module traps ("unreachable"). The panel says "3D
// view failed: unreachable" - and the engine is dead from then on: the abort left the state's RefCell borrowed (d3_call,
// panic = "abort", nothing unwinds), so every later call traps too. The 2D viewer uses that engine: decodeInstance()
// reads each slice's position with dsNums(). So after one failed 3D volume no slice can be decoded any more: "cannot
// display: unreachable" on every slice that is not cached yet, in every series, also after opening another CD, until the
// page is reloaded. Switching the 3D off does not help.
// WHO IT HURTS. The patient on an old phone, the one device the owner wrote the viewer for: the 3D is on by default, he
// only opened his CD, and the slices - which that phone showed well before this branch - stop.
// EXPECTED. A volume that does not fit costs the 3D only: the slices go on. (try_reserve_exact in volume_buffers, answered
// as an error the panel says in words; and nothing of the 2D path through the engine.)
// WHERE. rust/dicom3d/src/lib.rs volume_buffers; rust/dicom3d_wasm/src/lib.rs d3_call; public/dicom/app.js
// decodeInstance (two dsNums calls), v3Run's catch.
// How the refusal is made: the engine's memory section gets a maximum before it is instantiated (40 pages, 2.5 MB; the
// module starts with 17), so memory.grow answers -1 exactly as a browser that has no more. The 3D volume of the synthetic
// stack (opus_d3_r19_gen.py, 96 slices of 128 x 128) needs 3 MB; everything else fits (the premise with room for the
// volume, and the slices shown before the failure).
import { readFileSync, readdirSync } from 'node:fs';
import { H, send, evalJs, until, sleep, check, done } from './fable_d3_r1a_cdp_lib.mjs';

const BASE = process.env.BASE, DATA = process.env.R19_DATA;
const files = readdirSync(DATA).filter((f) => /\.dcm$/.test(f)).sort();
// a maximum on the module's one memory (section 5: count 1, flags 0, min -> flags 1, min, max)
const CAP = (max) => `(() => {
  const real = WebAssembly.instantiate;
  const leb = (b, p) => { let v = 0, s = 0, x; do { x = b[p++]; v |= (x & 127) << s; s += 7; } while (x & 128); return [v, p]; };
  const enc = (v) => { const o = []; do { o.push((v & 127) | (v > 127 ? 128 : 0)); v >>>= 7; } while (v); return o; };
  WebAssembly.instantiate = function (src, imp) {
    const b = new Uint8Array(src.buffer || src); let p = 8;
    while (p < b.length) {
      const id = b[p], [len, body] = leb(b, p + 1);
      if (id === 5) {
        const [min] = leb(b, body + 2), sec = [1, 1, ...enc(min), ...enc(${max})];
        window.__capped = { min, max: ${max}, flags: b[body + 1] };
        src = Uint8Array.from([...b.subarray(0, p), 5, ...enc(sec.length), ...sec, ...b.subarray(body + len)]);
        break;
      }
      p = body + len;
    }
    return real.call(WebAssembly, src, imp);
  };
})()`;
const drop = () => evalJs(`(() => { const dt = new DataTransfer(); for (const [n, a] of Object.entries(window.__dcm)) dt.items.add(new File([a], n)); document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); return 1; })()`);
async function open(maxPages) {
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: CAP(maxPages) });
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${BASE}/dicom/?test&m=${maxPages}` });
  await until(`!!${H}`, 20000);
  await evalJs('window.__dcm = {}');
  for (const n of files)
    await evalJs(`(window.__dcm[${JSON.stringify(n)}] = Uint8Array.from(atob('${readFileSync(`${DATA}/${n}`).toString('base64')}'), (c) => c.charCodeAt(0)), 1)`);
  await drop();
  const end = await until(`(${H}.v3.done > 0 && !${H}.v3.job) || (!!${H}.v3.msg && ${H}.v3.msg.t === 'v3Failed')`, 60000);
  await until(`!document.getElementById('slice').disabled`, 20000);
  await sleep(1500);
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  return { end, cap: await evalJs('window.__capped'), built: await evalJs(`${H}.v3.done === ${files.length} && !${H}.v3.msg`),
    msg: await evalJs(`document.getElementById('vMsg').hidden ? '' : document.getElementById('vMsgTxt').textContent`) };
}
// go to a slice far from the ones cached, as a person drags the slider there: is that slice on view?
async function slide(i) {
  await evalJs(`(() => { document.getElementById('stat').textContent = ''; const s = document.getElementById('slice'); s.value = '${i}'; s.dispatchEvent(new Event('input', { bubbles: true })); return 1; })()`);
  await sleep(1500);
  return { ov: await evalJs(`document.getElementById('ovBL').textContent.split('\\n')[1]`), stat: await evalJs(`document.getElementById('stat').textContent`) };
}
const at = (r, i) => new RegExp(`img ${i + 1}/${files.length}\\b`).test(r.ov) && !/cannot/.test(r.stat);

const big = await open(2000);
const g0 = await slide(3), g1 = await slide(90);
check('premise: with memory to spare the 3D builds and the slider shows the slices', big.end && big.built && at(g0, 3) && at(g1, 90), JSON.stringify({ big, g0, g1 }));
const small = await open(40);
const mid = await evalJs(`document.getElementById('ovBL').textContent.split('\\n')[1]`);
check('premise: with memory for all but the volume the first slice is on view and the 3D did not build', small.end && !small.built && /img 48\/96/.test(mid), JSON.stringify({ small, mid }));
// (slices before the middle: the ones after it may be cached already, read ahead before the volume failed)
const s0 = await slide(3), s1 = await slide(20);
check('after a 3D volume that did not fit the slider still shows the slices', at(s0, 3) && at(s1, 20), JSON.stringify({ s0, s1 }));
await evalJs(`(document.getElementById('b3d').click(), 1)`);
const s2 = await slide(12);
check('... and with the 3D switched off', at(s2, 12), JSON.stringify(s2));
// the same scan opened again, the 3D still off: a new open is a new start
await evalJs(`(document.getElementById('stat').textContent = '', 1)`);
await drop();
// the new open has landed (its count is said), not only the old slider still being enabled
await until(`/1 series/.test(document.getElementById('stat').textContent) && !document.getElementById('slice').disabled`, 20000);
await sleep(500);
const s3 = await slide(12);
check('... and after a new open', at(s3, 12), JSON.stringify(s3));
await evalJs(`(localStorage.removeItem('ce_3d'), 1)`);
done();
