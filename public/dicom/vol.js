// ClearEvo.com DICOM Viewer - the 3D panel's GPU half: one 8-bit 3D texture, ray-marched in a WebGL 2 shader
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
// A plain state object (vs) and functions taking it. The CPU copy of the volume stays in vs.cpu: tap-to-slice
// marches it (vol-logic.js pickW) and a lost GL context is rebuilt from it. The march here and pickW are twins:
// same box, same cut rule, same levels.

const VERT = `#version 300 es
in vec2 aPos;
out vec2 vNdc;
void main() { vNdc = aPos; gl_Position = vec4(aPos, 0.0, 1.0); }`;

const FRAG = `#version 300 es
precision highp float;
precision highp sampler3D;
uniform sampler3D uVol;
uniform mat4 uA;
uniform vec2 uHalf;
uniform int uKind;
uniform float uLevel;
uniform vec4 uPlane;
uniform float uCut;
uniform float uFace;
uniform float uStep;
uniform vec3 uTexel;
uniform vec3 uColor;
uniform vec2 uWin;
uniform float uAir;
uniform float uMmPerUnit;
uniform float uHuSpan;
uniform float uPersp;
uniform sampler2D uSlice;
uniform vec4 uSU;
uniform vec4 uSV;
uniform float uSliceA;
uniform float uA3;
uniform float uLevel2;
uniform vec2 uAlpha;
uniform vec3 uColor2;
in vec2 vNdc;
out vec4 oColor;

const vec3 BG = vec3(0.027, 0.059, 0.094);
const vec3 CYAN = vec3(0.165, 0.663, 0.878);

float vol(vec3 p) { return texture(uVol, p).r; }

// how much of the 3 x 3 x 3 voxels around p hold no slice (0) or lie outside the box: near 1 where the scanned
// range ended (CT padding, the end of a stack), low in real air (where a few clipped -1024 HU voxels sit alone)
float noDataShare(vec3 p) {
  ivec3 n = textureSize(uVol, 0);
  ivec3 q = ivec3(floor(p * vec3(n)));
  float c = 0.0;
  for (int z = -1; z <= 1; z++)
    for (int y = -1; y <= 1; y++)
      for (int x = -1; x <= 1; x++) {
        ivec3 r = q + ivec3(x, y, z);
        if (any(lessThan(r, ivec3(0))) || any(greaterThanEqual(r, n)) || texelFetch(uVol, r, 0).r == 0.0) c += 1.0;
      }
  return c / 27.0;
}

// does the trilinear footprint of p (its 2 x 2 x 2 voxels) touch a voxel no slice wrote? (real air is never 0)
bool touchesNoData(vec3 p) {
  ivec3 n = textureSize(uVol, 0);
  ivec3 q = ivec3(floor(p * vec3(n) - 0.5));
  for (int z = 0; z <= 1; z++)
    for (int y = 0; y <= 1; y++)
      for (int x = 0; x <= 1; x++) {
        ivec3 r = clamp(q + ivec3(x, y, z), ivec3(0), n - 1);
        if (texelFetch(uVol, r, 0).r == 0.0) return true;
      }
  return false;
}

vec2 boxHit(vec3 o, vec3 d) {
  vec3 dd = d + vec3(1e-9) * vec3(equal(d, vec3(0.0)));
  vec3 a = (vec3(0.0) - o) / dd, b = (vec3(1.0) - o) / dd;
  vec3 lo = min(a, b), hi = max(a, b);
  return vec2(max(max(lo.x, lo.y), max(lo.z, 0.0)), min(min(hi.x, hi.y), hi.z));
}

vec3 shade(vec3 p, float tRel, vec3 base) {
  // a two-voxel central difference: smooth enough that a stack's one-voxel stair does not stripe the shading
  vec3 e = 2.0 * uTexel;
  vec3 g = vec3(vol(p + vec3(e.x, 0, 0)) - vol(p - vec3(e.x, 0, 0)),
                vol(p + vec3(0, e.y, 0)) - vol(p - vec3(0, e.y, 0)),
                vol(p + vec3(0, 0, e.z)) - vol(p - vec3(0, 0, e.z))) / (2.0 * e);
  vec3 n = transpose(mat3(uA)) * g;
  float ln = length(n);
  n = ln > 1e-6 ? -n / ln : vec3(0.0, 0.0, 1.0);
  vec3 L = normalize(vec3(0.35, 0.45, 1.0));
  float diff = abs(dot(n, L));
  float spec = pow(max(dot(reflect(-L, n), vec3(0.0, 0.0, 1.0)), 0.0), 24.0) * 0.22;
  vec3 c = base * (0.22 + 0.78 * diff) + vec3(spec);
  return c * mix(1.0, 0.62, clamp(tRel, 0.0, 1.0));
}

// front to back: a layer of colour c and opacity a over what is in front of it
void addLayer(inout vec3 acc, inout float A, vec3 c, float a) { acc += (1.0 - A) * a * c; A += (1.0 - A) * a; }

void main() {
  // the eye at the view's origin, rays of unit length in view units (uPersp = tan(half the field of view)); 0 = parallel
  vec3 o, d;
  if (uPersp > 0.0) {
    o = (uA * vec4(0.0, 0.0, 0.0, 1.0)).xyz;
    d = (uA * vec4(normalize(vec3(vNdc * uHalf * uPersp, -1.0)), 0.0)).xyz;
  } else {
    o = (uA * vec4(vNdc * uHalf, 2.0, 1.0)).xyz;
    d = (uA * vec4(0.0, 0.0, -1.0, 0.0)).xyz;
  }
  // the current slice: where this ray meets its plane, and the image coordinates there (worked out for every pixel
  // first: the frame line needs their screen derivatives)
  float dn = dot(uPlane.xyz, d), on = dot(uPlane.xyz, o) - uPlane.w;
  bool par = abs(dn) <= 1e-9;
  float tp = par ? -1.0 : -on / dn;
  vec3 pp = o + d * tp;
  vec2 uv = vec2(dot(uSU.xyz, pp) + uSU.w, dot(uSV.xyz, pp) + uSV.w);
  vec2 fw = max(fwidth(uv), vec2(1e-6));
  vec2 h = boxHit(o, d);
  if (h.x >= h.y) { oColor = vec4(BG, 1.0); return; }
  float t0 = h.x, t1 = h.y;
  bool viaFace = false;
  if (uCut != 0.0) {
    if (par) {
      if (on > 0.0) t1 = t0 - 1.0;
    } else if (dn < 0.0) {
      if (tp > t0) { t0 = tp; viaFace = true; }
    } else {
      t1 = min(t1, tp);
    }
  }
  // the eye inside the scan passes through the tissue it is in (a surface counts once the ray has left it) - unless
  // the cut took that tissue away: then the ray starts on the cut face, as the tap's march does
  bool eyeIn = uPersp > 0.0 && t0 <= 0.0;
  // the slice layer: its own image (as the slice view shows it) where the ray meets it, a cyan line round its edge
  bool sOn = uSliceA > 0.0 && !par && tp >= t0 - 1e-5 && tp <= h.y + 1e-5 && all(greaterThanEqual(uv, vec2(0.0))) && all(lessThanEqual(uv, vec2(1.0)));
  vec3 sCol = vec3(0.0);
  float sA = 0.0;
  if (sOn) {
    sCol = vec3(texture(uSlice, uv).r);
    sA = uSliceA;
    float e = min(min(uv.x, 1.0 - uv.x) / fw.x, min(uv.y, 1.0 - uv.y) / fw.y);
    if (e < 1.6) { sCol = CYAN; sA = max(uSliceA, 0.85); }
  }
  bool sDone = !sOn;
  vec3 acc = vec3(0.0);
  float A = 0.0;
  if (t0 < t1 && uA3 > 0.0) {
    if (uKind == 0) {
      vec3 c3 = vec3(0.0);
      float tHit = -1.0;
      float v0 = vol(o + d * (t0 + uStep * 0.5));
      if (viaFace && v0 >= uFace && (!sOn || v0 >= uLevel)) {
        // the cut face: the volume's own values there. Where the ray meets the slice image, that image is the face and
        // the march goes on to the surface behind it - unless the look's own tissue is cut there (the march would
        // stop at once and light the inside of the cut as if it were skin)
        c3 = mix(vec3(clamp((v0 - uWin.x) / max(1e-4, uWin.y - uWin.x), 0.0, 1.0)), CYAN, 0.10);
        tHit = t0;
      } else if (!eyeIn && !viaFace && v0 >= uLevel) {
        // the scan's own edge cuts through tissue here: show the image on that face
        c3 = vec3(clamp((v0 - uWin.x) / max(1e-4, uWin.y - uWin.x), 0.0, 1.0)) * 0.85;
        tHit = t0;
      } else {
        float t = t0;
        bool outside = !eyeIn || vol(o + d * t0) < uLevel;
        for (int i = 0; i < 2048; i++) {
          if (t > t1) break;
          float v = vol(o + d * t);
          if (v < uLevel) outside = true;
          if (v >= uLevel && outside) {
            float a = max(t0, t - uStep), b = t;
            for (int k = 0; k < 6; k++) { float m = 0.5 * (a + b); if (vol(o + d * m) >= uLevel) b = m; else a = m; }
            tHit = b;
            if (noDataShare(o + d * (b - 3.0 * uStep)) > 0.4) {
              // the data ends here, it is no surface of the body: show the image, as on the box faces
              c3 = vec3(clamp((vol(o + d * (b + uStep)) - uWin.x) / max(1e-4, uWin.y - uWin.x), 0.0, 1.0)) * 0.85;
            } else {
              c3 = shade(o + d * b, (b - h.x) / 2.0, uColor);
            }
            break;
          }
          t += uStep;
        }
      }
      if (tHit >= 0.0) {
        if (!sDone && tp <= tHit + 1e-5) { addLayer(acc, A, sCol, sA); sDone = true; }
        addLayer(acc, A, c3, uA3);
      }
    } else if (uKind == 3) {
      // see-through: every boundary of the body is a thin half-clear layer (skin, then bone on a CT); the slice where
      // the march passes it
      float prev = vol(o + d * t0);
      float t = t0 + uStep;
      for (int i = 0; i < 2048; i++) {
        if (t > t1 || A > 0.97) break;
        if (!sDone && tp <= t) { addLayer(acc, A, sCol, sA); sDone = true; }
        float v = vol(o + d * t);
        for (int L = 0; L < 2; L++) {
          float lv = L == 0 ? uLevel : uLevel2;
          if (lv < 0.0 || (prev < lv) == (v < lv)) continue;
          bool rising = prev < lv;
          float a = t - uStep, b = t;
          for (int k = 0; k < 5; k++) { float m = 0.5 * (a + b); if ((vol(o + d * m) >= lv) == rising) b = m; else a = m; }
          // where the scanned range ends (a voxel no slice wrote, next to the crossing) there is no boundary of the body
          float vx = uStep / 0.7;
          if (touchesNoData(o + d * b) || touchesNoData(o + d * (b - vx)) || touchesNoData(o + d * (b + vx))) continue;
          addLayer(acc, A, shade(o + d * b, (b - h.x) / 2.0, L == 0 ? uColor : uColor2), (L == 0 ? uAlpha.x : uAlpha.y) * uA3);
        }
        prev = v;
        t += uStep;
      }
    } else {
      // the projections (brightest, X-ray) have no depth: the slice lies over them
      if (!sDone) { addLayer(acc, A, sCol, sA); sDone = true; }
      float g;
      if (uKind == 1) {
        float best = 0.0;
        for (int i = 0; i < 2048; i++) {
          float t = t0 + float(i) * uStep;
          if (t > t1) break;
          best = max(best, vol(o + d * t));
        }
        g = clamp((best - uWin.x) / max(1e-4, uWin.y - uWin.x), 0.0, 1.0) * (0.4 + 1.2 * uLevel);
      } else {
        float sum = 0.0;
        for (int i = 0; i < 2048; i++) {
          float t = t0 + float(i) * uStep;
          if (t > t1) break;
          sum += max(0.0, vol(o + d * t) - uAir);
        }
        // line integral of attenuation relative to water (HU + 1000) / 1000, x 0.02 per mm, gain from the slider
        float mu = sum * uHuSpan / 1000.0 * uStep * uMmPerUnit * 0.02;
        g = 1.0 - exp(-mu * exp2((uLevel - 0.5) * 6.0) * 0.12);
      }
      addLayer(acc, A, uKind == 1 ? vec3(1.0) : vec3(0.96, 0.97, 1.0), clamp(g, 0.0, 1.0) * uA3);
    }
  }
  if (!sDone) addLayer(acc, A, sCol, sA);
  oColor = vec4(acc + (1.0 - A) * BG, 1.0);
}`;

function compile(gl, type, src) {
  const s = gl.createShader(type);
  gl.shaderSource(s, src);
  gl.compileShader(s);
  if (!gl.getShaderParameter(s, gl.COMPILE_STATUS))
    throw new Error(`3D shader: ${gl.getShaderInfoLog(s)}`);
  return s;
}

function setup(vs) {
  const gl = vs.gl;
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, VERT));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, FRAG));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS))
    throw new Error(`3D program: ${gl.getProgramInfoLog(p)}`);
  vs.prog = p;
  vs.loc = {};
  for (const n of ['uVol', 'uA', 'uHalf', 'uKind', 'uLevel', 'uPlane', 'uCut', 'uFace', 'uStep', 'uTexel', 'uColor', 'uWin', 'uAir', 'uMmPerUnit', 'uHuSpan', 'uPersp', 'uLevel2', 'uAlpha', 'uColor2', 'uSlice', 'uSU', 'uSV', 'uSliceA', 'uA3'])
    vs.loc[n] = gl.getUniformLocation(p, n);
  const buf = gl.createBuffer();
  gl.bindBuffer(gl.ARRAY_BUFFER, buf);
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 1, -1, -1, 1, 1, 1]), gl.STATIC_DRAW);
  const a = gl.getAttribLocation(p, 'aPos');
  gl.enableVertexAttribArray(a);
  gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0);
  vs.tex = null;
  vs.sliceTex = null;
  if (vs.dims)
    upload(vs);
  if (vs.sliceSrc)
    uploadSlice(vs);
}

// a WebGL 2 view on the canvas, or null where the browser has none (the panel then says so)
export function volCreate(canvas, onLost) {
  const gl = canvas.getContext('webgl2', { antialias: false, depth: false, stencil: false, preserveDrawingBuffer: true });
  if (!gl)
    return null;
  const vs = { gl, canvas, prog: null, loc: null, tex: null, dims: null, cpu: null, lost: false, sliceTex: null, sliceSrc: null };
  setup(vs);
  canvas.addEventListener('webglcontextlost', (e) => {
    e.preventDefault();
    vs.lost = true;
    onLost(true);
  });
  canvas.addEventListener('webglcontextrestored', () => {
    vs.lost = false;
    setup(vs);
    onLost(false);
  });
  return vs;
}

function upload(vs) {
  const gl = vs.gl, { nx, ny, nz } = vs.dims;
  if (vs.tex)
    gl.deleteTexture(vs.tex);
  vs.tex = gl.createTexture();
  gl.bindTexture(gl.TEXTURE_3D, vs.tex);
  gl.texStorage3D(gl.TEXTURE_3D, 1, gl.R8, nx, ny, nz);
  for (const k of [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T, gl.TEXTURE_WRAP_R])
    gl.texParameteri(gl.TEXTURE_3D, k, gl.CLAMP_TO_EDGE);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
  gl.texParameteri(gl.TEXTURE_3D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, 0, nx, ny, nz, gl.RED, gl.UNSIGNED_BYTE, vs.cpu.vol);
}

function uploadSlice(vs) {
  const gl = vs.gl;
  if (!vs.sliceTex) {
    vs.sliceTex = gl.createTexture();
    gl.bindTexture(gl.TEXTURE_2D, vs.sliceTex);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
  }
  gl.bindTexture(gl.TEXTURE_2D, vs.sliceTex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 4);
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, vs.sliceSrc);
}
// the current slice's image as the slice view draws it (a canvas or a decoded bitmap), for the slice layer
export function volSlice(vs, src) {
  vs.sliceSrc = src;
  if (!vs.lost)
    uploadSlice(vs);
}

// a new volume: a texture of these dimensions over the CPU copy (the engine's volume, { vol }: its view is read at
// each upload, as the engine's memory may have moved since; the build writes into it, then volSync)
export function volAlloc(vs, dims, cpu) {
  vs.dims = dims;
  vs.cpu = cpu;
  if (!vs.lost)
    upload(vs);
}

// layers [z0, z1) of the CPU copy changed: send them to the GPU
export function volSync(vs, z0, z1) {
  if (vs.lost || !vs.dims || z1 <= z0)
    return;
  const gl = vs.gl, { nx, ny } = vs.dims;
  gl.bindTexture(gl.TEXTURE_3D, vs.tex);
  gl.pixelStorei(gl.UNPACK_ALIGNMENT, 1);
  gl.texSubImage3D(gl.TEXTURE_3D, 0, 0, 0, z0, nx, ny, z1 - z0, gl.RED, gl.UNSIGNED_BYTE, vs.cpu.vol, z0 * nx * ny);
}

// the canvas backing store: device pixels, capped so a phone's fill rate keeps up
export function volFit(vs, cssW, cssH, dpr, maxPx) {
  let k = dpr;
  if (cssW * cssH * k * k > maxPx)
    k = Math.sqrt(maxPx / (cssW * cssH));
  const w = Math.max(1, Math.round(cssW * k)), h = Math.max(1, Math.round(cssH * k));
  if (vs.canvas.width !== w || vs.canvas.height !== h) {
    vs.canvas.width = w;
    vs.canvas.height = h;
  }
}

// p: { A (view -> tex, 16), half [x, y], kind 0 surface / 1 mip / 2 xray / 3 see-through, level, plane {n, c}, cut, face,
//      step, color [3], win [lo, hi] (0..1), air (0..1), mmPerUnit, huSpan, persp (0 = parallel rays), level2 (-1 = none),
//      alpha [2], color2 [3], a3 (the 3D layer's opacity), sliceMap (8: texture point -> slice image, null = no slice),
//      sliceA (the slice layer's opacity) }
export function volDraw(vs, p) {
  if (vs.lost || !vs.dims)
    return;
  const gl = vs.gl, L = vs.loc;
  gl.viewport(0, 0, vs.canvas.width, vs.canvas.height);
  gl.useProgram(vs.prog);
  gl.activeTexture(gl.TEXTURE0);
  gl.bindTexture(gl.TEXTURE_3D, vs.tex);
  gl.uniform1i(L.uVol, 0);
  gl.uniformMatrix4fv(L.uA, false, Float32Array.from(p.A));
  gl.uniform2f(L.uHalf, p.half[0], p.half[1]);
  gl.uniform1i(L.uKind, p.kind);
  gl.uniform1f(L.uLevel, p.level);
  gl.uniform4f(L.uPlane, p.plane.n[0], p.plane.n[1], p.plane.n[2], p.plane.c);
  gl.uniform1f(L.uCut, p.cut ? 1 : 0);
  gl.uniform1f(L.uFace, p.face);
  gl.uniform1f(L.uStep, p.step);
  gl.uniform3f(L.uTexel, 1 / vs.dims.nx, 1 / vs.dims.ny, 1 / vs.dims.nz);
  gl.uniform3f(L.uColor, p.color[0], p.color[1], p.color[2]);
  gl.uniform2f(L.uWin, p.win[0], p.win[1]);
  gl.uniform1f(L.uAir, p.air);
  gl.uniform1f(L.uMmPerUnit, p.mmPerUnit);
  gl.uniform1f(L.uHuSpan, p.huSpan);
  gl.uniform1f(L.uPersp, p.persp || 0);
  const sm = p.sliceMap || [0, 0, 0, 0, 0, 0, 0, 0];
  gl.uniform4f(L.uSU, sm[0], sm[1], sm[2], sm[3]);
  gl.uniform4f(L.uSV, sm[4], sm[5], sm[6], sm[7]);
  gl.uniform1f(L.uSliceA, p.sliceMap && vs.sliceTex ? p.sliceA : 0);
  gl.uniform1f(L.uA3, p.a3 ?? 1);
  gl.activeTexture(gl.TEXTURE1);
  gl.bindTexture(gl.TEXTURE_2D, vs.sliceTex);
  gl.uniform1i(L.uSlice, 1);
  gl.uniform1f(L.uLevel2, p.level2 ?? -1);
  const al = p.alpha || [0, 0], c2 = p.color2 || p.color;
  gl.uniform2f(L.uAlpha, al[0], al[1]);
  gl.uniform3f(L.uColor2, c2[0], c2[1], c2[2]);
  gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
}

// free the GPU texture and the CPU copy (a new open, or the panel switched off)
// an empty view: nothing drawn (the canvas keeps its last picture otherwise: preserveDrawingBuffer)
function clearView(vs) {
  if (vs.lost)
    return;
  const gl = vs.gl;
  gl.viewport(0, 0, vs.canvas.width, vs.canvas.height);
  gl.clearColor(0.027, 0.059, 0.094, 1);
  gl.clear(gl.COLOR_BUFFER_BIT);
}

export function volFree(vs) {
  clearView(vs);
  if (vs.tex && !vs.lost)
    vs.gl.deleteTexture(vs.tex);
  if (vs.sliceTex && !vs.lost)
    vs.gl.deleteTexture(vs.sliceTex);
  vs.tex = null;
  vs.sliceTex = null;
  vs.sliceSrc = null;
  vs.dims = null;
  vs.cpu = null;
}
