// BatRay by ClearEvo.com - review test (Fable, round 2 of 0.9.110): what a viewer is told about a stream the reader makes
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
// F8. #tvBg is shown under every running stream: "Keep this tab in front while the TV plays: in the background
// Chrome slows this page ... and pauses it about a minute after you leave, and then the TV picture stops." For a
// stream the READER makes that is false, and it is the opposite of what 0.9.110 is for (README: "After Cast the
// viewer's phone can leave the tab or lock: the TV keeps going as long as the reader runs").
// F9. Where the browser cannot play HLS (Firefox, older desktop Chrome; this Chrome plays it, so the test switches it off) the box shows #tvLocal, "the locally drawn frame",
// and #tvNoPreview says "the preview here is drawn on this device". With the reader's stream nothing draws here
// (onFrame belongs to a local TvStream): the box is a black rectangle under a Cast icon - the 2026-09-30 rule
// "the local view must not just go blank" - and the sentence is untrue.
import { connect, FAKE_RELAY, openViewer, sleep } from './fable_r110_lib.mjs';

const c = await connect();
await c.onNewDocument(FAKE_RELAY + `
  const cpt = HTMLMediaElement.prototype.canPlayType;
  HTMLMediaElement.prototype.canPlayType = function (t) { return /mpegurl/i.test(t) ? '' : cpt.call(this, t); };   // a browser without HLS of its own: Firefox, Chrome before its desktop HLS`);
await openViewer(c, '&n=words');
await c.evalJs(`window.__tvMsg({ on: true, id: 'readerTvId000000000000', by: 'viewer', segs: 40, queue: 0, dropped: 0, episodes: 0, error: '' })`);
await sleep(1500);
const w = await c.evalJs(`(() => {
  const shown = (id) => { const e = document.getElementById(id); return !!e && !e.hidden && e.getClientRects().length > 0; };
  const cv = document.getElementById('tvLocal'); const px = cv.getContext('2d').getImageData(0, 0, cv.width, cv.height).data; let lit = 0;
  for (let i = 0; i < px.length; i += 4) if (px[i] > 8 || px[i + 1] > 8 || px[i + 2] > 8) lit++;
  return { remote: window.__batrayTest.tvNow().remote, local: window.__batrayTest.tvState(), bgShown: shown('tvBg'), bg: document.getElementById('tvBg').textContent,
    canHls: !!document.getElementById('tvVideo').canPlayType('application/vnd.apple.mpegurl'), localShown: shown('tvLocal'), lit, noPreviewShown: shown('tvNoPreview'), noPreview: document.getElementById('tvNoPreview').textContent };
})()`);
c.check('setup: the card shows the reader\'s stream, nothing is made on this device', w.remote === true && w.local === null, w);
c.check('F8: a viewer of a reader-made stream is not told that leaving this tab stops the TV picture', !(w.bgShown && /TV picture stops/.test(w.bg)), { bgShown: w.bgShown, bg: w.bg });
c.check('F9: without HLS in this browser, the viewer is not shown an empty box described as "drawn on this device"', w.canHls || !(w.localShown && w.lit === 0) && !(w.noPreviewShown && /drawn on this device/.test(w.noPreview)), { canHls: w.canHls, localCanvasShown: w.localShown, litPixels: w.lit, noPreviewShown: w.noPreviewShown, noPreview: w.noPreview });
c.done('fable r110 viewer-words test');
