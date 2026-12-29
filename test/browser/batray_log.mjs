// BatRay by ClearEvo.com - tests (batray_log.mjs)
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
// The debug log must carry everything needed to debug from the log alone, and
// Upload log must ask first, then send header + lines to the relay.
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
const check = (name, cond, got) => { console.log(`${cond ? 'PASS' : 'FAIL'}  ${name}${cond ? '' : ` - got ${JSON.stringify(got).slice(0, 500)}`}`); if (!cond) fails++; };

await send('Page.addScriptToEvaluateOnNewDocument', { source: `
  window.__logPosts = [];
  const rf = window.fetch.bind(window);
  window.fetch = async (u, i = {}) => {
    const url = String(u); const ok = (b, st = 200) => new Response(JSON.stringify(b), { status: st, headers: { 'Content-Type': 'application/json' } });
    if (url.endsWith('/batray/api/log') && window.__logFail) return ok({ error: 'test: relay down' }, 503);
    if (url.endsWith('/batray/api/log')) { window.__logPosts.push({ method: i.method, headers: i.headers, body: String(i.body) }); return ok({ id: 'TestLogId0000000000000', key: 'logs/x' }); }
    if (url.endsWith('/batray/api/room')) return ok({ room: 'testroom0000000000000A', pub: 'testpub00000000000000A' });
    if (url.includes('/batray/api/room/')) return ok({ viewers: 0, live: false });
    return rf(u, i);
  };
  // the log upload is an XMLHttpRequest (progress + abort): a fake that reports 50 % after 150 ms and finishes at 400 ms,
  // or waits for window.__release when window.__holdUpload is set (the Cancel test)
  const RealXHR = window.XMLHttpRequest;
  window.XMLHttpRequest = function () {
    const x = { upload: {}, status: 0, responseText: '', _h: {}, aborted: false };
    x.open = (m, u) => { x.method = m; x.url = String(u); };
    x.setRequestHeader = (k, v) => { x._h[k] = v; };
    x.abort = () => { x.aborted = true; window.__aborted = (window.__aborted || 0) + 1; x.onabort && x.onabort(); };
    x.send = (body) => {
      if (!x.url.endsWith('/batray/api/log')) throw new Error('unexpected xhr ' + x.url);
      const text = new TextDecoder().decode(body); const total = body.byteLength || body.length;
      const run = () => {
        if (x.aborted) return;
        x.upload.onprogress && x.upload.onprogress({ loaded: Math.floor(total / 2), total, lengthComputable: true });
        setTimeout(() => {
          if (x.aborted) return;
          x.upload.onprogress && x.upload.onprogress({ loaded: total, total, lengthComputable: true });
          window.__logPosts.push({ method: x.method, headers: x._h, body: text });
          x.status = 200; x.responseText = JSON.stringify({ id: 'TestLogId0000000000000', key: 'logs/x' }); x.onload && x.onload();
        }, 250);
      };
      if (window.__holdUpload) window.__release = run; else setTimeout(run, 150);
    };
    return x;
  };
` });
// 0.9.75 (owner 2026-10-06): off until the person ticks it - a first visit keeps nothing and sends no crash report
await send('Page.navigate', { url: `${BASE}/batray/?test` }); await sleep(1500);
await evalJs(`localStorage.removeItem('batray_debuglog'); document.cookie = 'batray_debuglog=; Path=/batray/; Max-Age=0'; 1`);
await send('Page.navigate', { url: `${BASE}/batray/?test&first=1` }); await sleep(2500);
// 0.9.79 (owner): the toolbar's bug button IS the switch - pressed = on - so it works before any BMS is connected
const btnState = `(() => { const b = document.getElementById('debugBtn'); return { pressed: b.getAttribute('aria-pressed'), on: b.classList.contains('on'), title: b.title, upload: !document.getElementById('upload').hidden, copy2: document.getElementById('copy2').disabled, upload2: document.getElementById('upload2').disabled, keepBox: !!document.getElementById('logKeep'), locBox: !!document.getElementById('locKeep'), copyBtn: !!document.getElementById('copy') }; })()`;
const fresh = await evalJs(`({ on: window.__batrayTest.logState().on, pending: window.__batrayTest.logState().pending, cookie: document.cookie, btn: ${btnState} })`);
check('first visit: the Debug log button is up (aria-pressed false), nothing queued, the crash-report cookie says 0, no Upload log in the toolbar, the Debug card buttons greyed', !fresh.on && fresh.pending === 0 && /batray_debuglog=0/.test(fresh.cookie) && fresh.btn.pressed === 'false' && !fresh.btn.on && !fresh.btn.upload && fresh.btn.copy2 && fresh.btn.upload2 && /OFF/.test(fresh.btn.title), fresh);
check('...no debug or location checkbox in the History card, no Copy log button in the toolbar (replaced by the switch)', !fresh.btn.keepBox && !fresh.btn.locBox && !fresh.btn.copyBtn, fresh.btn);
await evalJs(`document.getElementById('debugBtn').click(); 1`); await sleep(300);
const pressed = await evalJs(`({ pref: localStorage.getItem('batray_debuglog'), cookie: document.cookie, on: window.__batrayTest.logState().on, btn: ${btnState}, toast: document.getElementById('toast').textContent, logged: window.__batrayTest.logLines().filter((l) => /ui: Debug log button -> on/.test(l)).length })`);
check('pressing it (no BMS connected) turns the log on: pressed, the cookie says 1, Upload log appears next to it, the Debug card buttons work, a toast says so', pressed.pref === '1' && /batray_debuglog=1/.test(pressed.cookie) && pressed.on && pressed.btn.pressed === 'true' && pressed.btn.on && pressed.btn.upload && !pressed.btn.copy2 && !pressed.btn.upload2 && /ON/.test(pressed.btn.title) && /Debug log on/.test(pressed.toast) && pressed.logged === 1, pressed);
await send('Page.navigate', { url: `${BASE}/batray/?test` }); await sleep(2500);

const head = await evalJs(`window.__batrayTest.logHeaderLines()`);
check('header: version, mode, ua, platform, screen, net, lang, features, settings', head.length === 8 && /^BatRay v\d+\.\d+\.\d+ · \d{4}-\d{2}-\d{2}T.* · tz .* · reader · page /.test(head[0]) && /^ua: /.test(head[1]) && /^platform: .*cores/.test(head[2]) && /^screen: \d+x\d+ @/.test(head[3]) && /^net: online=/.test(head[4]) && /^lang: ui=/.test(head[5]) && /^features: secure=yes bluetooth=(yes|no) .*wakeLock=.*notifications=.*webCodecs=.*hls=.*remotePlayback=.*storage=yes/.test(head[6]) && /^settings: autoReconnect=.*cutoff=\d+%/.test(head[7]), head);
let lines = await evalJs(`window.__batrayTest.logLines()`);
check('the header lines open the log itself, followed by async facts', lines.slice(0, 8).every((l, i) => l.slice(14).startsWith(head[i].slice(0, 8))) && lines.some((l) => /codecs: avc1\.42E01E=(yes|no)/.test(l)), { first: lines.slice(0, 8).map((l) => l.slice(14, 30)), heads: head.map((h) => h.slice(0, 8)), async: lines.filter((l) => /codecs|battery|availability/.test(l)) });

// errors reach the log: a thrown error, a rejected promise, console.error
await evalJs(`setTimeout(() => { throw new Error('boom thrown'); }, 0); Promise.reject(new Error('boom rejected')); console.error('boom console', { a: 1 }); 1`);
await sleep(300);
lines = await evalJs(`window.__batrayTest.logLines()`);
check('thrown errors, unhandled rejections and console.error land in the log with a stack', lines.some((l) => /ERROR .*boom thrown @ [\s\S]*at /.test(l)) && lines.some((l) => /UNHANDLED boom rejected/.test(l)) && lines.some((l) => /console\.error: boom console \{"a":1\}/.test(l)), lines.filter((l) => /boom/.test(l)));

// status changes are logged once, countdown digits collapsed
await evalJs(`document.getElementById('demoBtn').click(); 1`); await sleep(1500);
lines = await evalJs(`window.__batrayTest.logLines()`);
check('status changes and the demo start are logged', lines.some((l) => /status: DEMO/.test(l)) && lines.filter((l) => /status: /.test(l)).length >= 2, lines.filter((l) => /status:/.test(l)).slice(-3));

// upload: declined at the warning -> nothing sent
await evalJs(`document.getElementById('upload').click(); 1`); await sleep(300);
const warn = await evalJs(`({ shown: !document.getElementById('sheet').hidden, lead: document.getElementById('sheetLead').textContent, ok: !!document.querySelector('#sheetActs [data-act=ok]') })`);
check('the upload warning is a bottom sheet carrying the full wording, not a confirm()', warn.shown && /90 days/.test(warn.lead) && warn.ok, warn);
await evalJs(`document.querySelector('#sheetActs [data-act=cancel]').click(); 1`); await sleep(300);
const posts = await evalJs(`window.__logPosts.length`);
check('declining the warning sends nothing', posts === 0 && (await evalJs(`window.__batrayTest.logLines().some((l) => /log upload: declined/.test(l))`)), posts);
// accepted -> header + --- + lines, id shown
await evalJs(`document.getElementById('upload2').click(); 1`); await sleep(200);
await evalJs(`document.querySelector('#sheetActs [data-act=ok]').click(); 1`); await sleep(250);
const mid = await evalJs(`({ open: !document.getElementById('sheet').hidden, title: document.getElementById('sheetTitle').textContent, lead: document.getElementById('sheetLead').textContent, bar: document.getElementById('sheetBar').style.width, progShown: !document.getElementById('sheetProg').hidden, cancel: !!document.querySelector('#sheetActs [data-act=cancel]') })`);
check('while it uploads, a sheet shows the percent, the bytes and a Cancel button', mid.open && mid.title === 'Upload log' && /Uploading… (49|50) % \(\d+ of \d+ KB\)/.test(mid.lead) && /^(49|50)%$/.test(mid.bar) && mid.progShown && mid.cancel, mid);
await sleep(500);
const after = await evalJs(`({ open: !document.getElementById('sheet').hidden, sheet: window.__batrayTest.uiState().sheet })`);
check('the sheet closes itself when the upload completes', !after.open && !after.sheet, after);
const post = await evalJs(`window.__logPosts[0] ? { method: window.__logPosts[0].method, ct: window.__logPosts[0].headers['Content-Type'], head: window.__logPosts[0].body.slice(0, 40), hasSep: window.__logPosts[0].body.includes('\\n---\\n'), hasBoom: window.__logPosts[0].body.includes('boom thrown'), len: window.__logPosts[0].body.length } : null`);
const ui = await evalJs(`({ idTxt: document.getElementById('uploadId').textContent, shown: !document.getElementById('uploadId').hidden, toast: document.getElementById('toast').textContent })`);
check('accepting uploads header + separator + log as text/plain and shows the id', post && post.method === 'POST' && /text\/plain/.test(post.ct) && /^BatRay v/.test(post.head) && post.hasSep && post.hasBoom && post.len > 1000, post);
check('the id is shown in the Debug card and the toast', /TestLogId0000000000000/.test(ui.idTxt) && ui.shown && /TestLogId0000000000000/.test(ui.toast), ui);
// cancel: the request is aborted, nothing is posted, the toast says so
await evalJs(`window.__holdUpload = true; document.getElementById('upload2').click(); 1`); await sleep(200);
await evalJs(`document.querySelector('#sheetActs [data-act=ok]').click(); 1`); await sleep(250);
const holding = await evalJs(`({ open: !document.getElementById('sheet').hidden, lead: document.getElementById('sheetLead').textContent, posts: window.__logPosts.length })`);
await evalJs(`document.querySelector('#sheetActs [data-act=cancel]').click(); 1`); await sleep(300);
const canc = await evalJs(`({ aborted: window.__aborted, posts: window.__logPosts.length, open: !document.getElementById('sheet').hidden, toast: document.getElementById('toast').textContent, logged: window.__batrayTest.logLines().some((l) => /log upload: cancelled by the user/.test(l)), btn: document.getElementById('upload2').disabled })`);
check('Cancel aborts the upload in flight: nothing posted, a toast says so, the button is usable again', holding.open && /connecting|0 %/.test(holding.lead) && canc.aborted === 1 && canc.posts === holding.posts && !canc.open && /cancelled/i.test(canc.toast) && canc.logged && !canc.btn, { holding, canc });
await evalJs(`window.__holdUpload = false; 1`);

// --- memory line and the last-run tombstone (owner ask 2026-09-23) ---
const memNow = await evalJs(`(() => { window.__batrayTest.memTick(); return { line: document.getElementById('memUse').textContent, logged: window.__batrayTest.logLines().filter((l) => /  mem: used=\\d+MB total=\\d+MB limit=\\d+MB pct=[\\d.]+ rows=\\d+ log=\\d+ precise=(yes|no)/.test(l)).length, first: window.__batrayTest.logLines().find((l) => /first start on this device|previous session/.test(l)), lastrun: JSON.parse(localStorage.getItem(window.__batrayTest.tabKey('lastrun'))) }; })()`);
check('the History card shows this tab\'s memory against the limit Chrome allows, the log gets a mem line, and a last-run record is kept', /^Memory of this tab: [\d.]+ (KB|MB) of the [\d.]+ (MB|GB) Chrome allows \([\d.]+ %\) · \d+ readings in memory( \(.*\))?( · Chrome refreshes this figure only every 20 min on this page)?$/.test(memNow.line) && memNow.logged >= 1 && !!memNow.first && memNow.lastrun && memNow.lastrun.clean === false && typeof memNow.lastrun.sid === 'string', memNow);
// a start after an unclean end (the record was never marked clean) says so at the top of the new log
await evalJs(`window.__batrayTest.skipLastRun = true; localStorage.setItem(window.__batrayTest.tabKey('lastrun'), JSON.stringify({ sid: 'dead01', at: Date.now() - 5 * 60000, mem: { used: 900e6, limit: 1000e6 }, rows: 4321, state: 'reader connected, sharing on', file: 'log-2026-09-23T00-00-00Z-dead01.txt', clean: false })); 1`);
await send('Page.navigate', { url: `${BASE}/batray/?test` }); await sleep(2500);
const tomb = await evalJs(`(() => { const ls = window.__batrayTest.logLines(); const i = ls.findIndex((l) => /ENDED WITHOUT A CLEAN EXIT/.test(l)); return { i, lines: ls.slice(i, i + 3), headerLines: ls.findIndex((l) => /^\\S+  settings:/.test(l)) }; })()`);
check('the new log opens with what the previous session last reported: unclean end, when, state, memory, rows, its log file', tomb.i > 0 && tomb.i < tomb.headerLines + 3 && /previous session dead01 ENDED WITHOUT A CLEAN EXIT .* last seen .* \(5 min before this start\)/.test(tomb.lines[0]) && /state reader connected, sharing on; memory 858 MB of 954 MB; 4321 rows in memory; its log file: log-2026-09-23T00-00-00Z-dead01.txt/.test(tomb.lines[1]) && /this start: (navigate|reload)/.test(tomb.lines[2]), tomb);

// --- the stored debug log (owner ask 2026-09-23): session files in OPFS, rolling, retention, opt-out, download, delete ---
await evalJs('window.__batrayTest.clearLogs()'); await sleep(200);
await evalJs('window.__batrayTest.flushLog()');
let ls = await evalJs('window.__batrayTest.logState()'); let lf = await evalJs('window.__batrayTest.logList()');
const first = lf.find((f) => f.name.includes(ls.sid));
check('every log line is also written to a session file named by start time and session id', ls.on && ls.backend === 'opfs' && /^log-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}Z-[a-z0-9]{6}\.txt$/.test(ls.file) && first && first.bytes > 500 && first.bytes === ls.fileBytes, { ls, lf });
const stored = await evalJs(`window.__batrayTest.logRead('${ls.file}')`);
check('each file starts with the header facts block (so it uploads on its own) and then the lines', /^BatRay v/.test(stored) && /\nua: Mozilla/.test(stored) && /\n---\n/.test(stored) && /debug log: deleted/.test(stored), stored.slice(0, 120));
// rolling: a tiny fileMax makes the next flush open a second file with the same session id; retention keeps the newest N
await evalJs(`window.__batrayTest.logSet('fileMax', 3000); window.__batrayTest.logSet('filesMax', 2); 1`);
await evalJs(`for (let i = 0; i < 100; i++) window.__batrayTest.logLine('test line ' + i + ' ' + 'x'.repeat(50)); 1`);
await evalJs('window.__batrayTest.flushLog()'); await sleep(1100);                   // 6 KB > 3000: this flush opens file 2
await evalJs(`for (let i = 0; i < 100; i++) window.__batrayTest.logLine('test line b' + i + ' ' + 'y'.repeat(50)); 1`);
await evalJs('window.__batrayTest.flushLog()'); await sleep(200);                    // file 3; retention keeps the newest 2
ls = await evalJs('window.__batrayTest.logState()'); lf = await evalJs('window.__batrayTest.logList()');
const mine = lf.filter((f) => f.name.includes(ls.sid));
check('when a file would pass the limit the next flush rolls to a new timestamp with the same session id, and only the newest files are kept', mine.length >= 2 && lf.length <= 2 && ls.file !== first.name, { ls: { file: ls.file, fileBytes: ls.fileBytes }, lf });
const noteTxt = await evalJs(`({ note: document.getElementById('stLogSize').textContent, keep: document.getElementById('debugBtn').getAttribute('aria-pressed') === 'true', dl: !document.getElementById('logDownload').hidden, del: !document.getElementById('logClear').hidden })`);
check('the Storage box row says how many debug log files and KB are stored, with Back up and Delete', /^\d+ KB · \d+ files? · this session \d+ KB \(id [a-z0-9]{6}\)$/.test(noteTxt.note) && noteTxt.keep && noteTxt.dl && noteTxt.del, noteTxt);
// pressing it again turns it off: the button pops up, Upload log goes, the Debug card's buttons grey with a tooltip naming the bug button
await evalJs(`document.getElementById('debugBtn').click(); 1`); await sleep(200);
const off = await evalJs(`({ pref: localStorage.getItem('batray_debuglog'), cookie: document.cookie, on: window.__batrayTest.logState().on, btn: ${btnState}, cardTitles: ['copy2', 'upload2'].map((id) => document.getElementById(id).title), toast: document.getElementById('toast').textContent })`);
check('pressed again: off - the button pops up, Upload log hides, the cookie stops Chrome\'s crash report, the Debug card buttons point at the bug button, a toast says so', off.pref === '0' && /batray_debuglog=0/.test(off.cookie) && !off.on && off.btn.pressed === 'false' && !off.btn.on && !off.btn.upload && off.btn.copy2 && off.btn.upload2 && off.cardTitles.every((t) => /Debug log button/.test(t)) && /Debug log off/.test(off.toast), off);
await evalJs(`document.getElementById('debugBtn').click(); 1`); await sleep(200);
const on = await evalJs(`({ pref: localStorage.getItem('batray_debuglog'), btn: ${btnState}, cardTitles: ['copy2', 'upload2'].map((id) => document.getElementById(id).title) })`);
check('pressed once more: on again, Upload log back, the Debug card buttons with their own titles', on.pref === '1' && on.btn.pressed === 'true' && on.btn.upload && !on.btn.copy2 && on.cardTitles.every((t) => !/Debug log button/.test(t)), on);
for (const [w, h] of [[500, 900], [1440, 900]]) {
  await send('Emulation.setDeviceMetricsOverride', { width: w, height: h, deviceScaleFactor: 1, mobile: w < 700 }); await sleep(300);
  const r = await evalJs(`(() => { document.getElementById('menuBtn').click(); const b = document.getElementById('debugBtn').getBoundingClientRect(), u = document.getElementById('upload').getBoundingClientRect(); return { bw: b.width, bh: b.height, uw: u.width, overlap: !(b.bottom <= u.top + 0.5 || u.bottom <= b.top + 0.5), sw: document.documentElement.scrollWidth, vw: innerWidth }; })()`); await evalJs(`document.getElementById('scrim').click(); 1`); await sleep(200);
  check(`${w}px: the Debug log button and Upload log are both in the menu, not overlapping, page not wider than the screen`, r.bw > 20 && r.bh >= 30 && r.uw > 20 && !r.overlap && r.sw <= r.vw, r);
}
await send('Emulation.clearDeviceMetricsOverride');
// download = a .tar of gzipped log files; delete through a sheet
await evalJs(`const cou = URL.createObjectURL.bind(URL); URL.createObjectURL = (b) => { window.__logBlob = b; return cou(b); }; HTMLAnchorElement.prototype.click = function () { window.__dlName = this.download; }; 1`);
const dl = await evalJs('window.__batrayTest.downloadLogs()');
const tarInfo = await evalJs(`(async () => { const bytes = new Uint8Array(await window.__logBlob.arrayBuffer()); const m = window.__batrayTest.tarParse(bytes); return { name: window.__dlName, members: m.map((e) => e.name), gz: m.every((e) => e.bytes[0] === 0x1f && e.bytes[1] === 0x8b) }; })()`);
check('Download debug logs gives batray-logs-<day>.tar with one gzip per session file', dl && dl.files >= 1 && /^batray-logs-\d{4}-\d{2}-\d{2}\.tar$/.test(tarInfo.name) && tarInfo.members.every((n) => /^batray-logs\/log-.*\.txt\.gz$/.test(n)) && tarInfo.gz, { dl, tarInfo });
// Browse: every log file listed with its size, Delete removes just that one
await evalJs(`document.getElementById('logBrowse').click(); 1`); await sleep(400);
const br = await evalJs(`({ open: !document.getElementById('sheet').hidden, title: document.getElementById('sheetTitle').textContent, lead: document.getElementById('sheetLead').textContent, items: [...document.querySelectorAll('#sheetItems .item')].map((i) => [i.querySelector('.nm').textContent, i.querySelector('.sz').textContent, !!i.querySelector('[data-del]')]) })`);
check('Browse opens a sheet listing each debug log file with its size and a Delete of its own; the live file is marked', br.open && /Debug logs: file by file/.test(br.title) && /\d+ files?, \d+ KB/.test(br.lead) && br.items.length === mine.length && br.items.some(([n]) => /this session, live/.test(n)) && br.items.every(([n, s, d]) => /^log-/.test(n) && /KB|B/.test(s) && d), br);
const victim = br.items.find(([n]) => !/live/.test(n))[0];
await evalJs(`[...document.querySelectorAll('#sheetItems [data-del]')].find((b) => b.dataset.del === '${victim}' || b.dataset.del.endsWith('/${victim}')).click(); 1`); await sleep(500);
const afterDel = await evalJs(`(async () => ({ items: [...document.querySelectorAll('#sheetItems .item .nm')].map((n) => n.textContent), list: await window.__batrayTest.logList().then((l) => l.map((f) => f.name)), row: document.getElementById('stLogSize').textContent }))()`);
check('deleting one file in Browse removes only that file, the sheet and the Storage row update in place', !afterDel.items.includes(victim) && afterDel.items.length === br.items.length - 1 && !afterDel.list.includes(victim) && afterDel.list.length === br.items.length - 1 && /1 file /.test(afterDel.row), { victim, afterDel });
await evalJs(`document.querySelector('#sheetActs [data-act=close]').click(); 1`); await sleep(300);
await evalJs(`document.getElementById('logClear').click(); 1`); await sleep(300);
const sh = await evalJs(`({ open: !document.getElementById('sheet').hidden, title: document.getElementById('sheetTitle').textContent, btns: [...document.querySelectorAll('#sheet button')].map((b) => b.textContent.trim()) })`);
await evalJs(`[...document.querySelectorAll('#sheet button')].find((b) => b.textContent.trim() === 'Delete').click(); 1`); await sleep(400);
const gone = await evalJs(`window.__batrayTest.logList()`);
check('Clear asks in a sheet and empties the store (logging then continues in a fresh file)', sh.open && sh.title === 'Delete debug logs' && sh.btns.includes('Delete') && gone.length <= 1 && gone.every((f) => !mine.some((m) => m.name === f.name)), { sh, gone, mine });
await evalJs(`window.__batrayTest.logSet('fileMax', 10 * 1048576); window.__batrayTest.logSet('filesMax', 10); 1`);

// --- share setup: name prefill, the last-link option, and what Start saves ---
await evalJs(`localStorage.removeItem(window.__batrayTest.tabKey('share_last')); localStorage.removeItem(window.__batrayTest.tabKey('share_name')); document.getElementById('share').click(); 1`); await sleep(300);
let sp = await evalJs(`({ shown: !document.getElementById('sharePanel').hidden, name: document.getElementById('shareName').value, reuseDisabled: document.getElementById('shareReuse').disabled, reuseChecked: document.getElementById('shareReuse').checked, info: document.getElementById('shareReuseInfo').textContent })`);
check('Share opens the setup: a cat name for the demo, last-link option greyed when nothing is saved', sp.shown && /^[A-Z][a-z]+$/.test(sp.name) && sp.reuseDisabled && !sp.reuseChecked && /none saved/.test(sp.info), sp);
await evalJs(`document.getElementById('shareName').value = 'Home bank'; document.getElementById('shareGo').click(); 1`); await sleep(2500);
sp = await evalJs(`({ panelHidden: document.getElementById('sharePanel').hidden, qrName: document.getElementById('qrName').textContent, savedName: localStorage.getItem(window.__batrayTest.tabKey('share_name')), saved: JSON.parse(localStorage.getItem(window.__batrayTest.tabKey('share_last')) || 'null'), logged: window.__batrayTest.logLines().filter((l) => /share: name|live share room/.test(l)) })`);
check('Start sharing saves the name and the link, shows the name above the QR', sp.panelHidden && sp.qrName === 'Home bank' && sp.savedName === 'Home bank' && sp.saved && sp.saved.room === 'testroom0000000000000A' && sp.saved.pub === 'testpub00000000000000A' && /^[A-Za-z0-9_-]{22}$/.test(sp.saved.key) && sp.logged.some((l) => /new room/.test(l)) && sp.logged.some((l) => /created/.test(l)), sp);
const sb = await evalJs(`({ on: document.getElementById('share').classList.contains('on'), phase: window.__batrayTest.shareState().phase, title: document.getElementById('share').title })`);
check('the Share button is sunk while sharing and says a press stops it', sb.on && sb.phase === 'on' && /press again to stop/.test(sb.title), sb);
await evalJs(`document.getElementById('share').click(); 1`); await sleep(800);
const sb2 = await evalJs(`({ on: document.getElementById('share').classList.contains('on'), phase: window.__batrayTest.shareState().phase, toast: document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent, chipHidden: document.getElementById('liveChip').hidden })`);
check('pressing the sunk Share button stops sharing with a toast and lifts the button', !sb2.on && sb2.phase === 'off' && /Sharing stopped/.test(sb2.toast) && sb2.chipHidden, sb2);
await evalJs(`document.getElementById('share').click(); 1`); await sleep(300);
sp = await evalJs(`({ name: document.getElementById('shareName').value, reuseDisabled: document.getElementById('shareReuse').disabled, reuseChecked: document.getElementById('shareReuse').checked, info: document.getElementById('shareReuseInfo').textContent })`);
check('next time: the saved name is prefilled and "use the last share link" is on by default', sp.name === 'Home bank' && !sp.reuseDisabled && sp.reuseChecked && /saved/.test(sp.info), sp);
await evalJs(`document.getElementById('shareGo').click(); 1`); await sleep(2500);
sp = await evalJs(`({ logged: window.__batrayTest.logLines().filter((l) => /reusing room|reused/.test(l)), saved: JSON.parse(localStorage.getItem(window.__batrayTest.tabKey('share_last')) || 'null') })`);
check('...and Start reuses the earlier room and key', sp.logged.length >= 2 && sp.saved.room === 'testroom0000000000000A', sp);
await evalJs(`document.getElementById('liveStop').click(); 1`); await sleep(500);

// ---- 0.9.88 (owner 2026-11-21): debug on = a toast at every start, and the log goes up every 15 min by itself ----
const pageLog = async (re) => (await evalJs(`window.__batrayTest.logLines()`)).filter((l) => re.test(l));
const autoPosts = async () => (await evalJs(`window.__logPosts.map((p) => p.body)`)).filter((b) => /\n\(auto upload \d+ of session /.test(b));
await send('Page.navigate', { url: `${BASE}/batray/?test&autoup=1500` }); await sleep(700);
const st0 = await evalJs(`({ on: window.__batrayTest.logState().on, toast: document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent })`);
check('debug on at start: a toast says the log is kept and uploaded every 15 min, and how to turn it off', st0.on && /Debug log is on: kept on this device and uploaded to clearevo\.com every 15 min\. Press the bug button/.test(st0.toast), st0);
await sleep(2300);
let ap = await autoPosts();
check('the first auto upload: the header first (the relay takes only that), then the lines of this page load', ap.length >= 1 && ap[0].startsWith('BatRay v') && /---\n\(auto upload 1 of session [a-z0-9]{6}: lines 1-\d+\)\n[0-9:.]+ {2}BatRay v\d+\.\d+\.\d+/.test(ap[0]), ap.map((x) => x.slice(0, 300)));
check('...and the log names its id', (await pageLog(/log auto-upload 1: id TestLogId/)).length === 1, await pageLog(/auto-upload/));
await evalJs(`window.__logFail = true; 1`); await sleep(1700);
const failed = await pageLog(/log auto-upload failed \(1 in a row\): test: relay down - the next one carries these lines/);
const nFail = (await autoPosts()).length;
await evalJs(`window.__logFail = false; 1`); await sleep(1700);
ap = await autoPosts();
const last = ap[nFail] || '', prevTo = +((ap[nFail - 1] || '').match(/lines \d+-(\d+)/) || [])[1];
check('a refused upload is logged and the next one carries its lines (no gap in the line numbers)', failed.length === 1 && new RegExp(`lines ${prevTo + 1}-`).test(last) && /log auto-upload failed \(1 in a row\)/.test(last), { failed, prevTo, last: last.slice(0, 400) });
const tq = await evalJs(`document.getElementById('toast').hidden ? '' : document.getElementById('toast').textContent`);
check('no toast for an auto upload (it is quiet), only the log', !/upload/i.test(tq) || /every 15 min/.test(tq), tq);
await evalJs(`document.getElementById('debugBtn').click(); 1`); await sleep(200);
const nOff = (await autoPosts()).length; await sleep(3300);
check('debug off: no more uploads', (await autoPosts()).length === nOff, { before: nOff, after: (await autoPosts()).length });
await evalJs(`document.getElementById('debugBtn').click(); 1`); await sleep(2000);
ap = await autoPosts();
const back = ap[ap.length - 1] || '';
check('on again: the next upload starts at the tap, not with the lines logged while it was off', ap.length === nOff + 1 && /\)\n[0-9:.]+ {2}debug log: kept on this device and uploaded every 15 min from now on/.test(back) && !/no longer kept/.test(back), back.slice(0, 500));

const errors = events.filter((e) => e.method === 'Runtime.exceptionThrown').map((e) => e.params.exceptionDetails.exception?.description || e.params.exceptionDetails.text).filter((t) => !/boom/.test(t));
check('no page exceptions besides the deliberate ones', errors.length === 0, errors);
console.log(fails ? `batray log test: ${fails} FAILED` : 'batray log test ok');
process.exit(fails ? 1 : 0);
