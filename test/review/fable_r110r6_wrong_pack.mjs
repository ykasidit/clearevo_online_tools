// BatRay by ClearEvo.com - review test (Fable, round 6 of 0.9.110): a viewer looking at one pack starts the TV stream and the TV shows another pack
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
// M1. The TV picture is drawn from the page's own selected pack (the pack chip that is pressed there). Until 0.9.109 the
// viewer made the stream, so the TV showed the pack the person was looking at and followed their chip. Since
// 0.9.110 the reader makes it - from the chip that happens to be pressed on the unattended reader phone. The
// request carries { act, nonce, res, of } and nothing about the pack, and the reader's answer does not say which
// pack it streams. A reader with two packs (the owner's m-00 / s-01 bank): the person looks at one on the viewer,
// taps Start TV stream, casts - the TV shows the other pack, and nothing on the viewer can change that. The phone's
// own "TV picture" (drawn there "from the same readings", as its note says) shows the pack selected on the viewer:
// the phone and the TV disagree.
// Both sides are the real page (fable_r110r5_lib.mjs). The reader has two packs: a JK BMS over the fake Web Bluetooth
// device of test/browser/batray_freeze.mjs ("n11") and the DEMO pack, which is the one selected there. Every text
// drawn on the stream's canvas (1920x1080, the reader) and on the phone's TV picture (#tvLocal, the viewer) is
// recorded; the pack's label is the first line of both pictures.
// Control: SAME=1 (the viewer looks at the pack that is selected on the reader) passes on 93ace80.
import { bridge, checker, sleep, tab } from './fable_r110r5_lib.mjs';
import { FAKE_RELAY, BASE } from './fable_r110_lib.mjs';
import { fakeBle } from './fable_cdp.mjs';
import { OWNER_32S_CELL, AIO_32S_DEV } from '../batray_frames.js';

const TAKE = `
  window.__taken = 0;
  window.__take = () => { const out = window.__wsSent.slice(window.__taken); window.__taken = window.__wsSent.length; return out; };
  window.__sockOf = (re) => [...window.__wsAll].reverse().find((x) => re.test(x.url) && x.readyState === 1);
  window.__push = (re, m) => { const s = window.__sockOf(re); if (s) { s.push(m); return 1; } return 0; };`;
// what each TV picture says: the stream's own canvas (never in the page) and the phone's picture of it
const TEXTS = `
  window.__tvTexts = { stream: [], phone: [] };
  const ft = CanvasRenderingContext2D.prototype.fillText;
  CanvasRenderingContext2D.prototype.fillText = function (t, ...a) {
    const c = this.canvas;
    if (c && !c.isConnected && c.width >= 1280 && c.height >= 720) window.__tvTexts.stream.push(String(t));
    else if (c && c.id === 'tvLocal') window.__tvTexts.phone.push(String(t));
    return ft.call(this, t, ...a);
  };`;
const { check, done } = checker();
const SAME = process.env.SAME === '1';

// ---- the reader: a JK BMS ("n11") and the DEMO pack; DEMO is the chip pressed there ----
const r = await tab();
await r.send('Page.addScriptToEvaluateOnNewDocument', { source: (await fakeBle()) + FAKE_RELAY + TAKE + TEXTS });
await r.send('Page.navigate', { url: `${BASE}/batray/?test&n=r6pack` }); await sleep(2500);
await r.click('connectBig'); await sleep(2500);
await r.evalJs(`window.__notify([${[...AIO_32S_DEV].join(',')}]); window.__cell = [${[...OWNER_32S_CELL].join(',')}]; window.__notify(window.__cell); setInterval(() => window.__notify(window.__cell), 1000); 1`);
await sleep(1500);
await r.click('demoBtn'); await sleep(2500);                              // the second pack; it is the one selected on the reader now
await r.evalJs(`localStorage.removeItem(window.__batrayTest.tabKey('share_last')); localStorage.removeItem('batray_tv_viewers'); document.getElementById('share').click(); 1`); await sleep(300);
await r.click('shareGo'); await sleep(2000);
r.link = await r.evalJs(`window.__batrayTest.pubLink()`);
const chips = (c) => c.evalJs(`[...document.querySelectorAll('#packBar .pchip[data-pack]')].map((b) => ({ id: b.dataset.pack, label: b.title, on: b.classList.contains('on') }))`);
const rChips = await chips(r);
const rOn = rChips.find((x) => x.on), other = rChips.find((x) => !x.on);
check('setup: the reader has two packs, one of them selected', rChips.length === 2 && !!rOn && !!other, rChips);

// ---- the viewer: looks at the OTHER pack, then starts the TV stream ----
const a = await tab(); a.name = 'A';
// a viewer whose browser does not play HLS (desktop Chrome): its TV picture is the one drawn there, and its note says
// "drawn on this phone from the same readings"
await a.send('Page.addScriptToEvaluateOnNewDocument', { source: FAKE_RELAY + TAKE + TEXTS + `HTMLMediaElement.prototype.canPlayType = function () { return ''; };` });
const u = new URL(r.link);
await a.send('Page.navigate', { url: `${u.origin}${u.pathname}${u.search}&test&n=r6packA${u.hash}` }); await sleep(2500);
const br = bridge(r, [a]);
await br.join(a); await sleep(2500);
const want = SAME ? rOn : other;
await a.evalJs(`(() => { const b = [...document.querySelectorAll('#packBar .pchip[data-pack]')].find((x) => x.title === ${JSON.stringify(want.label)}); if (b) b.click(); return !!b; })()`); await sleep(500);
const aOn = (await chips(a)).find((x) => x.on);
check(`setup: the viewer shows both packs and looks at "${want.label}"`, !!aOn && aOn.label === want.label, await chips(a));
await a.click('tv'); await sleep(300); await a.click('tvStart'); await sleep(6000);
const tvOf = (c) => c.evalJs(`(() => { const n = window.__batrayTest.tvNow(); return { ui: window.__batrayTest.tvUiState().phase, id: n ? n.id : null, by: n ? n.by : null, remote: n ? n.remote : null }; })()`);
const r1 = await tvOf(r), a1 = await tvOf(a);
check('setup: the reader makes the stream this viewer asked for, and the viewer shows it', r1.by === 'viewer' && a1.ui === 'on' && a1.remote === true && a1.id === r1.id, { reader: r1, viewer: a1 });

// the label is the first text of a frame; take the last frames of each picture
await r.evalJs(`window.__tvTexts.stream.length = 0; 1`); await a.evalJs(`window.__tvTexts.phone.length = 0; 1`); await sleep(3500);
const labels = [rChips[0].label, rChips[1].label];
const streamSays = [...new Set((await r.evalJs(`window.__tvTexts.stream`)).filter((t) => labels.includes(t)))];
const phoneSays = [...new Set((await a.evalJs(`window.__tvTexts.phone`)).filter((t) => labels.includes(t)))];
check('setup: both pictures are being drawn and name a pack', streamSays.length >= 1 && phoneSays.length >= 1, { streamSays, phoneSays });
check(`the TV stream shows the pack the viewer who asked for it is looking at ("${want.label}")`, streamSays.length === 1 && streamSays[0] === want.label, { tvShows: streamSays, viewerLooksAt: want.label, selectedOnReader: rOn.label });
check('the phone\'s picture of the TV ("drawn on this phone from the same readings") is of the pack the TV shows', streamSays.length === 1 && phoneSays.length === 1 && streamSays[0] === phoneSays[0], { tvShows: streamSays, phoneShows: phoneSays });

await br.end();
await r.evalJs(`window.__batrayTest.stopTv('test')`); await sleep(800);
await r.close(); await a.close();
done('fable r110r6 wrong-pack test');
