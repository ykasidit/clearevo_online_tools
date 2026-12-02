// BatRay by ClearEvo.com - review test (Fable, round 2 of 0.9.110): a viewer cannot close the card of a reader-owned stream: the next repeat opens it again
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
// F3. On a viewer, pressing the sunk toolbar button (or Stop / Close) on a stream that was started on the reader
// closes the card and says "this TV stream was started on the reader phone - stop it there; the card here is
// closed" (T.tvReaderOwned). stopTvViaReader sets tvRemote = null; the reader repeats its `tv` message every 30 s
// and on every change (TV_INFO_EVERY_MS, tvInfoDue), and tvInfoSeen takes any "on" after a null tvRemote for a
// new stream: tvStarted(tvS) - the card opens again, the toolbar button is sunk again and (on Android) the preview
// starts downloading again. "The card here is closed" holds for at most 30 s. The same happens after Stop on a
// viewer-started stream whenever the reader did not stop it (its request ignored as "too soon", or lost).
import { connect, FAKE_RELAY, openViewer, sleep } from './fable_r110_lib.mjs';

const c = await connect();
await c.onNewDocument(FAKE_RELAY);
await openViewer(c, '&n=reopen');
const MSG = `{ on: true, id: 'readerTvId000000000000', by: 'reader', segs: 40, queue: 0, dropped: 0, episodes: 0, error: '' }`;
await c.evalJs(`window.__tvMsg(${MSG})`); await sleep(500);
await c.evalJs(`document.getElementById('tv').click(); 1`); await sleep(500);
const closed = await c.evalJs(`({ ui: window.__batrayTest.tvUiState().phase, toast: document.getElementById('toast').textContent, liveHidden: document.getElementById('tvLive').hidden, sunk: document.getElementById('tv').classList.contains('on') })`);
c.check('setup: the press closes the stream\'s part of the card, lifts the button and says so', closed.ui === 'off' && closed.liveHidden && !closed.sunk && /the card here is closed/.test(closed.toast), closed);
await c.evalJs(`window.__tvMsg(${MSG.replace('segs: 40', 'segs: 70')})`); await sleep(500);   // the reader's 30 s repeat of the same stream
const again = await c.evalJs(`({ ui: window.__batrayTest.tvUiState().phase, liveHidden: document.getElementById('tvLive').hidden, sunk: document.getElementById('tv').classList.contains('on') })`);
c.check('the reader\'s next repeat of the SAME stream leaves the card the person closed closed', again.ui === 'off' && again.liveHidden && !again.sunk, again);
c.done('fable r110 card-reopens test');
