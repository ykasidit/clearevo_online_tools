// ClearEvo.com DICOM Viewer - review round 20 (reviewer F): shared steps of the fable_d3_r20_*.mjs checks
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
// Runner: test/review/fable_d3_r20_run.sh (own Chrome with WebGL on CDP 9530, own page server on 8530).
//
// Data: gen_dicom.py's vol_* phantom (synthetic).
import { H, evalJs, send, sleep, settle, picture, drawnShare } from './fable_d3_r11_lib.mjs';

// a drag on the 3D picture from its middle, as a mouse or a finger does (dy < 0: up the picture)
export async function drag(dx, dy) {
  const c = await evalJs(`(() => { const r = document.getElementById('vcv').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: c[0], y: c[1], button: 'left', clickCount: 1 });
  for (let i = 1; i <= 10; i++)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c[0] + (dx * i) / 10, y: c[1] + (dy * i) / 10, button: 'left', buttons: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c[0] + dx, y: c[1] + dy, button: 'left', clickCount: 1 });
  await sleep(450); await settle();
}
// the words over the 3D picture (the notes) and the toast, while it shows
export const said = () => evalJs(`(() => { const t = document.getElementById('toast'); return document.getElementById('vInfo').innerText + '\\n' + (t && t.style.display !== 'none' ? t.textContent : ''); })()`);
export const notes = () => evalJs(`((document.getElementById('vNotes') || {}).textContent || '')`);
// the eye and what the picture shows: the share of it that is not background
export const eye = async () => ({ ...(await evalJs(`(() => { const v = ${H}.v3, c = v.cam; return { pos: c.pos.map(Math.round), pitch: +c.pitch.toFixed(2), fly: !!v.fly, paused: v.flyPaused }; })()`)), drawn: +drawnShare(await picture()).toFixed(3) });
// the checks read the English words: a profile left in another language is put back
export const english = () => evalJs(`(() => { const s = document.getElementById('lang'); s.value = 'en'; s.dispatchEvent(new Event('change')); return document.documentElement.lang || s.value; })()`);
