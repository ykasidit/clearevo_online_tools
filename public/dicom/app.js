// ClearEvo.com DICOM Viewer - the app shell: DOM, files, decode, paint. Decisions live in logic.js, strings in i18n.js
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

import { zipEntries, zipData, tarEntries, JUNK_RE, looksDicom, sniffArchive, isArchiveName, cineNext, clampZoom, wlDrag, browseSteps, groupSeries, CT_PRESETS, firstNum, makeLut, normKey, seriesFromDicomdirRecords, makeResolver, edgeOrientations, makeLatestGate, rleDecodeFrame, clickToLocal, dblTapZooms, dblTapZoomToggle, wheelAction, strayPinchPoint, localScale, clampLabel, imgToScreen, exportTransform, cacheByteBudget, evictKeysByBytes, prefetchDepth, dsNums } from './logic.js';
import * as jpegLossless from './lossless-min.js';
import { I18N } from './i18n.js';
import { sleep, isAbort } from './sync.js';
import { PLACE_URL, pointWords, placeLink, parsePlace, placeCandidates, imagePoint, imageAt, viewsFor } from './place-logic.js';
import { engineLoad, engineState, volumeLive, volumeBudget, stackInfo, withPositions, slicePos, mergeSet, planGrid, planGridIn, detailRegion, chooseSlices, buildPlan, volumeBuffers, volumeFree, storeRange, toNorm, placeSlice, slabOf, readAllPositions, finishVolume, frameHistogram, otsu, looks, CT_PAD, levelRange, levelText, DEFAULT_VIEW, viewHalf, slicePlaneEye, pickPoint, slicePick, axisLabels, isTap, texToPatient, SWIM_PERSP, camDefault, camMatrix, camMove, camTurn, camInside, camTop, camBelow, camSees, camAim, camFace, slicePoint, flyReaches, planeMeetsBox, seeThrough, glassAlpha, sliceMap } from './vol-logic.js';
import { volCreate, volAlloc, volSync, volFit, volDraw, volFree, volSlice } from './vol.js';
/** @returns {any} */
const $ = (id) => document.getElementById(id);
// App identity - the <title> is version-free (stable SERP snippet); bump APP_VERSION alone.
const APP_NAME = 'DICOM Viewer by ClearEvo.com';
const APP_VERSION = '1.10.1';
const APP_TITLE = `${APP_NAME} v${APP_VERSION}`;
$('titleText').textContent = APP_TITLE;
$('aboutVer').textContent = `v${APP_VERSION}`;
const cv = $('cv'), vp = $('viewport'), ctx = cv.getContext('2d');
const stat = (t) => { $('stat').textContent = t; };

let T = I18N.en;
// Simple (patient) vs Advanced (clinician) mode - labels + visibility only, never behavior (ADR 0001)
let mode = localStorage.getItem('ce_mode') === 'advanced' ? 'advanced' : 'simple';
function applyLang(code) {
  T = I18N[code] || I18N.en;
  document.documentElement.lang = code;
  $('lang').value = code;
  const simple = mode === 'simple';
  $('mode').replaceChildren(new Option(T.modeSimple, 'simple'), new Option(T.modeAdvanced, 'advanced'));
  $('mode').value = mode;
  const lbl = (id, t) => { const el = $(id) && $(id).querySelector('.lbl'); if (el) el.textContent = t; };
  lbl('bZip', T.open); lbl('bDir', T.folder); $('bZip').title = T.open;
  $('demoSmallBtn').textContent = T.demoSmall; $('demoCtBtn').textContent = T.demoCT; $('demoMriBtn').textContent = T.demoMRI;
  $('shareBtn').textContent = T.share; $('aboutShare').textContent = T.share;
  lbl('tWL', simple ? T.wlSimple : T.wl); lbl('tBrowse', T.browse); lbl('tPan', T.pan); lbl('tZoom', T.zoom); lbl('tMeasure', T.measure); lbl('tAngle', T.angle); lbl('bMUndo', T.undoPt);
  lbl('bCine', simple ? T.playSimple : T.cine); lbl('bInvert', T.invert); lbl('bRotate', T.rotate); lbl('bFlip', T.flip); lbl('bReset', T.reset); lbl('bCapture', simple ? T.captureSimple : T.capture); lbl('bCaptureAs', T.captureAs); lbl('bTags', T.tags);
  $('tBrowse').title = T.browseHint;
  $('sbPrivacy').textContent = T.privacy; $('sbNotDevice').textContent = T.notDevice;
  $('pngLbl').textContent = T.pngPrompt; $('pngOk').textContent = T.pngSave; $('pngCancel').textContent = T.pngCancel;
  if (!frame && !series.length) drawEmpty();
  if (curSourceLabel) setSource(source, curSourceLabel, remoteUrl);
  v3Lang();
  placeLang();
}
$('lang') && ($('lang').innerHTML = '<option value="en">EN</option><option value="th">ไทย</option>');
function detectLang() {
  const saved = localStorage.getItem('ce_lang'); if (saved && I18N[saved]) return saved;
  // Thai only if the PRIMARY browser language is Thai - having Thai as a secondary
  // language (common in TH even with an English device) must not force Thai.
  const primary = (((navigator.languages || [])[0]) || navigator.language || 'en').toLowerCase();
  return primary.startsWith('th') ? 'th' : 'en';
}

// loading/buffering indicator (frac 0..1, or null to hide)
let bufferCb = null, source = 'local', curSourceLabel = null;
function busy(txt, frac) {
  const b = $('busy');
  if (txt == null) { b.style.display = 'none'; return; }
  b.style.display = 'flex'; $('busyTxt').textContent = txt;
  $('busyBar').style.width = frac == null ? '100%' : `${Math.round(frac * 100)}%`;
}
let remoteUrl = null;
function setSource(kind, label, url) {
  source = kind; remoteUrl = url || null; curSourceLabel = label;
  setOpenBlink(false);   // a scan is opening - stop nagging
  const b = $('srcbadge');
  b.style.display = 'block';
  if (kind === 'remote') {
    // cross-origin R2 URL: the download attribute is ignored, so open in a new
    // tab - R2 serves application/zip and the browser downloads it
    b.replaceChildren(`☁ ${label} - ${T.sourceRemote}. ${T.fastest} `);
    if (/^https?:\/\//.test(url)) {
      const a = document.createElement('a'); a.href = url; a.target = '_blank'; a.rel = 'noopener'; a.style.color = '#8fd0ff'; a.textContent = T.downloadFull;
      b.append(a, ` ${T.andOpenLocally}`);
    }
  } else {
    b.textContent = `◉ ${T.sourceLocal}: ${label} (${T.sourceOnDevice})`;
  }
}

if (typeof DecompressionStream === 'undefined') stat('this browser lacks DecompressionStream - use a current Chrome/Edge/Firefox/Safari');

// inflate raw deflate, optionally stopping after maxBytes (for header scans)
async function inflateRaw(raw, maxBytes) {
  const stream = new Blob([raw]).stream().pipeThrough(new DecompressionStream('deflate-raw'));
  const reader = stream.getReader();
  const chunks = []; let got = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      chunks.push(value); got += value.length;
      if (maxBytes && got >= maxBytes) { reader.cancel().catch(() => {}); break; }
    }
  } catch (e) { if (!maxBytes) throw e; /* truncated input is expected on header scans */ }
  const out = new Uint8Array(got);
  let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
  return maxBytes ? out.subarray(0, Math.min(maxBytes, got)) : out;
}

// ---- source abstraction: zip entries or plain files ----
let items = [];        // [{name, usize, getBytes(headBytes?)}]
let series = [], cur = null, idx = 0;

// sniff the archive by magic bytes and build the {name, usize, getBytes} list.
// Only ZIP and plain TAR keep index-first streaming; gz/7z/rar are refused with
// a message that says why and what to do instead (their compression has no
// random access, so a slice can't be read without the whole archive).
async function archiveEntries(readRange, size) {
  const kind = sniffArchive(await readRange(0, Math.min(size, 264)));
  if (kind === 'zip') {
    const entries = await zipEntries(readRange, size);
    return entries.map((e) => ({ name: e.name, usize: e.usize, getBytes: (h) => zipData(readRange, e, inflateRaw, h) }));
  }
  if (kind === 'tar') {
    const entries = await tarEntries(readRange, size);
    return entries.map((e) => ({ name: e.name, usize: e.size, getBytes: (h) => readRange(e.dataOff, h ? Math.min(h, e.size) : e.size) }));
  }
  throw new Error(T.archiveRefused[kind]);
}
// what the user handed us -> the entry list. src is { files } (one archive file, or the CD's files / folder) or
// { url, label } (a whole CD streamed over HTTP Range - the CD stays on the server, we pull only the DICOMDIR index
// and the slices you look at; the same idea as reading a huge file through a tiny buffer on the Siemens SL45 KVM for
// the 2003 Bangkok bus pathfinder: index first, then read only what the current view needs).
async function listEntries(src, signal) {
  if (src.url) {
    busy(T.connecting, 0);
    const h = await fetch(src.url, { method: 'HEAD', signal });
    signal.throwIfAborted();
    if (!h.ok) throw new Error(`cannot reach the file (HTTP ${h.status})`);
    const size = +h.headers.get('content-length');
    if (!size) throw new Error('server did not report a size');
    // one range read; for big reads (the DICOMDIR index) stream and report %
    const readRange = async (off, len) => {
      const r = await fetch(src.url, { headers: { Range: `bytes=${off}-${off + len - 1}` }, signal });
      if (r.status !== 206) throw new Error(`server ignored Range request (HTTP ${r.status}) - cannot stream`);
      if (len > 1048576 && r.body && bufferCb) {
        const reader = r.body.getReader(); const chunks = []; let got = 0;
        for (;;) { const { value, done } = await reader.read(); if (done) break; chunks.push(value); got += value.length; bufferCb(got / len); }
        const out = new Uint8Array(got); let o = 0; for (const c of chunks) { out.set(c, o); o += c.length; }
        return out;
      }
      return new Uint8Array(await r.arrayBuffer());
    };
    busy(T.readingArchive, null);
    return archiveEntries(readRange, size);
  }
  const files = [...src.files].filter((f) => f.size > 0);
  if (files.length === 1 && isArchiveName(files[0].name)) {
    stat(T.readingArchive);
    const file = files[0];
    const readRange = async (off, len) => new Uint8Array(await file.slice(off, off + len).arrayBuffer());
    return archiveEntries(readRange, file.size);
  }
  return files.map((f) => ({ name: f.webkitRelativePath || f.name, usize: f.size, getBytes: async (b) => new Uint8Array(await (b ? f.slice(0, b) : f).arrayBuffer()) }));
}
function sourceLabel(src) {
  if (src.url) return src.label || 'remote CD';
  const files = [...src.files];
  if (files.length === 1 && isArchiveName(files[0].name)) return files[0].name;
  const root = (files[0] && files[0].webkitRelativePath || '').split('/')[0];
  return root ? `${root}/ folder` : `${files.length} files`;
}

// ---- the open lifecycle: ONE loop, one owner (house rule, 2026-10-03) ----
// Everything that follows an "open" - read the archive index, read the DICOMDIR or scan every header, list the
// series, show the biggest one, decode the previews, retry the previews that failed - is one async function run
// under one AbortController. A second open aborts the first, and every await in the chain is followed by
// signal.throwIfAborted(), so a slow first CD can never paint its series over the second one. Before 1.8 three
// generation counters guarded the same thing from three places, and the slice cache survived an open: two CDs that
// name their files alike (DICOM/IMG0001 is the norm) could show each other's slices.
let opening = null;    // the AbortController of the open in progress
async function openAny(src) {
  if (opening) opening.abort();
  const ac = new AbortController(); opening = ac;
  try { await openRun(src, ac.signal); }
  catch (e) { if (isAbort(e)) return; busy(null); stat(e.message); }
  finally { if (opening === ac) opening = null; }
}
async function openRun(src, signal) {
  stopCine();
  for (const f of cache.values()) if (f.bitmap) f.bitmap.close();
  cache.clear(); inflight.clear(); unread.clear(); frame = null; frameOf = null; cur = null; series = []; items = []; bannerMeta = null;
  v3Reset();
  $('serieslist').replaceChildren(); drawEmpty(); setBrowseLock(false);
  setSource(src.url ? 'remote' : 'local', sourceLabel(src), src.url);
  const all = await listEntries(src, signal);
  signal.throwIfAborted();
  // index-first: if the CD has a DICOMDIR, read that one file for the whole series/image tree; otherwise fall
  // back to reading every file's header. Refs resolve relative to the DICOMDIR's folder, so the CD may be zipped
  // at the root or wrapped in one (or more) subfolders.
  const dd = all.find((e) => /(^|\/)DICOMDIR$/i.test(e.name));
  const byName = new Map(); for (const e of all) byName.set(normKey(e.name), e);
  let metas = null;
  if (dd) {
    try { metas = await metasFromDicomdir(dd, makeResolver(byName, dd.name), signal); }
    catch (e) { if (isAbort(e)) throw e; signal.throwIfAborted(); stat(T.dicomdirUnreadable(e.message)); }
  }
  if (!metas) {
    items = all.filter((e) => !JUNK_RE.test(e.name) && e.usize < 200 * 1048576);
    metas = await scanHeaders(items, signal);
  }
  signal.throwIfAborted();
  if (!metas.length) { busy(null); stat(T.noDicom); return; }
  series = groupSeries(metas);
  busy(null);
  stat(dd ? (source === 'remote' ? T.seriesStreaming(series.length, metas.length) : T.seriesIndexed(series.length, metas.length)) : T.seriesFound(series.length, metas.length));
  if (!dd) patientBanner(metas[0]);
  renderSeriesList();
  setBrowseLock(true);
  // a link asked for a place: the scan opens at it when it has that very image
  const want = placeWant, found = want ? await placeFind(want, signal) : null, hit = found && found.hit;
  signal.throwIfAborted();
  if (want && hit) await placeLand(want, hit);
  else await selectSeries(biggestSeries());   // skip 1-frame localizers/topograms - land on the real stack
  signal.throwIfAborted();
  if (want && found && !hit) placeMissed(want, found);
  await Promise.all([dd ? fillDescriptions(signal) : Promise.resolve(), decodePreviews(signal)]);
  signal.throwIfAborted();
  setBrowseLock(false);
  toast(want && hit ? T.plThere(pointWords(want.p, want.plain)) : T.ready);
  if (v3.shown !== '3d') showGesture(tool);   // teach the active (default) tool once the scan is browsable
}

async function metasFromDicomdir(dd, resolve, signal) {
  busy(`${T.loadingIndex} (${(dd.usize / 1048576).toFixed(0)} MB)...`, 0);
  bufferCb = (f) => busy(`${T.loadingIndex}... ${Math.round(f * 100)}%`, f);
  let ddBytes;
  try { ddBytes = await dd.getBytes(); } finally { bufferCb = null; }
  signal.throwIfAborted();
  busy(T.parsing, null);
  const ds = dicomParser.parseDicom(ddBytes);
  const seq = ds.elements.x00041220;
  if (!seq || !seq.items) throw new Error('no directory records');
  // flatten DICOMDIR records into the plain shape the pure helper expects
  const records = seq.items.map((it) => {
    const r = it.dataSet;
    return {
      type: (r.string('x00041430') || '').trim(),
      seriesUID: r.string('x0020000e'), seriesNum: parseFloat(r.string('x00200011')),
      modality: r.string('x00080060'), fid: r.string('x00041500'), instance: parseFloat(r.string('x00200013')),
    };
  });
  const metas = seriesFromDicomdirRecords(records, resolve);
  if (!metas.length) throw new Error('no image records matched files');
  return metas;
}
// fallback without a DICOMDIR: read every file's header (4 readers over one shared queue)
async function scanHeaders(work, signal) {
  const metas = []; let done = 0; const queue = work.slice();
  async function reader() {
    for (;;) {
      const it = queue.shift();
      if (!it) return;
      let head = null;
      try { head = await it.getBytes(65536); } catch { /* an unreadable file is not an image */ }
      signal.throwIfAborted();
      if (head && looksDicom(head)) {
        const ds = parseHead(head);
        if (ds && ds.string('x0020000e')) metas.push({ ...dsMeta(ds, it.name), item: it });
      }
      stat(T.scanning(++done, work.length));
    }
  }
  await Promise.all([reader(), reader(), reader(), reader()]);
  return metas;
}
// a DICOMDIR has no series descriptions or patient line: one 64 KB header read per series fills them in
async function fillDescriptions(signal) {
  let banner = false;
  for (const s of series) {
    let ds = null;
    try { ds = parseHead(await s.instances[0].item.getBytes(65536)); } catch { /* keep the DICOMDIR's description */ }
    signal.throwIfAborted();
    if (!ds) continue;
    s.desc = ds.string('x0008103e') || s.desc;
    seriesLabel(s, T.imgCount(s.instances.length));
    if (!banner) { banner = true; patientBanner(dsMeta(ds, s.instances[0].name)); }
  }
}
function patientBanner(m) {
  bannerMeta = m;
  // patient/scan as prefix, app name + version kept as suffix (standard "Document — App" form)
  $('titleText').textContent = m.patient ? `${m.patient} — ${APP_TITLE}` : APP_TITLE;
  if (frame) render();
}
let bannerMeta = null;

// ---- browse-ready lock + transient toasts ----
let ready = true, toastTimer = 0;
function toast(msg, sticky) {
  const t = $('toast'); if (!t) return;
  t.textContent = msg; t.style.display = 'block';
  clearTimeout(toastTimer);
  if (!sticky) toastTimer = setTimeout(() => { t.style.display = 'none'; }, 1700);
}
// slice browsing is locked until every series preview (left panel) has decoded,
// so scroll input can't queue behind thumbnail decodes and then flush in one
// big unstoppable jump. W/L, pan, zoom and series-switching stay live.
function setBrowseLock(locked) { ready = !locked; const sl = $('slice'); if (sl) sl.disabled = locked; if (locked) toast(T.loadingPreviews, true); }
function biggestSeries() { return series.reduce((a, b) => (b.instances.length > a.instances.length ? b : a), series[0]); }

function dsMeta(ds, name) {
  const num = (t) => { const v = ds.string(t); return v == null ? null : parseFloat(v); };
  return {
    name, seriesUID: ds.string('x0020000e'), seriesNum: num('x00200011'), seriesDesc: ds.string('x0008103e'),
    modality: ds.string('x00080060'), instance: num('x00200013'),
    patient: ds.string('x00100010'), pid: ds.string('x00100020'), dob: ds.string('x00100030'), sex: ds.string('x00100040'),
    study: ds.string('x00081030'), studyDate: ds.string('x00080020'), institution: ds.string('x00080080'),
  };
}
function parseHead(bytes) {
  try { return dicomParser.parseDicom(bytes, { untilTag: 'x7fe00010' }); }
  catch (e) { return e && e.dataSet ? e.dataSet : null; }
}

// the series list entry's text, built from nodes: a series description comes off the CD and must never be markup
function seriesLabel(s, countText) {
  if (!s.el) return;
  const b = document.createElement('b'); b.textContent = `S${s.num ?? '?'} ${s.modality}`;
  s.el.querySelector('.lbl').replaceChildren(b, document.createElement('br'), (s.desc || '').slice(0, 40), document.createElement('br'), countText);
}
function renderSeriesList() {
  const box = $('serieslist'); box.replaceChildren();
  for (const s of series) {
    const d = document.createElement('div');
    d.className = 'ser';
    const c = document.createElement('canvas'); c.width = 48; c.height = 48;
    const lbl = document.createElement('div'); lbl.className = 'lbl';
    d.append(c, lbl);
    d.onclick = () => { void selectSeries(s); };
    s.el = d; box.appendChild(d);
    seriesLabel(s, T.imgCount(s.instances.length));
  }
}

// ---- decode one instance -> {gray canvas, meta} ----
const UNCOMPRESSED = ['1.2.840.10008.1.2', '1.2.840.10008.1.2.1', '1.2.840.10008.1.2.2'];
const JPEG_LOSSLESS = ['1.2.840.10008.1.2.4.70', '1.2.840.10008.1.2.4.57'];
const JPEG_BASELINE = ['1.2.840.10008.1.2.4.50', '1.2.840.10008.1.2.4.51'];
const JPEG_2000 = ['1.2.840.10008.1.2.4.90', '1.2.840.10008.1.2.4.91'];

// JPEG 2000: OpenJPEG WASM (MIT, Open Health Imaging Foundation), lazy-loaded
// on the first J2K slice so non-J2K CDs never pay the ~310 KB download.
let _j2kDecoder = null;
async function j2kDecode(bytes) {
  if (!_j2kDecoder) {
    if (typeof OpenJPEGWASM === 'undefined') {
      await new Promise((ok, err) => {
        const s = document.createElement('script');
        s.src = './openjpegwasm_decode.js';
        s.onload = ok; s.onerror = () => err(new Error('cannot load the JPEG 2000 decoder'));
        document.head.appendChild(s);
      });
    }
    const m = await OpenJPEGWASM({ locateFile: (f) => `./${f}` });
    _j2kDecoder = new m.J2KDecoder();
  }
  // set-buffer + decode + copy-out is synchronous, so one shared decoder is safe
  const enc = _j2kDecoder.getEncodedBuffer(bytes.length);
  enc.set(bytes);
  _j2kDecoder.decode();
  const fi = _j2kDecoder.getFrameInfo();
  return { fi, data: _j2kDecoder.getDecodedBuffer().slice() };   // copy out of the wasm heap
}

// pull one frame's worth of encapsulated bytes: use the Basic Offset Table when
// present, else assume one fragment per frame (the standard layout for RLE and
// the usual one for JPEG); for baseline JPEG without either, scan SOI markers.
function encapFrame(ds, el, f, nf, isJpeg) {
  if (nf <= 1) {
    return el.fragments && el.fragments.length
      ? dicomParser.readEncapsulatedPixelDataFromFragments(ds, el, 0, el.fragments.length)
      : new Uint8Array(ds.byteArray.buffer, ds.byteArray.byteOffset + el.dataOffset, el.length);
  }
  if (el.basicOffsetTable && el.basicOffsetTable.length === nf) return dicomParser.readEncapsulatedImageFrame(ds, el, f);
  if (el.fragments.length === nf) return dicomParser.readEncapsulatedPixelDataFromFragments(ds, el, f, 1);
  if (isJpeg) return dicomParser.readEncapsulatedImageFrame(ds, el, f, dicomParser.createJPEGBasicOffsetTable(ds, el));
  throw new Error(`cannot split ${nf} frames across ${el.fragments.length} fragments`);
}
async function decodeInstance(inst) {
  const bytes = await inst.item.getBytes();
  const ds = dicomParser.parseDicom(bytes);
  const ts = (ds.string('x00020010') || '1.2.840.10008.1.2').trim();
  const rows = ds.uint16('x00280010'), cols = ds.uint16('x00280011');
  const bits = ds.uint16('x00280100'), signed = ds.uint16('x00280103') === 1;
  const samples = ds.uint16('x00280002') || 1;
  const photo = (ds.string('x00280004') || 'MONOCHROME2').trim();
  const nframes = firstNum(ds.string('x00280008')) || 1;
  const f = Math.min(inst.frame || 0, nframes - 1);
  // per-frame delay for cine: FrameTime (ms), else RecommendedDisplayFrameRate
  const fps = firstNum(ds.string('x00082144'));
  const frameTime = firstNum(ds.string('x00181063')) || (fps ? 1000 / fps : null);
  const el = ds.elements.x7fe00010;
  if (!el) throw new Error('no pixel data');
  let px;
  if (UNCOMPRESSED.includes(ts)) {
    const bo = ds.byteArray.buffer, frameLen = rows * cols * samples;
    const off = ds.byteArray.byteOffset + el.dataOffset + f * frameLen * (bits <= 8 ? 1 : 2);
    if (ts.endsWith('.2')) throw new Error('big-endian DICOM not supported yet');
    px = bits <= 8 ? new Uint8Array(bo, off, frameLen)
      : signed ? new Int16Array(bo, off, frameLen) : new Uint16Array(bo, off, frameLen);
  } else if (JPEG_LOSSLESS.includes(ts)) {
    const frame = encapFrame(ds, el, f, nframes, false);
    const out = new jpegLossless.Decoder().decompress(frame.buffer, frame.byteOffset, frame.length);
    px = bits <= 8 ? new Uint8Array(out) : signed ? new Int16Array(out) : new Uint16Array(out);
  } else if (JPEG_2000.includes(ts)) {
    const frame = encapFrame(ds, el, f, nframes, false);
    const { fi, data } = await j2kDecode(frame);
    px = fi.bitsPerSample <= 8 ? new Uint8Array(data.buffer)
      : fi.isSigned ? new Int16Array(data.buffer, 0, rows * cols * samples) : new Uint16Array(data.buffer, 0, rows * cols * samples);
  } else if (ts === '1.2.840.10008.1.2.5') {
    // RLE: exactly one fragment per frame (PS3.5 A.4.2)
    const frame = dicomParser.readEncapsulatedPixelDataFromFragments(ds, el, f, 1);
    const raw = rleDecodeFrame(frame, rows * cols, bits <= 8 ? 1 : 2, samples);
    px = bits <= 8 ? raw : signed ? new Int16Array(raw.buffer) : new Uint16Array(raw.buffer);
  } else if (JPEG_BASELINE.includes(ts)) {
    // ultrasound & co: standard JPEG inside - the browser decodes it natively
    const frame = encapFrame(ds, el, f, nframes, true);
    const bmp = await createImageBitmap(new Blob([frame], { type: 'image/jpeg' }));
    return { bitmap: bmp, rows: bmp.height, cols: bmp.width, samples, photo, slope: 1, icept: 0, wc0: 128, ww0: 256, ts, ds, iop: ds.string('x00200037') || null, ipp: dsNums(ds.string('x00200032'), 3), spacing: spacingOf(ds), nframes, frameTime };
  } else {
    throw new Error(T.tsUnsupported(ts));
  }
  const slope = firstNum(ds.string('x00281053')) ?? 1;
  const icept = firstNum(ds.string('x00281052')) ?? 0;
  let wc = firstNum(ds.string('x00281050')), ww = firstNum(ds.string('x00281051'));
  if (wc == null || ww == null) {
    let mn = Infinity, mx = -Infinity;
    for (let i = 0; i < px.length; i += 7) { const v = px[i]; if (v < mn) mn = v; if (v > mx) mx = v; }
    wc = ((mn + mx) / 2) * slope + icept; ww = Math.max(1, (mx - mn)) * slope;
  }
  // ipp stays when the cache drops ds: the 3D view places and marks a slice by its own position
  return { px, rows, cols, samples, photo, slope, icept, wc0: wc, ww0: ww, ts, ds, iop: ds.string('x00200037') || null, ipp: dsNums(ds.string('x00200032'), 3), spacing: spacingOf(ds), nframes, frameTime };
}
function spacingOf(ds) {
  const v = ds.string('x00280030') || ds.string('x00181164'); // PixelSpacing, else ImagerPixelSpacing
  if (!v) return null;
  const [r, c] = String(v).split('\\').map(parseFloat);
  return Number.isFinite(r) && Number.isFinite(c) ? { r, c } : null;
}

function paint(fr, wc, ww, invert) {
  const off = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(fr.cols, fr.rows) : document.createElement('canvas');
  off.width = fr.cols; off.height = fr.rows;
  const c2 = off.getContext('2d');
  const img = c2.createImageData(fr.cols, fr.rows);
  const d = img.data;
  if (fr.samples === 3) {
    for (let i = 0, p = 0; i < fr.px.length; i += 3, p += 4) { d[p] = fr.px[i]; d[p + 1] = fr.px[i + 1]; d[p + 2] = fr.px[i + 2]; d[p + 3] = 255; }
  } else {
    const lut = makeLut(fr.slope, fr.icept, wc, ww, invert !== (fr.photo === 'MONOCHROME1'));
    for (let i = 0, p = 0; i < fr.px.length; i++, p += 4) { const y = lut(fr.px[i]); d[p] = d[p + 1] = d[p + 2] = y; d[p + 3] = 255; }
  }
  c2.putImageData(img, 0, 0);
  return off;
}

// ---- viewer state ----
// frameOf: the series and index the frame is of (cur / idx move first, the frame follows when decoded)
let frameOf = null;
let frame = null, wc = 0, ww = 1, invert = false, zoom = 1, panX = 0, panY = 0, tool = 'browse', needWL = true;
let rot = 0, flipH = false;                    // quarter-turns CW, mirror left-right
let measure = [], measureKind = 'measure', lastTf = null, lastTap = 0;
// image px <-> screen px through the current pan/zoom/rotate/flip transform
function img2scr(p, t = lastTf) { return imgToScreen(p, t); }
function scr2img(sx, sy) {
  const t = lastTf;
  let x = sx - t.cx, y = sy - t.cy;
  for (let i = 0; i < t.rot; i++) { const nx = y; y = -x; x = nx; }   // undo 90° CW turns
  if (t.flipH) x = -x;
  return { x: x / t.base + t.cols / 2, y: y / t.base + t.rows / 2 };
}
// ---- slice cache + rolling prefetch buffer ----
// Like map-tile prefetch: keep `prefetchN` slices buffered AHEAD in the scroll
// direction (a couple behind too). Fetches run concurrently (capped) and each
// completion tops the buffer back up, so scrolling stays smooth instead of
// blocking one Range request per frame.
const cache = new Map();       // UNIQUE image id (file name) -> frame
const inflight = new Set();    // image ids currently decoding
const unread = new Set();      // ... that did not decode: not asked for ahead again (each failure would ask at once), only when shown
const prefetchN = prefetchDepth(navigator.deviceMemory);   // decode-ahead depth by device class
let lastDir = 1;
const showGate = makeLatestGate();   // latest show() call wins - guards against stale-frame paints
let nameIdx = new Map();       // image id -> index in the CURRENT series
const DL_CONCURRENCY = 3;   // parallel range downloads - shared by prefetch buffer + series previews
// cache is byte-budgeted by device class - a 1.2GB CT CD must not OOM a phone
// renderer ("Aw, Snap"). Cached neighbours keep pixels + precomputed meta only;
// the full dataset (whole file bytes) stays only on the displayed slice (Tags).
const CACHE_BUDGET = cacheByteBudget(navigator.deviceMemory);
function frameBytes(f) { return (f.px ? f.px.byteLength : f.cols * f.rows * 4) + 65536; }
function cachePut(name, v) {
  cache.set(name, v);
  for (const f of cache.values()) { if (f !== frame && f.ds) { delete f.ds; } }
  const sizeOf = (k) => { const f = cache.get(k); return f ? frameBytes(f) : 0; };
  for (const k of evictKeysByBytes([...cache.keys()], (n) => (nameIdx.has(n) ? nameIdx.get(n) : null), idx, sizeOf, CACHE_BUDGET)) {
    const f = cache.get(k);
    if (f !== frame) { if (f && f.bitmap) { f.bitmap.close(); } cache.delete(k); }
  }
  drawBufBar();
}
// decode instance i of the current series, keyed by its unique id (safe against
// series switches - a stale completion just caches under its own id, never the
// wrong slot)
function decodeIntoCache(i) {
  const inst = cur.instances[i], name = inst.name;
  if (cache.has(name) || inflight.has(name) || unread.has(name)) return;
  inflight.add(name);
  void prefetchOne(inst, name);
}
async function prefetchOne(inst, name) {
  try { const f = await decodeInstance(inst); cachePut(name, f); }
  catch { unread.add(name); }   // decoded again when it is shown
  finally { inflight.delete(name); ensurePrefetch(); }
}
function ensurePrefetch() {
  if (!cur) return;
  const n = cur.instances.length;
  for (let k = 1; k <= prefetchN && inflight.size < DL_CONCURRENCY; k++) {
    const j = idx + k * lastDir; if (j >= 0 && j < n) decodeIntoCache(j);
  }
  const b = idx - lastDir; if (inflight.size < DL_CONCURRENCY && b >= 0 && b < n) decodeIntoCache(b);
}

async function selectSeries(s, at = null) {
  stopCine();
  // land mid-stack: slice 1 of a thin-slice reformat is the edge of the volume (near-empty)
  const start = at ?? Math.floor((s.instances.length - 1) / 2);
  if (v3.placeNext && v3.placeNext.s !== s) v3.placeNext = null;   // another series was chosen meanwhile: the place is not of it
  cur = s; idx = start; inflight.clear(); unread.clear(); zoom = 1; panX = panY = 0; rot = 0; flipH = false; $('bFlip').classList.remove('on'); invert = false; needWL = true; lastDir = 1;
  nameIdx = new Map(s.instances.map((it, i) => [it.name, i]));
  series.forEach((x) => x.el && x.el.classList.toggle('on', x === s));
  $('slice').max = s.instances.length - 1; $('slice').value = start;
  v3Sync();
  await show(start);
}
async function show(i) {
  if (!cur) return;
  const n = cur.instances.length;
  if (i < 0 || i > n - 1) toast(`${i < 0 ? T.startReached : T.endReached} · ${n} ${n === 1 ? T.frame : T.frames} · S${cur.num ?? '?'}${cur.desc ? ' ' + cur.desc.slice(0, 22) : ''}`);
  const target = Math.max(0, Math.min(n - 1, i));
  if (target !== idx) lastDir = target > idx ? 1 : -1;
  idx = target;
  measure = [];
  const token = showGate.next();                       // this call supersedes any in-flight show()
  const inst = cur.instances[idx], name = inst.name;
  $('slice').value = idx; $('sliceLbl').textContent = `${idx + 1}/${n}`;
  try {
    let fr = cache.get(name);
    if (!fr) {
      if (source === 'remote') busy(`${T.buffering} ${idx + 1}/${n}...`, null);
      fr = await decodeInstance(inst);
      // a newer show() (or a series switch, which is one) has started - never paint a stale/far-away frame
      if (!showGate.isCurrent(token)) return;
      cachePut(name, fr);
    }
    if (!showGate.isCurrent(token)) return;             // a newer show() is already the current frame
    busy(null);
    frame = fr; frameOf = { s: cur, i: idx };
    // a single multi-frame file (ultrasound/angio clip): expand its frames into
    // virtual instances so the slider, browse drag and cine all just work.
    // ponytail: only the 1-file-series case; a series mixing several multi-frame
    // files still shows each file's frame 1 - expand per-file if that ever shows up.
    if ((fr.nframes || 1) > 1 && cur.instances.length === 1 && !cur.expanded) {
      const inst0 = cur.instances[0];
      cur.instances = Array.from({ length: fr.nframes }, (_, k) => ({ ...inst0, name: `${inst0.name}#${k}`, frame: k }));
      cur.expanded = true;
      cur.frameTimeMs = fr.frameTime || null;
      nameIdx = new Map(cur.instances.map((it, k) => [it.name, k]));
      cachePut(cur.instances[0].name, fr);
      $('slice').max = fr.nframes - 1;
      $('sliceLbl').textContent = `1/${fr.nframes}`;
      seriesLabel(cur, T.framesCount(fr.nframes));
    }
    if (needWL) { wc = fr.wc0; ww = fr.ww0; needWL = false; }
    if (presetSel.value !== '0') { const p = CT_PRESETS[+presetSel.value]; wc = p.wc; ww = p.ww; }
    render();
    ensurePrefetch();
  } catch (e) { if (!showGate.isCurrent(token)) return; busy(null); stat(T.cannotDisplay(e.message)); }
}
// buffered-span indicator under the slice slider (green where cached)
function drawBufBar() {
  const c = $('bufbar'); if (!c || !cur) return;
  const n = cur.instances.length, w = c.clientWidth || 300, h = 4;
  if (c.width !== w) c.width = w; c.height = h;
  const g = c.getContext('2d');
  g.clearRect(0, 0, w, h);
  g.fillStyle = '#2e5c2e'; g.fillRect(0, 0, w, h);
  g.fillStyle = '#5fd15f';
  for (let i = 0; i < n; i++) if (cache.has(cur.instances[i].name)) g.fillRect((i / n) * w, 0, Math.max(1, w / n), h);
  g.fillStyle = '#ffdf60'; const x = (idx / n) * w; g.fillRect(x - 1, 0, 2, h); // current position
}
// size the canvas backing store to device pixels (sharp on hi-DPI / retina and
// after A-/A+ zoom), then work in CSS pixels via the DPR transform
function fitCanvas() {
  const dpr = (window.devicePixelRatio || 1) * ((document.body.style.zoom && parseFloat(document.body.style.zoom) / 100) || 1);
  const w = vp.clientWidth, h = vp.clientHeight;
  if (cv.width !== Math.round(w * dpr) || cv.height !== Math.round(h * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { w, h };
}
function drawEmpty() {
  const { w, h } = fitCanvas();
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
  $('emptyTxt').textContent = T.emptyHint;
  $('emptyWhy').textContent = T.why;
  $('empty').style.display = 'flex'; vp.classList.toggle('start', !cur);   // the start page scrolls under a finger where it is short of room
}
// measure/angle markers + value label, shared by the screen render and PNG export
function drawMeasureOverlay(g, t, w, h) {
  if (!measure.length) { return; }
  g.strokeStyle = '#00e5ff'; g.fillStyle = '#00e5ff'; g.lineWidth = 1.5; g.font = '12px Tahoma';
  const P = measure.map((p) => img2scr(p, t));
  for (const [x, y] of P) { g.beginPath(); g.arc(x, y, 3, 0, 7); g.stroke(); }
  const sp = frame.spacing;
  if (measureKind === 'measure' && P.length === 2) {
    g.beginPath(); g.moveTo(P[0][0], P[0][1]); g.lineTo(P[1][0], P[1][1]); g.stroke();
    const dxi = measure[1].x - measure[0].x, dyi = measure[1].y - measure[0].y;
    const label = sp ? `${Math.hypot(dxi * sp.c, dyi * sp.r).toFixed(1)} mm`
                     : `${Math.hypot(dxi, dyi).toFixed(0)} px (no pixel spacing)`;
    const lp = clampLabel((P[0][0] + P[1][0]) / 2 + 6, (P[0][1] + P[1][1]) / 2 - 6, w, h);
    g.fillText(label, lp.x, lp.y);
  } else if (measureKind === 'angle' && P.length >= 2) {
    g.beginPath(); g.moveTo(P[1][0], P[1][1]); g.lineTo(P[0][0], P[0][1]); g.stroke();
    if (P.length === 3) {
      g.beginPath(); g.moveTo(P[1][0], P[1][1]); g.lineTo(P[2][0], P[2][1]); g.stroke();
      // physical angle at the middle point (pixel spacing corrects non-square pixels)
      const v = (i) => [(measure[i].x - measure[1].x) * (sp ? sp.c : 1), (measure[i].y - measure[1].y) * (sp ? sp.r : 1)];
      const [ax, ay] = v(0), [bx, by] = v(2);
      const deg = Math.acos(Math.max(-1, Math.min(1, (ax * bx + ay * by) / (Math.hypot(ax, ay) * Math.hypot(bx, by) || 1)))) * 180 / Math.PI;
      const la = clampLabel(P[1][0] + 8, P[1][1] - 8, w, h, 50);
      g.fillText(`${deg.toFixed(1)}°`, la.x, la.y);
    }
  }
}
// a ring on the slice view around the aimed or shared point, on the slices that pass through it (screen only: a saved
// image stays the scan's own)
function drawPlaceMark() {
  const q = markOnSlice();
  if (!q) return;
  const [x, y] = img2scr(q);
  for (const [c, lw] of [['rgba(0,0,0,.65)', 4], ['#ffd24a', 1.6]]) {
    ctx.strokeStyle = /** @type {string} */ (c); ctx.lineWidth = /** @type {number} */ (lw);
    ctx.beginPath(); ctx.arc(x, y, 11, 0, 7); ctx.stroke();
  }
}
function render() {
  const { w, h } = fitCanvas();
  ctx.fillStyle = '#000'; ctx.fillRect(0, 0, w, h);
  if (!frame || !cur) { drawEmpty(); return; }   // a slice of the previous CD finishing after a new open: nothing of it is drawn
  $('empty').style.display = 'none'; vp.classList.remove('start');
  const off = frame.bitmap ?? paint(frame, wc, ww, invert);
  // fit against the rotated footprint (90/270 swap width/height)
  const fw = rot % 2 ? frame.rows : frame.cols, fh = rot % 2 ? frame.cols : frame.rows;
  const base = Math.min(w / fw, h / fh) * zoom;
  const dw = frame.cols * base, dh = frame.rows * base;
  const cx = w / 2 + panX, cy = h / 2 + panY;
  lastTf = { base, cx, cy, rot, flipH, cols: frame.cols, rows: frame.rows };
  ctx.imageSmoothingEnabled = frame.bitmap ? true : base < 2;
  ctx.save();
  ctx.translate(cx, cy);
  ctx.rotate(rot * Math.PI / 2);
  if (flipH) ctx.scale(-1, 1);
  ctx.drawImage(off, -dw / 2, -dh / 2, dw, dh);
  ctx.restore();
  drawPlaceMark();
  drawMeasureOverlay(ctx, lastTf, w, h);
  const p = bannerMeta || {};
  $('ovTL').textContent = [p.patient, p.pid && `ID: ${p.pid}`, p.dob && `DOB: ${p.dob}`, p.sex].filter(Boolean).join('\n');
  $('ovTR').textContent = [p.institution, p.study, p.studyDate].filter(Boolean).join('\n');
  $('ovBL').textContent = `S${cur.num ?? '?'} ${cur.modality} ${cur.desc}\nimg ${idx + 1}/${cur.instances.length}  ${frame.cols}x${frame.rows}`;
  $('ovBR').textContent = frame.bitmap ? `zoom ${(zoom * 100).toFixed(0)}%` : `WL ${Math.round(wc)} / WW ${Math.round(ww)}\nzoom ${(zoom * 100).toFixed(0)}%`;
  const rotTxt = `${rot ? ` · rot ${rot * 90}°` : ''}${flipH ? ' · mirrored' : ''}`;
  $('wlz').textContent = (frame.bitmap ? `zoom ${(zoom * 100).toFixed(0)}%` : `WL ${Math.round(wc)} · WW ${Math.round(ww)} · zoom ${(zoom * 100).toFixed(0)}%`) + rotTxt;
  let eo = null;
  // anatomical edge markers are only valid unrotated/unmirrored - hide rather than mislabel
  if (!rot && !flipH) try { if (frame.iop) eo = edgeOrientations(frame.iop.split('\\').map(parseFloat)); } catch {}
  $('edgeT').textContent = eo ? eo.top : ''; $('edgeB').textContent = eo ? eo.bottom : '';
  $('edgeL').textContent = eo ? eo.left : ''; $('edgeR').textContent = eo ? eo.right : '';
  drawBufBar();
  if (v3.grid) v3Draw();
}

// series previews, decoded after the stack is on screen: DL_CONCURRENCY readers over one queue, then the ones
// that failed (a 5G<->wifi switch dropped their fetch) retried with backoff; the open's signal ends it all
async function drawThumb(s) {
  try {
    const fr = await decodeInstance(s.instances[Math.floor(s.instances.length / 2)]);
    if (!s.el || !s.el.isConnected) return true;   // series list was replaced; nothing to draw
    s.el.querySelector('canvas').getContext('2d').drawImage(paint(fr, fr.wc0, fr.ww0, false), 0, 0, 48, 48);
    return true;
  } catch { return false; }
}
async function decodePreviews(signal) {
  const queue = series.slice(); const failed = []; const total = queue.length; let k = 0;
  async function worker() {
    for (;;) {
      const s = queue.shift();
      if (!s) return;
      const ok = await drawThumb(s);
      signal.throwIfAborted();
      if (!ok) failed.push(s);
      toast(`${T.loadingPreviews} ${++k}/${total}`, true);
    }
  }
  await Promise.all(Array.from({ length: DL_CONCURRENCY }, worker));
  for (let attempt = 1; attempt <= 4 && failed.length; attempt++) {
    await sleep(1500 * attempt, signal);
    const batch = failed.splice(0);
    const oks = await Promise.all(batch.map((s) => drawThumb(s)));
    signal.throwIfAborted();
    oks.forEach((ok, i) => { if (!ok) failed.push(batch[i]); });
  }
}

// ---- the 3D panel ----
// One volume of the current series ("This series") or of every series of the scan that can join it ("All series"),
// placed in patient space (vol-logic.js), drawn by one WebGL 2 ray march (vol.js). The build is one loop per volume
// under one AbortController (v3.job): a series switch, a new open, Cancel or the 3D button aborts it. A cancelled
// build keeps what it placed; Continue reads only the slices it had not placed yet.
// both layers start partly see-through: the slice shows inside the 3D at first sight, and the sliders, off their ends,
// say that they move
const V3_OP = 0.7;
const v3 = {
  on: localStorage.getItem('ce_3d') !== '0', src: localStorage.getItem('ce_3d_src') === 'all' ? 'all' : 'this',
  vs: null, glTried: false, job: null, key: null, grid: null, buf: null, stacks: new Map(), set: [], chosen: [], plan: [], placed: null,
  isCT: false, looks: [], look: 0, level: 0, cut: true, raf: 0, dragging: false,
  // one view: the camera turns around a point ahead and swims in, through anything; two layers, the 3D and the current
  // slice's own image inside it, each with its opacity (a tick = 0 % or back to where it was)
  cam: null, glass: null, op3: V3_OP, opS: V3_OP, op3Last: V3_OP, opSLast: V3_OP, sliceKey: null,
  // where two views do not fit: the one asked for, and what is on screen now ('both', '3d', 'slice')
  view: '3d', shown: 'slice', mark: null, placeNext: null, lookNext: null,
  done: 0, skipped: 0, missing: 0, ref: null, otsuT: 64, agreed: new Set(), planBytes: 0, testDelay: 0, range: null, rangeKey: null,
  noGl: false, noStacks: false, msg: null, prog: null, lostMsg: null, fly: null, flyTest: 0, flyPaused: false, detail: null, detailN: 0, camNext: null, detailAsk: null, aimP: null, flyAt: null, flyNote: '',
};
function v3Panel() { return $('vol3d'); }
// the panel's progress and message boxes hold a spec ({ t: string key, a: its arguments, go: the button's key }),
// not text, so a language switch and a restored graphics context can say them again
function v3Text(t, a) { const v = T[t]; return typeof v === 'function' ? v(...(a || [])) : v; }
// the progress text is a live region: it is said again at most twice a second (a screen reader would get every slice)
let v3ProgSaid = 0;
function v3SetProg(spec, frac, force = false) {
  v3.prog = spec ? { ...spec, frac: frac || 0 } : null;
  const p = $('vProg');
  if (!spec) { p.hidden = true; v3PadShow(); return; }
  const now = performance.now(), wasHidden = p.hidden;
  p.hidden = !!v3.msg;   // a message (a graphics reset, a question) has the middle of the panel; the bar comes back after
  $('vCancel').style.display = v3.job ? '' : 'none';   // while the engine's file loads there is no build to stop
  $('vProgBar').style.width = `${Math.round((frac || 0) * 100)}%`;
  if (force || wasHidden || now - v3ProgSaid >= 500) { $('vProgTxt').textContent = v3Text(spec.t, spec.a); v3ProgSaid = now; }
  v3PadShow();
}
// the move pad steps aside while the panel says something (it would cover the end of the text)
function v3PadShow() {
  const talk = !$('vProg').hidden || !$('vMsg').hidden;
  $('vPad').hidden = talk;
  v3Panel().classList.toggle('talk', talk);   // a short panel's info steps aside for the progress or the message
}
function v3SetMsg(spec) {
  // while the graphics are lost that stays said; what else the panel would say waits for the restore
  if (v3.vs && v3.vs.lost && !(spec && spec.t === 'v3Lost')) { v3.lostMsg = spec; spec = { t: 'v3Lost' }; }
  v3.msg = spec;
  const m = $('vMsg');
  if (!spec) { m.hidden = true; if (v3.prog) $('vProg').hidden = false; v3PadShow(); return; }
  $('vProg').hidden = true;
  m.hidden = false; $('vMsgTxt').textContent = v3Text(spec.t, spec.a);
  $('vGo').hidden = !spec.go; if (spec.go) $('vGo').textContent = v3Text(spec.go);
  v3PadShow();
}
// the series index of the current series, its stack (header numbers of its first and last slice, read once)
function seriesIndex(s) { return series.indexOf(s); }
async function headOf(inst) {
  // 16 KB holds the position tags of nearly every file; the rare longer header gets a second, 64 KB read
  let ds = parseHead(await inst.item.getBytes(16384));
  if (!ds || !ds.string('x00200032')) ds = parseHead(await inst.item.getBytes(65536));
  if (!ds) return null;
  return {
    iop: dsNums(ds.string('x00200037'), 6), ipp: dsNums(ds.string('x00200032'), 3), spacing: spacingOf(ds),
    thickness: firstNum(ds.string('x00180050')), cols: ds.uint16('x00280011'), rows: ds.uint16('x00280010'),
    frameUID: ds.string('x00200052') || null, modality: (ds.string('x00080060') || '').trim(),
    samples: ds.uint16('x00280002') || 1, frames: firstNum(ds.string('x00280008')) || 1,
  };
}
async function stackOf(k, signal) {
  if (v3.stacks.has(k)) return v3.stacks.get(k);
  const s = series[k];
  let st = null;
  if (s.instances.length >= 2 && !s.expanded) {
    const n = s.instances.length, at = (i) => headOf(s.instances[i]);
    // the ends, and their neighbours: a series whose slices do not advance evenly is no stack (vol-logic stackInfo)
    try { st = stackInfo(await at(0), await at(n - 1), n, n >= 4 ? await at(1) : null, n >= 4 ? await at(n - 2) : null); }
    catch (e) { if (isAbort(e)) throw e; st = null; }
    signal.throwIfAborted();
    if (st && st.uneven && source === 'remote' && !v3.agreed.has(`pos:${k}`)) {
      // over HTTP every slice's header costs a read: asked first (v3Run), not stored, read after a yes
      signal.throwIfAborted();
      return { ...st, needsPositions: true };
    }
    if (readAllPositions(st, source === 'remote')) {
      // every slice's position first (index first, the pixels later): from a local file always, over HTTP for an
      // uneven stack after a yes - spacing that changes mid-series and missing slices are seen only this way
      const ipps = new Array(n).fill(null), queue = [...Array(n).keys()];
      let got = 0;
      async function reader() {
        for (;;) {
          const i = queue.shift();
          if (i === undefined) return;
          let h = null;
          try { h = await at(i); } catch (e) { if (isAbort(e)) throw e; }
          signal.throwIfAborted();
          ipps[i] = h && h.ipp;
          if (++got % 8 === 0) v3SetProg({ t: 'v3Positions', a: [got, n] }, got / n);
        }
      }
      await Promise.all([reader(), reader(), reader()]);
      signal.throwIfAborted();
      st = withPositions(st, ipps, s.instances.map((x) => x.instance));
    }
  }
  signal.throwIfAborted();
  v3.stacks.set(k, st);
  return st;
}
function v3Free() {
  v3FlyStop();
  v3.detailAsk = null;
  if (v3.job) { v3.job.abort(); v3.job = null; }
  if (v3.vs) volFree(v3.vs);
  volumeFree(v3.buf);
  v3.sliceKey = null;
  v3.key = null; v3.grid = null; v3.buf = null; v3.plan = []; v3.placed = null; v3.set = []; v3.done = 0; v3.skipped = 0; v3.range = null; v3.rangeKey = null;
  v3SetProg(null); v3SetMsg(null); $('vInfo').textContent = ''; $('vInfo').classList.remove('hasnote'); $('vAxes').replaceChildren();
}
// a new open: everything about the old scan goes
function v3Reset() { v3Free(); v3.detail = null; v3.camNext = null; v3.detailAsk = null; v3DetailButton(); v3.stacks = new Map(); v3.cam = null; v3.agreed = new Set(); v3.noStacks = false; v3.mark = null; v3.placeNext = null; v3.lookNext = null;
  v3.src = localStorage.getItem('ce_3d_src') === 'all' ? 'all' : 'this'; $('vSrc').value = v3.src;   // a link's This / All was for its scan
  v3Show(); }
// why the 3D view cannot be had at all here (no WebAssembly, no WebGL 2, or a CD without a single stack), else null
function v3Unavailable() {
  const e = engineState();
  return e === 'none' ? 'v3NoEngine' : e === 'nofile' ? 'v3NoEngineFile' : v3.noGl ? 'v3NoWebgl' : v3.noStacks ? 'v3NoStackAny' : null;
}
// the engine's file, asked for once the page is up and the 3D is wanted; the panel says so until it is there
async function v3Engine() {
  if (engineState() !== 'idle') return;
  await engineLoad();
  if (v3.job) return;
  v3SetProg(null);   // the wait is said no longer: the build says its own
  v3Sync();
}
function v3Show() {
  const na = v3Unavailable();
  const vis = v3.on && !!cur && !na;
  // the panel never takes the slice view's room for nothing: hidden when there is nothing it could show
  v3Panel().hidden = !vis;
  v3Layout();
  $('b3d').classList.toggle('on', v3.on && !na);
  $('b3d').classList.toggle('na', !!na);
  $('b3d').setAttribute('aria-pressed', String(v3.on && !na));
  $('b3d').title = na ? v3Text(na) : T.v3Title;
  if (!vis) $('vAxes').replaceChildren();
  return vis;
}
// a volume's key without its detail box
function v3Base(key) { return key ? key.split('|')[0] : key; }
// what the panel should hold now; start a build when that changed
function v3Sync() {
  if (v3.on && !v3.vs && !v3.glTried) {
    v3.glTried = true;
    try { v3.vs = volCreate($('vcv'), v3GlLost); } catch { v3.vs = null; }
    v3.noGl = !v3.vs;
  }
  if (v3.on) void v3Engine();
  if (!v3Show()) { if (v3.job) { v3.job.abort(); v3.job = null; } return; }
  if (engineState() !== 'ready') { v3SetProg({ t: 'v3Preparing' }, 0); return; }
  const k = seriesIndex(cur);
  // "All series" keeps its volume while the current series is in it (or is no stack, a topogram, beside a built
  // volume); a stack outside it, of this scan or another, builds anew with it as the reference
  const keepAll = v3.src === 'all' && v3.key && v3.key.startsWith('all:') && v3.set.length > 0 && (v3.set.includes(k) || (v3.stacks.has(k) && !v3.stacks.get(k)));
  const base = keepAll ? v3Base(v3.key) : `${v3.src}:${k}`;
  // a detail box belongs to the volume it was chosen in: another series or source builds the whole again
  if (v3.detail && v3.detail.base !== base) { v3.detail = null; v3DetailButton(); }
  const key = v3.detail ? `${base}|d${v3.detail.n}` : base;
  if (key === v3.key) { v3Draw(); return; }
  v3Free();
  v3.key = key;
  // a kept "All series" volume (a clip or topogram on view) builds again around its own reference series
  v3Start(keepAll ? v3.ref : k, v3.src === 'all');
}
function v3Start(k, all) {
  const ac = new AbortController(); v3.job = ac;
  void v3Run(k, all, ac);
}
async function v3Run(k, all, ac) {
  const signal = ac.signal;
  try {
    v3SetMsg(null); v3SetProg({ t: 'v3Preparing' }, 0);
    const ref = await stackOf(k, signal);
    signal.throwIfAborted();
    if (ref && ref.needsPositions) {
      v3SetProg(null);
      v3SetMsg({ t: 'v3RemotePositions', a: [ref.n, Math.max(1, Math.round((ref.n * 16384) / 1048576))], go: 'v3Build', pos: k });
      return;
    }
    if (!ref) {
      // is there a stack anywhere on this CD? If not, the panel steps aside instead of asking for one
      for (let j = 0; j < series.length; j++) await stackOf(j, signal);
      signal.throwIfAborted();
      v3SetProg(null);
      if (series.every((_, j) => !v3.stacks.get(j))) { v3.noStacks = true; v3Show(); render(); return; }
      v3Layout();   // one view at a time: its picture shows
      v3SetMsg({ t: 'v3NoStack' });
      return;
    }
    v3.isCT = (ref.modality || series[k].modality) === 'CT';
    if (all) {
      for (let j = 0; j < series.length; j++) await stackOf(j, signal);
      signal.throwIfAborted();
    }
    // an uneven series of another stack, over HTTP, not read yet: it stays out of "All series" (no surprise reads)
    const stacks = series.map((_, j) => { const x = v3.stacks.get(j); return x && !x.needsPositions ? x : null; });
    v3.set = all ? mergeSet(stacks, k, v3.isCT) : [k];
    v3.ref = k;
    const budget = volumeBudget(navigator.deviceMemory), set = v3.set.map((j) => stacks[j]);
    v3PlaceIn(set, budget);
    v3.grid = v3.detail ? planGridIn(set, budget, v3.detail) : null;
    if (v3.detail && !v3.grid) { v3.detail = null; v3.key = v3Base(v3.key); v3DetailButton(); toast(T.v3DetailMiss); }
    if (!v3.grid) v3.grid = planGrid(set, budget);
    // a new volume: the eye starts outside with all of it in sight (Detail here on / off: from where it looked)
    v3.cam = v3.camNext && v3.camNext.p ? v3PlaceCam(v3.camNext.yaw, v3.camNext.pitch, v3.camNext.p, v3.camNext.eye) : v3.camNext ? camAim(v3.grid, v3.camNext.yaw, v3.camNext.pitch, v3.camNext.target, v3.camNext.eye) : camDefault(v3.grid, DEFAULT_VIEW);
    // a Detail box built around a point keeps it as the aim (Fly down goes there) until the eye moves
    v3.aimP = v3.camNext && v3.camNext.target ? { p: v3.camNext.p || v3.camNext.target, cam: v3.cam, press: !!v3.camNext.p && !v3.detail } : null;
    v3.camNext = null;
    if (v3.mark && v3.mark.early && v3.set.includes(seriesIndex(v3.mark.s)) && !v3.aimP) {
      v3.cam = camAim(v3.grid, DEFAULT_VIEW.yaw, DEFAULT_VIEW.pitch, v3.mark.p); v3.aimP = { p: v3.mark.p, cam: v3.cam, press: true };
      v3.mark.early = false;
    }
    v3.chosen = v3.set.map((j) => chooseSlices(v3.grid, stacks[j]));
    v3.plan = buildPlan(v3.chosen.map((c) => c.list));
    v3.placed = new Uint8Array(v3.plan.length);
    v3.done = 0; v3.skipped = 0;
    volumeFree(v3.buf);   // the engine holds volumes until freed (a later rebuild of the same key)
    v3.buf = volumeBuffers(v3.grid.dims);
    volAlloc(v3.vs, v3.grid.dims, v3.buf);
    v3SetInfo();
    // over HTTP, ask before reading: every volume once (a yes is for this volume, not for the next series)
    const bytes = v3.plan.reduce((a, e) => a + (series[v3.set[e.s]].instances[e.i].item.usize || 0), 0);
    v3.planBytes = bytes;
    if (source === 'remote' && !v3.agreed.has(v3.key)) {
      v3SetProg(null);
      v3SetMsg({ t: 'v3Remote', a: [v3.plan.length, Math.max(1, Math.round(bytes / 1048576))], go: 'v3Build' });
      return;
    }
    await v3Fill(ac);
  } catch (e) {
    if (isAbort(e)) return;
    // the engine went down with the volume: what is on view would be a picture without its numbers
    if (v3.buf && !volumeLive(v3.buf)) { const key = v3.key; v3Free(); v3.key = key; }
    v3SetProg(null); v3SetMsg({ t: 'v3Failed', a: [e.message] });
  } finally { if (v3.job === ac) v3.job = null; }
}
// place every planned slice not placed yet: two readers over one queue, coarse to fine
async function v3Fill(ac) {
  const signal = ac.signal;
  // the stored range: fixed on a CT, else the window of the reference series' middle slice (an end slice can be
  // all noise: its range would saturate every tissue)
  if (!v3.plan.some((_, j) => !v3.placed[j])) { v3Finish(); return; }
  if (!v3.range || v3.rangeKey !== v3.key) {
    let r = storeRange(true);
    if (!v3.isCT) {
      const fr = await v3Decode({ s: 0, i: Math.floor(series[v3.set[0]].instances.length / 2) });
      signal.throwIfAborted();
      r = storeRange(false, fr && fr.wc0, fr && fr.ww0);
      if (fr && fr.px) v3.otsuT = otsu(frameHistogram(fr.px, fr.slope, fr.icept, r));
    }
    v3.range = r; v3.rangeKey = v3.key;
    v3SetLooks();
  }
  const queue = v3.plan.map((e, j) => j).filter((j) => !v3.placed[j]);
  v3.missing = 0;
  const total = v3.plan.length;
  let dz0 = Infinity, dz1 = -Infinity, lastSync = 0;
  const flush = () => {
    if (dz1 > dz0) volSync(v3.vs, dz0, dz1);
    dz0 = Infinity; dz1 = -Infinity; lastSync = performance.now();
    v3Draw();
  };
  v3SetProg({ t: 'v3Building', a: [v3.done, total] }, v3.done / total);
  async function reader() {
    for (;;) {
      const j = queue.shift();
      if (j === undefined) return;
      const e = v3.plan[j];
      const fr = await v3Decode(e);
      signal.throwIfAborted();
      if (v3.testDelay) await sleep(v3.testDelay, signal);   // ?test only: a slow device or link
      if (fr === null) { v3.missing++; continue; }          // a read that failed: left for Continue (retry)
      const st = v3.stacks.get(v3.set[e.s]);
      if (fr && fr.px && fr.samples === 1 && fr.cols === st.cols && fr.rows === st.rows) {
        const pos = fr.ipp || slicePos(st, e.i);
        const slab = slabOf(v3.chosen[e.s], e.j, e.reach, v3.grid.voxel);
        const z = placeSlice(v3.grid, v3.buf, st, pos, fr.px, fr.slope, fr.icept, v3.range, slab.half, v3.isCT ? CT_PAD : -Infinity, slab.final);
        if (z) { dz0 = Math.min(dz0, z[0]); dz1 = Math.max(dz1, z[1]); }
      } else {
        v3.skipped++;
      }
      v3.placed[j] = 1;
      v3.done++;
      v3SetProg({ t: 'v3Building', a: [v3.done, total] }, v3.done / total);
      if (performance.now() - lastSync > 250) flush();
    }
  }
  try { await Promise.all([reader(), reader()]); }
  catch (e) {
    flush();   // a cancelled build keeps what it placed: the last layers still go to the GPU
    throw e;
  }
  signal.throwIfAborted();
  if (v3.missing) {
    // reads failed (a dropped connection): what is in stays, and the panel offers to read the rest again
    flush();
    v3SetProg(null);
    v3SetMsg({ t: 'v3Missing', a: [v3.missing], go: 'v3Retry' });
    return;
  }
  // every slice is in: what only a coarse stand-in reached goes back to "no data"
  if (finishVolume(v3.buf)) { dz0 = 0; dz1 = v3.grid.dims.nz; }
  flush();
  v3Finish();
}
async function v3Decode(e) {
  const inst = series[v3.set[e.s]].instances[e.i];
  const hit = cache.get(inst.name);
  if (hit) return hit;
  try { return await decodeInstance(inst); }
  catch (err) { if (isAbort(err)) throw err; return null; }
}
function v3Finish() {
  // a Detail question asked while the whole scan built stays to be answered
  v3SetProg(null); if (!(v3.msg && v3.msg.detail)) v3SetMsg(null);
  v3SetInfo();
  v3Draw();
}
// what the eye's place means, for as long as it is so: the scan out of the picture (after a flight, a long swim), a
// flight going on or paused, where the chosen point is
function v3FlyNotes() {
  const a = v3.flyAt;
  const c = $('vcv'), w = c.clientWidth, h = c.clientHeight;
  const lost = v3.cam && v3.grid && v3.done && volumeLive(v3.buf) && w && h && !camSees(v3.grid, v3.cam, viewHalf(w / h, 1)) ? T.v3OutOfSight : '';
  if (!v3Aside()) return [lost];
  const at = a && a.passed && v3.flyPaused && v3AimLive() ? T.v3FlyHere(Math.round(v3.cam.dist))
    : a && !a.passed && a.shown !== null ? (a.shown < 0 ? T.v3FlyAbove(-a.shown) : T.v3FlyBelow(a.shown)) : '';
  return [lost, at, v3.flyPaused ? T.v3FlyPausedNote : T.v3FlyAsideNote];
}
// what the info box says that a move of the eye can change
// the box ends above the centre mark; when not all of it fits, the series lines go, not half a line of what matters
function v3InfoFit() {
  const e = $('vInfo');
  e.classList.remove('full');
  if (e.scrollHeight > e.clientHeight + 1) e.classList.add('full');
}
function v3NoteKey() { return `${v3AimLive() ? v3.aimP.p.join() : ''};${v3FlyNotes().join()}`; }
function v3SetInfo() {
  // (also while a new open has emptied the series list and the old volume is not freed yet)
  if (!v3.grid || !series[v3.ref]) { $('vInfo').textContent = ''; $('vInfo').classList.remove('hasnote'); return; }
  const d = v3.grid.dims, s = series[v3.ref];
  const head = v3.set.length > 1 ? T.v3Joined(v3.set.length) : `S${s.num ?? '?'} ${s.modality} ${(s.desc || '').slice(0, 28)}`;
  const ref = v3.stacks.get(v3.ref);
  // the flight's first: what a phone's short panel has no room for is cut from the end
  const guess = !!ref && !!ref.gapGuessed;
  const notes = [...v3FlyNotes(), guess ? T.v3GapGuess : '', v3.skipped ? T.v3Skipped(v3.skipped) : '', ref && !ref.oriented ? T.v3NoOrient : '', v3.key && v3.key.startsWith('all:') && v3.set.length === 1 ? T.v3OnlyOne : '',
    v3.detail ? T.v3DetailOn(Math.round(2 * v3.detail.half)) : ''].filter(Boolean);
  v3.flyNote = v3NoteKey();
  // the voxel's coarse side too: across a slice (in-plane) and between slices - the finest alone flatters the volume
  const [vx, vy, vz] = v3.grid.vox;
  // the series lines step aside in a panel too short for them and the move pad; the notes (what the picture lacks) stay
  const ih = document.createElement('span'); ih.className = 'ih';
  ih.textContent = `${head}\n${d.nx}x${d.ny}x${d.nz} · ${T.v3Voxel(Math.max(vx, vy).toFixed(2), guess ? null : vz.toFixed(2))}${notes.length ? '\n' : ''}`;
  const pt = document.createElement('span'); pt.textContent = v3AimLive() ? `${T.plPoint(pointWords(v3.aimP.p, !(ref && ref.oriented)))}\n` : '';
  const nt = document.createElement('span'); nt.id = 'vNotes'; nt.textContent = notes.join('\n');
  $('vInfo').replaceChildren(pt, ih, nt);
  $('vInfo').classList.toggle('hasnote', notes.length > 0);
  v3InfoFit();
  v3HintPlace();
}
function v3SetLooks() {
  const prev = v3.looks[v3.look] && v3.looks[v3.look].key;
  v3.glass = seeThrough(v3.isCT, v3.otsuT);
  v3.looks = [v3.glass.look, ...looks(v3.isCT, v3.otsuT)];
  const want = v3.lookNext, asked = want ? v3.looks.findIndex((l) => l.key === want.look) : -1;
  v3.lookNext = null;
  const keep = asked >= 0 ? asked : v3.looks.findIndex((l) => l.key === prev);
  const sel = $('vLook');
  sel.replaceChildren(...v3.looks.map((l, j) => new Option(T.v3Look[l.key], String(j))));
  v3.look = keep >= 0 ? keep : 0;
  sel.value = String(v3.look);
  if (keep < 0 || asked >= 0) v3.level = v3.looks[v3.look].level;
  if (want && asked >= 0 && want.level !== null) {
    const r = levelRange(v3.looks[asked].kind, v3.isCT);
    v3.level = Math.max(r.min, Math.min(r.max, want.level));
  }
  v3SetLevelUi();
}
function v3SetLevelUi() {
  const l = v3.looks[v3.look]; if (!l) return;
  const r = levelRange(l.kind, v3.isCT);
  const name = l.kind === 'surface' ? T.v3LevelSurface : l.kind === 'glass' ? T.v3LevelLayers : T.v3LevelBright;
  $('vCut').hidden = l.kind !== 'surface';   // the cut takes away a surface's front; the other looks have none
  $('vLevelName').textContent = name;
  $('vLevel').setAttribute('aria-label', name);
  $('vLevel').setAttribute('aria-valuetext', levelText(l.kind, v3.isCT, v3.level));
  $('vLevel').value = String(Math.round(((v3.level - r.min) / (r.max - r.min)) * 1000));
  $('vLevelTxt').textContent = levelText(l.kind, v3.isCT, v3.level);
}
function v3GlLost(lost) {
  if (lost) { if (!(v3.msg && v3.msg.t === 'v3Lost')) v3.lostMsg = v3.msg; v3SetMsg({ t: 'v3Lost' }); return; }
  if (v3.grid && v3.buf) volAlloc(v3.vs, v3.grid.dims, v3.buf);
  v3SetMsg(v3.lostMsg); v3.lostMsg = null;   // what the panel said before the reset (a stopped build, a clip...)
  v3Draw();
}
// the current 2D slice as a plane in the volume (null when the current series is not a stack)
function v3Plane() {
  const k = seriesIndex(cur), st = v3.stacks.get(k);
  if (!st || !v3.grid || !v3.set.includes(k)) return null;
  return slicePlaneEye(v3.grid, (frameIsCurrent() && frame.ipp) || slicePos(st, idx), st.N, v3.cam ? v3.cam.pos : v3.grid.center);
}
function v3Draw() {
  if (v3.raf) return;
  v3.raf = requestAnimationFrame(() => { v3.raf = 0; v3Paint(); });
}
const V3_COLOR = { skin: [0.93, 0.78, 0.68], bone: [0.96, 0.94, 0.86], surface: [0.86, 0.83, 0.80] };
const KIND = { surface: 0, mip: 1, xray: 2, glass: 3 };
// the projections' window over the stored range: the slice view's (a bitmap frame has none)
function v3Win(r) {
  const lo = frame && !frame.bitmap ? toNorm(wc - ww / 2, r) : 0, hi = frame && !frame.bitmap ? toNorm(wc + ww / 2, r) : 1;
  return [lo, Math.max(hi, lo + 1e-3)];
}
// the view the picture and the tap share
function v3Ray(w, h) {
  if (!v3.cam) v3.cam = camDefault(v3.grid, DEFAULT_VIEW);
  return { A: camMatrix(v3.grid, v3.cam), half: viewHalf(w / h, 1), persp: SWIM_PERSP };
}
// is the frame the one of the current series and index? (between a step and its decode, it is the one before)
function frameIsCurrent() { return !!frame && !!frameOf && frameOf.s === cur && frameOf.i === idx; }
const frameIds = new WeakMap();
let frameIdNext = 1;
function frameId(fr) { if (!frameIds.has(fr)) frameIds.set(fr, frameIdNext++); return frameIds.get(fr); }
// the slice layer: the current slice's image as the slice view draws it (window, invert), placed where it lies; none
// until the frame of the current slice is decoded (never the one before at the new place)
// during a flight the slice layer and the cut step aside: the eye flies beside or through the current slice (an upright
// slice is a wall along the way, the cut takes away the eye's own side); both come back when it ends
function v3Aside() { return !!v3.fly || v3.flyPaused; }   // flying, or paused on the way: until Reset view
function v3SliceA() { return v3Aside() ? 0 : v3.opS; }
function v3CutOn(l, pl) { return v3.cut && !v3Aside() && !!pl && l.kind === 'surface' && planeMeetsBox(pl); }
function v3SliceLayer(pl) {
  const st = cur && v3.stacks.get(seriesIndex(cur));
  if (!pl || !frameIsCurrent() || !st || !(v3SliceA() > 0)) return null;
  const key = `${frameId(frame)}:${wc}:${ww}:${invert}`;
  if (key !== v3.sliceKey) { v3.sliceKey = key; volSlice(v3.vs, frame.bitmap ?? paint(frame, wc, ww, invert)); }
  return sliceMap(v3.grid, frame.ipp || slicePos(st, idx), st.X, st.Y, st.dc, st.dr, frame.cols || st.cols, frame.rows || st.rows);
}
// the levels a look marches to: a surface's own, or the see-through layers (skin, then bone on a CT)
function v3Levels(l) {
  if (l.kind !== 'glass') return { level: v3.level, level2: null };
  const lv = v3.glass.levels;
  return { level: lv[0], level2: lv.length > 1 ? lv[1] : null };
}
function v3Paint() {
  if (!v3.vs || !v3.grid || v3Panel().hidden || !v3.looks.length) return;
  const c = $('vcv'), w = c.clientWidth, h = c.clientHeight;
  if (!w || !h) return;
  const dpr = (window.devicePixelRatio || 1) * ((document.body.style.zoom && parseFloat(document.body.style.zoom) / 100) || 1);
  volFit(v3.vs, w, h, dpr, (navigator.deviceMemory || 4) <= 4 ? 420000 : 900000);
  if (v3NoteKey() !== v3.flyNote) v3SetInfo();   // the eye moved off the point, or the scan out of the picture
  // the aim: the centre of the picture, what Detail here and Fly down go for (with something drawn to aim at)
  $('vAim').hidden = !(v3.done > 0 && v3.op3 > 0);
  $('vAim').style.top = `${c.offsetTop + h / 2}px`;
  // the info lines stop above the mark (a phone's short panel: they would lie over what the mark is on)
  $('vol3d').style.setProperty('--aimtop', `${c.offsetTop + h / 2 - 9}px`);
  const l = v3.looks[v3.look], g = v3.grid, r = v3.range || storeRange(true);
  const pl = v3Plane(), ray = v3Ray(w, h), lv = v3Levels(l), sm = v3SliceLayer(pl);
  const [lo, hi] = v3Win(r);
  const ga = l.kind === 'glass' ? v3.glass.alphas.map((a) => glassAlpha(a, v3.level)) : [0, 0];
  volDraw(v3.vs, {
    A: ray.A, half: ray.half, persp: ray.persp, kind: KIND[l.kind], level: lv.level,
    level2: lv.level2 ?? -1, alpha: [ga[0], ga[1] || 0], color2: V3_COLOR.bone, a3: v3.op3, sliceMap: sm, sliceA: v3SliceA(),
    plane: pl || { n: [0, 0, 1], c: -10 }, cut: v3CutOn(l, pl),
    face: v3.isCT ? toNorm(-500, r) : Math.max(8, v3.otsuT * 0.6) / 255,
    step: (g.voxel / g.radius) * (v3.dragging || v3.job ? 1.6 : 0.7),   // coarser while it moves or builds (a phone's GPU)
    color: l.kind === 'glass' ? (v3.isCT ? V3_COLOR.skin : V3_COLOR.surface) : V3_COLOR[l.key] || V3_COLOR.surface,
    win: [lo, hi], air: toNorm(-1000, r), mmPerUnit: g.radius, huSpan: r.hi - r.lo,
  });
  // orientation letters on a ring round the picture's centre (where the directions meet); a letter the ring would put
  // under the control row that a short panel has on top is held just below it
  const top = v3Panel().classList.contains('tight') ? $('vCtl').offsetHeight : 0;
  const R = Math.max(20, Math.min(w / 2, h / 2) - 16), cy = h / 2;
  const ref = v3.stacks.get(v3.ref);
  const inside = camInside(g, v3.cam);
  $('vWhere').textContent = inside ? T.v3InsideNow : '';
  $('vAxes').replaceChildren(...(ref && ref.oriented ? axisLabels({ yaw: v3.cam.yaw, pitch: v3.cam.pitch, zoom: 1 }) : []).filter((a) => a.show).map((a) => {
    const sp = document.createElement('span'); sp.textContent = a.t; sp.className = a.front ? '' : 'back';
    sp.style.left = `${w / 2 + a.x * R}px`; sp.style.top = `${Math.min(h - 10, Math.max(top + 10, cy - a.y * R))}px`;
    return sp;
  }));
}
// input: drag turns, two fingers / wheel zoom, a tap goes to the slice under the finger, a double tap resets
const v3pts = new Map();
let v3pinch = 0, v3down = null, v3lastTap = 0, v3mid = null;
// the swimming eye moves along its own axes, in the scan's radius
function v3Swim(right, up, fwd) {
  if (!v3.grid || !v3.cam) return;
  if (!v3.fly) $('vHint').hidden = true;   // used: the hint has done its job (a flight hid it at its start)
  v3.cam = camMove(v3.grid, v3.cam, right, up, fwd);
  v3FlyAtStep();
  v3Draw();
}
// after every move of the eye while a chosen point waits (flying or paused): the line under the info says how far
// below the eye it is; once the turning point reaches its height the flight pauses there, saying where it is
function v3FlyAtStep() {
  const a = v3.flyAt;
  if (!a || a.passed || !v3.cam || !v3.grid) return;
  const P = a.p, c = v3.cam, e = c.pos, t = c.target;
  if (t[2] - P[2] > 0) {
    const below = Math.round(e[2] - P[2]);
    if (below !== a.shown) { a.shown = below; v3SetInfo(); }
    return;
  }
  a.passed = true;
  // where the point is from the eye: along the line it looks, and how far off that line
  const f = [t[0] - e[0], t[1] - e[1], t[2] - e[2]], fl = Math.hypot(...f) || 1, u = f.map((v) => v / fl);
  const d = [P[0] - e[0], P[1] - e[1], P[2] - e[2]], along = d[0] * u[0] + d[1] * u[1] + d[2] * u[2];
  const off = Math.hypot(d[0] - u[0] * along, d[1] - u[1] * along, d[2] - u[2] * along);
  let say;
  if (along <= 0) say = T.v3FlyPassed;
  else if (off <= Math.max(1, 1.5 * v3.grid.voxel)) {
    // the turning point onto the point (on the line the eye looks along): a drag looks around it
    v3.cam = { ...c, target: e.map((v, k) => v + u[k] * along), dist: along };
    v3.aimP = { p: P, cam: v3.cam, press: a.press };   // under the mark: still what Detail here goes for
    say = T.v3FlyAtPoint;
  } else say = T.v3FlyBeside(Math.round(off));
  if (v3.fly) { v3.fly.abort(); v3.fly = null; v3.flyPaused = true; v3FlyButton(); } else v3SetInfo();
  toast(say);
}
function v3Home() {
  v3FlyStop();
  if (!v3.grid) return;
  v3.cam = camDefault(v3.grid, DEFAULT_VIEW);
  v3Draw();
}
$('vcv').addEventListener('pointerdown', (e) => {
  // a new press ends a tap still waiting (it would go to a slice of the scan as it is after this drag); a second tap of a
  // double tap still finds v3lastTap
  if (v3tapWait) { v3tapWait.abort(); v3tapWait = null; }
  $('vcv').setPointerCapture(e.pointerId);
  v3pts.set(e.pointerId, { x: e.clientX, y: e.clientY });
  if (v3pts.size === 1) v3down = { x: e.clientX, y: e.clientY, t: performance.now(), moved: 0 };
  if (v3pts.size === 2) { const [a, b] = [...v3pts.values()]; v3pinch = Math.hypot(a.x - b.x, a.y - b.y); v3mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }; if (v3down) v3down.moved = 99; }
  $('vHint').hidden = true;
});
$('vcv').addEventListener('pointermove', (e) => {
  const p = v3pts.get(e.pointerId); if (!p) return;
  const dx = e.clientX - p.x, dy = e.clientY - p.y;
  p.x = e.clientX; p.y = e.clientY;
  if (v3pts.size === 2) {
    const [a, b] = [...v3pts.values()]; const d = Math.hypot(a.x - b.x, a.y - b.y);
    const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 }, hgt = $('vcv').clientHeight || 1;
    if (v3.cam) {
      // two fingers: spread to swim in, pinch to swim back, move them together to move it up / down / sideways
      const fwd = v3pinch ? Math.log(d / v3pinch) * 0.9 : 0;
      const m = v3mid || mid;
      v3.cam = camMove(v3.grid, v3.cam, -((mid.x - m.x) / hgt) * 1.6, ((mid.y - m.y) / hgt) * 1.6, fwd);
      v3FlyAtStep();
    }
    v3pinch = d; v3mid = mid; v3Draw(); return;
  }
  if (v3down) v3down.moved += Math.abs(dx) + Math.abs(dy);
  v3.dragging = true;
  if (v3.cam) { v3.cam = camTurn(v3.cam, dx * 0.008, dy * 0.008); v3FlyAtStep(); }   // the scan turns with the finger
  v3Draw();
});
function v3Up(e) {
  v3pts.delete(e.pointerId);
  if (v3pts.size) return;
  v3.dragging = false; v3pinch = 0; v3mid = null; v3Draw();
  const d = v3down; v3down = null;
  if (!d || !isTap(performance.now() - d.t, d.moved)) return;
  const now = performance.now();
  if (v3tapWait) { v3tapWait.abort(); v3tapWait = null; }
  if (now - v3lastTap < 350) { v3lastTap = 0; v3Home(); return; }
  v3lastTap = now;
  // a tap goes to its slice only once no second tap followed (a double tap only resets the view)
  const ac = new AbortController(); v3tapWait = ac;
  void v3TapLater(e.clientX, e.clientY, ac.signal);
}
let v3tapWait = null;
async function v3TapLater(x, y, signal) {
  try { await sleep(350, signal); } catch { return; }
  if (signal.aborted) return;
  v3tapWait = null;
  await v3Tap(x, y);
}
$('vcv').addEventListener('pointerup', v3Up);
$('vcv').addEventListener('pointercancel', (e) => { v3pts.delete(e.pointerId); v3down = null; v3.dragging = false; v3Draw(); });
// keys on the focused 3D view (the slice keys stay with the slice view): arrows turn, + / - swim in and out, Shift +
// arrows move, 0 starts again
const V3_MOVE = 0.06;
// the keys of the picture; Fly down passes them on too (the flight is steered from the button it was started with)
function v3Key(e) {
  const k = e.key, step = 0.12;
  if (!v3.cam) return;
  const mv = { '+': [0, 0, 1], '=': [0, 0, 1], PageUp: [0, 0, 1], '-': [0, 0, -1], _: [0, 0, -1], PageDown: [0, 0, -1],
    ...(e.shiftKey ? { ArrowLeft: [-1, 0, 0], ArrowRight: [1, 0, 0], ArrowUp: [0, 1, 0], ArrowDown: [0, -1, 0] } : {}) }[k];
  const turn = e.shiftKey ? null : { ArrowLeft: [-step, 0], ArrowRight: [step, 0], ArrowUp: [0, -step], ArrowDown: [0, step] }[k];
  if (mv) v3Swim(mv[0] * V3_MOVE, mv[1] * V3_MOVE, mv[2] * V3_MOVE);
  else if (turn) { v3.cam = camTurn(v3.cam, turn[0], turn[1]); v3FlyAtStep(); v3Draw(); }
  else if (k === '0' || k === 'Home') v3Home();
  else return;
  e.preventDefault(); e.stopPropagation();
}
$('vcv').addEventListener('keydown', v3Key);
$('vFly').addEventListener('keydown', (e) => { if (e.key !== 'Enter' && e.key !== ' ') v3Key(e); });
// a wheel notch in pixels, whatever unit the browser sends (Firefox: lines)
$('vcv').addEventListener('wheel', (e) => { e.preventDefault(); v3Swim(0, 0, -e.deltaY * (e.deltaMode === 1 ? 33 : e.deltaMode === 2 ? 400 : 1) * 0.0012); }, { passive: false });
// the pad: hold a button to keep moving (one loop per hold, stopped when the finger lifts); Enter / Space move one step
const V3_PAD = { in: [0, 0, 1], out: [0, 0, -1], up: [0, 1, 0], down: [0, -1, 0], left: [-1, 0, 0], right: [1, 0, 0] };
let v3hold = null;
// by the time that passed, not by the ticks: a slow GPU moves as far, in fewer steps
const V3_SPEED = 0.6;   // the scan's radius per second
async function v3HoldRun(dir, signal) {
  const m = V3_PAD[dir];
  v3Swim(m[0] * 0.03, m[1] * 0.03, m[2] * 0.03);
  let last = performance.now() + 270;   // a short wait first: a quick press is one step
  for (;;) {
    try { await sleep(50, signal); } catch { return; }
    if (signal.aborted) return;
    const now = performance.now(), dt = Math.min(0.25, Math.max(0, now - last) / 1000);
    last = Math.max(last, now);
    if (dt > 0) v3Swim(m[0] * V3_SPEED * dt, m[1] * V3_SPEED * dt, m[2] * V3_SPEED * dt);
  }
}
function v3HoldStop() { if (v3hold) { v3hold.abort(); v3hold = null; } }
// the fly-through: from just above the head straight down through it, at a steady pace (the scan's radius a second
// times V3_FLY); the pad, keys, drag and fingers still steer. One loop per flight (v3.fly, its AbortController); it ends
// below the scan, where the eye can go no further, or on a second tap, Reset or a new volume.
const V3_FLY = 0.1;
function v3FlyStop() {
  if (v3.fly) { v3.fly.abort(); v3.fly = null; }
  v3.flyAt = null;
  v3.flyPaused = false;
  v3FlyButton();
}
function v3FlyPause() {
  if (!v3.fly) return false;
  v3.fly.abort(); v3.fly = null; v3.flyPaused = true; v3FlyButton();
  return true;
}
function v3FlyButton() {
  const on = !!v3.fly, aside = v3Aside();
  $('vFly').classList.toggle('on', on); $('vFly').setAttribute('aria-pressed', String(on));
  $('vFly').textContent = T.v3Fly; $('vFly').title = T.v3FlyTitle;   // one name; pressed while it flies
  // set aside: dimmed and said on the screen (the notes, which the controls' aria-describedby names) - a phone has no
  // hover for a title; the controls stay live (what they are set to applies once the flight is over)
  for (const el of [$('vSlOn').closest('.vop'), $('vCut')]) {
    el.classList.toggle('aside', aside);
    if (aside) el.title = T.v3FlyAside; else el.removeAttribute('title');
  }
  if (!aside) $('vCut').title = T.v3CutTitle;
  v3SetInfo();
  v3Draw();
}
async function v3FlyRun(signal, resume, aim) {
  if (!resume) v3.cam = camTop(v3.grid, aim || v3.cam);
  v3Draw();
  let last = performance.now(), still = 0;
  for (;;) {
    try { await sleep(40, signal); } catch { return; }
    if (signal.aborted || !v3.grid || !v3.cam) return;
    const now = performance.now(), dt = Math.min(0.25, Math.max(0, now - last) / 1000);
    last = now;
    if (v3.vs && v3.vs.lost) continue;   // nothing is drawn: the eye waits for the picture
    const before = v3.cam.pos;
    // the last 10 mm to a chosen point at a quarter of the pace: its surroundings come into view, not in one step
    const near = v3.flyAt && !v3.flyAt.passed && v3.cam.target[2] - v3.flyAt.p[2] < 10 ? 0.25 : 1;
    v3Swim(0, 0, V3_FLY * near * (v3.flyTest || 1) * dt);   // flyTest: a faster flight in the browser tests
    if (!v3.fly || v3.fly.signal !== signal) return;   // paused at the aimed point (v3Swim -> v3FlyAtStep)
    // the end: below the scan, or held where it can go no further for a second
    const moved = Math.hypot(v3.cam.pos[0] - before[0], v3.cam.pos[1] - before[1], v3.cam.pos[2] - before[2]);
    still = moved < 1e-6 ? still + dt : 0;
    if (camBelow(v3.grid, v3.cam) || still > 1) break;
  }
  if (v3.fly && v3.fly.signal === signal) { v3.fly = null; v3.flyPaused = false; v3FlyButton(); }
}
$('vFly').onclick = () => {
  // a second tap pauses where it is, the next goes on from there (Reset starts again from the top)
  if (v3FlyPause()) return;
  // the slice steps aside in a flight: with the 3D layer off there would be nothing to see
  if (!v3.grid || !v3.cam || !v3.done) { toast(T.v3NotBuilt); return; }
  if (!(v3.op3 > 0)) { toast(T.v3FlyNeeds3d); return; }
  const resume = v3.flyPaused && !camBelow(v3.grid, v3.cam);
  v3.flyPaused = false;
  // a new flight comes down over what the centre mark is on (else over the view's centre)
  let aim = v3.cam;
  if (!resume) {
    // a chosen point (a long press, a Detail box around one) is also where the flight pauses on its way down
    const chosen = v3AimLive();
    const c = $('vcv'), p = v3AimPoint(v3Ray(c.clientWidth, c.clientHeight));
    // a chosen point outside the box on view (a Detail box elsewhere): the flight could not come down over it
    if (chosen && p && !flyReaches(v3.grid, p)) { toast(T.v3FlyOutside); return; }
    if (p) aim = { ...v3.cam, target: p };
    v3.flyAt = p && chosen ? { p, passed: false, shown: null, press: v3.aimP.press } : null;
  }
  $('vHint').hidden = true;
  const ac = new AbortController(); v3.fly = ac; v3FlyButton();
  void v3FlyRun(ac.signal, resume, aim);
};
// Detail here: the volume again at the scan's own sharpness, in a box around what the picture shows at its centre
function v3DetailButton() {
  $('vDetail').classList.toggle('on', !!v3.detail); $('vDetail').setAttribute('aria-pressed', String(!!v3.detail));
  $('vDetail').textContent = T.v3Detail; $('vDetail').title = T.v3DetailTitle;
}
$('vDetail').onclick = () => {
  // tapped again while it asks (over HTTP): no - the whole scan stays as it is, nothing read
  if (v3.detailAsk && v3.msg && v3.msg.detail) { v3.detailAsk = null; v3SetMsg(null); return; }
  v3.detailAsk = null;   // a question no longer on screen is no question
  // in a Detail box: back to the whole scan - unless a long press has just aimed somewhere: a new box there
  if (v3.detail && !(v3AimLive() && v3.aimP.press)) { v3.camNext = v3.cam && { yaw: v3.cam.yaw, pitch: v3.cam.pitch, target: null, eye: null }; v3.detail = null; v3DetailButton(); v3Sync(); return; }
  if (!v3.grid || !v3.buf || !v3.done || !v3.cam) { toast(T.v3NotBuilt); return; }
  const c = $('vcv'), ray = v3Ray(c.clientWidth, c.clientHeight);
  if (!(v3.op3 > 0) && !v3AimLive()) { toast(T.v3DetailNeeds3d); return; }
  const aim = v3AimPoint(ray);
  if (!aim) { toast(T.v3DetailMiss); return; }
  const stacks = v3.set.map((j) => v3.stacks.get(j)).filter(Boolean);
  const budget = volumeBudget(navigator.deviceMemory);
  const rg = detailRegion(stacks, budget, aim);
  const next = { ...rg, n: ++v3.detailN, base: v3Base(v3.key) }, cam = { yaw: v3.cam.yaw, pitch: v3.cam.pitch, target: aim, eye: v3.cam.pos };
  const key = `${next.base}|d${next.n}`;
  if (source === 'remote' && !v3.agreed.has(key)) {
    // over HTTP: ask before anything is freed (the whole scan stays on view; a no costs nothing)
    const grid = planGridIn(stacks, budget, rg);
    if (!grid) { toast(T.v3DetailMiss); return; }
    const plan = buildPlan(v3.set.map((j) => chooseSlices(grid, v3.stacks.get(j)).list));
    const bytes = plan.reduce((a, e) => a + (series[v3.set[e.s]].instances[e.i].item.usize || 0), 0);
    v3.detailAsk = { next, cam, key };
    v3SetMsg({ t: 'v3Remote', a: [plan.length, Math.max(1, Math.round(bytes / 1048576))], go: 'v3Build', detail: true });
    return;
  }
  v3DetailGo(next, cam);
};
function v3DetailGo(next, cam) {
  v3.camNext = cam;
  v3.detail = next;
  v3DetailButton();
  v3Sync();
}
$('vPad').addEventListener('pointerdown', (e) => {
  const b = /** @type {HTMLElement} */ (e.target).closest('button[data-move]');
  if (!b) return;
  e.preventDefault(); b.setPointerCapture(e.pointerId);
  v3HoldStop();
  const ac = new AbortController(); v3hold = ac;
  void v3HoldRun(/** @type {HTMLElement} */ (b).dataset.move, ac.signal);
});
for (const ev of ['pointerup', 'pointercancel', 'lostpointercapture']) $('vPad').addEventListener(ev, v3HoldStop);
$('vPad').addEventListener('click', (e) => {
  const b = /** @type {HTMLElement} */ (e.target).closest('button[data-move]');
  if (!b || e.detail !== 0) return;   // a pointer press moved already; this is Enter / Space
  const m = V3_PAD[/** @type {HTMLElement} */ (b).dataset.move];
  v3Swim(m[0] * V3_MOVE, m[1] * V3_MOVE, m[2] * V3_MOVE);
});
// the tap: the same march as the shader, on the CPU copy; then the slice (and the series, in "All series") there
// what the picture shows at a view point (sx, sy: the ray's own units), as the shader draws it: a texture point or null
function v3PickAt(ray, sx, sy) {
  const l = v3.looks[v3.look], pl = v3Plane(), lv = v3Levels(l), sm = v3SliceLayer(pl);
  return pickPoint(v3.buf.vol, v3.grid.dims, ray.A, sx, sy, {
    kind: l.kind, level: lv.level, level2: lv.level2, persp: ray.persp, step: (v3.grid.voxel / v3.grid.radius) * 0.7,
    cut: v3CutOn(l, pl), slice: sm && pl ? { plane: pl, map: sm, alpha: v3SliceA() } : null, a3: v3.op3,
    // what the picture draws, so the tap goes to the layer that shows most there
    alphas: l.kind === 'glass' ? v3.glass.alphas.map((a) => glassAlpha(a, v3.level)) : null,
    win: v3Win(v3.range || storeRange(true)), air: toNorm(-1000, v3.range || storeRange(true)), mmPerUnit: v3.grid.radius,
    huSpan: (v3.range || storeRange(true)).hi - (v3.range || storeRange(true)).lo,
    plane: pl, faceLevel: v3.isCT ? toNorm(-500, v3.range) : Math.max(8, v3.otsuT * 0.6) / 255,
  });
}
async function v3Tap(cx, cy) {
  if (!v3.grid || !v3.buf || !ready || !(v3.op3 > 0)) return;   // with the 3D layer off there is nothing to tap on
  const c = $('vcv'), r = c.getBoundingClientRect(), w = c.clientWidth, h = c.clientHeight;
  const ray = v3Ray(w, h), half = ray.half;
  const sx = (((cx - r.left) / r.width) * 2 - 1) * half[0], sy = (1 - ((cy - r.top) / r.height) * 2) * half[1];
  const p = v3PickAt(ray, sx, sy);
  if (!p) return;
  // only the series in this volume: a tap must never jump into another scan that happens to share coordinates
  const k = seriesIndex(cur);
  const stacks = series.map((_, j) => (v3.set.includes(j) ? v3.stacks.get(j) || null : null));
  // the build's chosen slices per series: a point is in a series where the build gave it ground
  const chosen = series.map((_, j) => { const m = v3.set.indexOf(j); return m >= 0 ? v3.chosen[m] || null : null; });
  // (the image on view: a series with two images per position - b0 / b1000 - keeps that kind)
  const pick = slicePick(stacks, v3.set.includes(k) ? k : v3.ref, texToPatient(v3.grid, p), chosen, v3.grid.voxel / 2, v3.set.includes(k) ? idx : null);
  if (!pick) return;
  if (series[pick.s] !== cur) {
    await selectSeries(series[pick.s]);
    if (!cur || series[pick.s] !== cur) return;
  }
  await show(pick.i);
}
$('b3d').onclick = () => {
  const na = v3Unavailable();
  if (na) { toast(v3Text(na)); return; }
  // one view at a time, the slice on it: the button brings the 3D; pressed again it switches it off
  if (v3.on && v3.shown === 'slice' && !$('bViews').hidden) { v3ViewSet('3d'); return; }
  v3.on = !v3.on; v3.view = '3d'; localStorage.setItem('ce_3d', v3.on ? '1' : '0');
  if (!v3.on) v3Free();
  v3Sync(); render();
};
$('vSrc').onchange = () => {
  v3.src = $('vSrc').value === 'all' ? 'all' : 'this'; localStorage.setItem('ce_3d_src', v3.src);
  v3Free(); v3Sync();
};
$('vLook').onchange = () => { v3.look = +$('vLook').value; v3.level = v3.looks[v3.look].level; v3SetLevelUi(); v3Draw(); };
$('vLevel').oninput = () => {
  const l = v3.looks[v3.look]; if (!l) return;
  const r = levelRange(l.kind, v3.isCT);
  v3.level = r.min + (+$('vLevel').value / 1000) * (r.max - r.min);
  $('vLevelTxt').textContent = levelText(l.kind, v3.isCT, v3.level);
  $('vLevel').setAttribute('aria-valuetext', $('vLevelTxt').textContent); v3Draw();
};
$('vCut').onclick = () => { v3.cut = !v3.cut; $('vCut').classList.toggle('on', v3.cut); $('vCut').setAttribute('aria-pressed', String(v3.cut)); v3Draw(); };
$('vReset').onclick = () => v3Home();
$('vShare').onclick = () => { void placeShare(); };
$('vGoto').onclick = () => placeAsk();
$('gotoBtn').onclick = () => placeAsk();
$('plAsk').onclick = () => { placeClose(); placeAsk(); };
// the toolbar's: always in sight. With a scan open it shares the place, else there is only one to go to
$('bPlace').onclick = () => { if (cur && frame) void placeShare(); else placeAsk(); };
// the two layers: a tick puts its opacity to 0 % or back where it was; the slider ticks the box as it leaves 0
function v3OpUi() {
  for (const { box, rng, txt, v } of [{ box: 'v3On', rng: 'vOp3', txt: 'vOp3Txt', v: v3.op3 }, { box: 'vSlOn', rng: 'vOpS', txt: 'vOpSTxt', v: v3.opS }]) {
    /** @type {HTMLInputElement} */ ($(box)).checked = v > 0;
    $(rng).value = String(Math.round(v * 100)); $(txt).textContent = `${Math.round(v * 100)} %`;
    $(rng).setAttribute('aria-valuetext', `${Math.round(v * 100)} %`);
  }
}
function v3OpSet(which, v) {
  const x = Math.max(0, Math.min(1, v));
  if (which === '3d') v3.op3 = x; else v3.opS = x;
  v3OpUi(); v3Draw();
}
$('v3On').onchange = () => v3OpSet('3d', /** @type {HTMLInputElement} */ ($('v3On')).checked ? v3.op3Last || 1 : 0);
$('vSlOn').onchange = () => v3OpSet('slice', /** @type {HTMLInputElement} */ ($('vSlOn')).checked ? v3.opSLast || 1 : 0);
// the value a tick brings back: what the slider held when this use of it began (a press, or the keyboard's focus), if
// that was visibly on - a mouse drag and a keyboard walk down to 0 both pass small values on the way; where it is
// left visibly on, that value
const v3OpStart = { '3d': 1, slice: 1 };
function v3OpKeep(which) {
  const v = which === '3d' ? v3.op3 : v3.opS;
  if (v >= 0.05) { if (which === '3d') v3.op3Last = v; else v3.opSLast = v; }
  v3OpStart[which] = v;
}
for (const [id, which] of [['vOp3', '3d'], ['vOpS', 'slice']]) {
  const el = $(id);
  el.addEventListener('pointerdown', () => { v3OpStart[which] = which === '3d' ? v3.op3 : v3.opS; });
  el.addEventListener('focus', () => { v3OpStart[which] = which === '3d' ? v3.op3 : v3.opS; });
  el.addEventListener('input', () => {
    v3OpSet(which, +el.value / 100);
    if (+el.value === 0 && v3OpStart[which] >= 0.05) { if (which === '3d') v3.op3Last = v3OpStart[which]; else v3.opSLast = v3OpStart[which]; }
  });
  el.addEventListener('pointerup', () => v3OpKeep(which));
  el.addEventListener('blur', () => v3OpKeep(which));
}
function v3SavePng(name) {
  // never an empty picture: nothing built yet, or both layers off
  if (!v3.grid || !v3.done || v3Panel().hidden || !v3.vs || v3.vs.lost || (!(v3.op3 > 0) && !(v3SliceA() > 0 && v3SliceLayer(v3Plane())))) { toast(T.v3NothingYet); return; }
  v3Paint();
  const a = document.createElement('a'); a.href = $('vcv').toDataURL('image/png');
  a.download = `${String(name).replace(/\.png$/i, '').replace(/[^\w.-]+/g, '_') || 'image'}.png`; a.click();
  toast(T.v3Saved);
}
$('vSave').onclick = () => v3SavePng(`${defaultPngName()}_3d`);
$('vCancel').onclick = () => {
  if (!v3.job) return;
  const had = document.activeElement === $('vCancel');
  v3.job.abort(); v3.job = null;
  v3SetProg(null);
  v3SetMsg(v3.plan.length ? { t: 'v3Stopped', a: [v3.done, v3.plan.length], go: 'v3Continue' } : { t: 'v3StoppedNone', go: 'v3Build' });
  if (had) $('vGo').focus();   // the keyboard stays in the panel, on what comes next
};
$('vGo').onclick = () => {
  if (v3.msg && v3.msg.detail && v3.detailAsk) {
    // yes to a Detail box over HTTP: its key is agreed, so the build does not ask again
    const a = v3.detailAsk, had = document.activeElement === $('vGo');
    v3.detailAsk = null; v3.agreed.add(a.key); v3SetMsg(null);
    v3DetailGo(a.next, a.cam);
    if (had) v3KeepFocus();
    return;
  }
  if (v3.msg && v3.msg.pos !== undefined) {
    // yes to reading an uneven remote series' headers: read them, then the usual question about the slices
    const had = document.activeElement === $('vGo');
    v3.agreed.add(`pos:${v3.msg.pos}`); v3.stacks.delete(v3.msg.pos); v3Free(); v3Sync();
    if (had) v3KeepFocus();
    return;
  }
  if (!v3.grid || !v3.plan.length) { v3Free(); v3Sync(); return; }
  v3.agreed.add(v3.key);
  const ac = new AbortController(); v3.job = ac;
  const had = document.activeElement === $('vGo');
  v3SetMsg(null);
  void v3Resume(ac);
  if (had) v3KeepFocus();
};
// the keyboard stays in the panel after Continue / Build: on Cancel while the build runs, else on the picture
function v3KeepFocus() { if (!$('vProg').hidden) $('vCancel').focus(); else $('vcv').focus(); }
async function v3Resume(ac) {
  try { await v3Fill(ac); }
  catch (e) { if (!isAbort(e)) { v3SetProg(null); v3SetMsg({ t: 'v3Failed', a: [e.message] }); } }
  finally { if (v3.job === ac) v3.job = null; }
}
function v3Lang() {
  $('b3d').querySelector('.lbl').textContent = T.v3; $('b3d').title = T.v3Title;
  $('vSrc').replaceChildren(new Option(T.v3This, 'this'), new Option(T.v3All, 'all')); $('vSrc').value = v3.src;
  $('vCut').textContent = T.v3Cut; $('vCut').title = T.v3CutTitle; $('vReset').textContent = T.v3Reset; v3FlyButton(); v3DetailButton(); $('vSave').textContent = T.v3Save;
  $('vShare').textContent = T.plShare; $('vShare').title = T.plShareTitle; $('vGoto').textContent = T.plGoto; $('vGoto').title = T.plGotoTitle;
  $('bViews').setAttribute('aria-label', T.vwLabel); $('vw3d').textContent = T.v3; $('vwSlice').textContent = T.v3ShowSlice;
  $('vCancel').textContent = T.v3Cancel; $('vHint').textContent = T.v3Hint;
  $('v3OnTxt').textContent = T.v3Show3d; $('vSlOnTxt').textContent = T.v3ShowSlice;
  $('vOp3').setAttribute('aria-label', T.v3Op3Label); $('vOpS').setAttribute('aria-label', T.v3OpSLabel);
  $('vPad').setAttribute('aria-label', T.v3PadLabel);
  for (const b of $('vPad').querySelectorAll('button[data-move]')) {
    const t = T.v3Pad[/** @type {HTMLElement} */ (b).dataset.move]; b.setAttribute('aria-label', t); /** @type {HTMLElement} */ (b).title = t;
  }
  v3OpUi();
  $('vSrc').setAttribute('aria-label', T.v3SrcLabel); $('vLook').setAttribute('aria-label', T.v3LookLabel);
  $('vcv').setAttribute('aria-label', T.v3CanvasLabel);
  if (v3.looks.length) v3SetLooks();
  v3SetMsg(v3.msg); if (v3.prog) v3SetProg(v3.prog, v3.prog.frac, true);
  if (v3.grid) v3SetInfo();
  v3Show();
}
// picture height under the top controls that holds the info lines (about 50 px) above the compact move pad (99 px + 8)
const V3_INFO_PAD_MIN = 170;
const v3Fit = new ResizeObserver(() => {
  // a short panel (a phone, sideways or not, A+ zoom) has its controls on top in one scrolling row, where they stay in
  // sight above the fold; one too short for the info lines and the move pad both drops the info
  const tight = v3Panel().clientHeight < 330, ctlh = tight ? $('vCtl').offsetHeight : 0;
  v3Panel().classList.toggle('tight', tight);
  v3Panel().classList.toggle('short', tight && v3Panel().clientHeight - ctlh < V3_INFO_PAD_MIN);
  v3Panel().style.setProperty('--ctlh', `${ctlh}px`);
  v3InfoFit();
  $('vPad').style.bottom = tight ? '8px' : `${$('vCtl').offsetHeight + 8}px`;   // the pad keeps clear of the controls
  v3HintPlace();
  v3Draw();
});
v3Fit.observe(v3Panel()); v3Fit.observe($('vCtl')); v3Fit.observe($('vInfo'));
// the usage hint under the info box (its notes can run to several lines), never over it
function v3HintPlace() { $('vHint').style.top = `${Math.max(40, $('vInfo').offsetTop + $('vInfo').offsetHeight + 6)}px`; }
// both views side by side where they fit; on a phone or a small tablet one at a time, the 3D first (place-logic.js
// viewsFor), with a switch in the slice row. A 2D tool, or a series that is no stack, brings the slice view
function v3Layout() {
  const m = $('main'), st = cur ? v3.stacks.get(seriesIndex(cur)) : undefined, panel = !v3Panel().hidden;
  const was = v3.shown;
  v3.shown = viewsFor({ w: m.clientWidth, h: m.clientHeight, panel, want: v3.view, stack: st === null ? false : st ? true : null });
  m.classList.toggle('only3d', v3.shown === '3d'); m.classList.toggle('onlyslice', v3.shown === 'slice');
  // big text or a short screen: the footer goes to one line, the tools lose their words, the series strip its thumbnails
  const z = (parseFloat(document.body.style.zoom) || 100) / 100, low = window.innerHeight / z < 520;
  document.body.classList.toggle('lowpage', low); document.body.classList.toggle('iconpage', low && window.innerWidth < 900);   // (a PC window has the room for the words)
  document.body.classList.toggle('narrowpage', window.innerWidth / z < 320);
  m.classList.toggle('low', low || m.clientHeight < 330);
  $('bViews').hidden = !panel || v3.shown === 'both' || st === null;
  for (const [id, v] of [['vw3d', '3d'], ['vwSlice', 'slice']]) { $(id).classList.toggle('on', v3.shown === v); $(id).setAttribute('aria-pressed', String(v3.shown === v)); }
  if (v3.shown === 'slice' && was !== 'slice') v3FlyPause();   // a flight nobody sees waits where it is
}
function v3ViewSet(v) {
  if (v3.shown === 'both') return;   // nothing to choose, and no choice to remember for a turned tablet
  v3.view = v;
  const was = v3.shown;
  v3Layout();
  if (v3.shown === was) return;
  hideGesture();
  render();
}
$('vw3d').onclick = () => v3ViewSet('3d');
let sliceTaught = false;
$('vwSlice').onclick = () => { v3ViewSet('slice'); if (!sliceTaught) { sliceTaught = true; showGesture(tool); } };
new ResizeObserver(v3Layout).observe($('main'));
// test hook (?test): the 3D state for the browser tests
if (/[?&]test\b/.test(location.search)) /** @type {any} */ (window).__dicom3d = { v3, get cur() { return cur; }, get idx() { return idx; }, get frame() { return frame; }, series: () => series, plane: () => v3Plane(),
  face(yaw, pitch) { v3.cam = camDefault(v3.grid, { yaw, pitch, zoom: 1 }); v3Draw(); } };
new ResizeObserver(() => { if (frame && cur) render(); }).observe(vp);

// ---- input wiring ----
const presetSel = $('preset');
presetSel.replaceChildren(...CT_PRESETS.map((p, i) => new Option(p.label, String(i))));
presetSel.onchange = () => { const p = CT_PRESETS[+presetSel.value]; if (p.wc != null) { wc = p.wc; ww = p.ww; } else if (frame) { wc = frame.wc0; ww = frame.ww0; } render(); };
$('bZip').onclick = () => { const i = document.createElement('input'); i.type = 'file'; i.multiple = true;
  i.onchange = () => { if (i.files.length) void openAny({ files: i.files }); }; i.click(); };
document.addEventListener('dragover', (e) => e.preventDefault());
document.addEventListener('drop', (e) => { e.preventDefault(); if (e.dataTransfer.files.length) void openAny({ files: e.dataTransfer.files }); });
$('bDir').onclick = () => { const i = document.createElement('input'); i.type = 'file'; i.webkitdirectory = true;
  i.onchange = () => { if (i.files.length) void openAny({ files: i.files }); }; i.click(); };
// demo scans: download the whole zip, then the user opens it locally - streaming
// buffer pauses felt slow and put people off, and a 1.2 GB download on wifi/5G is
// quick. The URL path (HTTP Range streaming) is kept for the #load=/#cap= dev hooks.
const DEMOS = {
  small: { url: '/dicom-demo/scds_ct_small_demo.zip' },
  ct: { url: '/dicom-demo/scds_ct_demo.zip' },
  mri: { url: '/dicom-demo/scds_mri_demo.zip' },
};
function downloadDemo(key) {
  const a = document.createElement('a');
  a.href = DEMOS[key].url; a.download = ''; a.click();     // same-origin (worker proxies R2), so download works
  toast(T.demoDl, true);
}
$('demoSmallBtn').onclick = () => downloadDemo('small');
$('demoCtBtn').onclick = () => downloadDemo('ct');
$('demoMriBtn').onclick = () => downloadDemo('mri');
// share: native sheet on phones (LINE/WhatsApp etc.), copy-link on desktop. No tracking.
async function shareTool() {
  const url = PLACE_URL;
  if (navigator.share) { try { await navigator.share({ title: APP_NAME, url }); } catch {} return; }
  try { await navigator.clipboard.writeText(url); toast(T.shareCopied); } catch { toast(`${T.shareManual} ${url}`, true); }
}
$('shareBtn').onclick = () => { void shareTool(); };
$('aboutShare').onclick = () => { void shareTool(); };
// ---- a place in the scan, shared as a link ----
// "Share this place" writes a link with the file's name, the SHA-256 of the image on view, the point and the view (no
// image, no patient tag). Whoever gets it opens the link and then their own copy of the scan: the viewer looks for that
// very image and goes there. The part after # never leaves the browser, and index.html takes it off the address before
// Google's visit counter loads (a file name can be somebody's name).
let placeWant = null;      // the place a link asked for, until a scan that has it is open
let placeSpec = null;      // what the bar under the toolbar says ({ t: string key, a: arguments })
let placeMade = null;      // the place in the share dialog
let placing = null;        // the AbortController of a search in the open scan
function placeKeep(link) { try { if (link) sessionStorage.setItem('ce_place', link); else sessionStorage.removeItem('ce_place'); } catch { /* kept for this page only */ } }
async function sha256(bytes) {
  const h = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return [...h].map((b) => b.toString(16).padStart(2, '0')).join('');
}
function placeBar(spec) {
  placeSpec = spec;
  $('placeBar').hidden = !spec;
  if (!spec) return;
  $('placeTxt').textContent = v3Text(spec.t, spec.a);
  // one of this page's own demo scans: it can be fetched here
  const demo = placeWant && Object.keys(DEMOS).find((k) => DEMOS[k].url.split('/').pop() === placeWant.f);
  $('placeDemo').hidden = !demo || spec.t === 'plBadLink'; $('placeDemo').textContent = T.plDemo;
  $('placeDemo').onclick = () => { if (demo) downloadDemo(demo); };
  $('placeX').setAttribute('aria-label', T.plClose);
}
function placeWanted(pl) {
  placeWant = pl;
  placeBar({ t: 'plWant', a: [pl.f, pl.s, pl.i, pointWords(pl.p, pl.plain)] });
}
// the open scan's image with the place's SHA-256: hit { s, i }, or null; bad: an image that could be the one was not read
async function placeFind(pl, signal) {
  let bad = false;
  for (const c of placeCandidates(series, pl)) {
    let sha = null;
    try { sha = await sha256(await series[c.s].instances[c.i].item.getBytes()); } catch (e) { if (isAbort(e)) throw e; bad = true; }
    signal.throwIfAborted();
    if (sha === pl.sha) return { hit: c, bad };
  }
  return { hit: null, bad };
}
function placeMissed(pl, found) { placeBar({ t: found.bad ? 'plUnread' : 'plNoMatch', a: [pl.f, pl.s, pl.i] }); }
// go there: the slice first (it is there at once), the 3D as soon as it is built (v3PlaceIn)
async function placeLand(pl, hit) {
  const s = series[hit.s], key = v3.key;
  placeWant = null; placeKeep(null); placeBar(null);
  v3.on = true; v3.view = '3d';
  v3.src = pl.all ? 'all' : 'this'; $('vSrc').value = v3.src;   // as it was shared (the person's own choice stays stored)
  v3.mark = { p: pl.p, s }; v3.placeNext = { pl, s };
  if (cur === s) await show(hit.i); else await selectSeries(s, hit.i);
  if (cur !== s) return;
  if (frame && !frame.bitmap && pl.ww !== null) { wc = pl.wc; ww = pl.ww; presetSel.value = '0'; }
  render();
  if (v3Unavailable()) { v3.placeNext = null; return; }
  if (v3.key === key) v3PlaceNow();   // else its build is on its way and takes the place with it
}
// the view of a place onto the volume on screen, or a new build where that is not the one
function v3PlaceNow() {
  if (!v3.placeNext) return;
  const pl = v3.placeNext.pl;
  if (v3.key === null) { v3Sync(); return; }
  if (!v3.grid || !v3.done || v3.job || pl.box || v3.detail || !v3.key.startsWith(`${v3.src}:`) || !v3.set.includes(seriesIndex(cur))) { v3.detail = null; v3DetailButton(); v3Free(); v3Sync(); return; }
  v3.placeNext = null;
  v3FlyStop();
  v3PlaceLook(pl); v3SetLooks();
  v3.cam = v3PlaceCam(pl.yaw ?? DEFAULT_VIEW.yaw, pl.pitch ?? DEFAULT_VIEW.pitch, pl.p, pl.e);
  v3.aimP = { p: pl.p, cam: v3.cam, press: true };
  v3SetInfo(); v3Draw();
}
// in a build: the place it was started for sets its box (Detail here), its camera and its look
function v3PlaceIn(set, budget) {
  const next = v3.placeNext;
  v3.placeNext = null;
  if (!next || !v3.set.includes(seriesIndex(next.s))) return;
  const pl = next.pl;
  if (pl.box) {
    const base = v3Base(v3.key);
    v3.detail = { ...detailRegion(set, budget, pl.box), n: ++v3.detailN, base }; v3.key = `${base}|d${v3.detail.n}`; v3DetailButton();
  }
  v3.camNext = { yaw: pl.yaw ?? DEFAULT_VIEW.yaw, pitch: pl.pitch ?? DEFAULT_VIEW.pitch, target: pl.p, eye: pl.e, p: pl.p };
  v3PlaceLook(pl);
}
// the eye of a place exactly where it was: camAim keeps the eye of a Detail box off its point and no further than the
// whole scan needs; a shared view may be nearer (a paused flight) or further (at most what swimming back allows)
const EYE_FAR = 3;
function v3PlaceCam(yaw, pitch, p, eye) {
  const c = camAim(v3.grid, yaw, pitch, p, eye);
  if (!eye) return c;
  const d = Math.max(0.1, Math.min(EYE_FAR * v3.grid.radius, Math.hypot(...eye.map((v, k) => v - p[k]))));
  return { ...c, dist: d, pos: p.map((v, k) => v + ((c.pos[k] - v) / c.dist) * d) };
}
function v3PlaceLook(pl) {
  if (pl.look) v3.lookNext = { look: pl.look, level: pl.level };
  if (pl.o3 !== null) { v3OpSet('3d', pl.o3); v3OpSet('slice', pl.oS); v3OpKeep('3d'); v3OpKeep('slice'); }
  if (pl.cut !== null && pl.cut !== v3.cut) $('vCut').click();
}
// is a point in the Detail box on screen (a slice elsewhere may be on view beside it)
function v3InBox(p) {
  const r = v3.stacks.get(v3.ref), b = v3.detail;
  return !!b && !!r && [r.X, r.Y, r.N].every((a) => Math.abs(a.reduce((t, v, n) => t + v * (p[n] - b.center[n]), 0)) <= b.half + v3.grid.voxel);
}
// the place on screen. With the 3D in sight: the aimed point (else what the centre mark is on) and the eye. On the slice
// view alone, or with no 3D of this series: the ringed point, else the middle of that slice (the dialog says so)
async function placeShare() {
  const s = cur, i = idx, k = seriesIndex(s), st = v3.stacks.get(k), l = v3.looks[v3.look], has = v3Has(k) && !!l;
  if (!s || !frame || !frameIsCurrent()) return;
  if (!has && v3.shown === '3d') { toast(T.v3NotBuilt); return; }
  v3FlyPause();   // the flight waits while the dialog is up, at the place that is shared
  let p = null, middle = false;
  if (v3.shown === 'slice' || !has) {
    const r = vp.getBoundingClientRect(), ring = v3.mark && !v3.mark.mid ? markOnSlice() : null, q0 = ring && img2scr(ring);
    // a pressed point counts while its ring is in sight; the middle taken for an earlier share is no choice
    const at = q0 && q0[0] >= 0 && q0[1] >= 0 && q0[0] <= vp.clientWidth && q0[1] <= vp.clientHeight ? ring : null, q = at || sliceAt(r.left + r.width / 2, r.top + r.height / 2);
    if (!q) { toast(T.plPressFirst); return; }
    middle = !at;
    if (has) { if (!v3AimSlice(q)) return; } else {
      p = imageAt(frame.ipp, dsNums(frame.iop, 6), frame.spacing, q);
      if (!p) { placeAsk(T.plNoPos); return; }
    }
  }
  if (has) {
    const c = $('vcv'), chosen = v3AimLive();
    p = v3AimPoint(v3Ray(c.clientWidth || 1, c.clientHeight || 1)) || v3.cam.target;
    // what is shared becomes the chosen point here too: the view turns around it from now on (the same picture: it lies
    // on the line the eye looks along), as it will for whoever opens the link
    if (!chosen) {
      v3.cam = { ...v3.cam, target: p, dist: Math.hypot(...p.map((v, n) => v - v3.cam.pos[n])) };
      v3.aimP = { p, cam: v3.cam, press: !v3.detail };   // in a Detail box its button stays the way back to the whole scan
    }
  }
  v3.mark = { p, s, mid: middle, early: !has && !middle };
  const cam = has ? v3.cam : null, it = s.instances[i], gray = !!frame && !frame.bitmap;
  const named = source === 'remote' || /\.(zip|tar|dcm)$/i.test(curSourceLabel || '');
  /** @type {any} */
  const pl = { f: named ? curSourceLabel : '', sha: '', s: s.num === 9999 ? null : s.num ?? null, i: i + 1, n: s.instances.length, k: it.instance ?? null, p, e: cam && cam.pos,
    yaw: cam && cam.yaw, pitch: cam && cam.pitch, look: has ? l.key : null, level: has ? v3.level : null, o3: has ? v3.op3 : null, oS: has ? v3.opS : null, cut: has ? v3.cut : null, wc: gray ? wc : null, ww: gray ? ww : null,
    box: has && v3InBox(p) ? v3.detail.center : null, all: has && v3.src === 'all', plain: has && !st.oriented };
  try { pl.sha = await sha256(await it.item.getBytes()); } catch (e) { toast(T.plNoSha(e.message)); return; }
  if (cur !== s || document.querySelector('dialog[open]')) return;
  placeMade = pl;
  $('plNameRow').hidden = !pl.f; /** @type {HTMLInputElement} */ ($('plNameOn')).checked = true;
  $('plSend').hidden = !navigator.share;
  $('plNote').textContent = `${middle ? `${T.plMiddle} ` : ''}${T.plNote}`;
  placeText(); $('shareDlg').showModal(); $('plCopy').focus(); $('plTxt').scrollTop = 0;
  v3SetInfo(); render();
}
function placeText() {
  const pl = placeMade; if (!pl) return;
  const f = /** @type {HTMLInputElement} */ ($('plNameOn')).checked ? pl.f : '';
  $('plTxt').value = T.plMessage(f, pl.s, pl.i, pl.n, pointWords(pl.p, pl.plain), pl.sha, placeLink({ ...pl, f }));
}
async function placeCopy() {
  const t = $('plTxt').value;
  try { await navigator.clipboard.writeText(t); placeClose(); toast(T.shareCopied); }
  catch { if (!$('shareDlg').open) return; $('plTxt').focus(); $('plTxt').select(); $('plNote').textContent = T.plCopyByHand; }
}
async function placeSend() {
  try { await navigator.share({ text: $('plTxt').value }); placeClose(); }
  catch (e) { if (!isAbort(e)) await placeCopy(); }   // a closed share sheet is a no; one the browser refuses is not
}
// (a modal dialog of the browser: Escape closes it, Tab stays in it, the focus goes back to its button)
function placeClose() { for (const id of ['shareDlg', 'gotoDlg']) if ($(id).open) $(id).close(); }
function placeAsk(why = '') { $('gtTxt').value = ''; $('gtErr').textContent = why; $('gotoDlg').showModal(); $('gtTxt').focus(); }
// a pasted link: in the scan that is open, else once one is
async function placeGo(pl) {
  if (placing) placing.abort();
  const ac = new AbortController(); placing = ac;
  placeWanted(pl);
  if (!series.length || !cur) { placing = null; return; }
  try {
    const found = await placeFind(pl, ac.signal), hit = found.hit;
    ac.signal.throwIfAborted();
    if (placeWant !== pl) return;   // an open meanwhile has taken it
    if (!hit) { placeMissed(pl, found); return; }
    await placeLand(pl, hit);
    toast(T.plThere(pointWords(pl.p, pl.plain)));
  } catch (e) { if (!isAbort(e)) toast(T.cannotDisplay(e.message)); }
  finally { if (placing === ac) placing = null; }
}
function placeTake(text) {
  const pl = parsePlace(text);
  if (!pl) { placeKeep(null); placeWant = null; placeBar({ t: 'plBadLink', a: [] }); return; }
  placeKeep(text);   // a phone may drop the page while its file picker is open
  void placeGo(pl);
}
function placeLang() {
  $('gotoBtn').textContent = T.plGotoStart; $('plAsk').textContent = T.plGotoStart;
  $('bPlace').querySelector('.lbl').textContent = T.plTool; $('bPlace').title = T.plToolTitle; $('bPlace').setAttribute('aria-label', T.plToolTitle);
  $('plTitle').textContent = T.plShare; $('plNameTxt').textContent = T.plNameIn; $('plNote').textContent = T.plNote;
  $('plClose').textContent = T.plClose; $('plCopy').textContent = T.plCopy; $('plSend').textContent = T.plSend;
  $('gtLbl').textContent = T.plPaste; $('gtCancel').textContent = T.pngCancel; $('gtGo').textContent = T.plGo;
  placeText(); placeBar(placeSpec);
}
$('plNameOn').onchange = placeText;
$('plClose').onclick = placeClose; $('gtCancel').onclick = placeClose;
$('plCopy').onclick = () => { void placeCopy(); };
$('plSend').onclick = () => { void placeSend(); };
$('gtGo').onclick = () => {
  const pl = parsePlace($('gtTxt').value);
  if (!pl) { $('gtErr').textContent = T.plBadLink; $('gtTxt').focus(); return; }
  placeClose(); placeTake($('gtTxt').value);
};
$('placeX').onclick = () => { if (placing) { placing.abort(); placing = null; } placeWant = null; placeKeep(null); placeBar(null); };
// beside the dialog closes it - pressed there too: letting go there after marking text is no such tap
for (const id of ['shareDlg', 'gotoDlg']) {
  let down = false;
  $(id).addEventListener('pointerdown', (e) => { down = e.target === $(id); });
  $(id).onclick = (e) => { if (down && e.target === $(id)) placeClose(); };
}
// blink the open buttons until a scan is opened - the one action the start page needs
function setOpenBlink(on) { for (const id of ['bZip', 'bDir']) $(id).classList.toggle('blinkOpen', on); }
setOpenBlink(true);
const TOOLS = [['tBrowse', 'browse'], ['tWL', 'wl'], ['tPan', 'pan'], ['tZoom', 'zoom'], ['tMeasure', 'measure'], ['tAngle', 'angle']];
// animated gesture hint: a finger acting out the tool's drag over the viewport for a few seconds
const GESTURES = { browse: ['gestV', () => T.gBrowse], wl: ['gestCross', () => (mode === 'simple' ? T.gWLSimple : T.gWL)], pan: ['gestCross', () => T.gPan], zoom: ['gestV', () => T.gZoom], measure: ['gestTap', () => T.gMeasure], angle: ['gestTap', () => T.gAngle] };
let gestTimer = 0;
function showGesture(t) {
  const g = GESTURES[t]; if (!g) return;
  $('gesture').style.display = 'flex';
  $('gestIcon').style.animation = `${g[0]} 1.5s ease-in-out infinite`;
  $('gestTxt').textContent = g[1]();
  clearTimeout(gestTimer);
  gestTimer = setTimeout(hideGesture, 3200);
}
function hideGesture() { $('gesture').style.display = 'none'; $('gestIcon').style.animation = ''; }
for (const [id, t] of TOOLS) {
  $(id).onclick = () => { tool = t; for (const [id2, t2] of TOOLS) $(id2).classList.toggle('on', t2 === tool); v3ViewSet('slice'); showGesture(t); };
}
$('bMUndo').onclick = () => { if (measure.length) { measure.pop(); render(); } };
async function showTags() {
  const el = $('tags');
  if (el.style.display === 'block') { el.style.display = 'none'; return; }
  if (!frame || !cur) return;
  // cached slices are stripped of their dataset (memory) - re-decode on demand
  const shown = frame;
  let ds = frame.ds;
  if (!ds) { try { ds = (await decodeInstance(cur.instances[idx])).ds; } catch { return; } }
  if (frame !== shown) return;                        // the user moved on while the slice was re-read
  const rows = [];
  for (const k of Object.keys(ds.elements).sort()) {
    const e = ds.elements[k];
    let v = '';
    if (e.length < 200 && !e.items && k !== 'x7fe00010') { try { v = ds.string(k) ?? ''; } catch {} }
    rows.push(`(${k.slice(1, 5)},${k.slice(5)}) ${e.vr || '  '} len=${String(e.length).padStart(7)}  ${v}`);
  }
  el.textContent = rows.join('\n');
  el.style.display = 'block';
}
$('bTags').onclick = () => { v3ViewSet('slice'); void showTags(); };
$('bReset').onclick = () => { zoom = 1; panX = panY = 0; rot = 0; flipH = false; $('bFlip').classList.remove('on'); if (frame) { wc = frame.wc0; ww = frame.ww0; } presetSel.value = '0'; if (v3.shown === '3d') v3Home(); render(); };
$('bRotate').onclick = () => { rot = (rot + 1) % 4; v3ViewSet('slice'); render(); };
$('bFlip').onclick = () => { flipH = !flipH; v3ViewSet('slice'); $('bFlip').classList.toggle('on', flipH); render(); };
// snapshot: save the current windowed slice as a native-resolution PNG.
// Toast the file name on success (on phones the save is otherwise silent).
function defaultPngName() {
  const nm = ((bannerMeta && bannerMeta.patient) || 'image').replace(/[^\w-]+/g, '_');
  return `${nm}_S${cur ? cur.num : 0}_${idx + 1}`;
}
function capturePng(name) {
  try {
    const off = frame.bitmap ?? paint(frame, wc, ww, invert);
    // native resolution, but what the clinician sees: rotation/flip + measurements
    const t = exportTransform(frame.cols, frame.rows, rot, flipH);
    const c = document.createElement('canvas'); c.width = t.w; c.height = t.h;
    const g = c.getContext('2d');
    g.translate(t.cx, t.cy); g.rotate(rot * Math.PI / 2);
    if (flipH) { g.scale(-1, 1); }
    g.drawImage(off, -frame.cols / 2, -frame.rows / 2);
    g.setTransform(1, 0, 0, 1, 0, 0);
    drawMeasureOverlay(g, t, t.w, t.h);
    const fn = `${String(name).replace(/\.png$/i, '').replace(/[^\w.-]+/g, '_') || 'image'}.png`;
    const a = document.createElement('a'); a.href = c.toDataURL('image/png');
    a.download = fn; a.click();
    toast(`${fn} ${T.pngSaved}`);
  } catch (e) { toast(T.pngFail + e.message); }
}
// what is on the screen is what is saved
$('bCapture').onclick = () => { if (v3.shown === '3d') v3SavePng(`${defaultPngName()}_3d`); else if (frame) capturePng(defaultPngName()); };
// "PNG as…" asks for the name in a dialog of the page, never the browser prompt box (house rule); Enter saves, Escape cancels
function closePngDlg() { $('pngDlg').style.display = 'none'; }
$('bCaptureAs').onclick = () => {
  if (!frame) return;
  $('pngName').value = `${defaultPngName()}${v3.shown === '3d' ? '_3d' : ''}`; $('pngDlg').style.display = 'flex'; $('pngName').focus(); $('pngName').select();
};
$('pngOk').onclick = () => { const name = $('pngName').value.trim(); closePngDlg(); if (!name) return; if (v3.shown === '3d') v3SavePng(name); else if (frame) capturePng(name); };
$('pngCancel').onclick = closePngDlg;
$('pngName').onkeydown = (e) => { if (e.key === 'Enter') $('pngOk').click(); if (e.key === 'Escape') closePngDlg(); };
$('pngDlg').onclick = (e) => { if (e.target === $('pngDlg')) closePngDlg(); };
// cine loop through the series - button toggles play <-> pause (icon + label)
// cine is a lifecycle: one loop under one AbortController (house rule); Stop aborts it, a series switch too
let cine = null;
async function cineRun(signal) {
  try {
    for (;;) {
      await sleep(cur.frameTimeMs || 110, signal);
      if (signal.aborted) return;
      await show(cineNext(idx, cur.instances.length));
    }
  } catch (e) { if (!isAbort(e)) throw e; }
}
const CINE_PLAY = '<path d="M8 5l11 7-11 7z" fill="currentColor" stroke="none"/>';
const CINE_PAUSE = '<rect x="7" y="5" width="3.4" height="14" rx="1" fill="currentColor" stroke="none"/><rect x="13.6" y="5" width="3.4" height="14" rx="1" fill="currentColor" stroke="none"/>';
function setCineUI(playing) {
  const btn = $('bCine');
  btn.querySelector('svg').innerHTML = playing ? CINE_PAUSE : CINE_PLAY;
  btn.querySelector('.lbl').textContent = playing ? T.pause : (mode === 'simple' ? T.playSimple : T.cine);
  btn.classList.toggle('on', playing);
}
function stopCine() { if (cine) { cine.abort(); cine = null; } setCineUI(false); }
$('bCine').onclick = () => {
  if (cine) { stopCine(); return; }
  if (!ready || !cur || cur.instances.length < 2) return;
  cine = new AbortController();
  void cineRun(cine.signal);
  setCineUI(true);
};
$('tBrowse').classList.add('on');   // Browse (slice scroll) active by default - what phone users want first
$('bInvert').onclick = () => { invert = !invert; render(); };
$('bAbout').onclick = () => { $('about').style.display = 'flex'; };
$('aboutClose').onclick = () => { $('about').style.display = 'none'; };
$('about').onclick = (e) => { if (e.target === $('about')) $('about').style.display = 'none'; };
$('bPrev').onclick = () => { if (ready) void show(idx - 1); };
$('bNext').onclick = () => { if (ready) void show(idx + 1); };
$('slice').oninput = () => { if (ready) void show(+$('slice').value); };
vp.addEventListener('wheel', (e) => {
  if (vp.classList.contains('start')) return;   // the start page scrolls
  e.preventDefault();
  const a = wheelAction(e.ctrlKey, e.deltaY, zoom);
  if (a.zoom !== undefined) { if (frame) { zoom = a.zoom; render(); } }
  else if (ready) void show(idx + a.step);
}, { passive: false });
window.addEventListener('keydown', (e) => {
  if (e.key === 'Escape') { $('about').style.display = 'none'; $('tags').style.display = 'none'; closePngDlg(); }
  if (document.querySelector('dialog[open]')) return;   // the keys are the dialog's
  if (e.ctrlKey || e.metaKey) {   // Ctrl +/- zooms the image (not the browser)
    if (e.key === '=' || e.key === '+') { e.preventDefault(); zoom = clampZoom(zoom * 1.2); render(); }
    else if (e.key === '-' || e.key === '_') { e.preventDefault(); zoom = clampZoom(zoom / 1.2); render(); }
    else if (e.key === '0') { e.preventDefault(); zoom = 1; panX = panY = 0; render(); }
    return;
  }
  if (!ready) return;
  // a key typed into a control (the level slider, a select) or in the 3D panel is theirs, not a slice step (a button just
  // clicked keeps the keyboard, not the arrows)
  const tg = /** @type {HTMLElement} */ (e.target);
  if (tg && tg.closest && tg.closest('input, select, textarea, #vol3d')) return;
  if (e.key === 'ArrowDown' || e.key === 'ArrowRight') void show(idx + 1);
  if (e.key === 'ArrowUp' || e.key === 'ArrowLeft') void show(idx - 1);
});
window.addEventListener('resize', render);

// pointer: mouse drag + touch (1-finger tool, 2-finger pinch zoom / pan)
const pts = new Map();
let pinchD = 0, browseAcc = 0;
// a long press on the slice view: the 3D turns to face this slice, centred on the pressed point (Detail here and
// Fly down then go there)
const PRESS_MS = 550, PRESS_SLOP = 8;
let press = null;
function pressStop() { if (press) { press.ac.abort(); press = null; } }
async function pressRun(signal, x, y) {
  try { await sleep(PRESS_MS, signal); } catch { return; }
  if (signal.aborted || press === null || press.ac.signal !== signal) return;
  press = null;
  v3AimAt(x, y);
}
// the image point of the slice view under (x, y), in image pixels; null beside the image
function sliceAt(x, y) {
  if (!frame || !lastTf || !cur) return null;
  const r = vp.getBoundingClientRect(), lp = clickToLocal(x, y, r, vp.clientWidth, vp.clientHeight), q = scr2img(lp.x, lp.y);
  return q.x >= 0 && q.y >= 0 && q.x <= frame.cols && q.y <= frame.rows ? q : null;
}
// the ringed point when it is on the slice on view
function markOnSlice() {
  const m = v3.mark, st = v3.stacks.get(seriesIndex(cur));
  const same = !!m && (cur === m.s || (!!v3.grid && v3.set.includes(seriesIndex(cur)) && v3.set.includes(seriesIndex(m.s))));   // one patient space
  const q = same && frameIsCurrent() ? imagePoint(frame.ipp, dsNums(frame.iop, 6), frame.spacing, m.p) : null;
  return q && q.off <= Math.max(0.5, st ? st.gap / 2 : 0) && q.x >= 0 && q.y >= 0 && q.x <= frame.cols && q.y <= frame.rows ? q : null;
}
function v3Has(k) { return !v3Panel().hidden && !!v3.grid && !!v3.done && !!v3.cam && v3.set.includes(k) && !!v3.stacks.get(k); }
// the 3D turned to an image point of the slice on view, which becomes the chosen point; false when it cannot
function v3AimSlice(q) {
  // (a stack without orientation tags is aimed on the same made-up axes its volume was built on)
  const st = v3.stacks.get(seriesIndex(cur));
  const P = slicePoint((frameIsCurrent() && frame.ipp) || slicePos(st, idx), st.X, st.Y, st.dc, st.dr, q.x, q.y);
  const cam = camFace(v3.grid, v3.cam, P, st.N, st.Y.map((v) => -v));
  if (!cam) return false;
  v3FlyStop();
  v3.cam = cam; v3.aimP = { p: P, cam, press: true };
  v3.mark = { p: P, s: cur };
  return true;
}
function v3AimAt(x, y) {
  const q = sliceAt(x, y); if (!q) return;
  if (!v3Has(seriesIndex(cur))) {
    // no 3D of this series to aim (with one of another on screen that is said): the point is ringed, for Share place
    const other = !v3Panel().hidden && v3.grid && v3.done ? `${T.v3AimOther}. ` : '';
    const p = frameIsCurrent() && imageAt(frame.ipp, dsNums(frame.iop, 6), frame.spacing, q);
    // (early: a 3D of this series built later starts aimed at it, v3Run)
    if (p) { v3.mark = { p, s: cur, early: true }; render(); toast(other + T.plMarked); } else if (other) toast(T.v3AimOther);
    return;
  }
  if (!v3AimSlice(q)) return;
  v3ViewSet('3d'); render();
  $('vHint').hidden = true;
  toast(T.v3Aimed);
  v3SetInfo(); v3Draw();
}
// is the chosen point still under the centre mark: the eye may have turned around it, not moved off it
function v3AimLive() {
  const a = v3.aimP, c = v3.cam;
  return !!a && !!c && a.cam.target.every((v, k) => v === c.target[k]);
}
// what Detail here and Fly down aim at: the chosen point while the view turns around it, else the picture's centre
function v3AimPoint(ray) {
  if (v3AimLive()) return v3.aimP.p;
  const p = v3PickAt(ray, 0, 0);
  return p ? texToPatient(v3.grid, p) : null;
}
vp.addEventListener('pointerdown', (e) => {
  // don't capture the pointer for overlay controls (demo buttons etc.) - capture
  // steals the pointerup and the button never gets its click.
  if (/** @type {HTMLElement} */ (e.target).closest('button, select, a, input')) return;
  if (vp.classList.contains('start')) return;   // nothing open: the finger scrolls the start page
  hideGesture();   // user is doing the gesture - get the demo out of the way
  vp.setPointerCapture(e.pointerId); pts.set(e.pointerId, { x: e.clientX, y: e.clientY, moved: 0 });
  if (pts.size === 2) {
    const [a, b] = [...pts.values()]; pinchD = Math.hypot(a.x - b.x, a.y - b.y);
    if (strayPinchPoint(tool, pts.size, measure.length)) { measure.pop(); render(); }
  }
  if ((tool === 'measure' || tool === 'angle') && frame && lastTf && pts.size === 1) {
    const r = vp.getBoundingClientRect();
    const cap = tool === 'angle' ? 3 : 2;
    if (measureKind !== tool || measure.length >= cap) measure = [];
    measureKind = tool;
    const lp = clickToLocal(e.clientX, e.clientY, r, vp.clientWidth, vp.clientHeight);
    measure.push(scr2img(lp.x, lp.y)); render();
  }
  pressStop();
  if (pts.size === 1 && tool !== 'measure' && tool !== 'angle') { const ac = new AbortController(); press = { ac, x0: e.clientX, y0: e.clientY }; void pressRun(ac.signal, e.clientX, e.clientY); }
  // double-tap: photo-app zoom toggle
  const now = performance.now();
  if (pts.size === 1 && dblTapZooms(tool, now - lastTap)) { zoom = dblTapZoomToggle(zoom); if (zoom === 1) { panX = panY = 0; } render(); }
  lastTap = now;
});
vp.addEventListener('pointerup', (e) => { pts.delete(e.pointerId); browseAcc = 0; pressStop(); });
vp.addEventListener('pointercancel', (e) => { pts.delete(e.pointerId); browseAcc = 0; pressStop(); });
vp.addEventListener('pointermove', (e) => {
  const p = pts.get(e.pointerId);
  if (!p) return;
  const k = localScale(vp.getBoundingClientRect(), vp.clientWidth);
  const dx = (e.clientX - p.x) * k, dy = (e.clientY - p.y) * k;
  // a held finger jitters: the press ends only once it is that far from where it came down
  if (press && Math.hypot(e.clientX - press.x0, e.clientY - press.y0) > PRESS_SLOP) pressStop();
  if (pts.size === 2) {
    p.x = e.clientX; p.y = e.clientY;
    const [a2, b2] = [...pts.values()];
    const d2 = Math.hypot(a2.x - b2.x, a2.y - b2.y);
    if (pinchD) zoom = clampZoom(zoom * (d2 / pinchD));
    pinchD = d2;
    panX += dx / 2; panY += dy / 2;
    render();
    return;
  }
  p.x = e.clientX; p.y = e.clientY;
  if (tool === 'wl' && frame && !frame.bitmap) { ({ wc, ww } = wlDrag(wc, ww, dx, dy)); render(); }
  else if (tool === 'pan') { panX += dx; panY += dy; render(); }
  else if (tool === 'zoom') { zoom = clampZoom(zoom * (1 - dy / 150)); render(); }
  else if (tool === 'browse' && cur && ready) {
    // Browse always scrolls slices, even when zoomed in (pan is on the Pan tool /
    // two fingers) - otherwise picking Browse while zoomed just panned the image.
    const step = Math.max(24, vp.clientHeight / Math.max(1, cur.instances.length));
    const r = browseSteps(browseAcc, Math.abs(dx) > Math.abs(dy) ? dx : dy, step);
    browseAcc = r.acc;
    if (r.steps) void show(idx + r.steps);
  }
});
// keep clicks/drags on the source badge (the "download full CD" link) from being
// captured by the viewport's pointer handlers (which would scroll instead of click)
['pointerdown', 'pointerup', 'pointermove', 'click'].forEach((ev) => $('srcbadge').addEventListener(ev, (e) => e.stopPropagation()));
$('lang').onchange = () => { localStorage.setItem('ce_lang', $('lang').value); applyLang($('lang').value); };
function applyMode(m) {
  mode = m; localStorage.setItem('ce_mode', m);
  document.body.classList.toggle('simple', m === 'simple');
  if (m === 'simple') { if (tool === 'pan') $('tBrowse').click(); $('tags').style.display = 'none'; }
  applyLang($('lang').value);
}
$('mode').onchange = () => applyMode($('mode').value);
applyLang(detectLang());
applyMode(mode);
drawEmpty();
// test/demo hook: #load=<same-origin zip url>
if (location.hash.startsWith('#load=')) {
  const u = location.hash.slice(6);
  void openAny({ url: u, label: u.split('/').pop() });
}
// dev screenshot hook: #cap=<url>||<seriesIdx>||<sliceIdx> - load, pick series, show slice
async function capHook() {
  const [u, si, ii] = decodeURIComponent(location.hash.slice(5)).split('||');
  await openAny({ url: u, label: u.split('/').pop() });
  if (series[+si]) await selectSeries(series[+si]);
  await show(+ii);
  if (frame) $('srcbadge').style.display = 'none';
}
if (location.hash.startsWith('#cap=')) void capHook();
// a shared place: the link this page was opened with, or one pasted into its address later
function placeFromPage() {
  let t = /** @type {any} */ (window).__place || '';
  /** @type {any} */ (window).__place = '';
  if (!t && location.hash.startsWith('#at=')) { t = location.hash; history.replaceState(null, '', location.pathname + location.search); }
  return t;
}
{
  let t = placeFromPage();
  if (!t) try { t = sessionStorage.getItem('ce_place') || ''; } catch { /* no storage: nothing kept */ }
  if (t) placeTake(t);
}
window.addEventListener('hashchange', () => { const t = placeFromPage(); if (t) placeTake(t); });
// the page is up: now the 3D engine's file
if (v3.on) void v3Engine();
