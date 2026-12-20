// ClearEvo.com DICOM Viewer - review round 6 (geometry, reviewer Opus): helpers of the opus_d3_r6_*.mjs browser checks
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
// On top of opus_d3_r4_lib.mjs (CDP / PORT from the environment: opus_d3_r6_run.sh sets 9490 / 8490). openFiles
// hands the page files on this machine by path (CDP DOM.setFileInputFiles: nothing is copied, a 1 GB zip works).
export * from './opus_d3_r4_lib.mjs';
import { existsSync } from 'node:fs';
import { send, evalJs } from './opus_d3_r4_lib.mjs';

// the owner's demo CDs, outside the repo (private: never copied in); a check that needs one skips when it is absent
export const DEMO = process.env.DEMO_DIR || '/tmp/claude-0/-home-user/b77c755c-8579-595a-8f8b-efa46809cd3f/scratchpad/demo';
export const demo = (name) => { const p = `${DEMO}/${name}`; return existsSync(p) ? p : null; };

// drop files given by path, as a person dropping them on the page
export async function openFiles(paths) {
  await evalJs(`(() => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true; i.id = '__r6in'; document.body.appendChild(i); return 1; })()`);
  const doc = await send('DOM.getDocument', { depth: 0 });
  const q = await send('DOM.querySelector', { nodeId: doc.root.nodeId, selector: '#__r6in' });
  await send('DOM.setFileInputFiles', { nodeId: q.nodeId, files: paths });
  await evalJs(`(() => { const i = document.getElementById('__r6in'); const dt = new DataTransfer(); for (const f of i.files) dt.items.add(f); i.remove();
    document.dispatchEvent(new DragEvent('drop', { dataTransfer: dt, bubbles: true, cancelable: true })); return 1; })()`);
}
