// ClearEvo.com DICOM Viewer - review round 17 (reviewer F): a flight steered off its line still says the aimed point is at the centre mark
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
// Runner: test/review/fable_d3_r17_run.sh (own Chrome with WebGL on CDP 9500, own page server on 8500).
//
// WHAT IS WRONG: round 16 made the flight to a chosen point pause when the camera's turning point comes down to the
// point's HEIGHT (v3.cam.target[2] <= flyAt.p[2]) and say "The aimed point is at the centre mark - drag to look around
// it". That is true only of a flight nobody touched. Fly down's own title says "The pad, arrows, drag and fingers
// steer while it flies" - and they do: a pad step moves the turning point sideways, a drag turns the eye so that the
// flight goes on aslant. The pause still comes at the point's height and still says the point is at the centre
// mark, with the mark on something else (before round 16 the words were "At the height of the aimed point", true
// either way). The count-down "the aimed point: N mm below" likewise runs to 0 beside the point.
//  - here: three steps of the pad's "Move left" on the way down - the pause comes 0.09 of the volume's radius beside
//    the point, the point 17 degrees off the mark; a drag up the picture by 40 px on the way down - the flight goes on
//    18 degrees off the vertical and pauses beside the point by a third of what was left to fall.
//  - the owner's own CT (S7; measured radii, the rest reasoned from them, not part of this check): the whole scan's
//    radius is 122 mm, so one quick pad step is 3.7 mm and a held pad 73 mm a second; in his 57 mm Detail box (radius
//    49 mm) a step is 1.5 mm, a held pad 30 mm a second, and a 40 px drag with the slow last 10 mm still to fall ends
//    3.3 mm beside the point. The canal is a few mm wide. (Untouched, his flight pauses 0.2 mm from the pressed point.)
// WHO IT HURTS: the owner's route - press on the canal, Fly down, and on the slow last 10 mm nudge the view or drag to
// look (the toast itself invites the drag) before the pause: the screen then names a spot beside the canal "the aimed
// point", in a scan read for a dehiscence, where every sentence on the screen has to be true.
// EXPECTED: the pause says the aimed point is at the centre mark only when it is (the turning point within about two
// voxels of it): a steered flight either says what is true of it (the point's height reached, the point not at the
// mark) or is brought back over the point before it says so.
// WHERE: public/dicom/app.js v3FlyRun (`dz = v3.cam.target[2] - v3.flyAt.p[2]; if (dz <= 0) { ... toast(T.v3FlyAtPoint)`
// - the height alone decides) and v3Swim / camTurn during a flight, which leave v3.flyAt as it was.
// Data: gen_dicom.py's vol_* phantom (synthetic).
import { H, until, sleep, click, openPhantom, setLook, settle, evalJs, send, check, done } from './fable_d3_r11_lib.mjs';
import { imgAt, hold, aimed, dist } from './fable_d3_r15_lib.mjs';

// the flight to the pressed point, steered once it is on its way; then what the pause says and where it is
async function flight(name, steer) {
  let ok = await openPhantom('VOL axial');
  await setLook('bone');
  await settle();
  const [x, y] = await imgAt(37, 32);   // a point of the ball's water, 10 mm left of the middle, on the slice on view
  await hold(x, y);
  const P = await aimed();
  await evalJs(`(${H}.v3.flyTest = 1, 1)`);
  await click('vFly');
  // on its way: the count-down has begun and there is still more than 15 mm to fall
  ok = await until(`!!${H}.v3.fly && !!${H}.v3.flyAt && ${H}.v3.flyAt.shown !== null`, 20000) && ok;
  const left = await evalJs(`${H}.v3.cam.target[2] - ${H}.v3.flyAt.p[2]`);
  await steer();
  const steered = await evalJs(`!!${H}.v3.fly`);
  await evalJs(`(${H}.v3.flyTest = 6, 1)`);
  const paused = await until(`!${H}.v3.fly`, 90000) && await evalJs(`${H}.v3.flyPaused && !!${H}.v3.flyAt && ${H}.v3.flyAt.passed`);
  // what the screen says at the pause (the toast stays 1.7 s)
  const said = await evalJs(`(() => { const t = document.getElementById('toast'); return t && t.style.display !== 'none' ? t.textContent : ''; })()`);
  await evalJs(`(${H}.v3.flyTest = 0, 1)`);
  await settle();
  check(`${name}: premise: a long press aims, Fly down flies, the steering lands while it flies (${left.toFixed(0)} mm left to fall), the flight pauses`,
    ok && !!P && left > 15 && steered && paused, JSON.stringify({ P, left, steered, paused }));
  const st = await evalJs(`(() => { const c = ${H}.v3.cam, P = ${JSON.stringify(P)}, cy = Math.cos(c.yaw), sy = Math.sin(c.yaw), cp = Math.cos(c.pitch), sp = Math.sin(c.pitch);
    const back = [-cp * sy, -cp * cy, sp], d = [P[0] - c.pos[0], P[1] - c.pos[1], P[2] - c.pos[2]], l = Math.hypot(...d);
    const ahead = -(d[0] * back[0] + d[1] * back[1] + d[2] * back[2]);
    return { target: c.target, off: l > 1e-9 ? Math.acos(Math.max(-1, Math.min(1, ahead / l))) * 180 / Math.PI : 180, vox: Math.max(...${H}.v3.grid.vox) }; })()`);
  const beside = dist(st.target, P);
  const claims = /at the centre mark/.test(said);
  check(`${name}: the pause says "the aimed point is at the centre mark" only when it is (the turning point within 2 voxels, ${(2 * st.vox).toFixed(1)} mm, of it)`,
    !claims || beside <= 2 * st.vox,
    `said "${said}" with the mark's point ${beside.toFixed(1)} mm from the aimed point, the aimed point ${st.off.toFixed(0)} degrees off the centre of the picture`);
  await click('vReset');
}
// the pad's "Move left", three quick presses (one step each)
await flight('pad', async () => {
  const [px, py] = await evalJs(`(() => { const b = document.querySelector('#vPad button[data-move="left"]').getBoundingClientRect(); return [b.left + b.width / 2, b.top + b.height / 2]; })()`);
  for (let i = 0; i < 3; i++) {
    await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: px, y: py, button: 'left', clickCount: 1 });
    await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: px, y: py, button: 'left', clickCount: 1 });
    await sleep(80);
  }
});
// a drag up the picture by 40 px: the eye looks a little ahead instead of straight down
await flight('drag', async () => {
  const c = await evalJs(`(() => { const r = document.getElementById('vcv').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: c[0], y: c[1], button: 'left', clickCount: 1 });
  for (let i = 1; i <= 4; i++)
    await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: c[0], y: c[1] - 10 * i, button: 'left', buttons: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: c[0], y: c[1] - 40, button: 'left', clickCount: 1 });
  await sleep(450);   // (past the tap's wait: this was a drag)
});
done();
