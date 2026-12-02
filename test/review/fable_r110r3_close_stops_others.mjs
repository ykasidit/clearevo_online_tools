// BatRay by ClearEvo.com - review test (Fable, round 3 of 0.9.110): Close on the card that opened by itself stops another viewer's TV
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
// G2. The reader's `tv` message opens the TV card and sinks the toolbar button on EVERY viewer (tvInfoSeen ->
// tvStarted), also on one that asked for nothing. On such a viewer "Close" on that card (tvCloseDecision -> 'stop'
// -> stopTv -> stopTvViaReader) sends the reader an encrypted stop whenever the stream is `by: 'viewer'`, and the
// reader stops it (tvReqDecision: rs.by === 'viewer' -> 'stop'): the TV of the person who did start it goes dark.
// The owner's own setup is this: the phone that cast, and a second viewer (a desktop tab) where the card pops open.
// Closing a card this device never opened is not a request to end somebody's TV picture. (The explicit "stop TV
// stream" button is another matter - this test presses Close only.)
import { connect, FAKE_RELAY, openViewer, sleep } from './fable_r110_lib.mjs';

const c = await connect();
await c.onNewDocument(FAKE_RELAY);
await openViewer(c, '&n=closeothers');
// another viewer started the stream; this one only receives the reader's broadcast
await c.evalJs(`window.__tvMsg({ on: true, id: 'startedByViewerA000000', by: 'viewer', segs: 40, queue: 0, dropped: 0, episodes: 0, error: '' })`); await sleep(500);
const open = await c.evalJs(`(async () => ({ ui: window.__batrayTest.tvUiState().phase, panelHidden: document.getElementById('tvPanel').hidden, reqs: (await window.__reqs()).length }))()`);
c.check('setup: the card opened by itself on a viewer that asked for nothing', open.ui === 'on' && !open.panelHidden && open.reqs === 0, open);
await c.evalJs(`document.getElementById('tvClose').click(); 1`); await sleep(700);
const after = await c.evalJs(`(async () => ({ ui: window.__batrayTest.tvUiState().phase, panelHidden: document.getElementById('tvPanel').hidden, reqs: await window.__reqs() }))()`);
c.check('Close closes the card here', after.ui === 'off' && after.panelHidden, after);
c.check('Close on a card this viewer never opened does not tell the reader to stop the stream another viewer started', !after.reqs.some((r) => r.act === 'stop'), after.reqs);
c.done('fable r110r3 close-stops-others test');
