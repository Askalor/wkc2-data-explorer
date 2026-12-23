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
  const blocks = scene.blocks.map(b => ({name: b.name, on: false, uses: b.uses.map(([k, n, d]) => ({k, m: raw(d, Float32Array), n, vis: new Float32Array(12 * n), nv: 0, b: null}))}));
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
    on?.({eye, yaw, pitch, stats});
  }
  // controls
  const keys = new Set(); let drag = null, run = false, last = 0;
  const KEY = {KeyW: 1, KeyS: 1, KeyA: 1, KeyD: 1, KeyQ: 1, KeyE: 1, ArrowUp: 1, ArrowDown: 1, ArrowLeft: 1, ArrowRight: 1};
  const typing = e => /^(INPUT|TEXTAREA|SELECT)$/.test(e.target?.tagName || '') && e.target.type !== 'checkbox';
  const down = e => { if (!document.body.contains(canvas)) return dispose(); if (typing(e) || e.ctrlKey || e.altKey || !KEY[e.code]) return; keys.add(e.code); e.preventDefault(); if (!run) { run = true; last = performance.now(); requestAnimationFrame(tick); } };
  const up = e => keys.delete(e.code), blur = () => keys.clear();
  let fast = false; const shift = e => { fast = e.shiftKey; };
  function tick(now) {
    if (!keys.size || !document.body.contains(canvas)) { run = false; return; }
    const dt = Math.min((now - last) / 1000, 0.1), v = dt * (fast ? 900 : 260), k = c => +keys.has(c); last = now;
    const f = fwd(), r = [Math.cos(yaw), 0, -Math.sin(yaw)], a = k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown'), b = k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft'), c = k('KeyE') - k('KeyQ');
    eye = eye.map((x, i) => x + v * (f[i] * a + r[i] * b + (i === 1 ? c : 0)));
    draw(); requestAnimationFrame(tick);
  }
  window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', blur);
  window.addEventListener('keydown', shift); window.addEventListener('keyup', shift);
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => { if (!drag) return; yaw += (e.clientX - drag[0]) * 0.004; pitch = Math.max(-1.55, Math.min(1.55, pitch + (e.clientY - drag[1]) * 0.004)); drag = [e.clientX, e.clientY]; redraw(); });
  canvas.addEventListener('pointerup', () => { drag = null; });
  canvas.addEventListener('wheel', e => { e.preventDefault(); const f = fwd(), v = -Math.sign(e.deltaY) * (fast ? 200 : 60); eye = eye.map((x, i) => x + f[i] * v); redraw(); }, {passive: false});
  const ro = new ResizeObserver(() => draw()); ro.observe(canvas);
  function dispose() {
    ro.disconnect(); ['keydown', 'keyup'].forEach(t => { window.removeEventListener(t, down); window.removeEventListener(t, up); window.removeEventListener(t, shift); }); window.removeEventListener('blur', blur);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  return {show: names => { blocks.forEach(b => { b.on = names.includes(b.name); }); bounds(); far = Math.max(9000, hi[0] - lo[0], hi[2] - lo[2]); draw(); }, home, dispose, draw,
    at: (e, y, p) => { eye = e; yaw = y; pitch = p; draw(); }, stats: () => stats, blocks: blocks.map(b => b.name), dxt: !!dxt};
}
