// ClearEvo.com DICOM Viewer - review round 22 (reviewer O): a slice that cannot be decoded is read again without end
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
// WHAT IS WRONG (older than 1.10.0, found on the way): a prefetch that fails calls ensurePrefetch() in its finally, which
// asks for the same slice again at once: it is neither in the cache nor in flight. One damaged slice within reach of the
// one on view is then read and parsed over and over for as long as the person stays there, with nothing touched.
// WHO IT HURTS: the owner of a scratched or half-copied CD: a phone that gets hot, a drive that never stops trying.
// EXPECTED: with nothing touched the reading stops.
// WHERE: public/dicom/app.js prefetchOne / ensurePrefetch.
//
// Runner: test/review/opus_d3_r22_run.sh. Data: gen_dicom.py's vol_ax_*, one slice with its transfer syntax changed here to an
// unknown one (it stands for any slice that cannot be decoded).
import { readFileSync } from 'node:fs';
import { H, DESK, VOL, person, until, evalJs, sleep, check, done } from './opus_d3_r22_lib.mjs';

await person(DESK);
await evalJs(`(localStorage.setItem('ce_3d', '0'), document.getElementById('b3d').click(), 1)`);   // the slice view alone
await evalJs(`(() => { window.__files = []; window.__reads = 0; const read = Blob.prototype.arrayBuffer; Blob.prototype.arrayBuffer = function () { window.__reads++; return read.call(this); }; return 1; })()`);
for (const n of VOL.filter((f) => f.startsWith('vol_ax_'))) {
  const b = readFileSync(new URL(`../browser/data/${n}`, import.meta.url)), at = b.indexOf('1.2.840.10008.1.2.1\0');
  if (n === 'vol_ax_22.dcm') b.write('1.2.840.10008.1.2.9', at, 'latin1');
  await evalJs(`(window.__files.push(new File([Uint8Array.from(atob('${b.toString('base64')}'), (c) => c.charCodeAt(0))], '${n}')), 1)`);
}
await evalJs(`(() => { const dt = new DataTransfer(); for (const f of window.__files) dt.items.add(f); document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); return 1; })()`);
check('setup: the series opens on a slice that is fine', await until(`${H}.series().length === 1 && !!${H}.frame`), `image ${await evalJs(`${H}.idx`) + 1}, the damaged one is image 23`);
await sleep(5000);
const a = await evalJs('window.__reads');
await sleep(3000);
const b = await evalJs('window.__reads');
check('with nothing touched, the reading stops', b - a < 10, `${b - a} file reads in 3 s, 5 s after the open`);
done();
