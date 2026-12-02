// BatRay by ClearEvo.com - review test (Fable, round 11 of 0.9.110): a failed status check sends the TV stream's upload token to every viewer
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
// U1, on the real pages (fable_r110r5_lib.mjs: a reader tab, a viewer tab, the relay played in node). The reader
// starts its own TV stream - one "a viewer cannot stop". The relay then answers the 5 s status check with 503 (a
// Worker error, an overloaded object; uploads keep working). tv.js names the whole request path in the error -
// `status: tv/<id>/status?token=<token>: 503` - and that text is the reader's log line, its card, and the `error` of
// the `tv` message: retained in the room and printed on every viewer's card. The token is all the relay asks for on
// PUT init.mp4 / seg/N and on DELETE. Control: FAIL503=0 (the status check works) passes on fad51d8.
import { openReaderTab, openViewerTab, bridge, checker, sleep } from './fable_r110r5_lib.mjs';

const { check, done } = checker();
const TOKEN = 'S3cretUploadTokenAbCdEf0123456789';
const r = await openReaderTab('&n=r11token');
const a = await openViewerTab(r.link, 'A');
const br = bridge(r, [a]);
await br.join(a); await sleep(1500);
// the relay of this test hands out a token that can be told from anything else, and can fail the status check
await r.evalJs(`(() => { const f = window.fetch; window.__status503 = false; window.fetch = async (u, i = {}) => {
  const url = String(u), m = (i.method || 'GET').toUpperCase();
  if (url.endsWith('/batray/api/tv') && m === 'POST') return new Response(JSON.stringify({ tv: 'fakeTvR11token0000001', token: '${TOKEN}' }), { status: 200, headers: { 'Content-Type': 'application/json' } });
  if (window.__status503 && /\\/status\\?/.test(url)) return new Response(JSON.stringify({ error: 'internal error' }), { status: 503, headers: { 'Content-Type': 'application/json' } });
  return f(u, i); }; return 1; })()`);
await r.click('tv'); await sleep(300); await r.click('tvStart'); await sleep(5000);
const on = await a.evalJs(`(() => { const n = window.__batrayTest.tvNow(); return { ui: window.__batrayTest.tvUiState().phase, by: n ? n.by : null, id: n ? n.id : null }; })()`);
check('setup: the reader started its own stream and the viewer shows it (started on the reader: a viewer cannot stop it)', on.ui === 'on' && on.by === 'reader', on);
if (process.env.FAIL503 !== '0') await r.evalJs(`window.__status503 = true; 1`);
await sleep(36000);                                                         // a status check every 5 s; the viewers hear of a change at once, else at the 30 s repeat
const seen = await a.evalJs(`(() => { const n = window.__batrayTest.tvNow(); return { card: document.getElementById('tvStat').textContent, error: n ? n.error : null, on: !!n }; })()`);
check('setup: the stream is still on for the viewer', seen.on, seen);
if (process.env.FAIL503 !== '0') check('setup: the viewer was told of the reader\'s status problem', !!seen.error, seen);
check('the tv message the viewer got does not carry the stream\'s upload token', !String(seen.error || '').includes(TOKEN), seen.error);
check('the viewer\'s card does not print the upload token', !seen.card.includes(TOKEN), seen.card);
const rLog = (await r.evalJs(`window.__batrayTest.logLines().filter((l) => l.includes('${TOKEN}')).length`));
check('the reader\'s log (stored and uploaded while debug is on) does not carry the token', rLog === 0, `${rLog} log line(s) with the token`);
const rCard = await r.evalJs(`document.getElementById('tvStat').textContent`);
check('the reader\'s card does not print the token', !rCard.includes(TOKEN), rCard);
await br.end();
await r.evalJs(`window.__batrayTest.stopTv('test')`); await sleep(800);
await r.close(); await a.close();
done('fable r110r11 token-to-viewers test');
