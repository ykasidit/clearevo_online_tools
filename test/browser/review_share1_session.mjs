// Bluetooth GNSS live viewer - review_share1: a session that ended and another one begun under the same link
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
//
// The phone shares a real receiver, then stops (or its link goes idle) and shares a DEMO replay or another receiver under
// the same link (share_store keeps the room). The viewer's frame must say what the phone's screen says of the NEW
// session. Run: node test/browser/review_share1_session.mjs
import { A, view, start, inner, until } from './review_share1_harness.mjs';

const h = await start();
let fails = 0;
const fail = (m) => { console.log(`FAIL: ${m}`); fails++; };
const demo = () => view(13.76, 100.51, { x: { source: 'demo', name: '', demo: 'sent' } });
const other = () => view(13.76, 100.51, { x: { name: 'Bad Elf 2300' } });
const idle = () => view(13.75, 100.5, { x: { link: 'idle' } });
try {
  for (const { what, between, next, want } of [{ what: 'Stop, then a DEMO', between: null, next: demo, want: 'demo' }, { what: 'link gone idle, then another receiver', between: idle(), next: other, want: 'other' }]) {
    await h.publish(A, 'gnss', view(13.75, 100.5));
    const p = await h.page();
    const text = (id) => inner(p).evaluate((i) => { const e = document.getElementById(i); return e.getClientRects().length ? e.textContent : ''; }, id);
    if (!(await until(async () => (await text('connto')) === 'Connected to Garmin GLO 2', 15000))) fail(`premise, the first session on the screen: ${await text('connto')}`);
    await h.publish(A, 'gnss', between);
    if (!(await until(() => p.evaluate(() => document.getElementById('screen').hidden)))) fail('premise: no screen between the two sessions');
    await p.waitForTimeout(5000);   // the page inside asks for the link every 2 s
    for (let i = 0; i < 8; i++) { await h.publish(A, 'gnss', next()); await p.waitForTimeout(1000); }
    if (await p.evaluate(() => document.getElementById('screen').hidden)) fail('premise: the new session is on the screen');
    const to = await text('connto'), ban = await text('demobanner');
    if (to.includes('Garmin')) fail(`${what}: the screen still names the last session's receiver: "${to}"`);
    if (want === 'other' && !to.includes('Bad Elf 2300')) fail(`${what}: the new receiver is not named: "${to}"`);
    if (want === 'demo' && !ban.startsWith('DEMO')) fail(`${what}: positions from a recorded file without the DEMO banner: "${ban}"`);
    await p.close();
  }
} finally { await h.end(); }
if (!fails) console.log('ok: a new session under the same link is shown as what it is');
process.exit(fails ? 1 : 0);
