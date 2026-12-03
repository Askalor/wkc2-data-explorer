'use strict';
// Small WebGL viewer for item models (no libraries): drag to turn, right-drag (or Shift+drag) to move,
// wheel to zoom at the pointer, double-click to reset. Returns {draw, set, ready, snapshot, dispose}.
// model = {meshes: [{p: [x,y,z…], uv: [u,v…], i: [a,b,c…], tex: name}], textures: {name: url}}
function viewModel(canvas, model) {
  const gl = canvas.getContext('webgl', {antialias: true, preserveDrawingBuffer: true});
  if (!gl) { canvas.replaceWith(Object.assign(document.createElement('p'), {className: 'sub', textContent: 'This view needs WebGL.'})); return; }
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, `attribute vec3 p; attribute vec3 n; attribute vec2 t; attribute vec2 t2; uniform mat4 m; uniform mat3 r;
    varying vec3 vn; varying vec2 vt; varying vec2 vt2; void main() { gl_Position = m * vec4(p, 1.0); vn = r * n; vt = t; vt2 = t2; }`));
  // approximations of the game's shaders: colour × light, sphere-map reflection (…ammap) scaled by …am,
  // glow mask (…gl); glowing parts: a scrolling colour (…txsc_01) under a pattern (…txsc_al01), unlit
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, `precision mediump float; varying vec3 vn; varying vec2 vt; varying vec2 vt2;
    uniform sampler2D tx; uniform sampler2D am; uniform sampler2D env; uniform sampler2D glm; uniform sampler2D ov;
    uniform float ht; uniform float hAm; uniform float hEnv; uniform float hGl; uniform float glow; uniform float hOv; uniform float time;
    void main() {
      vec3 N = normalize(vn); if (!gl_FrontFacing) N = -N;
      if (glow > 0.5) {
        vec3 c = texture2D(tx, vt + vec2(0.0, -time * 0.12)).rgb;
        if (hOv > 0.5) { vec4 o = texture2D(ov, vt2); c = mix(c, o.rgb, o.a); }
        float f = pow(1.0 - abs(N.z), 2.0);
        gl_FragColor = vec4(c * (1.05 + 0.7 * f) + vec3(0.08) * f, 1.0); return;
      }
      vec4 c = ht > 0.5 ? texture2D(tx, vt) : vec4(0.75, 0.75, 0.78, 1.0); if (c.a < 0.3) discard;
      vec3 l = normalize(vec3(0.4, 0.6, 0.7)); float d = max(dot(N, l), 0.0) * 0.8 + abs(dot(N, l)) * 0.2;
      vec3 col = c.rgb * (0.55 + 0.7 * d);
      if (hEnv > 0.5) { vec3 e = texture2D(env, N.xy * 0.5 + 0.5).rgb; float k = hAm > 0.5 ? dot(texture2D(am, vt).rgb, vec3(0.33)) : 0.45; col += e * k * 0.9; }
      if (hGl > 0.5) col += c.rgb * texture2D(glm, vt).r * 0.6;
      gl_FragColor = vec4(col, 1.0);
    }`));
  gl.linkProgram(prog); gl.useProgram(prog);
  const loc = {p: gl.getAttribLocation(prog, 'p'), n: gl.getAttribLocation(prog, 'n'), t: gl.getAttribLocation(prog, 't'), t2: gl.getAttribLocation(prog, 't2')};
  ['m', 'r', 'ht', 'hAm', 'hEnv', 'hGl', 'glow', 'hOv', 'time', 'tx', 'am', 'env', 'glm', 'ov'].forEach(u => { loc[u] = gl.getUniformLocation(prog, u); });
  gl.uniform1i(loc.tx, 0); gl.uniform1i(loc.am, 1); gl.uniform1i(loc.env, 2); gl.uniform1i(loc.glm, 3); gl.uniform1i(loc.ov, 4);
  // bounds, centre and size
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  model.meshes.forEach(m => { for (let k = 0; k < m.p.length; k += 3) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], m.p[k + c]); mx[c] = Math.max(mx[c], m.p[k + c]); } });
  const ctr = mn.map((v, c) => (v + mx[c]) / 2), ext = mx.map((v, c) => v - mn[c]), rad = Math.max(...ext) / 2 || 1,
    deep = Math.hypot(...ext) / 2 || 1;
  // front view (icons): the longest side upright, looking through the thinnest side (the flat of a blade);
  // armor (model.upright) stands as the character wears it, seen from the front
  const front = model.upright ? [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1] : (() => {
    const ax = [0, 1, 2].sort((a, b) => ext[a] - ext[b]), e = k => [0, 1, 2].map(c => +(c === k));
    const y = e(ax[2]), x = e(ax[1]), z = [x[1] * y[2] - x[2] * y[1], x[2] * y[0] - x[0] * y[2], x[0] * y[1] - x[1] * y[0]];
    return [x[0], y[0], z[0], 0, x[1], y[1], z[1], 0, x[2], y[2], z[2], 0, 0, 0, 0, 1];
  })();
  const texs = {}, loads = [];
  Object.entries(model.textures || {}).forEach(([name, url]) => {
    const t = gl.createTexture(), img = new Image();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([190, 190, 195, 255]));
    loads.push(new Promise(ok => { img.addEventListener('load', ok); img.addEventListener('error', ok); }));
    img.onload = () => { gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT); draw(); };
    img.src = url; texs[name] = t;
  });
  const parts = model.meshes.map(m => {
    // flat-ish normals: per vertex, summed from its triangles
    const n = new Float32Array(m.p.length);
    for (let k = 0; k < m.i.length; k += 3) {
      const [a, b, c] = [m.i[k] * 3, m.i[k + 1] * 3, m.i[k + 2] * 3];
      const u = [0, 1, 2].map(q => m.p[b + q] - m.p[a + q]), v = [0, 1, 2].map(q => m.p[c + q] - m.p[a + q]);
      const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      [a, b, c].forEach(x => { for (let q = 0; q < 3; q++) n[x + q] += f[q]; });
    }
    const buf = data => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(m.i), gl.STATIC_DRAW);
    const uv = m.uv.length ? new Float32Array(m.uv) : new Float32Array(m.p.length / 3 * 2);
    const uv2 = m.uv2?.length ? new Float32Array(m.uv2) : uv;
    return {p: buf(new Float32Array(m.p)), n: buf(n), t: buf(uv), t2: buf(uv2), ib, count: m.i.length, tex: texs[m.tex],
      am: texs[m.am], env: texs[m.env], gl: texs[m.gl], ov: texs[m.over], glow: m.glow ? 1 : 0};
  });
  // view: turn around the vertical axis, tilt, zoom
  const home = {yaw: 0.6, pitch: 0.25, zoom: 1, px: 0, py: 0, roll: 0};
  let view = {...home};
  const mul = (a, b) => { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return o; };
  function draw() {
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    const cy = Math.cos(view.yaw), sy = Math.sin(view.yaw), cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
    // rotation (yaw about y, then pitch about x), column-major
    const R = view.rot || [cy, sy * sp, -sy * cp, 0, 0, cp, sp, 0, sy, -cy * sp, cy * cp, 0, 0, 0, 0, 1];
    const s = 1 / rad * view.zoom, asp = canvas.width / canvas.height;
    const T = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -ctr[0], -ctr[1], -ctr[2], 1];
    const kx = s * 0.9 * (asp > 1 ? 1 / asp : 1), ky = s * 0.9 * (asp > 1 ? 1 : asp);
    // depth does not follow the zoom: the whole model (half its diagonal from the centre) always stays between
    // the near and far planes, so zooming in never slices parts off
    const S = [kx, 0, 0, 0, 0, ky, 0, 0, 0, 0, -1 / (deep * 1.02), 0, 0, 0, 0, 1];
    // roll about the view axis (for icons), then move the picture (pan, in clip units)
    const cr = Math.cos(view.roll), sr = Math.sin(view.roll);
    const Z = [cr, sr, 0, 0, -sr, cr, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    const P = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, view.px, view.py, 0, 1];
    const M = mul(P, mul(S, mul(Z, mul(R, T))));
    gl.uniformMatrix4fv(loc.m, false, new Float32Array(M));
    gl.uniform1f(loc.time, (performance.now() - t0) / 1000);
    gl.uniformMatrix3fv(loc.r, false, new Float32Array([R[0], R[1], R[2], R[4], R[5], R[6], R[8], R[9], R[10]]));
    for (const pt of parts) {
      const at = (l, b, n) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 0, 0); };
      at(loc.p, pt.p, 3); at(loc.n, pt.n, 3); if (loc.t >= 0) at(loc.t, pt.t, 2); if (loc.t2 >= 0) at(loc.t2, pt.t2, 2);
      gl.uniform1f(loc.ht, pt.tex ? 1 : 0); gl.uniform1f(loc.glow, pt.glow);
      [['tex', 0, null], ['am', 1, 'hAm'], ['env', 2, 'hEnv'], ['gl', 3, 'hGl'], ['ov', 4, 'hOv']].forEach(([k, unit, flag]) => {
        gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, pt[k] || null);
        if (flag) gl.uniform1f(loc[flag], pt[k] ? 1 : 0);
      });
      gl.activeTexture(gl.TEXTURE0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, pt.ib);
      gl.drawElements(gl.TRIANGLES, pt.count, gl.UNSIGNED_SHORT, 0);
    }
  }
  let drag = null;
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => { drag = {x: e.clientX, y: e.clientY, pan: e.button !== 0 || e.shiftKey}; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => {
    if (!drag) return;
    const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
    if (drag.pan) { view.px += dx * 2 / canvas.clientWidth; view.py -= dy * 2 / canvas.clientHeight; }
    else { view.yaw += dx * 0.01; view.pitch = Math.max(-1.5, Math.min(1.5, view.pitch + dy * 0.01)); }
    drag.x = e.clientX; drag.y = e.clientY; draw();
  });
  canvas.addEventListener('pointerup', () => { drag = null; });
  // zoom towards the pointer: the point under it stays put
  canvas.addEventListener('wheel', e => {
    e.preventDefault();
    const r = canvas.getBoundingClientRect(), cx = (e.clientX - r.left) / r.width * 2 - 1, cy = 1 - (e.clientY - r.top) / r.height * 2;
    const z = Math.max(0.3, Math.min(12, view.zoom * (e.deltaY < 0 ? 1.15 : 0.87))), f = z / view.zoom;
    view.px = cx - (cx - view.px) * f; view.py = cy - (cy - view.py) * f; view.zoom = z; draw();
  }, {passive: false});
  canvas.addEventListener('dblclick', () => { view = {...home}; draw(); });
  // glowing parts move: redraw every frame while the viewer is on the page
  const t0 = performance.now();
  if (parts.some(pt => pt.glow)) {
    const tick = () => { if (!document.body.contains(canvas)) return; draw(); requestAnimationFrame(tick); };
    requestAnimationFrame(tick);
  }
  draw();
  // picture of the model with all its textures, upright and from the front (PNG data URL)
  const snapshot = (v = {rot: front, zoom: 1.05, px: 0, py: 0}) => {
    const keep = {...view};
    view = {...home, ...v}; draw();
    const url = canvas.toDataURL('image/png');
    view = keep; draw();
    return url;
  };
  // free the WebGL context (browsers keep only a few at a time)
  const dispose = () => { const x = gl.getExtension('WEBGL_lose_context'); if (x) x.loseContext(); };
  return {draw, set: v => { Object.assign(view, v); draw(); }, ready: Promise.all(loads), snapshot, dispose};
}
