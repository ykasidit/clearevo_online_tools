// ClearEvo.com DICOM Viewer - review round 20 (reviewer Opus): the 3D engine stops, no new one can start: a build that never ends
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
// Runner: test/review/opus_d3_r20_run.sh (own Chrome with WebGL on CDP 9540, own page server on 8540).
//
// WHAT IS WRONG. When a call crashes the engine (out of memory), guarded() starts a fresh one; when that is refused too,
// the engine is gone (ex = null) and every call throws "the 3D engine could not start". v3Run's catch then frees the
// dead volume with v3Free() - whose first line, v3FlyStop() -> v3FlyButton() -> v3SetInfo() -> v3FlyNotes(), asks the
// engine camBelow() because slices are already in (v3.done > 0). That throws inside the catch: nothing is freed, no
// message is set. The panel says "Building 3D: 3 of 80 slices" until the page is reloaded or another series is chosen;
// Cancel does nothing (the build is over); the 3D button only says that this browser has no WebAssembly and cannot take
// the panel away; the language switch throws at the same place and leaves the page half in one language, half in the
// other.
// WHEN. The crash comes with slices already placed when "All series" goes from the first series to one with larger images
// (the engine needs more room for its pixels). The refusal: the crash itself says that memory is short, and the dead
// engine with its volume is still held (v3.buf.of) while the new one is made; the reviewer also remembers (not verified)
// that Chrome before about 115 refused every synchronous WebAssembly.Instance over 4 KB on the page's thread (this module
// is 510 KB), which would make it certain there.
// WHO IT HURTS. The person with an old phone and a big scan: he waits for a build that ended long ago, and the panel that
// takes half of his screen cannot be switched off.
// EXPECTED. The panel says that the 3D failed (or steps aside), and the rest of the page goes on, the language too.
// WHERE. public/dicom/app.js v3FlyNotes (camBelow also without an engine), v3Free (v3FlyStop before the grid is let go),
// v3Run's catch.
// How it is made: the engine's memory gets a maximum of 165 pages (room for the volume, 128 pages, and the small series'
// pixels, not for the large one's), and WebAssembly.Instance refuses with the browser's own words. Synthetic data
// (opus_d3_r20_gen.py). The same crash with a fresh engine allowed ends well: the premise.
import { readFileSync, readdirSync } from 'node:fs';
import { H, send, evalJs, until, sleep, check, done } from './fable_d3_r1a_cdp_lib.mjs';

const BASE = process.env.BASE, DATA = process.env.R20_DATA;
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
const REFUSE = `;WebAssembly.Instance = function () { throw new RangeError('WebAssembly.Instance(): Out of memory: Cannot allocate Wasm memory for new instance'); };`;
const $ = (id, what) => evalJs(`(() => { const e = document.getElementById('${id}'); return ${what}; })()`);
const shown = async (box, txt) => ((await $(box, 'e.hidden')) || (await $('vol3d', 'e.hidden')) ? '' : $(txt, 'e.textContent'));
const lang = async (c) => { await evalJs(`(() => { const s = document.getElementById('lang'); s.value = '${c}'; s.dispatchEvent(new Event('change')); return 1; })()`); await sleep(300); };
async function open(max, refuse) {
  const { identifier } = await send('Page.addScriptToEvaluateOnNewDocument', { source: `localStorage.setItem('ce_3d_src', 'all'); localStorage.removeItem('ce_3d'); localStorage.setItem('ce_lang', 'en'); ${CAP(max)}${refuse ? REFUSE : ''}` });
  await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  await send('Page.navigate', { url: `${BASE}/dicom/?test&m=${max}${refuse ? 'r' : ''}` });
  await until(`!!${H}`, 20000);
  await evalJs('window.__dcm = {}');
  for (const n of files)
    await evalJs(`(window.__dcm[${JSON.stringify(n)}] = Uint8Array.from(atob('${readFileSync(`${DATA}/${n}`).toString('base64')}'), (c) => c.charCodeAt(0)), 1)`);
  await evalJs(`(() => { const dt = new DataTransfer(); for (const [n, a] of Object.entries(window.__dcm)) dt.items.add(new File([a], n)); document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); return 1; })()`);
  // the build began and is over, however it ended
  await until(`!!${H}.v3.job`, 20000);
  await until(`!${H}.v3.job`, 90000);
  await sleep(1500);
  await send('Page.removeScriptToEvaluateOnNewDocument', { identifier });
  return { done: await evalJs(`${H}.v3.done`), prog: await shown('vProg', 'vProgTxt'), msg: await shown('vMsg', 'vMsgTxt') };
}

const big = await open(4000, false);
check('premise: with memory to spare both series build into one volume', big.done === files.length && !big.prog && !big.msg, JSON.stringify(big));
const fresh = await open(165, false);
check('premise: the engine stops at the larger images, a fresh one starts: the panel says the 3D failed', !fresh.prog && /3D view failed/.test(fresh.msg), JSON.stringify(fresh));
const none = await open(165, true);
check('no fresh engine either: no build is said to go on once it is over', !none.prog, JSON.stringify(none));
check('... the panel says the 3D failed, or steps aside', !!none.msg || await $('vol3d', 'e.hidden'), JSON.stringify(none));
await lang('th');
const th = [await $('vReset', 'e.textContent'), await $('vDetail', 'e.textContent'), await $('vCancel', 'e.textContent')];
check('... and the page changes its language whole', th.every((t) => /[\u0E00-\u0E7F]/.test(t)), JSON.stringify(th));
await lang('en');
await evalJs(`(localStorage.removeItem('ce_3d_src'), localStorage.removeItem('ce_lang'), 1)`);
done();
