// ClearEvo.com DICOM Viewer - review round 1 (reviewer B): "All series" that joins nothing says nothing (the v3OnlyOne text is never shown)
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
// WHAT IS WRONG: i18n.js has v3OnlyOne ("No other series of this scan lines up with this one - showing it
// alone.", EN + TH) but app.js never uses it. With "All series" selected and a merged set of one, the panel shows
// the lone series exactly as "This series" would, while the select still reads "All series".
// WHO IT HURTS: the patient who chose "All series" to see the whole head and gets one section with no word why;
// the doctor who takes the select at its word ("All series") for what the volume holds.
// EXPECTED: the panel says that the series is shown alone (the text written for it).
import { readdirSync } from 'node:fs';
import { connect, H, built, DATA } from './fable_d3_r1b_lib.mjs';
import { I18N } from '../../public/dicom/i18n.js';

const c = await connect();
const files = readdirSync(DATA).sort();
// one positioned scan section and one series without position tags: nothing can join
await c.load(1440, 900, false, { ce_3d_src: 'all' });
await c.drop(DATA, [...files.filter((f) => f.startsWith('vol_ax_')), 'ct1.dcm', 'ct2.dcm', 'ct3.dcm', 'ct4.dcm', 'ct5.dcm']);
await c.until(`${H}.series().length === 2`);
await c.until(built);
const r = await c.evalJs(`({ src: document.getElementById('vSrc').value, set: ${H}.v3.set.length, text: document.getElementById('vol3d').innerText + ' ' + document.getElementById('toast').textContent })`);
c.check('setup: All series is selected and one series is in the volume', r.src === 'all' && r.set === 1, JSON.stringify({ src: r.src, set: r.set }));
c.check('the panel says the series is shown alone', r.text.includes(I18N.en.v3OnlyOne), `panel text: ${JSON.stringify(r.text.slice(0, 160))}`);
c.finish();
