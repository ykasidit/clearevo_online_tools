// BatRay by ClearEvo.com - tests (batray_ui.mjs): UI_GUIDELINES.md on the real page - targets, sheets, Back, tabs, low power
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
// Reader (demo) at phone width: every visible control is at least 48 px tall,
// the battery / chips / cells tiles open bottom sheets with a plain sentence,
// Back and tap-outside close them, language and keep-awake are sheets, no
// <select> anywhere, low power drops the decorative motion. Viewer: the bottom
// tab bar, Now / History / More, Back returns to Now once.
const PORT = +(process.env.PORT || 8077), CDP = +(process.env.CDP || 9333);
const BASE = process.env.BASE || `http://127.0.0.1:${PORT}`;
const targets = await (await fetch(`http://127.0.0.1:${CDP}/json/list`)).json();
const page = targets.find((t) => t.type === 'page');
const ws = new WebSocket(page.webSocketDebuggerUrl);
let id = 0; const pending = new Map(); const events = [];
ws.onmessage = (m) => { const d = JSON.parse(m.data); if (d.id && pending.has(d.id)) { const { ok, err } = pending.get(d.id); pending.delete(d.id); d.error ? err(new Error(JSON.stringify(d.error))) : ok(d.result); } else if (d.method) events.push(d); };
const send = (method, params = {}) => new Promise((ok, err) => { const i = ++id; pending.set(i, { ok, err }); ws.send(JSON.stringify({ id: i, method, params })); });
await new Promise((ok) => { ws.onopen = ok; });
await send('Runtime.enable'); await send('Page.enable');
const sleep = (ms) => new Promise((r) => { setTimeout(r, ms); });
const evalJs = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
let fails = 0;
const check = (name, cond, got) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : ` - got ${JSON.stringify(got).slice(0, 600)}`}`); if (!cond) fails++; };

// a relay that takes 1.5 s to make a room, so the Share button's busy state can be seen and cancelled
await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  const rf = window.fetch.bind(window);
  window.fetch = async (u, i = {}) => {
    const url = String(u);
    if (url.endsWith('/batray/api/room') && (i.method || 'GET').toUpperCase() === 'POST') { await new Promise((r) => { setTimeout(r, 1500); }); return new Response(JSON.stringify({ room: 'testroom0000000000000A', pub: 'testpub00000000000000A' }), { status: 200, headers: { 'Content-Type': 'application/json' } }); }
    return rf(u, i);
  };` });

// ---- Reader at phone width, on the demo ----
await send('Emulation.setDeviceMetricsOverride', { width: 500, height: 900, deviceScaleFactor: 1, mobile: true });
await send('Page.navigate', { url: `${BASE}/batray/?test&demo` }); await sleep(3000);
const audit = await evalJs(`(() => {
  const small = [];
  for (const el of document.querySelectorAll('button, .linkbtn, .pchip, summary, .optbtn')) {
    if (el.closest('.title-bar-controls')) continue;                       // A- / A+ / About: 40 px in the fixed title bar (UI_GUIDELINES.md exception)
    const r = el.getBoundingClientRect(); if (!r.width || !r.height) continue;   // hidden
    if (r.height < 48) small.push(\`\${el.id || el.className || el.tagName}:\${Math.round(r.height)}\`);
  }
  return { small, selects: document.querySelectorAll('select').length, sheetHidden: document.getElementById('sheet').hidden };
})()`);
check('every visible control on the reader is at least 48 px tall, and there is no <select>', audit.small.length === 0 && audit.selects === 0 && audit.sheetHidden, audit);

const rt = await evalJs(`({ bar: !document.getElementById('tabs').hidden, tabbed: document.body.classList.contains('tabbed'), btns: [...document.querySelectorAll('[data-tab-btn]')].map((b) => b.dataset.tabBtn), cellsShown: getComputedStyle(document.getElementById('cellsCard')).display !== 'none', notesShown: getComputedStyle(document.getElementById('notesCard')).display !== 'none', waitHiddenOnNow: getComputedStyle(document.getElementById('trendWait')).display === 'none' })`);
check('the reader has the same two tabs as the viewer: Now shows the picture, cells and notes; History is its own tab', rt.bar && rt.tabbed && rt.btns.join(',') === 'now,history' && rt.cellsShown && rt.notesShown && rt.waitHiddenOnNow, rt);
const fn = await evalJs(`(() => { const e = document.getElementById('frontNote'); return { shown: !e.hidden && getComputedStyle(e).display !== 'none', txt: e.textContent }; })()`);
check('a connected reader says plainly: keep this tab in front with the screen on, BatRay only reads, Disconnect or close the tab before using the JK app (owner, 2026-11-30)', fn.shown && /Keep this tab in front and the screen on\./.test(fn.txt) && /can stop the readings/.test(fn.txt) && /quiet tone in Notes is for/.test(fn.txt) && /only reads/.test(fn.txt) && /Disconnect or close this tab/.test(fn.txt), fn);
const nf = await evalJs(`(() => { const e = document.getElementById('frontNotif'); return { perm: Notification.permission, shown: !e.hidden && getComputedStyle(e).display !== 'none', txt: e.textContent }; })()`);
check('notifications not allowed: the reader is told no background notice can come and where to allow it (Fable r105 F4)', nf.perm !== 'granted' && nf.shown && /cannot tell you when it is in the background/.test(nf.txt) && /Chrome notifications/.test(nf.txt), nf);
await evalJs(`document.querySelector('[data-tab-btn=history]').click(); 1`); await sleep(200);
const tw = await evalJs(`({ shown: getComputedStyle(document.getElementById('trendWait')).display !== 'none', txt: document.getElementById('trendWaitTxt').textContent, w: document.getElementById('trendWaitBar').style.width })`);
check('the trend placeholder counts the seconds collected with a bar', tw.shown && /\d+ s of 30 s/.test(tw.txt) && parseInt(tw.w, 10) > 0, tw);
await evalJs(`history.back(); 1`); await sleep(300);
check('Back on the reader\'s History tab returns to Now', await evalJs(`document.body.dataset.tab`) === 'now', 'still on history');
await evalJs(`document.getElementById('gBatt').dispatchEvent(new Event('click', { bubbles: true })); 1`); await sleep(250);
let sh = await evalJs(`({ shown: !document.getElementById('sheet').hidden, title: document.getElementById('sheetTitle').textContent, lead: document.getElementById('sheetLead').textContent, rows: document.querySelectorAll('#sheetRows .k').length, state: history.state, ui: window.__batrayTest.uiState() })`);
check('tapping the battery opens a sheet: plain sentence with the time to go, technical rows below, a history entry', sh.shown && sh.title === 'Battery' && /% full\./.test(sh.lead) && sh.rows >= 3 && sh.state && sh.state.sheet === 'soc' && sh.ui.sheet && sh.ui.sheet.kind === 'soc', sh);
await evalJs(`history.back(); 1`); await sleep(400);
sh = await evalJs(`({ shown: !document.getElementById('sheet').hidden, ui: window.__batrayTest.uiState(), log: window.__batrayTest.logLines().filter((l) => /ui: back/.test(l)).slice(-1) })`);
check('the Back button closes the sheet (a messenger habit)', !sh.shown && sh.ui.sheet === null && /back -> close-sheet/.test(sh.log[0] || ''), sh);
await evalJs(`document.getElementById('strip').click(); 1`); await sleep(250);
sh = await evalJs(`({ title: document.getElementById('sheetTitle').textContent, lead: document.getElementById('sheetLead').textContent, tone: document.getElementById('sheetLead').className })`);
check('the chips open the BMS status sheet with a verdict in plain words', sh.title === 'BMS status' && /alarm/.test(sh.lead) && /lead (ok|watch|act)/.test(sh.tone), sh);
await sleep(600);                                                     // past the ghost-tap window (0.9.91: a tap within 500 ms of opening is ignored)
await evalJs(`document.getElementById('sheetBack').click(); 1`); await sleep(400);
sh = await evalJs(`({ shown: !document.getElementById('sheet').hidden, state: history.state })`);
check('tapping outside closes it and takes its history entry back', !sh.shown && !(sh.state && sh.state.sheet), sh);
await evalJs(`document.getElementById('cellsStat').click(); 1`); await sleep(250);
sh = await evalJs(`({ title: document.getElementById('sheetTitle').textContent, lead: document.getElementById('sheetLead').textContent, rows: [...document.querySelectorAll('#sheetRows .k')].map((e) => e.textContent) })`);
check('the cell line opens the cells sheet naming the lowest and highest cell', sh.title === 'Cells' && /mV apart/.test(sh.lead) && sh.rows.includes('lowest cell') && sh.rows.includes('highest cell'), sh);
await evalJs(`window.__batrayTest.closeSheet(null, 'test'); 1`); await sleep(300);

// language and keep-awake are sheets with big buttons
await evalJs(`document.getElementById('langBtn').click(); 1`); await sleep(250);
sh = await evalJs(`({ opts: [...document.querySelectorAll('#sheetOpts [data-opt]')].map((b) => [b.dataset.opt, b.classList.contains('on')]) })`);
check('the language sheet lists EN and ไทย and marks the current one', sh.opts.length === 2 && sh.opts[0][0] === 'en' && sh.opts[0][1] === true, sh);
await evalJs(`document.querySelector('#sheetOpts [data-opt="th"]').click(); 1`); await sleep(400);
sh = await evalJs(`({ lang: document.documentElement.lang, lbl: document.getElementById('langLbl').textContent, tab: document.querySelector('[data-tab-btn=now] span').textContent, saved: localStorage.getItem('batray_lang'), sheetHidden: document.getElementById('sheet').hidden })`);
check('picking ไทย switches the page and is remembered', sh.lang === 'th' && sh.lbl === 'TH' && sh.tab === 'ตอนนี้' && sh.saved === 'th' && sh.sheetHidden, sh);
await evalJs(`document.getElementById('langBtn').click(); 1`); await sleep(200); await evalJs(`document.querySelector('#sheetOpts [data-opt="en"]').click(); 1`); await sleep(300);
await evalJs(`document.getElementById('keepAwake').click(); 1`); await sleep(200);
sh = await evalJs(`({ opts: [...document.querySelectorAll('#sheetOpts [data-opt]')].map((b) => b.dataset.opt), lead: document.getElementById('sheetLead').textContent })`);
check('keep-awake is a three-way sheet with its explanation', sh.opts.join(',') === 'auto,always,never' && /silent/.test(sh.lead), sh);
await evalJs(`document.querySelector('#sheetOpts [data-opt="always"]').click(); 1`); await sleep(300);
sh = await evalJs(`({ v: document.getElementById('keepAwake').dataset.value, txt: document.getElementById('keepAwake').textContent, mode: window.__batrayTest.wakeState().mode })`);
check('...and the choice shows on the button and in the state', sh.v === 'always' && sh.txt === 'always' && sh.mode === 'always', sh);
await window_reset();
async function window_reset() { await evalJs(`window.__batrayTest.setKeepAwake('auto'); 1`); }

// share: pulsing while starting, and that tap cancels
await evalJs(`localStorage.removeItem(window.__batrayTest.tabKey('share_last')); document.getElementById('share').click(); 1`); await sleep(200);
await evalJs(`document.getElementById('shareGo').click(); 1`); await sleep(300);
let sb = await evalJs(`({ busy: document.getElementById('share').classList.contains('busy'), on: document.getElementById('share').classList.contains('on'), disabled: document.getElementById('share').disabled, title: document.getElementById('share').title, phase: window.__batrayTest.shareState().phase })`);
check('while the share starts, the button pulses, stays tappable and says tap to cancel', sb.busy && !sb.on && !sb.disabled && /cancel/.test(sb.title) && sb.phase === 'starting', sb);
const sn = await evalJs(`({ shown: !document.getElementById('serverNote').hidden, txt: document.getElementById('serverNote').textContent, href: (document.querySelector('#serverNote a') || {}).href, setup: document.getElementById('serverNoteShare').textContent })`);
check('from the moment a share starts, a note says the relay is paid for by the author and links to GitHub Sponsors, with no connection limit since 0.9.60 (the same note sits in the share setup card)', sn.shown && /the author pays for/.test(sn.txt) && !/connections at a time|limited number/.test(sn.txt) && sn.href === 'https://github.com/sponsors/ykasidit' && /GitHub Sponsors/.test(sn.setup), sn);
await evalJs(`document.getElementById('share').click(); 1`); await sleep(300);
sb = await evalJs(`({ busy: document.getElementById('share').classList.contains('busy'), on: document.getElementById('share').classList.contains('on'), phase: window.__batrayTest.shareState().phase, toast: document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent })`);
check('tapping the busy button cancels the share with a toast', !sb.busy && !sb.on && sb.phase === 'off' && /Cancelled/.test(sb.toast), sb);
await sleep(1800);
sb = await evalJs(`({ on: document.getElementById('share').classList.contains('on'), chip: document.getElementById('liveChip').hidden, phase: window.__batrayTest.shareState().phase })`);
check('...and the late room answer does not resurrect it', !sb.on && sb.chip && sb.phase === 'off', sb);
check('...and the relay note goes with the chip', await evalJs(`document.getElementById('serverNote').hidden`), 'note still shown');

// low power: no decorative motion
await evalJs(`document.getElementById('lowPower').click(); 1`); await sleep(200);
sh = await evalJs(`({ cls: document.body.classList.contains('lowpower'), saved: localStorage.getItem('batray_lowpower'), anim: getComputedStyle(document.getElementById('fDash')).animationName, ui: window.__batrayTest.uiState().lowPower })`);
check('low power stops the flow animation and is remembered', sh.cls && sh.saved === '1' && sh.anim === 'none' && sh.ui === true, sh);
await evalJs(`document.getElementById('lowPower').click(); 1`); await sleep(100);

// ---- Viewer at phone width: bottom tabs and Back ----
await evalJs(`localStorage.removeItem('batray_lang'); 1`);
await send('Page.navigate', { url: `${BASE}/batray/?view=AbCdEfGhIjKlMnOpQrStUv&test#k=AbCdEfGhIjKlMnOpQrStUv` }); await sleep(2500);
const kv = await evalJs(`({ row: document.getElementById('keepAwakeRow').hidden, mode: window.__batrayTest.wakeState().mode })`);
check('a viewer has no keep-awake video control (it never plays the video)', kv.row === true, kv);
let vw = await evalJs(`({ tabs: !document.getElementById('tabs').hidden, tab: document.body.dataset.tab, role: window.__batrayTest.uiState().role, view: document.body.classList.contains('view'), small: [...document.querySelectorAll('[data-tab-btn]')].filter((b) => b.getBoundingClientRect().height < 48).length })`);
check('a viewer does not get the reader\'s keep-in-front note', await evalJs(`document.getElementById('frontNote').hidden`), 'shown on a viewer');
check('a viewer does not get the notifications line either', await evalJs(`document.getElementById('frontNotif').hidden`), 'shown on a viewer');
check('a viewer has no quiet tone: the Notes row is hidden and nothing plays', await evalJs(`document.getElementById('toneRow').hidden && !document.getElementById('toneAudio')`), 'tone on a viewer');
check('the viewer shows the bottom tab bar on Now, with 48 px tabs', vw.tabs && vw.tab === 'now' && vw.role === 'viewer' && vw.view && vw.small === 0, vw);
const top = await evalJs(`({ btNote: getComputedStyle(document.getElementById('btNote')).display, rows: document.querySelector('.toolbar').getBoundingClientRect().height, packBar: document.getElementById('packBar').hidden, tbrowScrolls: getComputedStyle(document.querySelector('.tbrow')).overflowX })`);
check('the viewer top is compact: no Bluetooth note, one scrolling icon row, no pack bar for a lone pack', top.btNote === 'none' && top.rows < 90 && top.packBar && top.tbrowScrolls === 'auto', top);
await evalJs(`document.getElementById('viewTxt').click(); 1`); await sleep(250);
const lv = await evalJs(`({ title: document.getElementById('sheetTitle').textContent, lead: document.getElementById('sheetLead').textContent, chip: document.getElementById('viewTxt').textContent })`);
check('tapping the live chip opens a sheet with its full text', lv.title === 'Live link' && lv.lead === lv.chip && lv.lead.length > 5, lv);
await evalJs(`window.__batrayTest.closeSheet(null, 'test'); 1`); await sleep(300);
await evalJs(`document.querySelector('[data-tab-btn=history]').click(); 1`); await sleep(200);
vw = await evalJs(`({ tab: document.body.dataset.tab, state: history.state, on: document.querySelector('[data-tab-btn].on').dataset.tabBtn, btns: [...document.querySelectorAll('[data-tab-btn]')].map((b) => b.dataset.tabBtn), flowHidden: getComputedStyle(document.getElementById('flowCard')).display === 'none', notesHidden: getComputedStyle(document.getElementById('notesCard')).display === 'none' })`);
check('two tabs; History hides the picture and the detail cards, one history entry', vw.tab === 'history' && vw.state && vw.state.tab === 'history' && vw.on === 'history' && vw.btns.join(',') === 'now,history' && vw.flowHidden && vw.notesHidden, vw);
await evalJs(`history.back(); 1`); await sleep(400);
vw = await evalJs(`({ tab: document.body.dataset.tab, on: document.querySelector('[data-tab-btn].on').dataset.tabBtn, notesShown: getComputedStyle(document.getElementById('notesCard')).display !== 'none', alertsShown: getComputedStyle(document.getElementById('alertsCard')).display !== 'none' })`);
check('Back returns to Now once; Now carries what More held (notes, alerts)', vw.tab === 'now' && vw.on === 'now' && vw.notesShown && vw.alertsShown, vw);
await evalJs(`document.querySelector('[data-tab-btn=history]').click(); 1`); await sleep(200);
const hw = await evalJs(`({ waitShown: getComputedStyle(document.getElementById('trendWait')).display !== 'none', txt: document.getElementById('trendWaitTxt').textContent, cardHidden: document.getElementById('trendCard').hidden })`);
check('History never shows blank: without readings it says the trend starts once they arrive', hw.waitShown && /once readings arrive/.test(hw.txt) && hw.cardHidden, hw);

// ---- 0.9.102 (owner, 2026-11-28): "reconnecting" says how far it is - a percentage with the step's time limit. The
// test server has no relay, so this viewer's socket never opens: it counts down, tries, counts down ----
const rc = await evalJs(`(async () => {
  window.__batrayTest.remoteTake('rem', { soc: 50, v: 52, i: -3, w: -150 }, Date.now());
  const seen = [];
  for (let i = 0; i < 12; i++) { await new Promise((r) => { setTimeout(r, 250); }); seen.push(document.getElementById('stat').textContent); }
  return { seen, long: document.getElementById('offlineTxt').textContent };
})()`);
const pcts = rc.seen.map((x) => (/reconnecting (\d+) % \((next try|connecting to the relay), up to \d+ s\)/.exec(x) || [])[1]).filter(Boolean).map(Number);
check('reconnecting shows a percentage with the step and its time limit, and the percentage moves', pcts.length >= 6 && Math.max(...pcts) > Math.min(...pcts) && /Reconnecting to the live stream… \d+ % - step [12] of 3: (next try|connecting to the relay), up to \d+ s/.test(rc.long), rc);

// ---- Desktop viewer: History is hidden while the viewer is on Now, so the chart drawn then measured 0 px and kept the
// 200 px minimum in a ~1000 px card (seen recording the how-to carousel, 2026-11-27); opening the tab sizes it ----
await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 800, deviceScaleFactor: 1, mobile: false });
await send('Page.navigate', { url: `${BASE}/batray/?view=AbCdEfGhIjKlMnOpQrStUv&test&wide#k=AbCdEfGhIjKlMnOpQrStUv` }); await sleep(3000);
const wide = await evalJs(`(async () => {
  const T = window.__batrayTest; const now = Date.now(); const day = new Date(now).toISOString().slice(0, 10);
  const rows = Array.from({ length: 200 }, (_, k) => ({ id: k + 1, t: now - 3600000 + k * 18000, p: 'rem', soc: 40 + k / 10, v: 52, i: -5, w: -260 }));
  T.remoteTake('rem', { soc: 60, v: 52, i: -5, w: -260 }, now);
  const gz = await T.gzipBytes(new TextEncoder().encode(JSON.stringify(rows)));
  let bs = ''; for (const x of gz) bs += String.fromCharCode(x);
  await T.storeReceived({ day, after: 0, b64: btoa(bs) });
  await new Promise((r) => { setTimeout(r, 6500); });                   // the stored span is re-read at most every 5 s
  await T.storeReceived({ day, after: 0, b64: btoa(bs) });               // a second delivery draws with that span known
  await new Promise((r) => { setTimeout(r, 2500); });
  return { tab: document.body.dataset.tab, drawn: window.__batrayTest.histState().series };
})()`);
await evalJs(`document.querySelector('[data-tab-btn=history]').click(); 1`); await sleep(800);
const cw = await evalJs(`({ canvas: (document.querySelector('#trend canvas') || {}).clientWidth || 0, box: document.getElementById('trend').clientWidth, shown: !document.getElementById('trendCard').hidden })`);
check('a desktop viewer: the chart drawn while on Now fills its card once History opens', wide.tab === 'now' && wide.drawn > 0 && cw.shown && cw.box > 900 && Math.abs(cw.canvas - cw.box) <= 2, { wide, cw });

const thrown = events.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text);
check('no page exceptions', thrown.length === 0, thrown);
ws.close();
console.log(fails ? 'BATRAY UI TEST FAILED' : 'batray ui test ok');
process.exit(fails ? 1 : 0);
