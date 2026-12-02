// BatRay by ClearEvo.com - review test (Fable, round 6 of 0.9.110): a reader page from before 0.9.110 - every Start on a viewer waits the full 20 s and blames the answer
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
// M3. A reader page runs for weeks without a reload (it is the 24/7 phone; nothing reloads it when a new version is
// deployed - the owner's reader once sat on 0.9.60 while the viewers ran 0.9.65). A viewer opens the new page.
// A reader older than 0.9.110 does not know the `req` message: it never answers. The viewer knows the reader's
// version - every `hello` (retained, repeated every 10 s) carries it and the log prints "reader v0.9.108" - but
// startTvViaReader asks anyway and waits TV_ANSWER_MS: every Start TV stream on every viewer shows "asking the
// reader phone to make the TV stream (up to 20 s)…" for the full 20 s, then makes the stream on the viewer's phone
// and says "(no answer in 20 s)" - which reads as a bad link, when the cure is a reload of the reader page.
// Here the answer time is 8 s (?tvanswerms) and the check is made at 3 s. Control: VER=0.9.110 (a reader that can
// answer is asked and waited for) passes on 93ace80.
import { connect, FAKE_RELAY, openViewer, sleep } from './fable_r110_lib.mjs';

const VER = process.env.VER || '0.9.108';
const old = VER !== '0.9.110';
const c = await connect();
await c.onNewDocument(FAKE_RELAY);
await openViewer(c, `&n=r6old&tvanswerms=8000&run=${Date.now()}`);      // a new URL every run: the same URL + fragment does not reload
await c.evalJs(`(async () => { window.__sock(/role=view/).push({ type: 'd', slot: 'hello', b: await window.__enc({ k: 'hello', p: { id: '*', name: '*' }, t: Date.now(), v: { channel: 'seahut', version: ${JSON.stringify(VER)} } }) }); return 1; })()`);
await sleep(600);
const said = await c.logs('/live: channel "seahut" \\(reader v/');
c.check(`setup: the viewer knows the reader runs ${VER}`, said.length === 1 && said[0].includes(`reader v${VER}`), said);
await c.evalJs(`document.getElementById('tv').click(); 1`); await sleep(300);
await c.evalJs(`document.getElementById('tvStart').click(); 1`);
await sleep(3000);
const s = await c.evalJs(`({ ui: window.__batrayTest.tvUiState().phase, own: !!window.__batrayTest.tvState(), note: document.getElementById('tvAskNote').hidden ? '' : document.getElementById('tvAskNote').textContent, reqs: window.__wsSent.filter((m) => m.type === 'req').length })`);
if (old) {
  c.check(`a reader on ${VER} cannot answer: 3 s after Start the viewer is not still waiting for it ("up to 20 s")`, s.own || !/20 s/.test(s.note), s);
  await sleep(7000);
  const toast = await c.evalJs(`document.getElementById('toast').textContent`);
  c.check('... and what it says is not "no answer in 20 s" (the reader is there; its page is older than this feature)', !/no answer in 20 s/.test(toast), toast);
} else {
  c.check('control: a reader on 0.9.110 is asked and waited for', s.reqs === 1 && s.ui === 'starting' && /20 s/.test(s.note) && !s.own, s);
}
await c.evalJs(`window.__batrayTest.stopTv('test')`); await sleep(800);
c.done('fable r110r6 old-reader test');
