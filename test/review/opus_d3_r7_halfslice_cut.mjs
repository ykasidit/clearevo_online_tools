// ClearEvo.com DICOM Viewer - review round 7 (geometry): a half-clear slice over a Skin cut is drawn on a lit "skin"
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
// WHAT IS WRONG. Round 6 made the cut face show the volume's own values where the ray misses the slice image; where it
// meets the image the shader (public/dicom/vol.js, uKind 0: `viaFace && !sOn`) and pick_t (rust/dicom3d/src/lib.rs)
// skip the face, "the slice image is that face, and the march goes on behind it". But the march starts ON the face,
// in the cut tissue, with `outside` true (the eye is not inside): in the Skin look (and an MR Surface) the cut tissue
// is above the surface level, so the march "hits" at the face at once and shade() lights the face with the gradient of
// the tissue's inside - on a real CT, the noise. With the slice layer at 100 % that is hidden; at any opacity under
// 100 % the slice image is drawn over a skin-coloured, speckled, lit plane: texture and colour that are neither in the
// image nor in the volume's values (with the slice at 0 % the same face shows the volume's values, clean).
// WHO IT HURTS. Anyone who lowers the slice's opacity to see the 3D through it (the slider exists for that) with Skin
// and Cut at slice: the owner's IAC CT at 50 % shows the temporal bone slice under a dense brown speckle; the picture
// reads as texture in the tissue.
// EXPECTED. Under a half-clear slice the cut face adds nothing that is not in the data: no skin colour, no speckle
// beyond what the slice image and the volume's values carry (whatever is chosen there: the face's values, or the march
// going on through the cut tissue as the swimming eye does).
// Setup: opus_d3_r7_gen.py "R7 noisy" (sagittal CT block of 40 HU tissue with 30 HU noise), This series, the middle
// slice (x 0), Skin, cut on, the eye on the patient's left looking at the cut face; a 40 x 40 px patch at the centre
// of the picture, at slice opacity 100 %, 0 % and 50 %.
import { H, load, drop, dataFiles, until, built, evalJs, check, done, setView, sleep, send } from './opus_d3_r6_lib.mjs';

await send('Network.enable'); await send('Network.setCacheDisabled', { cacheDisabled: true });   // the page's own modules as they are on disk

// mean R, G, B and the luminance's standard deviation over a square patch at the centre of the drawing buffer
const patch = () => evalJs(`(() => { const gl = ${H}.v3.vs.gl, W = gl.drawingBufferWidth, Hh = gl.drawingBufferHeight, n = 40;
  const px = new Uint8Array(n * n * 4); gl.readPixels(Math.floor(W / 2 - n / 2), Math.floor(Hh / 2 - n / 2), n, n, gl.RGBA, gl.UNSIGNED_BYTE, px);
  let r = 0, g = 0, b = 0, s = 0, s2 = 0;
  for (let i = 0; i < n * n; i++) { const R = px[4 * i], G = px[4 * i + 1], B = px[4 * i + 2], L = 0.299 * R + 0.587 * G + 0.114 * B; r += R; g += G; b += B; s += L; s2 += L * L; }
  const m = n * n; return { rgb: [r / m, g / m, b / m].map(Math.round), sd: Math.round(Math.sqrt(Math.max(0, s2 / m - (s / m) ** 2)) * 10) / 10 }; })()`);

await load('this');
await drop(dataFiles('r7_noisy_'));
await evalJs(`import('/dicom/vol-logic.js').then((m) => { window.__V = m; return 1; })`, true);
const ok = await until(`!!${H}.cur && ${H}.series().length === 1`) && await until(built, 60000);
check('setup: the noisy block opens and its 3D builds', ok);
if (ok) {
  await evalJs(`(() => { const s = document.getElementById('slice'); s.value = '10'; s.dispatchEvent(new Event('input')); return 1; })()`);
  await until(`${H}.idx === 10 && !!${H}.frame`);
  await sleep(600);
  const cam = `window.__V.camDefault(v3.grid, { yaw: -Math.PI / 2, pitch: 0, zoom: 1 })`;
  await setView({ look: 'skin', cut: true, op3: 100, opS: 100, cam });
  const full = await patch();
  await setView({ opS: 0 });
  const off = await patch();
  await setView({ opS: 50 });
  const half = await patch();
  const tint = (p) => p.rgb[0] - p.rgb[2];
  check('setup: the slice image is drawn on the cut face at 100 % (grey), the face\'s own values at 0 % (cyan-tinted grey)',
    Math.abs(tint(full)) <= 4 && tint(off) < -6, JSON.stringify({ full, off }));
  check('under the half-clear slice the cut face is not drawn skin-coloured (no colour that is in neither layer)',
    tint(half) <= Math.max(tint(full), tint(off)) + 6, `R - B: 100 % ${tint(full)}, 0 % ${tint(off)}, 50 % ${tint(half)} (${half.rgb})`);
  check('under the half-clear slice there is no speckle that neither the slice image nor the face\'s values carry',
    half.sd <= 1.25 * Math.max(full.sd, off.sd) + 3, `luminance sd: 100 % ${full.sd}, 0 % ${off.sd}, 50 % ${half.sd}`);
}
done();
