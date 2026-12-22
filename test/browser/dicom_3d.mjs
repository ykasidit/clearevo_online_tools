// ClearEvo.com DICOM Viewer - the 3D panel on the real page (browser test, CDP in headless Chrome)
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
// Data: gen_dicom.py's vol_* phantom (a bone-shelled ball, a marker on the patient's left; three
// series of one scan: axial, an axial "neck" section below it, a sagittal one). Oracles: the page's own state
// through the ?test hook (__dicom3d), the GL framebuffer, DOM boxes, the slider label.
import { readFileSync, readdirSync } from 'node:fs';

const PORT = 8077, CDP = 9333;
const BASE = process.env.BASE || `http://127.0.0.1:${PORT}`;
const targets = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0; const pending = new Map(); const errors = [];
ws.onmessage = (m) => {
  const d = JSON.parse(m.data);
  if (d.id && pending.has(d.id)) { const { ok, err } = pending.get(d.id); pending.delete(d.id); if (d.error) err(new Error(JSON.stringify(d.error))); else ok(d.result); }
  else if (d.method === 'Runtime.exceptionThrown') errors.push(d.params.exceptionDetails.exception?.description || 'exception');
};
const send = (method, params = {}) => new Promise((ok, err) => { const i = ++id; pending.set(i, { ok, err }); ws.send(JSON.stringify({ id: i, method, params })); });
await new Promise((ok) => { ws.onopen = ok; });
await send('Runtime.enable'); await send('Page.enable');
const evalJs = async (expr, awaitP = false) => {
  const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: awaitP, returnByValue: true });
  if (r.exceptionDetails) throw new Error(JSON.stringify(r.exceptionDetails).slice(0, 400));
  return r.result.value;
};
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const results = [];
const check = (name, ok, detail) => { results.push({ name, ok }); console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}${detail ? '  -- ' + detail : ''}`); };
async function until(expr, ms = 60000) {
  const t0 = Date.now();
  for (;;) {
    if (await evalJs(expr)) return true;
    if (Date.now() - t0 > ms) return false;
    await sleep(200);
  }
}
const H = 'window.__dicom3d';
async function load(width, height, mobile) {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await send('Page.navigate', { url: `${BASE}/dicom/?test` });
  await until(`!!${H}`);
  await evalJs(`localStorage.removeItem('ce_3d'); localStorage.removeItem('ce_3d_src'); 1`);
  await send('Page.navigate', { url: `${BASE}/dicom/?test&r=${Date.now()}` });
  await until(`!!${H} && !!document.getElementById('b3d')`);
}
async function drop(names) {
  await evalJs('window.__dcm = {}');
  for (const n of names) {
    const b64 = readFileSync(new URL('./data/' + n, import.meta.url)).toString('base64');
    await evalJs(`(() => { const bin = atob('${b64}'); const a = new Uint8Array(bin.length); for (let i = 0; i < bin.length; i++) { a[i] = bin.charCodeAt(i); } window.__dcm[${JSON.stringify(n)}] = a; return 1; })()`);
  }
  await evalJs(`(() => { const dt = new DataTransfer(); for (const [n, a] of Object.entries(window.__dcm)) { dt.items.add(new File([a], n)); } document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); return 1; })()`);
}
const built = `(${H}.v3.grid && !${H}.v3.job && ${H}.v3.plan.length > 0 && ${H}.v3.done === ${H}.v3.plan.length)`;
const pickSeries = (desc) => evalJs(`(() => { const s = ${H}.series().find((x) => x.desc === ${JSON.stringify(desc)}); s.el.click(); return 1; })()`);
// the share of the 3D canvas not painted in the background colour (read from the GL framebuffer)
const painted = () => evalJs(`(() => { const gl = ${H}.v3.vs.gl, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px); let n = 0; for (let i = 0; i < px.length; i += 4) if (Math.abs(px[i] - 7) + Math.abs(px[i + 1] - 15) + Math.abs(px[i + 2] - 24) > 12) n++; return n / (w * h); })()`);
const redraw = () => evalJs(`new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(1))))`, true);

const files = readdirSync(new URL('./data/', import.meta.url)).filter((f) => f.startsWith('vol_')).sort();
const AX = files.filter((f) => f.startsWith('vol_ax_'));

// ---- desktop: the panel sits left of the slice view, is on by default, builds the opened series ----
await load(1440, 900, false);
check('WebGL 2 is there (else every other 3D check is moot)', await evalJs(`!!document.createElement('canvas').getContext('webgl2')`));
await drop(files);
await until(`${H}.series().length === 3`);
await pickSeries('VOL axial');
check('3D on by default: the panel shows and the 3D button is pressed', await until(`!document.getElementById('vol3d').hidden && document.getElementById('b3d').classList.contains('on')`, 10000));
check('the axial series builds to the end', await until(built, 60000), await evalJs(`${H}.v3.done + '/' + ${H}.v3.plan.length`));
const lay = await evalJs(`(() => { const a = document.getElementById('vol3d').getBoundingClientRect(), b = document.getElementById('viewport').getBoundingClientRect(); return { a: [a.left, a.right, a.top, a.width], b: [b.left, b.right, b.top, b.width] }; })()`);
check('desktop: 3D on the left, slices on the right, side by side, both usable', lay.a[1] <= lay.b[0] + 1 && Math.abs(lay.a[2] - lay.b[2]) < 2 && lay.a[3] > 300 && lay.b[3] > 300, JSON.stringify(lay));
await redraw();
const fill = await painted();
check('the phantom is drawn (a good part of the canvas is not background)', fill > 0.02 && fill < 0.9, `${(fill * 100).toFixed(1)} %`);

// ---- one view: the 3D and the current slice's image inside it, each with its opacity; the eye turns and swims in ----
const ui = await evalJs(`(() => ({ look: ${H}.v3.looks[${H}.v3.look].key, on3: document.getElementById('v3On').checked, onS: document.getElementById('vSlOn').checked,
  op3: document.getElementById('vOp3').value, opS: document.getElementById('vOpS').value, pad: !document.getElementById('vPad').hidden }))()`);
const aim = await evalJs(`(() => { const a = document.getElementById('vAim').getBoundingClientRect(), c = document.getElementById('vcv').getBoundingClientRect();
  return { shown: !document.getElementById('vAim').hidden, dx: a.left + a.width / 2 - (c.left + c.width / 2), dy: a.top + a.height / 2 - (c.top + c.height / 2) }; })()`);
check('a mark at the centre of the picture shows what Detail here and Fly down aim at', aim.shown && Math.abs(aim.dx) < 1.5 && Math.abs(aim.dy) < 1.5, JSON.stringify(aim));
check('one view by default: see-through 3D and the slice both ticked at 70 % (partly see-through, so the sliders show that they move), the move pad shown', ui.look === 'glass' && ui.on3 && ui.onS && ui.op3 === '70' && ui.opS === '70' && ui.pad, JSON.stringify(ui));
// the layers: unticking moves the slider to 0, ticking brings it back; the slider ticks the box
const layers = async (on3, onS) => {
  for (const [box, want] of [['v3On', on3], ['vSlOn', onS]]) await evalJs(`(() => { const b = document.getElementById('${box}'); if (b.checked !== ${want}) b.click(); return 1; })()`);
  await redraw(); return painted();
};
const both = await layers(true, true), sliceOnly = await layers(false, true), none = await layers(false, false);
const off = await evalJs(`[document.getElementById('vOp3').value, document.getElementById('vOpS').value]`);
const only3 = await layers(true, false);
const back = await evalJs(`[document.getElementById('vOp3').value, document.getElementById('vOpS').value]`);
check('unticking a layer puts its slider to 0, ticking it brings it back', off[0] === '0' && off[1] === '0' && back[0] === '70' && back[1] === '0', JSON.stringify({ off, back }));
check('the slice is drawn inside the 3D as its own layer: slice alone paints, nothing ticked paints nothing', sliceOnly > 0.005 && none < 0.002 && only3 > 0.02 && both > 0.02, JSON.stringify({ both, sliceOnly, none, only3 }));
await evalJs(`(() => { const r = document.getElementById('vOpS'); r.value = '40'; r.dispatchEvent(new Event('input')); return 1; })()`);
check('moving a slider off 0 ticks its box', await evalJs(`document.getElementById('vSlOn').checked && ${H}.v3.opS === 0.4`));
await layers(true, true);
const camDist = () => evalJs(`(() => { const c = ${H}.v3.cam.pos, g = ${H}.v3.grid.center; return Math.hypot(c[0] - g[0], c[1] - g[1], c[2] - g[2]) / ${H}.v3.grid.radius; })()`);
const d0 = await camDist();
check('the eye starts outside with the whole scan in sight', d0 > 1.5 && d0 < 2.5 && (await evalJs(`document.getElementById('vWhere').textContent`)) === '', d0.toFixed(2));
// a drag turns the scan around the point ahead (the eye keeps its distance to it)
const cvR = await evalJs(`(() => { const r = document.getElementById('vcv').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2]; })()`);
const yaw0 = await evalJs(`${H}.v3.cam.yaw`);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cvR[0], y: cvR[1], button: 'left', clickCount: 1, pointerType: 'mouse' });
for (let k = 1; k <= 6; k++) await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: cvR[0] + 15 * k, y: cvR[1], button: 'left', buttons: 1, pointerType: 'mouse' });
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cvR[0] + 90, y: cvR[1], button: 'left', clickCount: 1, pointerType: 'mouse' });
await sleep(300);
check('a drag turns the scan (the eye goes round, as far from it)', (await evalJs(`${H}.v3.cam.yaw`)) > yaw0 + 0.3 && Math.abs((await camDist()) - d0) < 1e-6, `${yaw0} -> ${await evalJs(`${H}.v3.cam.yaw`)}`);
await evalJs(`document.getElementById('vcv').focus()`);
for (let i = 0; i < 60 && !(await evalJs(`document.getElementById('vWhere').textContent`)); i++) {
  await send('Input.dispatchKeyEvent', { type: 'keyDown', key: '+', text: '+' });
  await send('Input.dispatchKeyEvent', { type: 'keyUp', key: '+' });
  await redraw();
}
check('+ swims in until the eye is inside the scan, and the panel says so', /inside/.test(await evalJs(`document.getElementById('vWhere').textContent`)), (await camDist()).toFixed(2));
await redraw();
const inFill = await painted();
check('inside, the see-through layers still show (the eye passes through, it is not walled in)', inFill > 0.02 && inFill < 0.995, `${(inFill * 100).toFixed(1)} %`);
// hold the pad's "swim back" button: the eye keeps moving while held, stops when released
const padBtn = await evalJs(`(() => { const r = document.querySelector('#vPad [data-move="out"]').getBoundingClientRect(); return [r.left + r.width / 2, r.top + r.height / 2, r.width]; })()`);
const dA = await camDist();
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: padBtn[0], y: padBtn[1], button: 'left', clickCount: 1, pointerType: 'mouse' });
await sleep(1500);
const dB = await camDist();
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: padBtn[0], y: padBtn[1], button: 'left', clickCount: 1, pointerType: 'mouse' });
await sleep(300);
const dC = await camDist();
await sleep(500);
// more than a few single presses (0.03 each): a slow software GPU starves the timer, so not the full 0.6 radius a second
check('holding a pad button keeps moving (by the time held), letting go stops', dB > dA + 0.1 && Math.abs((await camDist()) - dC) < 1e-9, `${dA.toFixed(2)} -> ${dB.toFixed(2)} -> ${dC.toFixed(2)}`);
check('the pad buttons are at least 40 px', padBtn[2] >= 40, String(padBtn[2]));
// Reset (and the 0 key) bring the eye back to the start
await evalJs(`document.getElementById('vReset').click()`);
await sleep(200);
const dR = await camDist();
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: '+', text: '+' });
await send('Input.dispatchKeyEvent', { type: 'keyDown', key: '0', text: '0' });
await sleep(200);
check('Reset and the 0 key bring the eye back to the start', Math.abs(dR - d0) < 1e-6 && Math.abs((await camDist()) - d0) < 1e-6, `${dR.toFixed(3)} / ${(await camDist()).toFixed(3)}`);
// Fly down: from just above the head straight down through it; a second tap stops; it ends below the scan
const top = `(() => { const m = ${H}.v3.grid.m, z = []; for (let c = 0; c < 8; c++) { const t = [c & 1, (c >> 1) & 1, (c >> 2) & 1];
  z.push(m[2] * t[0] + m[6] * t[1] + m[10] * t[2] + m[14]); } return [Math.min(...z), Math.max(...z)]; })()`;   // m: column-major 4x4
const [zLo, zHi] = await evalJs(top);
await evalJs(`document.getElementById('vFly').click()`);
await sleep(150);
const f0 = await evalJs(`({ z: ${H}.v3.cam.pos[2], pitch: ${H}.v3.cam.pitch, on: document.getElementById('vFly').getAttribute('aria-pressed'), txt: document.getElementById('vFly').textContent })`);
check('Fly down starts just above the top of the scan looking straight down, the button pressed (one name)', f0.z > zHi && Math.abs(f0.pitch - Math.PI / 2) < 1e-9 && f0.on === 'true' && f0.txt === 'Fly down', JSON.stringify({ ...f0, zHi }));
check('...the slice layer and the cut step aside while it flies (marked so)', await evalJs(`document.getElementById('vSlOn').closest('.vop').classList.contains('aside') && document.getElementById('vCut').classList.contains('aside')`));
await sleep(1200);
const f1 = await evalJs(`${H}.v3.cam.pos[2]`);
check('...and flies down by itself', f1 < f0.z - 1, `${f0.z.toFixed(1)} -> ${f1.toFixed(1)} mm`);
await evalJs(`document.getElementById('vFly').click()`);
const f2 = await evalJs(`${H}.v3.cam.pos[2]`);
await sleep(500);
check('a second tap pauses it where it is', Math.abs((await evalJs(`${H}.v3.cam.pos[2]`)) - f2) < 1e-9 && (await evalJs(`document.getElementById('vFly').getAttribute('aria-pressed')`)) === 'false');
await evalJs(`(() => { ${H}.v3.flyTest = 12; document.getElementById('vFly').click(); return 1; })()`);
const ended = await until(`!${H}.v3.fly`, 20000);
check('the next tap goes on from there (not from the top) and the flight ends below the scan', ended && (await evalJs(`${H}.v3.cam.pos[2]`)) < zLo && (await evalJs(`document.getElementById('vFly').getAttribute('aria-pressed')`)) === 'false', String(await evalJs(`${H}.v3.cam.pos[2]`)));
await evalJs(`(() => { ${H}.v3.flyTest = 0; document.getElementById('vReset').click(); return 1; })()`);
await sleep(200);
check('Reset ends a paused flight: the slice and the cut are back (no longer set aside or said so)', await evalJs(`!document.getElementById('vCut').classList.contains('aside') && !(document.getElementById('vNotes')?.textContent || '').includes('Flying')`));
// Detail here: the volume again, finer, in a box around what the centre of the picture shows; again: the whole
const whole = await evalJs(`({ vox: Math.max(...${H}.v3.grid.vox), dims: ${H}.v3.grid.dims, key: ${H}.v3.key })`);
await evalJs(`document.getElementById('vDetail').click()`);
const builtD = await until(`${H}.v3.detail && ${H}.v3.grid && ${H}.v3.key !== '${whole.key}' && ${H}.v3.plan.length > 0 && ${H}.v3.done === ${H}.v3.plan.length && !${H}.v3.job`, 60000);
const det = await evalJs(`({ vox: Math.max(...${H}.v3.grid.vox), pressed: document.getElementById('vDetail').getAttribute('aria-pressed'), note: document.getElementById('vNotes')?.textContent || '', plan: ${H}.v3.plan.length })`);
check('Detail here builds a volume in a box around the centre of the picture (no coarser: this phantom is at its own 2 mm), and says so', builtD && det.vox <= whole.vox + 1e-9 && det.plan < 40 && det.pressed === 'true' && /detail: a \d+ mm box/.test(det.note), JSON.stringify({ whole, det }));
await evalJs(`document.getElementById('vDetail').click()`);
const backW = await until(`!${H}.v3.detail && ${H}.v3.key === '${whole.key}' && ${H}.v3.done === ${H}.v3.plan.length && !${H}.v3.job`, 60000);
check('...and tapped again, the whole scan as before', backW && Math.abs((await evalJs(`Math.max(...${H}.v3.grid.vox)`)) - whole.vox) < 1e-9 && (await evalJs(`document.getElementById('vDetail').getAttribute('aria-pressed')`)) === 'false');
// a long press on the slice view aims the 3D there: it faces this slice, centred on the pressed point; Detail here goes there
const vpR = await evalJs(`(() => { const r = document.getElementById('viewport').getBoundingClientRect(); return [r.left + r.width * 0.62, r.top + r.height * 0.4]; })()`);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: vpR[0], y: vpR[1], button: 'left', clickCount: 1, pointerType: 'mouse' });
await sleep(800);
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: vpR[0], y: vpR[1], button: 'left', clickCount: 1, pointerType: 'mouse' });
const pressAim = await evalJs(`(() => { const v = ${H}.v3, st = v.stacks.get(v.ref), c = v.cam, ipp = ${H}.frame.ipp, N = st.N;
  const d = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
  const e = sub(c.pos, c.target), l = Math.hypot(...e);
  return { set: !!v.aimP && v.aimP.cam === c, onSlice: Math.abs(d(sub(c.target, ipp), N)), along: Math.abs(d(e, N)) / l, off: Math.hypot(...sub(c.target, v.grid.center)) }; })()`);
check('a long press on the slice view turns the 3D to face that slice, centred on the pressed point', pressAim.set && pressAim.onSlice < 0.01 && pressAim.along > 0.999 && pressAim.off > 2, JSON.stringify(pressAim));
// the view turned around it: the point is still under the mark, and still the aim
await evalJs(`(() => { const c = document.getElementById('vcv'); c.focus(); c.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowLeft', bubbles: true })); return 1; })()`);
await evalJs(`document.getElementById('vDetail').click()`);
const builtA = await until(`${H}.v3.detail && ${H}.v3.done === ${H}.v3.plan.length && ${H}.v3.plan.length > 0 && !${H}.v3.job`, 60000);
const atA = await evalJs(`(() => { const a = ${H}.v3.detail.center, t = ${H}.v3.aimP.p; return Math.hypot(a[0] - t[0], a[1] - t[1], a[2] - t[2]); })()`);
check('...and Detail here, after a turn of the view, builds its box around that point', builtA && atA < 1e-6, `${atA} mm off`);
// Fly down from there says how far below the aimed point is, and pauses at its height
await evalJs(`(() => { ${H}.v3.flyTest = 4; document.getElementById('vFly').click(); return 1; })()`);
let below = '';
for (let k = 0; k < 40 && !/mm below/.test(below); k++) { await sleep(50); below = await evalJs(`(document.getElementById('vNotes')?.textContent || '')`); }
const atPt = await until(`!${H}.v3.fly && ${H}.v3.flyPaused`, 30000);
const fz = await evalJs(`({ dz: ${H}.v3.cam.pos[2] - ${H}.v3.aimP?.p[2], dz2: ${H}.v3.cam.target[2] - ${H}.v3.flyAt.p[2], toast: document.getElementById('toast')?.textContent || '' })`);
check('Fly down after the aim says how far below the aimed point is, and pauses with it at the centre mark', /aimed point: \d+ mm below/.test(below) && atPt && fz.dz2 <= 0 && fz.dz2 > -8 && /at the centre mark/.test(fz.toast), JSON.stringify({ below, ...fz }));
await evalJs(`(() => { ${H}.v3.flyTest = 0; document.getElementById('vReset').click(); return 1; })()`);
await sleep(200);
await evalJs(`document.getElementById('vDetail').click()`);
await until(`!${H}.v3.detail && ${H}.v3.done === ${H}.v3.plan.length && !${H}.v3.job`, 60000);
const cv0 = cvR;
// a tap while swimming still goes to the slice under the finger
const idxBefore = await evalJs(`${H}.idx`);
await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: cv0[0], y: cv0[1] - 30, button: 'left', clickCount: 1, pointerType: 'mouse' });
await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: cv0[0], y: cv0[1] - 30, button: 'left', clickCount: 1, pointerType: 'mouse' });
await sleep(900);
check('a tap while swimming goes to the slice there', (await evalJs(`${H}.idx`)) !== idxBefore, `${idxBefore} -> ${await evalJs(`${H}.idx`)}`);
// orientation: face the patient; the left marker must be drawn on the screen's right half (radiological convention)
await layers(true, false);   // the 3D alone: the slice's image would add bright pixels of its own
await evalJs(`(() => { ${H}.face(0, 0); ${H}.v3.cut = false; return 1; })()`);
await evalJs(`(() => { const s = document.getElementById('vLook'); s.value = String(${H}.v3.looks.findIndex((l) => l.key === 'bone')); s.dispatchEvent(new Event('change')); return 1; })()`);   // bone
await redraw();
const lr = await evalJs(`(() => { const gl = ${H}.v3.vs.gl, w = gl.drawingBufferWidth, h = gl.drawingBufferHeight, px = new Uint8Array(w * h * 4);
  gl.readPixels(0, 0, w, h, gl.RGBA, gl.UNSIGNED_BYTE, px);
  // the widest painted row: its extent left and right of the centre (the left marker sticks out on one side)
  let best = { l: 0, r: 0 };
  for (let y = 0; y < h; y++) { let l = -1, r = -1; for (let x = 0; x < w; x++) { const i = (y * w + x) * 4; if (px[i] > 120) { if (l < 0) l = x; r = x; } } if (l >= 0 && r - l > best.r - best.l) best = { l, r }; }
  return { left: w / 2 - best.l, right: best.r - w / 2 }; })()`);
check('facing the patient, the marker on their LEFT shows on the screen\'s RIGHT', lr.right > lr.left + 8, JSON.stringify(lr));
const letters = await evalJs(`(() => { const r = document.getElementById('vol3d').getBoundingClientRect(); const o = {}; for (const s of document.querySelectorAll('#vAxes span')) { const b = s.getBoundingClientRect(); o[s.textContent] = [b.left + b.width / 2 - r.left - r.width / 2, b.top - r.top]; } return o; })()`);
check('orientation letters: L right, R left, H above F; A / P hidden when facing', letters.L && letters.R && letters.L[0] > 0 && letters.R[0] < 0 && letters.H[1] < letters.F[1] && !letters.A && !letters.P, JSON.stringify(letters));

// tap-to-slice: the upper part of the ball is a higher axial slice than the lower part
const vcv = await evalJs(`(() => { const r = document.getElementById('vcv').getBoundingClientRect(); return [r.left, r.top, r.width, r.height]; })()`);
const tapAt = async (fx, fy) => {
  const x = vcv[0] + vcv[2] * fx, y = vcv[1] + vcv[3] * fy;
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x, y, button: 'left', clickCount: 1, pointerType: 'mouse' });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x, y, button: 'left', clickCount: 1, pointerType: 'mouse' });
  await sleep(600);
  return evalJs(`${H}.idx`);
};
const hiIdx = await tapAt(0.5, 0.36), loIdx = await tapAt(0.5, 0.62);
check('tap on the 3D jumps the slice view: the top of the ball is a higher slice than its lower part', hiIdx > loIdx + 5, `${hiIdx} vs ${loIdx}`);
await sleep(400);
check('the slider follows the tap', (await evalJs(`document.getElementById('sliceLbl').textContent`)).startsWith(`${loIdx + 1}/`));

// the cut follows the slider: the slice plane moves with show()
const plane0 = await evalJs(`JSON.stringify(${H}.plane())`);
await evalJs(`(() => { const s = document.getElementById('slice'); s.value = '5'; s.dispatchEvent(new Event('input')); return 1; })()`);
await sleep(500);
check('moving the slider moves the slice plane in 3D', (await evalJs(`JSON.stringify(${H}.plane())`)) !== plane0);

// ---- All series: the three series of one scan in one volume; Cancel keeps what it placed; Continue finishes ----
await evalJs(`(() => { ${H}.v3.testDelay = 40; const s = document.getElementById('vSrc'); s.value = 'all'; s.dispatchEvent(new Event('change')); return 1; })()`);   // a slow device: Cancel lands mid-build
await until(`${H}.v3.plan.length > 0 && ${H}.v3.done > 3`, 30000);
const bar = await evalJs(`({ w: parseFloat(document.getElementById('vProgBar').style.width) || 0, frac: ${H}.v3.done / ${H}.v3.plan.length })`);
check('the progress bar fills as slices are placed', bar.w > 0 && Math.abs(bar.w - bar.frac * 100) < 15, JSON.stringify(bar));
await evalJs(`document.getElementById('vCancel').click()`);
const stopped = await evalJs(`({ done: ${H}.v3.done, n: ${H}.v3.plan.length, set: ${H}.v3.set.length, msg: document.getElementById('vMsg').hidden ? '' : document.getElementById('vMsgTxt').textContent, go: document.getElementById('vGo').hidden ? '' : document.getElementById('vGo').textContent })`);
check('All series joins the three series of the scan', stopped.set === 3, JSON.stringify(stopped));
check('Cancel stops the build part-way and offers Continue', stopped.done < stopped.n && /stopped/i.test(stopped.msg) && stopped.go === 'Continue', JSON.stringify(stopped));
await sleep(800);
check('nothing more is placed after Cancel', (await evalJs(`${H}.v3.done`)) === stopped.done);
await evalJs(`(() => { ${H}.v3.testDelay = 0; document.getElementById('vGo').click(); return 1; })()`);
check('Continue finishes the rest, and only the rest', await until(built, 60000) && (await evalJs(`${H}.v3.placed.every((x) => x === 1)`)), await evalJs(`${H}.v3.done + '/' + ${H}.v3.plan.length`));
const span = await evalJs(`(() => { const g = ${H}.v3.grid; return g.dims.nz * g.vox[2]; })()`);
check('the joined volume spans all three (neck bottom -81 mm to the sagittal top +64 mm)', span > 140 && span < 150, `${span.toFixed(1)} mm`);
// switching series in All series keeps the volume (no rebuild)
const key = await evalJs(`${H}.v3.key`);
await pickSeries('VOL sagittal');
await sleep(600);
check('picking another series in All series keeps the one volume', (await evalJs(`${H}.v3.key`)) === key && (await evalJs(`!${H}.v3.job`)));
check('...and the sagittal slice shows as a plane in it', !!(await evalJs(`${H}.plane()`)));

// ---- the 3D button switches it off and frees the volume; on again rebuilds ----
await evalJs(`document.getElementById('b3d').click()`);
check('3D off: panel hidden, volume freed, the choice remembered', await evalJs(`document.getElementById('vol3d').hidden && !${H}.v3.grid && localStorage.getItem('ce_3d') === '0'`));
const vpw = await evalJs(`document.getElementById('viewport').getBoundingClientRect().width`);
check('3D off: the slice view takes the room', vpw > 1000, `${vpw}px`);
await evalJs(`document.getElementById('b3d').click()`);
check('3D on again builds again', await until(built, 60000));

// a series switch mid-build aborts it and builds the new one
await evalJs(`(() => { const s = document.getElementById('vSrc'); s.value = 'this'; s.dispatchEvent(new Event('change')); return 1; })()`);
await pickSeries('VOL axial');
await until(`${H}.v3.job && ${H}.v3.done > 1`, 20000);
await pickSeries('VOL neck');
check('a series switch mid-build ends with the new series built', await until(`${built} && ${H}.v3.ref === ${H}.series().findIndex((s) => s.desc === 'VOL neck')`, 60000));

// a series that is no stack (one image): said, no volume
await drop(['us_clip.dcm']);
await until(`${H}.series().length === 1`);
check('a CD of clips only: the panel steps aside (the slice view keeps its room) and the 3D button says why', await until(`document.getElementById('vol3d').hidden && document.getElementById('b3d').classList.contains('na') && /stack/.test(document.getElementById('b3d').title)`, 15000));

// ---- phone: one view at a time, the 3D first ----
await load(500, 900, true);
await drop(AX);
await until(`${H}.series().length === 1`);
check('phone: builds too', await until(built, 60000));
const pl = await evalJs(`(() => { const a = document.getElementById('vol3d').getBoundingClientRect(), b = document.getElementById('viewport').getBoundingClientRect(); return { a: [a.top, a.height, a.width], b: [b.width, b.height], doc: document.documentElement.scrollWidth }; })()`);
check('phone: the 3D alone in the main area, full width and tall (the slice view behind its switch: dicom_place.mjs), no sideways scroll', pl.a[2] >= 490 && pl.a[1] >= 400 && pl.b[0] === 0 && pl.doc <= 500, JSON.stringify(pl));
const ctl = await evalJs(`(() => { const c = document.getElementById('vCtl'), r = c.getBoundingClientRect(); const fits = [...c.querySelectorAll(':scope > *')].every((e) => { const b = e.getBoundingClientRect(); return b.right <= r.right + 1 && b.left >= r.left - 1; }); return { fits, scrolls: getComputedStyle(c).overflowX === 'auto' && c.scrollWidth > c.clientWidth, page: document.documentElement.scrollWidth }; })()`);
check('phone: the 3D controls fit the width, or (a short panel) scroll in their own row - never the page', (ctl.fits || ctl.scrolls) && ctl.page <= 500, JSON.stringify(ctl));
const pad = await evalJs(`(() => { const p = document.getElementById('vPad').getBoundingClientRect(), v = document.getElementById('vol3d').getBoundingClientRect(), c = document.getElementById('vCtl').getBoundingClientRect(); return { inPanel: p.left >= v.left && p.right <= v.right && p.top >= v.top && p.bottom <= v.bottom + 1, clear: p.bottom <= c.top + 1 || p.top >= c.bottom - 1, shown: p.width > 0 }; })()`);
check('phone: the move pad sits inside the 3D panel, clear of its controls', pad.shown && pad.inPanel && pad.clear, JSON.stringify(pad));

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`${results.filter((r) => r.ok).length}/${results.length} passed`);
ws.close();
process.exit(results.every((r) => r.ok) ? 0 : 1);
