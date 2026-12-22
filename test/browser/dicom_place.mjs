// ClearEvo.com DICOM Viewer - a shared place, and one view at a time (browser test, CDP in headless Chrome)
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
// Data: gen_dicom.py's vol_* phantom, loose and as a ZIP made here. Two people: one shares a place (the link is read from
// the dialog), the other opens the link in a fresh page and then their own copy of the scan.
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';

const PORT = +(process.env.PORT || 8077), CDP = +(process.env.CDP || 9333);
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
async function load(width, height, mobile, hash = '') {
  await send('Emulation.setDeviceMetricsOverride', { width, height, deviceScaleFactor: 1, mobile });
  await send('Page.navigate', { url: `${BASE}/dicom/?test` });
  await until(`!!${H}`);
  await evalJs(`localStorage.removeItem('ce_3d'); localStorage.removeItem('ce_3d_src'); sessionStorage.clear(); 1`);
  await send('Page.navigate', { url: `${BASE}/dicom/?test&r=${Date.now()}${hash}` });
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
const redraw = () => evalJs(`new Promise((ok) => requestAnimationFrame(() => requestAnimationFrame(() => ok(1))))`, true);

const files = readdirSync(new URL('./data/', import.meta.url)).filter((f) => f.startsWith('vol_')).sort();
const AX = files.filter((f) => f.startsWith('vol_ax_'));

const D = new URL('./data/', import.meta.url).pathname;
execFileSync('python3', ['-c', `import zipfile,sys
z=zipfile.ZipFile(sys.argv[1],'w',zipfile.ZIP_DEFLATED)
[z.write(sys.argv[2]+f,'CD/'+f) for f in sys.argv[3:]]`, `${D}place_vol.zip`, D, ...files]);
const shows = () => evalJs(`(() => { const v = (e) => { const r = document.getElementById(e).getBoundingClientRect(); return r.width > 0 && r.height > 0; }; return [v('vol3d'), v('viewport')].join(); })()`);
const txt = (el) => evalJs(`document.getElementById('${el}').textContent`);
const click = (el) => evalJs(`document.getElementById('${el}').click()`);
const open = (el) => evalJs(`getComputedStyle(document.getElementById('${el}')).display !== 'none'`);
async function hold(fx, fy) {
  const p = await evalJs(`(() => { const r = document.getElementById('viewport').getBoundingClientRect(); return [r.left + r.width * ${fx}, r.top + r.height * ${fy}]; })()`);
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: p[0], y: p[1], button: 'left', clickCount: 1 }); await sleep(800);
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: p[0], y: p[1], button: 'left', clickCount: 1 });
}
const share = async () => { await click('vShare'); await until(`getComputedStyle(document.getElementById('shareDlg')).display !== 'none'`, 5000); return evalJs(`document.getElementById('plTxt').value`); };
const state = () => evalJs(`(() => { const v = ${H}.v3; return { desc: ${H}.cur.desc, idx: ${H}.idx, pos: v.cam.pos, target: v.cam.target, p: v.aimP && v.aimP.p, detail: !!v.detail, o: [v.op3, v.opS], look: v.looks[v.look].key, level: v.level, wl: document.getElementById('wlz').textContent }; })()`);
const near = (a, b, d) => !!a && !!b && a.every((v, k) => Math.abs(v - b[k]) <= d);

// ---- a phone: one view at a time, the 3D first ----
await load(412, 860, true);
check('nothing open: the start page has the room, no switch', (await shows()) === 'false,true' && await evalJs(`document.getElementById('bViews').hidden`));
await drop(['place_vol.zip']);
await until(`${H}.series().length === 3`); await until(built);
await pickSeries('VOL axial'); await until(built);
check('phone: the 3D has the whole main area, the slice view waits behind the switch', (await shows()) === 'true,false' && await evalJs(`!document.getElementById('bViews').hidden && document.getElementById('vw3d').getAttribute('aria-pressed') === 'true'`));
check('both layers start partly see-through, and say so', await evalJs(`${H}.v3.op3 > 0.4 && ${H}.v3.op3 < 0.95 && ${H}.v3.opS > 0.4 && ${H}.v3.opS < 0.95 && /^\\d\\d %$/.test(document.getElementById('vOp3Txt').textContent)`));
await evalJs(`(() => { const b = document.getElementById('v3On'); b.click(); b.click(); return 1; })()`);
check('a layer unticked and ticked again comes back as it was', await evalJs(`${H}.v3.op3 === 0.7`));
await click('vwSlice'); await redraw();
check('Slice: the slice view has the room and is drawn at its size', (await shows()) === 'false,true' && await evalJs(`document.getElementById('cv').width > 300`));
await click('vw3d'); await redraw();
await click('tMeasure'); check('a 2D tool brings the slice view (it works there)', (await shows()) === 'false,true');
await click('tBrowse'); await click('vw3d');
await click('vFly'); await sleep(300); await click('vwSlice');
check('a flight nobody sees waits', await evalJs(`!${H}.v3.fly && ${H}.v3.flyPaused`));
await click('vReset');
await evalJs(`${H}.v3.view`);
await hold(0.6, 0.45); await redraw();
check('a long press on the slice view goes over to the 3D, aimed there, with the point in words', (await shows()) === 'true,false' && /point [LR] [\d.]+ [AP] [\d.]+ [HF] [\d.]+ mm/.test(await txt('vInfo')), await txt('vInfo'));

// ---- the link ----
await evalJs(`(() => { const s = document.getElementById('vOp3'); s.value = '55'; s.dispatchEvent(new Event('input')); const l = document.getElementById('vLook'); l.value = '2'; l.dispatchEvent(new Event('change')); return 1; })()`);
const me = await state();
const msg = await share(), link = msg.split('\n').pop();
const img = await evalJs(`${H}.cur.instances[${H}.idx].name`);
const want = createHash('sha256').update(readFileSync(new URL('./data/' + img.split('/').pop(), import.meta.url))).digest('hex');
check('the message names the file, the image, its SHA-256 (as sha256sum says) and the point', msg.includes('File: place_vol.zip') && msg.includes(want) && link.includes(`sha=${want}`) && /Point: [LR] /.test(msg), msg);
check('no patient tag is in it', !/Repro|R1\b/.test(msg));
await click('plNameOn');
check('unticked, the file name is in neither the message nor the link', !(await evalJs(`document.getElementById('plTxt').value`)).includes('place_vol'));
await click('plClose'); check('Close closes', !(await open('shareDlg')));

await click('vwSlice'); await click('bNext'); await sleep(300); await evalJs(`(${H}.v3.aimP = null, 1)`);
await click('bPlace'); await until(`document.getElementById('shareDlg').open`, 5000);
const mid = await evalJs(`(() => { const v = ${H}.v3, st = v.stacks.get(v.ref), f = ${H}.frame, p = v.aimP.p; return [0, 1, 2].every((k) => Math.abs(p[k] - (f.ipp[k] + st.X[k] * st.dc * (f.cols - 1) / 2 + st.Y[k] * st.dr * (f.rows - 1) / 2)) < 0.6); })()`);
check('shared from the slice view with no point chosen: the middle of that slice, not of a 3D out of sight', mid && (await shows()) === 'false,true');
await click('plAsk'); check('the dialog leads to Go to as well', await evalJs(`document.getElementById('gotoDlg').open && !document.getElementById('shareDlg').open`));

// ---- the other person ----
const hash = link.slice(link.indexOf('#'));
await load(412, 860, true, hash);
check('the link opens the start page saying what it is for; the address is clean at once', /place_vol\.zip/.test(await txt('placeTxt')) && await evalJs(`location.hash === ''`), await txt('placeTxt'));
await send('Page.navigate', { url: `${BASE}/dicom/?test&again=1` }); await until(`!!${H} && !!document.getElementById('b3d')`);
check('a page the phone dropped meanwhile still knows the place', /place_vol\.zip/.test(await txt('placeTxt')));
await drop(['us_clip.dcm']); await until(`${H}.series().length === 1 && /not the scan/.test(document.getElementById('placeTxt').textContent)`, 15000);
check('another scan: said, and it opens as usual', /not the scan/.test(await txt('placeTxt')) && await evalJs(`!!${H}.frame`));
await drop(files);   // the same scan as loose files, not the ZIP
await until(`${H}.series().length === 3`); const there = await until(`${built} && ${H}.v3.aimP`);
const you = await state();
check('their own copy (loose files, not the ZIP) opens at the same image', there && you.desc === me.desc && you.idx === me.idx, JSON.stringify(you));
check('...the same point under the mark, the same eye', near(you.p, me.p, 0.02) && near(you.target, me.target, 0.02) && near(you.pos, me.pos, 0.1), JSON.stringify([me, you]));
check('...the same look, layers and window', you.look === me.look && Math.abs(you.level - me.level) < 1e-3 && near(you.o, me.o, 0.006) && you.wl === me.wl, JSON.stringify([me, you]));
check('the note is gone once there, and the place is not asked for again', await evalJs(`document.getElementById('placeBar').hidden && sessionStorage.getItem('ce_place') === null`));
await click('vwSlice'); await redraw();
const ring = await evalJs(`(() => { const c = document.getElementById('cv'), g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 230 && Math.abs(d[i + 1] - 210) < 25 && d[i + 2] < 120) n++; return n; })()`);
check('the slice view rings the point', ring > 30, `${ring} px`);
await click('bNext'); await click('bNext'); await click('bNext'); await sleep(500);
const ring2 = await evalJs(`(() => { const c = document.getElementById('cv'), g = c.getContext('2d'), d = g.getImageData(0, 0, c.width, c.height).data; let n = 0; for (let i = 0; i < d.length; i += 4) if (d[i] > 230 && Math.abs(d[i + 1] - 210) < 25 && d[i + 2] < 120) n++; return n; })()`);
check('...only on the slices through it', ring2 === 0, `${ring2} px`);

// ---- pasted into an open scan: from another series, back to the place; a Detail box too ----
await click('vw3d'); await pickSeries('VOL sagittal'); await until(built);
await click('vGoto'); await evalJs(`document.getElementById('gtTxt').value = 'hello'`); await click('gtGo');
check('what is no link is refused in the dialog', (await open('gotoDlg')) && (await txt('gtErr')) !== '');
await evalJs(`document.getElementById('gtTxt').value = ${JSON.stringify(msg)}`); await click('gtGo');
await until(`${H}.cur.desc === 'VOL axial' && ${built} && ${H}.v3.aimP`);
const back = await state();
check('Go to with the whole message pasted: the series, the image and the view of the place', !(await open('gotoDlg')) && back.desc === me.desc && back.idx === me.idx && near(back.pos, me.pos, 0.1), JSON.stringify(back));
await click('vReset'); await click('bPrev'); await sleep(200);
await click('vGoto'); await evalJs(`document.getElementById('gtTxt').value = ${JSON.stringify(link)}`); await click('gtGo');
await until(`${H}.idx === ${me.idx} && ${H}.v3.aimP && ${H}.v3.cam === ${H}.v3.aimP.cam`, 8000);
const again = await state();
check('...in the volume already on screen, without building it again', again.idx === me.idx && near(again.pos, me.pos, 0.1), JSON.stringify(again));
await click('vDetail'); await until(`${H}.v3.detail && ${built}`);
const dm = await state(), dlink = (await share()).split('\n').pop(); await click('plClose');
await load(1440, 900, false, dlink.slice(dlink.indexOf('#'))); await drop(['place_vol.zip']);
await until(`${H}.series().length === 3`); await until(`${H}.v3.detail && ${built} && ${H}.v3.aimP`);
const dy = await state();
check('a Detail box is shared as one: the other side builds it around the same point', dy.detail && near(dy.p, dm.p, 0.02) && near(dy.pos, dm.pos, 0.1), JSON.stringify([dm, dy]));
check('desktop: both views, the 3D the larger, no switch', await evalJs(`(() => { const a = document.getElementById('vol3d').getBoundingClientRect(), b = document.getElementById('viewport').getBoundingClientRect(); return a.width > b.width * 1.2 && b.width > 300 && document.getElementById('bViews').hidden; })()`));
await click('vDetail'); check('...and Detail here takes them back to the whole scan', await until(`!${H}.v3.detail && ${built}`));

// ---- somebody who keeps the 3D off: a press rings a point, the pin sends it; the other side gets it in 3D ----
await load(412, 860, true); await evalJs(`localStorage.setItem('ce_3d', '0')`);
await send('Page.navigate', { url: `${BASE}/dicom/?test&off=1` }); await until(`!!${H} && !!document.getElementById('b3d')`);
await drop(AX); await until(`${H}.series().length === 1 && !!${H}.frame && !document.getElementById('slice').disabled`);
await hold(0.55, 0.5); await click('bPlace'); await until(`document.getElementById('shareDlg').open`, 5000);
const flat = (await evalJs(`document.getElementById('plTxt').value`)).split('\n').pop(), fp = await evalJs(`${H}.v3.mark.p`), fi = await evalJs(`${H}.idx`);
check('with the 3D off a pressed point is shared all the same', /&p=/.test(flat) && !/&e=/.test(flat) && !/middle/.test(await txt('plNote')), flat);
await load(412, 860, true, flat.slice(flat.indexOf('#'))); await drop(AX);
await until(`${built} && ${H}.v3.aimP`);
check('...and opened by somebody else in the 3D, at that point', near(await evalJs(`${H}.v3.aimP.p`), fp, 0.02) && await evalJs(`${H}.idx`) === fi && (await shows()) === 'true,false');

// ---- a series that is no stack, on a phone: its picture; a broken link ----
await load(412, 860, true, '#at=1&f=x.zip&sha=12');
check('a link cut on the way is said to be so', /not a whole link/.test(await txt('placeTxt')), await txt('placeTxt'));
await click('placeX'); check('the note closes', await evalJs(`document.getElementById('placeBar').hidden`));
await drop([...AX, 'us_clip.dcm']); await until(`${H}.series().length === 2`); await until(built);
await evalJs(`${H}.series().find((x) => x.instances.length === 1).el.click()`);
check('a clip on a phone shows its picture, not an empty 3D', await until(`document.getElementById('viewport').getBoundingClientRect().width > 300 && document.getElementById('bViews').hidden`, 8000), await shows());
await evalJs(`${H}.series().find((x) => x.desc === 'VOL axial').el.click()`);
check('...and the stack its 3D again', await until(`document.getElementById('vol3d').getBoundingClientRect().width > 300 && ${built}`), await shows());

check('no page errors', errors.length === 0, errors.slice(0, 3).join(' | '));
console.log(`${results.filter((r) => r.ok).length}/${results.length} passed`);
ws.close();
process.exit(results.every((r) => r.ok) ? 0 : 1);
