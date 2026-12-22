// ClearEvo.com DICOM Viewer - review round 5 (reviewer S): environment for the sonnet_d3_r5_*.mjs checks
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
// Imported first by the checks: the harness reads BASE / CDP when it is evaluated (own ports 8500 / 9500).
process.env.BASE ??= 'http://127.0.0.1:8500';
process.env.CDP ??= '9500';
