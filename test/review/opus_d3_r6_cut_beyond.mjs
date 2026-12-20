// ClearEvo.com DICOM Viewer - review round 6 (geometry): the cut face beyond the slice image is drawn as skin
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
// WHAT IS WRONG. With "Cut at slice", a surface look shows the cut face as the volume's own values (the slice view's
// window) - but only while the slice layer is off: the shader (public/dicom/vol.js, uKind 0) tests the uniform
// uSliceA <= 0, not whether this ray meets the slice IMAGE. With the slice layer on, a ray that enters through the
// cut face where the current slice has no image (its picture is smaller than the volume: "All series" with a
// reformat or a small field of view as the current series, a gantry-tilted stack) takes the march branch, finds
// tissue at once and paints a shaded surface there in the look's colour.
// WHO IT HURTS. "All series" on a scan whose current series covers less than the others (the owner's head CT: the
// 0.6 mm oblique reformats cover about 114 x 209 mm of a 268 mm volume), Skin or Bone look, cut on (the default):
// all the cut tissue outside the current slice's picture is drawn as a lit skin (or bone) surface, as if the head
// were solid skin there - a picture that is not the data.
// EXPECTED. Where the slice image does not reach, the cut face looks as it does with the slice layer off: the
// volume's own values.
// Setup: opus_d3_r6_gen.py "R6 big" (an axial block of soft tissue, 128 x 128 x 42 mm) and "R6 small" (a sagittal
// series of the same scan, 24 x 24 mm pictures), All series, the current series "R6 small" (its middle slice, x 0),
// Skin, cut on, the eye on the patient's left looking at the cut face; a point of the face 0.2 of the view right of
// the centre (y about +40 mm: soft tissue of "R6 big", outside the small picture).
import { H, load, drop, dataFiles, until, built, evalJs, check, done, setView, pixelAt, pickSeries, sleep, diff } from './opus_d3_r6_lib.mjs';

await load('all');
await drop([...dataFiles('r6_big_'), ...dataFiles('r6_small_')]);
await evalJs(`import('/dicom/vol-logic.js').then((m) => { window.__V = m; return 1; })`, true);
const ok = await until(`!!${H}.cur && ${H}.series().length === 2`) && await until(built, 60000);
check('setup: both series open and the "All series" volume builds', ok);
if (ok) {
  await pickSeries('R6 small');
  await sleep(1500);
  const s = await evalJs(`({ set: ${H}.v3.set.length, cur: ${H}.cur.desc, key: ${H}.v3.key })`);
  check('setup: one volume of both series, the small series current', s.set === 2 && s.cur === 'R6 small', JSON.stringify(s));
  const cam = `window.__V.camDefault(v3.grid, { yaw: -Math.PI / 2, pitch: 0, zoom: 1 })`;
  await setView({ look: 'skin', cut: true, op3: 100, opS: 0, cam });
  const off = await pixelAt(0.7, 0.5), offIn = await pixelAt(0.51, 0.5);
  await setView({ opS: 100 });
  const on = await pixelAt(0.7, 0.5), onIn = await pixelAt(0.51, 0.5);
  check('setup: with the slice layer on, its image is drawn at the centre of the face (and not with it off)', diff(onIn, offIn) > 12,
    JSON.stringify({ offIn, onIn }));
  check('where the slice image does not reach, the cut face shows the volume\'s values, as with the slice layer off', diff(on, off) <= 12,
    `slice layer off ${off} (the cut tissue, windowed), on ${on} (a shaded skin surface)`);
}
done();
