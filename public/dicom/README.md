<img src="icon-512.png" width="72" align="left" alt="ClearEvo DICOM Viewer icon">

# ClearEvo.com DICOM Viewer

Open your MRI/CT scan CD (DICOM) in the browser - index-first reading of gigabyte CDs, series browser, Simple/Advanced modes (plain-language vs PACS toolbar, see `docs/adr/0001`), window/level + CT presets, measure/angle with undo, rotate/flip, multi-frame cine, tags, PNG export with save toasts, EN/ไทย. Codecs: uncompressed, RLE, JPEG Lossless, JPEG Baseline, JPEG 2000 (OpenJPEG WASM, MIT). Demo = the author's own anonymized scans (GPL), 150 MB SCDS-series demo + full CDs.

Live: **https://www.clearevo.com/dicom/**

Part of [ClearEvo online tools](../../README.md) - runs 100% in your browser, nothing uploaded.

## A personal learning project - not for production

Besides opening my own CT scan CD on my phone, I made this viewer to learn how to build with [Claude Code](https://code.claude.com/docs/en/overview) (Anthropic's command-line coding tool) and Chrome's web APIs. It is not meant for production or clinical use (it is not a medical device).

## How the code is organised (1.8.0, 2026-10-03)

- `index.html` is markup and styles only; the shell is `app.js` (DOM, files, decode, paint), the decisions are in `logic.js` (pure, unit-tested in `test/fun.test.js` and `test/dicom.test.js`), the strings in `i18n.js` (EN + Thai, parity-tested), and `sync.js` is a link to BatRay's wait primitives (`sleep` with a stop signal).
- **Opening a CD is one lifecycle**: `openAny` aborts the open in progress and runs `openRun` under one `AbortController`; every await in the chain (archive index, DICOMDIR or header scan, first stack, series previews, preview retries) is followed by a signal check, so a slow first CD never paints its series over the second one, and the slice cache is emptied at each open (CDs name their files alike). Cine is a loop over `sleep(frameTime, signal)`; Stop aborts it. Before 1.8 three generation counters and a `setInterval` guarded the same things from four places.
- The same house rules as BatRay, enforced by the shared tests (`test/dicom_lint.test.js`, `dicom_typecheck`, `dicom_house_rules`, `dicom_i18n` are symlinks into `test/common/`, parameters in `test/rules/dicom.mjs`): every lint rule an error, zero type findings, a bare call of an async function is written `void f()`, a paint after an await re-checks state first, no `prompt()` / `confirm()` / `alert()` (the PNG name is asked in a dialog of the page), nothing read off the CD becomes markup (series labels and the source badge are built from DOM nodes), logic modules touch no browser API.
- Browser scenarios: `test/browser/clinician.mjs` (28, incl. the Save-as dialog and "the last open wins").

## The 3D view (1.9.0)

The 3D panel shows the slices of the current series, or of every series of the scan that can join it ("All series"), as one volume you can turn. On a PC it sits left of the slice view and is the larger of the two. Where two views would be too small (a main area under 900 px wide or 330 px high: a phone either way up, a small tablet) one shows at a time, the 3D first, with a **3D | Slice** switch in the slice row; a 2D tool, or a series that is no stack, brings the slice view (`viewsFor` in `place-logic.js`). The **3D** toolbar button switches it off (remembered). Both layers start at 70 %, partly see-through.

- **Placement in patient space** (`vol-logic.js`, pure, `test/dicom_vol.test.js`): a series becomes a *stack* from its first and last slice's position, orientation and spacing tags. The volume is a grid in DICOM patient coordinates (mm) along the reference series' axes; every slice is placed by its own tags at any orientation (`placeSlice`), and where two slices reach one voxel the nearer one wins. So coronal, sagittal and oblique reformats and sections scanned in turn land where they belong. A CT's padding outside the scanned range (exactly -1024 HU) is "no data", not air.
- **One ray march** (`vol.js`, WebGL 2, one 8-bit 3D texture): Skin / Bone (Hounsfield thresholds) and X-ray (attenuation line integral) on a CT, Surface (Otsu threshold) and brightest-voxel (MIP) otherwise. The current slice is a cyan frame; with **Cut at slice** the half in front of it goes and the cut face shows the slice image in the slice view's window. Where the data ends (the edge of the scanned range or of a sheared stack) the face shows the image too, never an invented surface. Orientation letters (radiological: the patient's left on the right when facing them) sit around the view.
- **Tap to go there**: a tap on the 3D runs the same march on the CPU copy (`pickPoint`) and shows that slice, switching series in "All series" when the point lies in another one.
- **One view, two layers**: the 3D and the current slice, each with a tick and an opacity slider. The eye turns around a point and swims in through anything (drag, pinch / wheel, pad, arrows).
- **Aim, Detail here, Fly down**: press and hold a point on the slice view and the 3D turns to face that slice with the point under the centre mark (`cam_face`); without one, the aim is what the centre mark is on. **Detail here** builds the volume again at the scan's own sharpness in a box of at most 8 cm around it. **Fly down** starts just above the top of the scan over it and goes straight down, pausing once at a chosen point (`v3FlyAtStep`).
- **Share this place / Go to** (1.10.0, `place-logic.js`, pure, `test/dicom_place.test.js`): a link with the file's name (a tick leaves it out), the series and image number, the **SHA-256 of the image file on view**, the point in patient coordinates (mm) and the view (eye, look, layers, window, Detail box, This / All series) - no image and no patient tag. The shared point becomes what the view turns around, on both sides. The toolbar's pin (**Share place**) does it from either view: with the 3D in sight the aimed point (else what the centre mark is on), on the slice view the ringed point (else the middle of that slice, and the dialog says so) - also with the 3D off. With nothing open it asks for a link. Whoever opens the link and then their own copy of the scan lands there: the viewer hashes the images that can be the one (same series number and place) and goes only to an exact match, so the same scan matches as a ZIP or as an unzipped folder and another scan is refused. The image's hash and not the CD's: one image is hashed, not a gigabyte, and `sha256sum` on the unzipped file gives the same. The part after `#` never reaches a server; `index.html` takes it off the address before the visit counter loads (a file name can be somebody's name).
- **The engine is Rust** (`rust/dicom3d`, pure, `forbid(unsafe_code)`; `rust/dicom3d_wasm` is the WebAssembly door, embedded as `vol-logic-wasm-bytes.js` by its `build_wasm.sh`): geometry, slice choice, resampling, the CPU march, the camera. `vol-logic.js` is a thin wrapper, `vol.js` the WebGL half, `app.js` (`v3*`) the shell.
- **The build is one loop** under one `AbortController`: coarse to fine (about eight spread slices of each series first, so the whole volume shows at once and sharpens), two readers, a progress box with **Cancel**; a cancelled build keeps what it placed and **Continue** reads only the rest. A series switch, a new open or the 3D button aborts it. Over HTTP (a remote CD) the panel says how many slices and megabytes it would read and waits for **Build 3D**. The volume size follows the device (`volumeBudget`, by `navigator.deviceMemory`: at most 128-256 voxels across a slice, 192-512 along the stack).
- Browser tests: `test/browser/dicom_place.mjs` (one person shares, another opens; one view at a time on a phone) and `test/browser/dicom_3d.mjs` on a generated phantom (`gen_dicom.py`): layout on desktop and phone, orientation, tap-to-slice, All series, Cancel / Continue, the button, a series switch mid-build, a clip that is no stack.
- Not a medical device: the 3D view is for seeing your own scan, not for diagnosis or measurement.

## Copyright & license

Copyright (C) 2026 Kasidit Yusuf.

This is free software: you can redistribute it and/or modify it under the terms of
the **GNU General Public License, version 2** (see [`LICENSE`](../../LICENSE) at the
repository root). Distributed in the hope that it will be useful, but WITHOUT ANY
WARRANTY; without even the implied warranty of MERCHANTABILITY or FITNESS FOR A
PARTICULAR PURPOSE.
