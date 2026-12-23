'use strict';
// 3D map viewer (no libraries). scene = core.mapmodel.scene. Drag to look, W A S D (or the arrows) to move, Q / E down
// and up, Shift faster, wheel to go forward and back. Returns {show, home, dispose, stats} or null without WebGL.
function viewMap(canvas, scene, on) {
  const gl = canvas.getContext('webgl', {antialias: true, alpha: false});
  if (!gl) return null;
  const inst = gl.getExtension('ANGLE_instanced_arrays');
  const dxt = gl.getExtension('WEBGL_compressed_texture_s3tc'), aniso = gl.getExtension('EXT_texture_filter_anisotropic');
  const raw = (s, T) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new T(u.buffer); };
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, `attribute vec3 p; attribute vec2 t; attribute vec4 c; attribute vec4 m0, m1, m2, m3;
    uniform mat4 vp; uniform vec3 eye; varying vec2 vt; varying vec4 vc; varying float d;
    void main() { vec3 w = m0.xyz * p.x + m1.xyz * p.y + m2.xyz * p.z + m3.xyz; gl_Position = vp * vec4(w, 1.0); vt = t; vc = c; d = distance(w, eye); }`));
  // colour = texture × baked vertex colour; two textures mix by the vertex alpha (map_nrm_bump2_tb2, read in the
  // game's shader). The light strength is ours: the scene's lights, normal maps and shadows are not drawn yet
  gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, `precision mediump float; varying vec2 vt; varying vec4 vc; varying float d;
    uniform sampler2D a, b; uniform float two, ht, cut, solid, sky; uniform vec3 fog; uniform float far;
    void main() { vec4 x = ht > 0.5 ? texture2D(a, vt) : vec4(0.6, 0.6, 0.62, 1.0); float al = x.a * vc.a;
      if (two > 0.5) { x = mix(x, texture2D(b, vt), vc.a); al = 1.0; }
      if (al < cut) discard;
      vec3 col = x.rgb * (sky > 0.5 ? vc.rgb : vc.rgb * 1.5 + 0.22);
      float f = sky > 0.5 ? 0.0 : clamp((d - far * 0.35) / (far * 0.9), 0.0, 0.6);
      gl_FragColor = vec4(mix(col, fog, f), solid > 0.5 ? 1.0 : al); }`));
  ['p', 't', 'c', 'm0', 'm1', 'm2', 'm3'].forEach((n, i) => gl.bindAttribLocation(pr, i, n));
  gl.linkProgram(pr); gl.useProgram(pr);
  const U = {}; ['vp', 'eye', 'a', 'b', 'two', 'ht', 'cut', 'solid', 'sky', 'fog', 'far'].forEach(n => { U[n] = gl.getUniformLocation(pr, n); });
  gl.uniform1i(U.a, 0); gl.uniform1i(U.b, 1);
  const buf = (d, t = gl.ARRAY_BUFFER) => { const b = gl.createBuffer(); gl.bindBuffer(t, b); gl.bufferData(t, d, gl.STATIC_DRAW); return b; };
  const TX = {}, pot = v => (v & (v - 1)) === 0;
  Object.entries(scene.textures).forEach(([n, t]) => {
    const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x); TX[n] = x;
    const d = raw(t.d, Uint8Array);
    let mips = false;
    if (dxt) {                                    // the picture, then its smaller copies when the file has them all
      const f = {1: dxt.COMPRESSED_RGBA_S3TC_DXT1_EXT, 3: dxt.COMPRESSED_RGBA_S3TC_DXT3_EXT, 5: dxt.COMPRESSED_RGBA_S3TC_DXT5_EXT}[t.f], bs = t.f === 1 ? 8 : 16;
      for (let l = 0, o = 0, w = t.w, h = t.h; ; l++) {
        const n = Math.max(1, (w + 3) >> 2) * Math.max(1, (h + 3) >> 2) * bs;
        if (o + n > d.length) break;
        gl.compressedTexImage2D(gl.TEXTURE_2D, l, f, w, h, 0, d.subarray(o, o + n));
        o += n;
        if (w === 1 && h === 1) { mips = pot(t.w) && pot(t.h); break; }
        w = Math.max(1, w >> 1); h = Math.max(1, h >> 1);
      }
    }
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([150, 150, 150, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    const w = pot(t.w) && pot(t.h) ? gl.REPEAT : gl.CLAMP_TO_EDGE;
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, w); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, w);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  });
  const M = scene.models.map(m => {
    let r = 0;
    const parts = m.parts.map(q => {
      const p = raw(q.p, Float32Array), i = raw(q.i, Uint16Array), n = p.length / 3;
      for (let k = 0; k < p.length; k += 3) r = Math.max(r, Math.hypot(p[k], p[k + 1], p[k + 2]));
      const t = q.t ? raw(q.t, Float32Array) : new Float32Array(0), c = q.c ? raw(q.c, Uint8Array) : new Uint8Array(0);
      // blended materials with nothing see-through in them are drawn as solid: two mixed textures, or a texture
      // without alpha and full vertex alpha
      const mt = scene.materials[q.m]; let full = true;
      for (let k = 3; k < c.length; k += 4) if (c[k] < 250) { full = false; break; }
      const solid = mt.eq[3] === 0 || !!mt.t2 || (mt.eq[3] === 5 && full && scene.textures[mt.t]?.f === 1);
      return {m: mt, solid, n: i.length, p: buf(p), i: buf(i, gl.ELEMENT_ARRAY_BUFFER),
        t: t.length === 2 * n ? buf(t) : null, c: c.length === 4 * n ? buf(c) : null};
    });
    return {name: m.name, parts, r};
  });
  // every use of a model: its matrix (3 axis rows, position)
  const blocks = scene.blocks.map(b => ({name: b.name, on: false, col: b.col ? raw(b.col, Float32Array) : null, uses: b.uses.map(([k, n, d]) => ({k, m: raw(d, Float32Array), n, vis: new Float32Array(12 * n), nv: 0, b: null}))}));
  let eye = [0, 60, 0], yaw = 0, pitch = -0.15, far = 9000, lo, hi;
  const isSky = b => /^sk\d/.test(b.name);
  function bounds() {
    lo = [1e9, 1e9, 1e9]; hi = [-1e9, -1e9, -1e9];
    blocks.filter(b => b.on && !isSky(b)).forEach(b => b.uses.forEach(u => { for (let j = 0; j < u.n; j++) for (let c = 0; c < 3; c++) {
      const v = u.m[12 * j + 9 + c]; if (u.n > 1 || b.uses.length < 4) { lo[c] = Math.min(lo[c], v); hi[c] = Math.max(hi[c], v); } } }));
  }
  function home() {
    bounds();
    const c = lo.map((v, k) => (v + hi[k]) / 2), r = Math.max(hi[0] - lo[0], hi[2] - lo[2], 300);
    if (lo[0] > hi[0]) return;
    eye = [c[0], hi[1] + r * 0.32, c[2] + r * 0.62]; yaw = 0; pitch = -0.42; draw();
  }
  const mul = (a, b) => { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return o; };
  const fwd = () => [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
  let stats = {draws: 0, tris: 0}, FOG = [0.55, 0.68, 0.82];
  // the collision itself, see-through: floors green, walls orange
  function drawCol(V) {
    if (!cbuf) {
      const c = new Uint8Array(T3.length / 3 * 4);
      for (let t = 0; t < T3.length; t += 9) {
        const u = [0, 1, 2].map(k => T3[t + 3 + k] - T3[t + k]), v = [0, 1, 2].map(k => T3[t + 6 + k] - T3[t + k]);
        const n = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]], y = Math.abs(n[1]) / (Math.hypot(...n) || 1);
        const s = 0.75 + 0.25 * Math.abs(n[0]) / (Math.hypot(n[0], n[2]) || 1), q = y > 0.6 ? [60, 200, 90] : [255, 140, 40];
        for (let k = 0; k < 3; k++) c.set([q[0] * s, q[1] * s, q[2] * s, 95], t / 9 * 12 + 4 * k);
      }
      cbuf = {p: buf(T3), c: buf(c)}; cn = T3.length / 3;
    }
    gl.uniformMatrix4fv(U.vp, false, V); gl.uniform1f(U.sky, 1); gl.uniform1f(U.ht, 0); gl.uniform1f(U.two, 0); gl.uniform1f(U.cut, 0); gl.uniform1f(U.solid, 0);
    gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFunc(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA); gl.depthMask(false);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-3, -300);
    for (let k = 1; k < 7; k++) { gl.disableVertexAttribArray(k); inst?.vertexAttribDivisorANGLE(k, 0); }
    gl.vertexAttrib4f(1, 0, 0, 0, 0);
    [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]].forEach((m, k) => gl.vertexAttrib3f(3 + k, ...m));
    gl.bindBuffer(gl.ARRAY_BUFFER, cbuf.p); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, cbuf.c); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, cn);
    gl.disable(gl.POLYGON_OFFSET_FILL); gl.depthMask(true);
  }
  let asked = 0;
  const redraw = () => { if (!asked) asked = requestAnimationFrame(() => { asked = 0; draw(); }); };   // at most once a frame
  function draw() {
    const dpr = window.devicePixelRatio || 1, w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    gl.viewport(0, 0, w, h); gl.clearColor(...FOG, 1); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    const f = 1 / Math.tan(0.5), n = 2, z = far * 3, asp = w / h;
    const P = new Float32Array([f / asp, 0, 0, 0, 0, f, 0, 0, 0, 0, (z + n) / (n - z), -1, 0, 0, 2 * z * n / (n - z), 0]);
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const R = [cy, sy * sp, sy * cp, 0, 0, cp, -sp, 0, -sy, cy * sp, cy * cp, 0, 0, 0, 0, 1];
    const view = e => mul(P, mul(R, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -e[0], -e[1], -e[2], 1]));
    const V = view(eye);
    gl.uniform3fv(U.eye, eye); gl.uniform3fv(U.fog, FOG); gl.uniform1f(U.far, far);
    stats = {draws: 0, tris: 0};
    // the uses in sight, once for all the parts of a model: not behind the eye, not outside the sides, not too small
    const seen = (u, s) => {
      const r = M[u.k].r, a = u.m; let c = 0;
      for (let j = 0; j < u.n; j++) {
        const o = 12 * j;
        if (!s) {
          const x = a[o + 9], y = a[o + 10], q = a[o + 11], big = r * Math.max(Math.hypot(a[o], a[o + 1], a[o + 2]), Math.hypot(a[o + 3], a[o + 4], a[o + 5]), Math.hypot(a[o + 6], a[o + 7], a[o + 8]));
          const cw = V[3] * x + V[7] * y + V[11] * q + V[15], cx = V[0] * x + V[4] * y + V[8] * q, cyy = V[1] * x + V[5] * y + V[9] * q + V[13];
          if (cw < -big || big / Math.max(cw, 1) < 0.004) continue;
          if (Math.abs(cx + V[12]) > Math.max(cw, 0) + big * 2.6 * Math.max(1, f / asp) || Math.abs(cyy) > Math.max(cw, 0) + big * 2.6 * f) continue;
        }
        u.vis.set(a.subarray(o, o + 12), 12 * c++);
      }
      u.nv = c;
      if (c && inst) { u.b ||= gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, u.b); gl.bufferData(gl.ARRAY_BUFFER, u.vis.subarray(0, 12 * c), gl.DYNAMIC_DRAW); }
      return c;
    };
    const list = [];
    blocks.forEach(b => { if (!b.on) return; const s = isSky(b); b.uses.forEach(u => seen(u, s) && M[u.k].parts.forEach(q => list.push([s ? 0 : q.solid ? 1 : q.m.afunc !== 7 ? 2 : 3, q, u, s]))); });
    list.sort((a, b) => a[0] - b[0] || a[1].m.off - b[1].m.off);
    for (const [pass, q, u, s] of list) {
      const m = q.m;
      gl.uniformMatrix4fv(U.vp, false, s ? view([0, 0, 0]) : V);
      gl.uniform1f(U.sky, s ? 1 : 0); gl.uniform1f(U.ht, TX[m.t] ? 1 : 0); gl.uniform1f(U.two, TX[m.t2] ? 1 : 0);
      gl.uniform1f(U.cut, m.afunc !== 7 ? Math.max(0.02, m.aref / 255) : 0); gl.uniform1f(U.solid, q.solid ? 1 : 0);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, TX[m.t2] || TX[m.t] || null);
      gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, TX[m.t] || null);
      gl.depthMask(!s && m.write);
      // layers lying on another surface (paths, moss…): the material's depth offset brings them forward, n / 256 steps
      // of 50 units (materials named …zp1 to …zp5 = 256 to 1280)
      if (m.off && !s) { gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-m.off / 256, -50 * m.off / 256); } else gl.disable(gl.POLYGON_OFFSET_FILL);
      if (m.cull && !s) { gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); } else gl.disable(gl.CULL_FACE);
      if (q.solid) gl.disable(gl.BLEND); else { gl.enable(gl.BLEND); gl.blendFunc(m.eq[2] === 1 ? gl.ONE : gl.SRC_ALPHA, m.eq[3] === 1 ? gl.ONE : gl.ONE_MINUS_SRC_ALPHA); }
      const at = (l, b, k, t, nm, d) => { if (!b) { gl.disableVertexAttribArray(l); gl.vertexAttrib4f(l, ...d); return; } gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, k, t, nm, 0, 0); };
      at(0, q.p, 3, gl.FLOAT, false); at(1, q.t, 2, gl.FLOAT, false, [0, 0, 0, 0]); at(2, q.c, 4, gl.UNSIGNED_BYTE, true, [0.6, 0.6, 0.6, 1]);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, q.i);
      if (inst) {
        gl.bindBuffer(gl.ARRAY_BUFFER, u.b);
        for (let k = 0; k < 4; k++) { gl.enableVertexAttribArray(3 + k); gl.vertexAttribPointer(3 + k, 3, gl.FLOAT, false, 48, 12 * k); inst.vertexAttribDivisorANGLE(3 + k, 1); }
        inst.drawElementsInstancedANGLE(gl.TRIANGLES, q.n, gl.UNSIGNED_SHORT, 0, u.nv);
        stats.draws++;
      } else for (let j = 0; j < u.nv; j++) {
        for (let k = 0; k < 4; k++) gl.vertexAttrib3f(3 + k, u.vis[12 * j + 3 * k], u.vis[12 * j + 3 * k + 1], u.vis[12 * j + 3 * k + 2]);
        gl.drawElements(gl.TRIANGLES, q.n, gl.UNSIGNED_SHORT, 0); stats.draws++;
      }
      stats.tris += q.n / 3 * u.nv;
    }
    gl.depthMask(true);
    if (seeCol && T3?.length) drawCol(V);
    on?.({eye, yaw, pitch, stats});
  }
  // collision (core.mapmodel.collision of the blocks shown): walking like a character instead of flying. Sizes and
  // speeds are ours (likely): eye 17 above the feet, body 4 wide on each side, steps up to 7
  const EYE = 17, RAD = 4, STEP = 7, CELL = 64;
  let walk = false, seeCol = false, T3 = null, grid = null, fall = 0, still = 0, cbuf = null, cn = 0;
  function buildCol() {
    const parts = blocks.filter(b => b.on && b.col).map(b => b.col), n = parts.reduce((a, p) => a + p.length, 0);
    T3 = new Float32Array(n); let at = 0; parts.forEach(p => { T3.set(p, at); at += p.length; });
    grid = new Map();
    for (let t = 0; t < n; t += 9) {
      const x0 = Math.floor(Math.min(T3[t], T3[t + 3], T3[t + 6]) / CELL), x1 = Math.floor(Math.max(T3[t], T3[t + 3], T3[t + 6]) / CELL);
      const z0 = Math.floor(Math.min(T3[t + 2], T3[t + 5], T3[t + 8]) / CELL), z1 = Math.floor(Math.max(T3[t + 2], T3[t + 5], T3[t + 8]) / CELL);
      if ((x1 - x0) * (z1 - z0) > 40000) continue;
      for (let x = x0; x <= x1; x++) for (let z = z0; z <= z1; z++) { const k = x * 100003 + z, c = grid.get(k); if (c) c.push(t); else grid.set(k, [t]); }
    }
    cbuf = null;
  }
  const near = (x, z, r) => {
    const s = new Set();
    for (let a = Math.floor((x - r) / CELL); a <= Math.floor((x + r) / CELL); a++) for (let b = Math.floor((z - r) / CELL); b <= Math.floor((z + r) / CELL); b++) (grid.get(a * 100003 + b) || []).forEach(t => s.add(t));
    return s;
  };
  // the highest floor at x, z not above y (null: none)
  function floorAt(x, z, y) {
    let best = null;
    for (const t of near(x, z, 0)) {
      const ax = T3[t], az = T3[t + 2], bx = T3[t + 3], bz = T3[t + 5], cx = T3[t + 6], cz = T3[t + 8];
      const d = (bz - cz) * (ax - cx) + (cx - bx) * (az - cz); if (Math.abs(d) < 1e-6) continue;
      const u = ((bz - cz) * (x - cx) + (cx - bx) * (z - cz)) / d, v = ((cz - az) * (x - cx) + (ax - cx) * (z - cz)) / d;
      if (u < -1e-4 || v < -1e-4 || u + v > 1.0001) continue;
      const h = u * T3[t + 1] + v * T3[t + 4] + (1 - u - v) * T3[t + 7];
      if (h <= y && (best === null || h > best)) best = h;
    }
    return best;
  }
  function closest(p, t) {                        // closest point of a triangle to p
    const A = [T3[t], T3[t + 1], T3[t + 2]], B = [T3[t + 3], T3[t + 4], T3[t + 5]], C = [T3[t + 6], T3[t + 7], T3[t + 8]];
    const sub = (a, b) => [a[0] - b[0], a[1] - b[1], a[2] - b[2]], dot = (a, b) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2], mix = (a, d, s) => [a[0] + d[0] * s, a[1] + d[1] * s, a[2] + d[2] * s];
    const ab = sub(B, A), ac = sub(C, A), ap = sub(p, A), d1 = dot(ab, ap), d2 = dot(ac, ap); if (d1 <= 0 && d2 <= 0) return A;
    const bp = sub(p, B), d3 = dot(ab, bp), d4 = dot(ac, bp); if (d3 >= 0 && d4 <= d3) return B;
    const vc = d1 * d4 - d3 * d2; if (vc <= 0 && d1 >= 0 && d3 <= 0) return mix(A, ab, d1 / (d1 - d3 || 1));
    const cp = sub(p, C), d5 = dot(ab, cp), d6 = dot(ac, cp); if (d6 >= 0 && d5 <= d6) return C;
    const vb = d5 * d2 - d1 * d6; if (vb <= 0 && d2 >= 0 && d6 <= 0) return mix(A, ac, d2 / (d2 - d6 || 1));
    const va = d3 * d6 - d5 * d4; if (va <= 0 && d4 - d3 >= 0 && d5 - d6 >= 0) return mix(B, sub(C, B), (d4 - d3) / ((d4 - d3) + (d5 - d6) || 1));
    const q = 1 / (va + vb + vc || 1); return mix(mix(A, ab, vb * q), ac, vc * q);
  }
  // pushed out of walls: two balls, over the step height and at the head
  function pushOut(e) {
    for (let it = 0; it < 4; it++) {
      let hit = false;
      for (const t of near(e[0], e[2], RAD)) for (const h of [STEP + RAD - EYE, -1]) {
        const p = [e[0], e[1] + h, e[2]], c = closest(p, t), dx = p[0] - c[0], dy = p[1] - c[1], dz = p[2] - c[2], d = Math.hypot(dx, dy, dz);
        if (d >= RAD || d < 1e-5) continue;
        const l = Math.hypot(dx, dz); if (l < 0.35 * d) continue;       // floor or ceiling, not a wall
        const k = Math.sqrt(Math.max(0, RAD * RAD - dy * dy)) - l; if (k <= 1e-3) continue;
        e[0] += dx / l * k; e[2] += dz / l * k; hit = true;
      }
      if (!hit) break;
    }
  }
  function walkBy(dx, dz, dt) {
    const n = Math.max(1, Math.ceil(Math.hypot(dx, dz) / (RAD * 0.5)));
    for (let k = 0; k < n; k++) {
      const e = [eye[0] + dx / n, eye[1], eye[2] + dz / n]; pushOut(e);
      const feet = e[1] - EYE, g = floorAt(e[0], e[2], feet + STEP);
      if (g === null && floorAt(eye[0], eye[2], eye[1] - EYE + STEP) !== null) break;      // no floor there: the edge of the map
      if (g !== null && g >= feet - 3 && fall <= 0) { e[1] = g + EYE; fall = 0; }
      eye = e;
    }
    const feet = eye[1] - EYE, g = floorAt(eye[0], eye[2], feet + STEP);
    if (g === null || Math.abs(g - feet) < 0.01) { fall = 0; return false; }
    fall += 500 * dt; const y = Math.max(g, feet - fall * dt); eye[1] = y + EYE; if (y === g) fall = 0;
    return y !== g;
  }
  function setWalk(v) {
    walk = v; fall = 0;
    if (!walk) return;
    // started inside the ground or under it: up to the lowest floor above
    if (floorAt(eye[0], eye[2], eye[1] - EYE + STEP) === null) { let y = null; for (let h = eye[1]; h < eye[1] + 3000; h += 25) { y = floorAt(eye[0], eye[2], h); if (y !== null) break; } if (y !== null) eye[1] = y + EYE; }
    go();
  }
  // controls
  const keys = new Set(); let drag = null, run = false, last = 0;
  const KEY = {KeyW: 1, KeyS: 1, KeyA: 1, KeyD: 1, KeyQ: 1, KeyE: 1, ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1};
  const go = () => { if (!run) { run = true; last = performance.now(); requestAnimationFrame(tick); } };
  const typing = e => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') && e.target.type !== 'checkbox';
  const down = e => { if (!document.body.contains(canvas)) return dispose(); if (typing(e) || e.ctrlKey || e.altKey || !KEY[e.code]) return; keys.add(e.code); e.preventDefault(); go(); };
  const up = e => keys.delete(e.code), blur = () => keys.clear();
  let fast = false; const shift = e => { fast = e.shiftKey; };
  function tick(now) {
    if ((!keys.size && !walk) || !document.body.contains(canvas)) { run = false; return; }
    const dt = Math.max(0, Math.min((now - last) / 1000, 0.1)), v = dt * (fast ? 900 : 260), k = c => +keys.has(c); last = now;
    const f = fwd(), r = [Math.cos(yaw), 0, -Math.sin(yaw)], a = k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown'), b = k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft'), c = k('KeyE') - k('KeyQ');
    if (walk) {
      const s = dt * (fast ? 260 : 90) / (Math.hypot(a, b) || 1), falling = walkBy((-Math.sin(yaw) * a + r[0] * b) * s, (-Math.cos(yaw) * a + r[2] * b) * s, dt);
      if (!falling && !keys.size) { run = false; draw(); return; }
    } else eye = eye.map((x, i) => x + v * (f[i] * a + r[i] * b + (i === 1 ? c : 0)));
    draw(); requestAnimationFrame(tick);
  }
  window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', blur);
  window.addEventListener('keydown', shift); window.addEventListener('keyup', shift);
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => { if (!drag) return; yaw += (e.clientX - drag[0]) * 0.004; pitch = Math.max(-1.55, Math.min(1.55, pitch + (e.clientY - drag[1]) * 0.004)); drag = [e.clientX, e.clientY]; redraw(); });
  canvas.addEventListener('pointerup', () => { drag = null; });
  canvas.addEventListener('wheel', e => { e.preventDefault(); if (walk) return; const f = fwd(), v = -Math.sign(e.deltaY) * (fast ? 200 : 60); eye = eye.map((x, i) => x + f[i] * v); redraw(); }, {passive: false});
  const ro = new ResizeObserver(() => draw()); ro.observe(canvas);
  function dispose() {
    ro.disconnect(); ['keydown', 'keyup'].forEach(t => { window.removeEventListener(t, down); window.removeEventListener(t, up); window.removeEventListener(t, shift); }); window.removeEventListener('blur', blur);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  return {show: names => { blocks.forEach(b => { b.on = names.includes(b.name); }); bounds(); far = Math.max(9000, hi[0] - lo[0], hi[2] - lo[2]); buildCol(); draw(); },
    walk: setWalk, showCol: v => { seeCol = v; draw(); }, hasCol: () => !!T3?.length, home, dispose, draw,
    at: (e, y, p) => { eye = [...e]; yaw = y; pitch = p; draw(); if (walk) setWalk(true); }, step: walkBy, eye: () => eye, stats: () => stats, blocks: blocks.map(b => b.name), dxt: !!dxt};
}

// the map screen in a corner of the 3D view: follows the camera, north up. The part shown is the game's choice: the
// layer of the smallest block box that holds the camera (core.minimap.block_at), else the part already shown
function miniMap(box, data) {
  const cv = box.querySelector('canvas'), x = cv.getContext('2d'), tag = box.querySelector('small');
  const L = data.layers.map(l => { const im = new Image(); im.onload = () => again(); im.src = l.url; return {...l, im}; });
  let cur = 0, zoom = 1, last = null;
  const inBox = (l, p) => [0, 1, 2].every(k => p[k] >= Math.min(l.box[k], l.box[k + 3]) && p[k] <= Math.max(l.box[k], l.box[k + 3]));
  function layer(p) {
    let best = null;
    for (const b of data.boxes) {
      if (best && b[1] >= best[1]) continue;
      const d = p.map((v, k) => v - b[2][k]);
      if (b[3].every((a, k) => Math.abs(d[0] * a[0] + d[1] * a[1] + d[2] * a[2]) <= b[4][k])) best = b;
    }
    const k = best ? L.findIndex(l => l.name === best[0]) : -1;
    if (k >= 0) return k;
    if (inBox(L[cur], p)) return cur;
    const j = L.findIndex(l => inBox(l, p));
    return j >= 0 ? j : cur;
  }
  function draw(s) {
    last = s;
    const dpr = window.devicePixelRatio || 1, w = cv.clientWidth, h = cv.clientHeight;
    if (!w) return;
    if (cv.width !== Math.round(w * dpr)) { cv.width = Math.round(w * dpr); cv.height = Math.round(h * dpr); }
    cur = layer(s.eye);
    const l = L[cur], px = (s.eye[0] + l.ox) / l.scale - l.x0, py = (s.eye[2] + l.oz) / l.scale - l.y0;
    x.setTransform(dpr, 0, 0, dpr, 0, 0); x.fillStyle = '#10151f'; x.fillRect(0, 0, w, h);
    x.save(); x.translate(w / 2, h / 2); x.scale(zoom, zoom); x.translate(-px, -py);
    if (l.im.complete && l.im.naturalWidth) x.drawImage(l.im, 0, 0, l.W, l.H);
    x.restore();
    // the camera: a point and where it looks (yaw 0 = north, up on the map)
    x.save(); x.translate(w / 2, h / 2); x.rotate(-s.yaw);
    x.fillStyle = 'rgba(90,170,255,.28)'; x.beginPath(); x.moveTo(0, 0); x.lineTo(-22, -40); x.lineTo(22, -40); x.closePath(); x.fill();
    x.fillStyle = '#fff'; x.strokeStyle = '#1b5fd0'; x.lineWidth = 2; x.beginPath(); x.moveTo(0, -9); x.lineTo(6, 7); x.lineTo(0, 3); x.lineTo(-6, 7); x.closePath(); x.fill(); x.stroke();
    x.restore();
    const sq = (k, n) => Math.floor((k + n) / 256), c = sq(px, l.x0), r = sq(py, l.y0);
    tag.textContent = (L.length > 1 ? `Part ${cur + 1} · ` : '') + (c >= 0 && c < 26 && r >= 0 ? `Square ${String.fromCharCode(65 + c)}${r + 1} · ` : '') + `X ${Math.round(s.eye[0])} Y ${Math.round(s.eye[1])} Z ${Math.round(s.eye[2])}`;
  }
  const again = () => { if (last) draw(last); };
  cv.addEventListener('wheel', e => { e.preventDefault(); e.stopPropagation(); zoom = Math.max(0.2, Math.min(4, zoom * (e.deltaY < 0 ? 1.25 : 0.8))); again(); }, {passive: false});
  cv.addEventListener('click', () => { box.classList.toggle('big'); again(); });
  return {draw, again};
}
