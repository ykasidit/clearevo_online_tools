// ClearEvo.com DICOM Viewer - review round 8 (reviewer S): level_overlap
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
// WHAT IS WRONG: on a phone the 3D panel's control row (#vCtl.tight) is one horizontally scrolling row (flex-wrap:nowrap).
// #vLevelLbl (flex:1 1 auto; min-width:0) shrinks to 0 px in it, while its slider (min-width 56 px) and value text keep
// their size and overflow the empty label - right under the Reset view and Save 3D image buttons that follow. At 360x640
// the Level slider spans x 461-517 and Reset view 466-540: the slider's centre hits Reset view, the slider cannot be
// touched (a tap on it presses Reset view), and its value text is half under the buttons. The level slider (See-through
// layers / surface level / brightness) is therefore unusable on every phone and in the narrow side-by-side layout.
// EXPECTED: no two controls of the row overlap, and the slider's own centre point hits the slider (desktop does this).
// WHERE: public/dicom/index.html #vCtl / #vLevelLbl / #vol3d.tight #vCtl (a flex item that may shrink below its content).
import { session, connect, sleep } from './sonnet_d3_r7_lib.mjs';

const c = await connect();
const P = `(() => { const ctl = document.getElementById('vCtl'); ctl.scrollLeft = 0;
  const ids = ['v3On', 'vOp3', 'vSlOn', 'vOpS', 'vSrc', 'vLook', 'vLevel', 'vLevelTxt', 'vCut', 'vReset', 'vSave'];
  const box = (id) => { const e = document.getElementById(id); const r = e.getBoundingClientRect(); return { id, e, l: r.left, r: r.right, t: r.top, b: r.bottom, hid: e.hidden || !e.offsetParent }; };
  const bs = ids.map(box).filter((x) => !x.hid);
  const overlaps = [];
  for (let i = 0; i < bs.length; i++) for (let j = i + 1; j < bs.length; j++) {
    const a = bs[i], b = bs[j];
    if (a.l < b.r - 1 && b.l < a.r - 1 && a.t < b.b - 1 && b.t < a.b - 1) overlaps.push(a.id + '/' + b.id);
  }
  const lv = document.getElementById('vLevel'); lv.scrollIntoView({ inline: 'center', block: 'nearest' });
  const r = lv.getBoundingClientRect(), hit = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
  return { overlaps, levelCentreHits: hit ? (hit.id || hit.tagName) : null }; })()`;
for (const [w, h, mobile] of [[1440, 900, false], [360, 640, true], [640, 360, true]]) {
  await session(w, h, mobile, { c });
  await sleep(300);
  const r = await c.evalJs(P);
  c.check(`${w}x${h}: no control of the 3D control row overlaps another`, r.overlaps.length === 0, JSON.stringify(r));
  c.check(`${w}x${h}: the Level slider's centre is the slider (it can be touched)`, r.levelCentreHits === 'vLevel', JSON.stringify(r));
}
c.finish();
