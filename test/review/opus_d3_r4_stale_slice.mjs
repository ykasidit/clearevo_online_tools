// ClearEvo.com DICOM Viewer - review round 4 (geometry): the slice layer keeps the image of the slice before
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
// WHAT IS WRONG. app.js v3SliceLayer uploads the slice image only when its key changes, and the key is made of the
// series index, idx, the window and the frame size - not of the frame itself. selectSeries and show() set cur / idx
// BEFORE the new slice is decoded, and anything that paints the 3D in that gap (selectSeries' own v3Sync in "All
// series", the build's progress paints, a drag, the pad) uploads the OLD frame under the NEW key (and v3Plane places
// the plane at the old frame's position). When the new frame arrives with the same window and size (every slice of
// one CT does), the key is unchanged and the image is never uploaded again: the slice layer shows the previous
// slice's picture at the new slice's place, for good (until the window or the slice changes).
// WHO IT HURTS. "All series": a click on another series of the scan (or a tap in the 3D that goes into it) leaves
// the previous series' image drawn at the new slice - the 3D shows anatomy that is not there. The same in one
// series whenever a decode is slow (a CD over HTTP, a phone) while the 3D is painted.
// EXPECTED. The slice layer always shows the frame the slice view shows, at that frame's place.
// Setup: phantom VOL axial (a ball at the 40 slices' middle) and VOL neck (20 slices below, all CT padding: black),
// "All series" (both in one volume), the 3D layer off (the picture is the slice layer alone); file reads take
// 600 ms (as a CD over HTTP); a click on VOL neck in the series list.
import { H, load, drop, dataFiles, until, built, evalJs, redraw, sleep, check, done, setView, pickSeries } from './opus_d3_r4_lib.mjs';

await load('all');
await drop([...dataFiles('vol_ax_'), ...dataFiles('vol_neck_')]);
const ok = await until(`!!${H}.cur && ${H}.series().length === 2`) && await until(built, 60000);
const set = ok && await evalJs(`JSON.stringify(${H}.v3.set)`);
check('setup: VOL axial and VOL neck open and build as one volume', ok && set === '[0,1]', set);
if (ok) {
  await setView({ op3: 0, opS: 100 });
  await evalJs(`(() => { const ab = Blob.prototype.arrayBuffer;
    Blob.prototype.arrayBuffer = function () { return new Promise((r) => setTimeout(r, 600)).then(() => ab.call(this)); }; return 1; })()`);
  await pickSeries('VOL neck');
  const shown = await until(`${H}.cur.desc === 'VOL neck' && !!${H}.frame && Math.abs(${H}.frame.ipp[2] - (-62)) < 0.01`, 20000);
  check('setup: the slice view shows VOL neck\'s middle slice (z -62)', shown);
  await sleep(300);
  await redraw();
  // the drawing buffer as painted, then as painted with the slice image sent again (the key forgotten)
  const grab = `(() => { const gl = ${H}.v3.vs.gl, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4);
    gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); let bright = 0; for (let i = 0; i < px.length; i += 4) if (px[i] > 60) bright++; return bright; })()`;
  const before = await evalJs(grab);
  await evalJs(`${H}.v3.sliceKey = null; ${H}.v3.raf = 0; 1`);
  await setView({});
  const fresh = await evalJs(grab);
  check('the slice layer shows the neck slice the slice view shows (all padding: nothing bright)', before === fresh && before === 0,
    `${before} bright pixels drawn, ${fresh} once the image is sent again: the axial slice's ball is drawn at the neck slice`);
}
done();
