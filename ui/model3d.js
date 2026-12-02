'use strict';
// Small WebGL viewer for item models (no libraries): drag to turn, wheel to zoom, double-click to reset.
// model = {meshes: [{p: [x,y,z…], uv: [u,v…], i: [a,b,c…], tex: name}], textures: {name: url}}
function viewModel(canvas, model) {
  const gl = canvas.getContext('webgl', {antialias: true, preserveDrawingBuffer: true});
  if (!gl) { canvas.replaceWith(Object.assign(document.createElement('p'), {className: 'sub', textContent: 'This view needs WebGL.'})); return; }
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, `attribute vec3 p; attribute vec3 n; attribute vec2 t; uniform mat4 m; uniform mat3 r;
    varying vec3 vn; varying vec2 vt; void main() { gl_Position = m * vec4(p, 1.0); vn = r * n; vt = t; }`));
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, `precision mediump float; varying vec3 vn; varying vec2 vt; uniform sampler2D tx; uniform float ht;
    void main() { vec4 c = ht > 0.5 ? texture2D(tx, vt) : vec4(0.75, 0.75, 0.78, 1.0); if (c.a < 0.3) discard;
      vec3 l = normalize(vec3(0.4, 0.6, 0.7)); float d = abs(dot(normalize(vn), l));
      gl_FragColor = vec4(c.rgb * (0.6 + 0.65 * d), 1.0); }`));
  gl.linkProgram(prog); gl.useProgram(prog);
  const loc = {p: gl.getAttribLocation(prog, 'p'), n: gl.getAttribLocation(prog, 'n'), t: gl.getAttribLocation(prog, 't'),
    m: gl.getUniformLocation(prog, 'm'), r: gl.getUniformLocation(prog, 'r'), ht: gl.getUniformLocation(prog, 'ht')};
  // bounds, centre and size
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  model.meshes.forEach(m => { for (let k = 0; k < m.p.length; k += 3) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], m.p[k + c]); mx[c] = Math.max(mx[c], m.p[k + c]); } });
  const ctr = mn.map((v, c) => (v + mx[c]) / 2), rad = Math.max(...mx.map((v, c) => v - mn[c])) / 2 || 1;
  const texs = {};
  Object.entries(model.textures || {}).forEach(([name, url]) => {
    const t = gl.createTexture(), img = new Image();
    gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([190, 190, 195, 255]));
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
    return {p: buf(new Float32Array(m.p)), n: buf(n), t: buf(uv), ib, count: m.i.length, tex: texs[m.tex]};
  });
  // view: turn around the vertical axis, tilt, zoom
  const home = {yaw: 0.6, pitch: 0.25, zoom: 1};
  let view = {...home};
  const mul = (a, b) => { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return o; };
  function draw() {
    const w = canvas.clientWidth, h = canvas.clientHeight, dpr = window.devicePixelRatio || 1;
    if (canvas.width !== Math.round(w * dpr)) { canvas.width = Math.round(w * dpr); canvas.height = Math.round(h * dpr); }
    gl.viewport(0, 0, canvas.width, canvas.height);
    gl.clearColor(0, 0, 0, 0); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    const cy = Math.cos(view.yaw), sy = Math.sin(view.yaw), cp = Math.cos(view.pitch), sp = Math.sin(view.pitch);
    // rotation (yaw about y, then pitch about x), column-major
    const R = [cy, sy * sp, -sy * cp, 0, 0, cp, sp, 0, sy, -cy * sp, cy * cp, 0, 0, 0, 0, 1];
    const s = 1 / rad * view.zoom, asp = canvas.width / canvas.height;
    const T = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -ctr[0], -ctr[1], -ctr[2], 1];
    const kx = s * 0.9 * (asp > 1 ? 1 / asp : 1), ky = s * 0.9 * (asp > 1 ? 1 : asp);
    const S = [kx, 0, 0, 0, 0, ky, 0, 0, 0, 0, -s * 0.5, 0, 0, 0, 0, 1];
    const M = mul(S, mul(R, T));
    gl.uniformMatrix4fv(loc.m, false, new Float32Array(M));
    gl.uniformMatrix3fv(loc.r, false, new Float32Array([R[0], R[1], R[2], R[4], R[5], R[6], R[8], R[9], R[10]]));
    for (const pt of parts) {
      const at = (l, b, n) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 0, 0); };
      at(loc.p, pt.p, 3); at(loc.n, pt.n, 3); if (loc.t >= 0) at(loc.t, pt.t, 2);
      gl.uniform1f(loc.ht, pt.tex ? 1 : 0);
      if (pt.tex) gl.bindTexture(gl.TEXTURE_2D, pt.tex);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, pt.ib);
      gl.drawElements(gl.TRIANGLES, pt.count, gl.UNSIGNED_SHORT, 0);
    }
  }
  let drag = null;
  canvas.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => { if (!drag) return; view.yaw += (e.clientX - drag[0]) * 0.01; view.pitch = Math.max(-1.5, Math.min(1.5, view.pitch + (e.clientY - drag[1]) * 0.01)); drag = [e.clientX, e.clientY]; draw(); });
  canvas.addEventListener('pointerup', () => { drag = null; });
  canvas.addEventListener('wheel', e => { e.preventDefault(); view.zoom = Math.max(0.3, Math.min(6, view.zoom * (e.deltaY < 0 ? 1.12 : 0.89))); draw(); }, {passive: false});
  canvas.addEventListener('dblclick', () => { view = {...home}; draw(); });
  draw();
  return {draw, set: v => { Object.assign(view, v); draw(); }};
}
