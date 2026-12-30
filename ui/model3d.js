'use strict';
// Small WebGL viewer for item models (no libraries): drag to turn, right-drag (or Shift+drag) to move,
// wheel to zoom at the pointer, double-click to reset. Returns {draw, set, ready, snapshot, dispose}.
// model = {meshes: [{p: [x,y,z…], uv: [u,v…], i: [a,b,c…], tex: name}], textures: {name: url}, tanim: {name: {w, h, layers}}}
function viewModel(canvas, model) {
  const gl = canvas.getContext('webgl', {antialias: true, preserveDrawingBuffer: true});
  if (!gl) { canvas.replaceWith(Object.assign(document.createElement('p'), {className: 'sub', textContent: 'This view needs WebGL.'})); return; }
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const prog = gl.createProgram();
  gl.attachShader(prog, sh(gl.VERTEX_SHADER, `attribute vec3 p; attribute vec3 n; attribute vec2 t; attribute vec2 t2; uniform mat4 m; uniform mat3 r;
    varying vec3 vn; varying vec2 vt; varying vec2 vt2; void main() { gl_Position = m * vec4(p, 1.0); vn = r * n; vt = t; vt2 = t2; }`));
  // approximations of the game's shaders: colour × light, sphere-map reflection (…ammap) scaled by …am, glow mask (…gl)
  gl.attachShader(prog, sh(gl.FRAGMENT_SHADER, `precision mediump float; varying vec3 vn; varying vec2 vt; varying vec2 vt2;
    uniform sampler2D tx; uniform sampler2D am; uniform sampler2D env; uniform sampler2D glm;
    uniform float ht; uniform float hAm; uniform float hEnv; uniform float hGl;
    void main() {
      vec3 N = normalize(vn); if (!gl_FrontFacing) N = -N;
      vec4 c = ht > 0.5 ? texture2D(tx, vt) : vec4(0.75, 0.75, 0.78, 1.0); if (c.a < 0.3) discard;
      vec3 l = normalize(vec3(0.4, 0.6, 0.7)); float d = max(dot(N, l), 0.0) * 0.8 + abs(dot(N, l)) * 0.2;
      vec3 col = c.rgb * (0.55 + 0.7 * d);
      if (hEnv > 0.5) { vec3 e = texture2D(env, N.xy * 0.5 + 0.5).rgb; float k = hAm > 0.5 ? dot(texture2D(am, vt).rgb, vec3(0.33)) : 0.45; col += e * k * 0.9; }
      if (hGl > 0.5) col += c.rgb * texture2D(glm, vt).r * 0.6;
      gl_FragColor = vec4(col, 1.0);
    }`));
  gl.linkProgram(prog); gl.useProgram(prog);
  const loc = {p: gl.getAttribLocation(prog, 'p'), n: gl.getAttribLocation(prog, 'n'), t: gl.getAttribLocation(prog, 't'), t2: gl.getAttribLocation(prog, 't2')};
  ['m', 'r', 'ht', 'hAm', 'hEnv', 'hGl', 'tx', 'am', 'env', 'glm'].forEach(u => { loc[u] = gl.getUniformLocation(prog, u); });
  gl.uniform1i(loc.tx, 0); gl.uniform1i(loc.am, 1); gl.uniform1i(loc.env, 2); gl.uniform1i(loc.glm, 3);
  // bounds, centre and size
  let mn = [1e9, 1e9, 1e9], mx = [-1e9, -1e9, -1e9];
  model.meshes.forEach(m => { for (let k = 0; k < m.p.length; k += 3) for (let c = 0; c < 3; c++) { mn[c] = Math.min(mn[c], m.p[k + c]); mx[c] = Math.max(mx[c], m.p[k + c]); } });
  const ctr = mn.map((v, c) => (v + mx[c]) / 2), ext = mx.map((v, c) => v - mn[c]), rad0 = Math.max(...ext) / 2 || 1,
    deep = Math.hypot(...ext) / 2 || 1;
  let rad = rad0;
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
    let done;
    loads.push(new Promise(ok => { done = ok; }));
    img.onerror = () => done();
    img.onload = () => { gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, gl.RGBA, gl.UNSIGNED_BYTE, img);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_S, gl.REPEAT);
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_WRAP_T, gl.REPEAT); draw(); done(); };
    img.src = url; texs[name] = t;
  });
  // textures the game draws every frame from its texture animations (FORMATS "Texture animation"): each layer copies
  // a rectangle of its source texture into a rectangle of the destination, mode 1 scrolling it (u += su, v -= sv per
  // game frame, wrapped), with the layer's blend (1 alpha, 2 add, 3 reverse subtract, 4 replace; alpha: ONE, ZERO),
  // colour (x/128) and alpha test; the set's animations are drawn in their order
  const tanim = Object.entries(model.tanim || {}).map(([name, d]) => {
    const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, d.w, d.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach(k => gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR));
    [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(k => gl.texParameteri(gl.TEXTURE_2D, k, gl.REPEAT));
    const fb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, fb);
    gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    // a destination with a picture of its own in the file starts from it (e.g. e931_10)
    const init = texs[name] || null;
    texs[name] = t;
    const copy = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, copy);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, d.w, d.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    [gl.TEXTURE_WRAP_S, gl.TEXTURE_WRAP_T].forEach(k => gl.texParameteri(gl.TEXTURE_2D, k, gl.REPEAT));
    return {name, t, fb, copy, init, fresh: !!init, w: d.w, h: d.h,
      anims: d.anims.map(ls => ({idx: 0, time: 0, layers: ls.map(l => ({...l, pos: [0, 0]}))}))};
  });
  Promise.all(loads).then(() => { tanim.forEach(a => { a.ready = true; }); draw(); });
  let lprog = null, lloc = {}, quad = null;
  if (tanim.length) {
    lprog = gl.createProgram();
    gl.attachShader(lprog, sh(gl.VERTEX_SHADER, `attribute vec2 q; uniform vec4 dr; varying vec2 lq;
      void main() { lq = q; vec2 p = dr.xy + q * dr.zw; gl_Position = vec4(p * 2.0 - 1.0, 0.0, 1.0); }`));
    gl.attachShader(lprog, sh(gl.FRAGMENT_SHADER, `precision mediump float; varying vec2 lq; uniform sampler2D src;
      uniform vec4 sr; uniform vec2 off; uniform float scroll; uniform vec4 col; uniform int afn; uniform float aref;
      void main() {
        vec2 f = scroll > 0.5 ? fract(lq - off) : lq;
        vec4 c = texture2D(src, sr.xy + f * sr.zw) * col;
        float a = c.a;
        bool pass = afn < 0 || afn == 1 ? true : afn == 0 || afn == 5 ? a >= aref : afn == 2 ? a < aref : afn == 3 ? a <= aref :
          afn == 4 ? a == aref : afn == 6 ? a > aref : a != aref;
        if (!pass) discard;
        gl_FragColor = c;
      }`));
    gl.linkProgram(lprog);
    ['q', 'dr', 'src', 'sr', 'off', 'scroll', 'col', 'afn', 'aref'].forEach(u => { lloc[u] = u === 'q' ? gl.getAttribLocation(lprog, u) : gl.getUniformLocation(lprog, u); });
    quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  }
  const blendOf = {1: [gl.FUNC_ADD, gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA], 2: [gl.FUNC_ADD, gl.SRC_ALPHA, gl.ONE],
    3: [gl.FUNC_REVERSE_SUBTRACT, gl.SRC_ALPHA, gl.ONE], 4: [gl.FUNC_ADD, gl.ONE, gl.ZERO]};
  function drawAnims() {
    if (!tanim.length) return;
    gl.useProgram(lprog); gl.disable(gl.DEPTH_TEST); gl.enable(gl.BLEND);
    gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(lloc.q); gl.vertexAttribPointer(lloc.q, 2, gl.FLOAT, false, 0, 0);
    gl.activeTexture(gl.TEXTURE0); gl.uniform1i(lloc.src, 0);
    for (const a of tanim) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, a.fb); gl.viewport(0, 0, a.w, a.h);
      if (a.fresh && a.init && a.ready) {                         // its own picture, once
        drawLayer({mode: 0, blend: 4, afn: -1, aref: 0, samp: 0, col: [128, 128, 128, 128], sr: [0, 0, 1, 1], dr: [0, 0, 1, 1], pos: [0, 0]}, a.init);
        a.fresh = false;
      }
      for (const an of a.anims) for (let k = an.idx; k < an.layers.length; k++) {
        const l = an.layers[k];
        if (l.mode === 0 || l.mode === 1) {                       // only modes 0 and 1 draw (0xafc258)
          let src = texs[l.src] || null;
          if (l.src === a.name) {                                 // reads the texture it draws into: its current picture
            gl.bindTexture(gl.TEXTURE_2D, a.copy); gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, a.w, a.h); src = a.copy;
          }
          drawLayer(l, src);
        }
        if (l.wait > 0 || l.wait < 0) break;                     // a layer with a WAIT ends this frame's drawing
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.disable(gl.BLEND); gl.disableVertexAttribArray(lloc.q); gl.useProgram(prog);
  }
  function drawLayer(l, src) {
      {
        const b = blendOf[l.blend] || blendOf[1];
        gl.blendEquationSeparate(b[0], gl.FUNC_ADD); gl.blendFuncSeparate(b[1], b[2], gl.ONE, gl.ZERO);
        gl.bindTexture(gl.TEXTURE_2D, src);
        // sampler (+0x03, 0xafc0d8 -> filter register 0x1a14 at 0xb7f97c): 0 = linear, else nearest
        const f = l.samp ? gl.NEAREST : gl.LINEAR;
        gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
        gl.uniform4fv(lloc.dr, l.dr); gl.uniform4fv(lloc.sr, l.sr); gl.uniform2fv(lloc.off, l.pos);
        gl.uniform1f(lloc.scroll, l.mode === 1 ? 1 : 0); gl.uniform4fv(lloc.col, l.col.map(x => x / 128));
        gl.uniform1i(lloc.afn, l.afn); gl.uniform1f(lloc.aref, l.aref / 255);
        gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
      }
  }
  // one game frame of the texture animations (0xb231d8): scroll positions move and wrap into 0…1
  // and the current layer: layers with WAIT 0 run in the same frame; WAIT n holds n frames, then the next layer
  // (after the last, the first again); a negative WAIT holds for good
  function stepAnims(frames) {
    for (const a of tanim) for (const an of a.anims) {
      an.time += frames;
      for (let k = an.idx; k < an.layers.length; k++) {
        const l = an.layers[k];
        if (l.mode === 1 || l.mode === 2) {
          l.pos[0] = ((l.pos[0] + l.sc[0] * frames) % 1 + 1) % 1;
          l.pos[1] = ((l.pos[1] - l.sc[1] * frames) % 1 + 1) % 1;
        }
        if (l.wait === 0) continue;
        if (l.wait < 0) { an.time = 0; break; }
        if (an.time >= l.wait) { an.time -= l.wait; an.idx = k + 1 < an.layers.length ? k + 1 : 0; }
        break;
      }
    }
  }
  // ---------- the game's shaders (core.rsx translates the RSX programs; FORMATS "Shaders") ----------
  const gprogs = {};
  const px = c => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(c)); return t; };
  // unit 4 is the shadow texture: the fragment programs read 4 taps around the projected point and turn their sum s
  // into a shadow amount clamp((s² − 0.3) / 0.7) that blends the light towards CHARA_SHADOW; nothing casts a shadow
  // here, so every tap is 0 (no shadow)
  const black = px([0, 0, 0, 0]);
  // the material's alpha test (GCM function 0x200 + n: 0 never, 1 less, 2 equal, 3 less or equal, 4 greater,
  // 5 not equal, 6 greater or equal, 7 always) — WebGL has no alpha test, so the fragment program does it
  const ATEST = 'uniform int u_afn; uniform float u_aref;\nbool u_pass(float a) { return u_afn == 7 ? true : u_afn == 0 ? false : ' +
    'u_afn == 1 ? a < u_aref : u_afn == 2 ? a == u_aref : u_afn == 3 ? a <= u_aref : u_afn == 4 ? a > u_aref : ' +
    'u_afn == 5 ? a != u_aref : a >= u_aref; }\n';
  function gameProgram(name) {
    if (name in gprogs) return gprogs[name];
    const P = (model.programs || {})[name];
    let out = null;
    if (P) {
      const fs = P.fs.replace('void main() {', ATEST + 'void main() {').replace(/gl_FragColor = (\w+);/, 'if (!u_pass($1.a)) discard; gl_FragColor = $1;');
      const pr = gl.createProgram(), vs = sh(gl.VERTEX_SHADER, P.vs), f = sh(gl.FRAGMENT_SHADER, fs);
      gl.attachShader(pr, vs); gl.attachShader(pr, f);
      // attribute numbers as the RSX has them (0 position, 1 blend weights, 2 normal, 3 colour, 7 blend indices,
      // 8… texture coordinates, 14 tangent)
      P.attributes.forEach(a => gl.bindAttribLocation(pr, a, 'v' + a));
      gl.linkProgram(pr);
      if (gl.getProgramParameter(pr, gl.LINK_STATUS)) {
        const u = {};
        const n = gl.getProgramParameter(pr, gl.ACTIVE_UNIFORMS);
        for (let k = 0; k < n; k++) { const i = gl.getActiveUniform(pr, k); u[i.name.replace(/\[0\]$/, '')] = gl.getUniformLocation(pr, i.name.replace(/\[0\]$/, '') + (i.size > 1 ? '[0]' : '')); }
        out = {pr, P, u};
      } else console.warn('shader', name, gl.getProgramInfoLog(pr), gl.getShaderInfoLog(vs), gl.getShaderInfoLog(f));
    }
    return (gprogs[name] = out);
  }
  const GL_FACT = [gl.ZERO, gl.ONE, gl.SRC_COLOR, gl.ONE_MINUS_SRC_COLOR, gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.DST_ALPHA,
    gl.ONE_MINUS_DST_ALPHA, gl.DST_COLOR, gl.ONE_MINUS_DST_COLOR, gl.SRC_ALPHA_SATURATE];
  const GL_EQ = [gl.FUNC_ADD, gl.FUNC_ADD, gl.FUNC_ADD, gl.FUNC_SUBTRACT, gl.FUNC_REVERSE_SUBTRACT];   // min/max need an extension
  const isBlended = pt => { const st = pt.game && pt.game.mat.state; return st ? +(st.eq[3] !== 0 || !st.depth_write) : 0; };
  // the scene's constants. From the game's character light file (data/character/chara_light.vsc, SCENE_CHARACTER
  // keywords → registers, table 0x142dddc) when the app could read it; the camera vectors as the game sets them
  // (0x823d10: vertex 250/251/213/63 = fragment 36/37/38/39 = camera position, back, up, right); the rest is the
  // viewer's own choice: no fog, no point lights, nothing casts a shadow, sun for the shadow term = the light
  const lightOf = (k, d) => { const v = (model.light || {})[k]; return v ? [0, 1, 2, 3].map(i => v[i] ?? (i === 3 ? 1 : 0)) : d; };
  function sceneConstants(R, M) {
    const right = [R[0], R[4], R[8], 0], up = [R[1], R[5], R[9], 0], back = [R[2], R[6], R[10], 0];
    const dist = deep * 3, eye = [ctr[0] + back[0] * dist, ctr[1] + back[1] * dist, ctr[2] + back[2] * dist, 1];
    const ld = lightOf('CHARA_LIGHT_DIR', [0.35, 0.7, 0.62, 0]);
    const L = {
      CHARA_LIGHT: lightOf('CHARA_LIGHT', [1, 1, 1, 1]), CHARA_LIGHT_DIR: ld,
      CHARA_LT_HEMI_SKY_COL: lightOf('CHARA_LT_HEMI_SKY_COL', [0.45, 0.45, 0.5, 1]),
      CHARA_LT_HEMI_GRD_COL: lightOf('CHARA_LT_HEMI_GRD_COL', [0.3, 0.28, 0.25, 1]),
      CHARA_AMBIENT: lightOf('CHARA_AMBIENT', [1, 1, 1, 1]), CHARA_SHADOW: lightOf('CHARA_SHADOW', [0.7, 0.7, 0.75, 0.7]),
      CHARA_SHADOW_SKIN: lightOf('CHARA_SHADOW_SKIN', [0.7, 0.7, 0.75, 0.7]),
      CHARA_SHADOW_FADE_RATE: lightOf('CHARA_SHADOW_FADE_RATE', [0, -0.3, 0, 0]),
      CHARA_BACK_LIGHT: lightOf('CHARA_BACK_LIGHT', [0, 0, 0, 1]), CHARA_BACK_LIGHT_SKIN: lightOf('CHARA_BACK_LIGHT_SKIN', [0, 0, 0, 1]),
      CHARA_REF_LIGHT: lightOf('CHARA_REF_LIGHT', [1, 1, 1, 1]), AMBIENT_CHARA_SKIN: lightOf('AMBIENT_CHARA_SKIN', [1, 1, 1, 1]),
      CHARA_MULTI_PARAM_1: lightOf('CHARA_MULTI_PARAM_1', [0, 0, 0, 0]),
      CHARA_RAIN_RATE_1: lightOf('CHARA_RAIN_RATE_1', [0, 0, 0, 0]), CHARA_RAIN_RATE_2: lightOf('CHARA_RAIN_RATE_2', [0, 0, 0, 0])};
    const KEYS = {CHARA_LIGHT: [247, 11], CHARA_LIGHT_DIR: [219, 20], CHARA_LT_HEMI_SKY_COL: [33, 87], CHARA_LT_HEMI_GRD_COL: [34, 88],
      CHARA_AMBIENT: [249, 90], CHARA_SHADOW: [null, 42], CHARA_SHADOW_SKIN: [null, 95], CHARA_SHADOW_FADE_RATE: [81, 21],
      CHARA_BACK_LIGHT: [222, 91], CHARA_BACK_LIGHT_SKIN: [196, 94], CHARA_REF_LIGHT: [223, 92], AMBIENT_CHARA_SKIN: [215, 93],
      CHARA_MULTI_PARAM_1: [220, 12], CHARA_RAIN_RATE_1: [102, null], CHARA_RAIN_RATE_2: [103, null]};
    const vc = {}, fc = {};
    Object.entries(KEYS).forEach(([k, [v, f]]) => { if (v != null) vc[v] = L[k]; if (f != null) fc[f] = L[k]; });
    vc[250] = fc[36] = eye; vc[251] = fc[37] = back; vc[213] = fc[38] = up; vc[63] = fc[39] = right;
    vc[224] = [1, 1, 1, 1];                       // object colour (1 = as made)
    vc[69] = [1e5, 0, 0, 0];                      // shadow distance (no shadow map here)
    vc[75] = fc[43] = ld;                         // direction of the light for the shadow term
    fc[13] = [0, 0, 0, 0.5];
    const rows = m => [0, 1, 2, 3].map(i => [m[i], m[4 + i], m[8 + i], m[12 + i]]);
    const I = [[1, 0, 0, 0], [0, 1, 0, 0], [0, 0, 1, 0], [0, 0, 0, 1]];
    return {vc, fc, proj: rows(M), I};
  }
  // material parameters by name (MT_DIFFUSE … are MT_PARAM0 … 3; table 0x1432a30)
  const MT = {MT_DIFFUSE: 0, MT_AMBIENT: 1, MT_SPECULAR: 2, MT_FOG_FLAG: 3};
  function drawGame(pt, env, M) {
    const {g, mat} = pt.game, P = g.P, u = g.u;
    gl.useProgram(g.pr);
    const set = (name, v) => { if (u[name] && v) gl.uniform4fv(u[name], new Float32Array(v)); };
    const regs = {};
    Object.entries(env.vc).forEach(([r, v]) => { regs[r] = v; });
    Object.entries(P.literal).forEach(([r, v]) => { regs[r] = v; });
    const par = k => mat.params[String(k)] || [0, 0, 0, 0];
    Object.entries(P.named).forEach(([name, rs]) => {
      if (name === 'LOCAL_PROJ') rs.forEach((r, i) => { regs[r] = env.proj[i]; });
      else if (name === 'LOCAL_WORLD') rs.forEach((r, i) => { regs[r] = env.I[i]; });
      else if (name === 'LOCAL_VIEW') rs.forEach((r, i) => { regs[r] = env.I[i]; });
      else {
        const k = name in MT ? MT[name] : /^MT_PARAM(\d+)$/.test(name) ? +RegExp.$1 : null;
        if (k != null) rs.forEach((r, i) => { regs[r] = par(k + i); });
      }
      if (name === 'MT_FOG_FLAG') rs.forEach(r => { regs[r] = [0, 0, 0, 0]; });   // the viewer shows no fog
    });
    if (!P.named.LOCAL_PROJ) {                   // vertex-blend programs: 12…15 to the screen, 16…19 the world,
      env.proj.forEach((row, i) => { regs[12 + i] = row; });   // material parameters from register 40
      env.I.forEach((row, i) => { regs[16 + i] = row; });
      for (let k = 0; k < 12; k++) if (P.constants.includes(40 + k)) regs[40 + k] = k === 3 ? [0, 0, 0, 0] : par(k);
    }
    P.constants.forEach(r => set('c' + r, regs[r] || [0, 0, 0, 0]));
    if (u.cA) {                                   // bone palette (3 rows a bone): every bone where it was made
      const a = new Float32Array(256 * 4);
      for (let b = 0; b < 60; b++) for (let i = 0; i < 3; i++) a.set(env.I[i], (68 + 3 * b + i) * 4);
      gl.uniform4fv(u.cA, a);
    }
    Object.entries(P.funiforms).forEach(([c, name]) => set(name, env.fc[+c.slice(1)] || [0, 0, 0, 0]));
    // textures: unit n = the material's n-th texture; unit 4 the shadow map (empty here)
    P.textures.forEach(t => {
      gl.activeTexture(gl.TEXTURE0 + t);
      const nm = t === 4 ? null : mat.textures[t];
      gl.bindTexture(gl.TEXTURE_2D, nm ? texs[nm] || black : black);
      if (u['s' + t]) gl.uniform1i(u['s' + t], t);
    });
    gl.activeTexture(gl.TEXTURE0);
    const st = mat.state || {cull: false, depth_test: true, depth_write: true, afunc: 7, aref: 0, eq: [0, 0, 4, 5, 0, 0]};
    gl.uniform1i(u.u_afn, st.afunc); gl.uniform1f(u.u_aref, st.aref / 255);
    if (st.depth_test) gl.enable(gl.DEPTH_TEST); else gl.disable(gl.DEPTH_TEST);
    gl.depthMask(!!st.depth_write);
    if (st.cull) { gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); } else gl.disable(gl.CULL_FACE);
    // blending is on in the character pass (0x824c94: id 4 = 1); the factors are the material's blend mode
    gl.enable(gl.BLEND);
    // Colour as the game blends it. The alpha is ours: the game's usual mode writes 0 there (its screen has no use for
    // it), but in the page it says how much the model covers, and with 0 every saved picture came out empty.
    // Replace: covered; mixed by alpha: adds up; light added or taken away: covers nothing more
    const [src, dst] = [st.eq[2], st.eq[3]];
    gl.blendEquationSeparate(GL_EQ[st.eq[0]] ?? gl.FUNC_ADD, gl.FUNC_ADD);
    gl.blendColor(0, 0, 0, 1);
    gl.blendFuncSeparate(GL_FACT[src], GL_FACT[dst], ...(dst === 0 ? [gl.CONSTANT_ALPHA, gl.ZERO]
      : dst === 5 ? [gl.ONE, gl.ONE_MINUS_SRC_ALPHA] : [gl.ZERO, gl.ONE]));
    for (let a = 0; a < 16; a++) gl.disableVertexAttribArray(a);
    const at = (l, b, n) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 0, 0); };
    P.attributes.forEach(a => {
      if (a === 0) at(0, pt.p, 3);
      else if (a === 2) at(2, pt.game.gn, 3);
      else if (a === 8) at(8, pt.t, 2);
      else if (a === 9) at(9, pt.t2, 2);
      else if (a === 10 && pt.game.t3) at(10, pt.game.t3, 2);
      else if (a === 14 && pt.game.tg) at(14, pt.game.tg, 4);
      else if (a === 1) gl.vertexAttrib4f(1, 1, 0, 0, 0);          // one bone, full weight
      else gl.vertexAttrib4f(a, a === 3 ? 1 : 0, a === 3 ? 1 : 0, a === 3 ? 1 : 0, a === 3 ? 1 : 0);   // colour white
    });
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, pt.ib);
    gl.drawElements(gl.TRIANGLES, pt.count, gl.UNSIGNED_SHORT, 0);
  }
  const parts = model.meshes.map(m => {
    // the vertex normals of the file (core.model); summed from the triangles only when a mesh has none
    const n = new Float32Array(m.n?.length === m.p.length ? m.n : m.p.length);
    if (m.n?.length !== m.p.length) for (let k = 0; k < m.i.length; k += 3) {
      const [a, b, c] = [m.i[k] * 3, m.i[k + 1] * 3, m.i[k + 2] * 3];
      const u = [0, 1, 2].map(q => m.p[b + q] - m.p[a + q]), v = [0, 1, 2].map(q => m.p[c + q] - m.p[a + q]);
      const f = [u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]];
      [a, b, c].forEach(x => { for (let q = 0; q < 3; q++) n[x + q] += f[q]; });
    }
    const buf = data => { const b = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferData(gl.ARRAY_BUFFER, data, gl.STATIC_DRAW); return b; };
    const ib = gl.createBuffer(); gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, ib); gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, new Uint16Array(m.i), gl.STATIC_DRAW);
    const uv = m.uv.length ? new Float32Array(m.uv) : new Float32Array(m.p.length / 3 * 2);
    const uv2 = m.uv2?.length ? new Float32Array(m.uv2) : uv;
    const part = {p: buf(new Float32Array(m.p)), n: buf(n), t: buf(uv), t2: buf(uv2), ib, count: m.i.length, tex: texs[m.tex],
      am: texs[m.am], env: texs[m.env], gl: texs[m.gl]};
    // the game's own shader for the mesh's material (core.rsx), when it has one
    const mat = (model.materials || [])[m.mat];
    const g = mat && mat.shader && gameProgram(mat.shader);
    if (g) {
      part.game = {g, mat, gn: m.n?.length ? buf(new Float32Array(m.n)) : part.n, tg: m.tg?.length ? buf(new Float32Array(m.tg)) : null,
        t3: m.extra && m.extra[10] ? buf(new Float32Array(m.extra[10])) : null};
    }
    part.bind = m.sj?.length ? {p: new Float32Array(m.p), n: new Float32Array(n), tg: m.tg?.length ? new Float32Array(m.tg) : null,
      sj: m.sj, sw: m.sw, rigid: !!m.rigid} : null;
    return part;
  });
  // ---------- skeleton and motions (core.model.skeleton, core.anim; FORMATS "Enemy motions") ----------
  // pose: local = translation × rotation × scale per joint (a joint without a channel keeps its bind value), world =
  // parent world × local; a vertex = Σ weight × world × inverse bind × its bind position (normals and tangents
  // turn the same way)
  const skel = model.skeleton;
  let mot = null;                                 // {data, m (motion), f (frame)}
  const b64 = (s, T) => { const b = atob(s), u = new Uint8Array(b.length); for (let i = 0; i < b.length; i++) u[i] = b.charCodeAt(i); return new T(u.buffer); };
  function qm(l) {                                // [qx qy qz qw tx ty tz sx sy sz] -> 3×4 rows
    const [x, y, z, w, tx, ty, tz, sx, sy, sz] = l;
    return [1 - 2 * (y * y + z * z), 2 * (x * y - z * w), 2 * (x * z + y * w), tx, 2 * (x * y + z * w), 1 - 2 * (x * x + z * z), 2 * (y * z - x * w), ty,
      2 * (x * z - y * w), 2 * (y * z + x * w), 1 - 2 * (x * x + y * y), tz].map((v, i) => (i % 4 === 3 ? v : v * [sx, sy, sz][i % 4]));
  }
  const mm = (a, b) => { const o = new Array(12); for (let r = 0; r < 3; r++) for (let c = 0; c < 4; c++)
    o[4 * r + c] = a[4 * r] * b[c] + a[4 * r + 1] * b[4 + c] + a[4 * r + 2] * b[8 + c] + (c === 3 ? a[4 * r + 3] : 0); return o; };
  function sample(ch, f, out, at) {               // value of a channel at frame f (linear; rotations spherical)
    const k = ch.k, n = k.length, d = ch.kind === 'r' ? 4 : 3;
    let i = 0, j = n - 1;
    if (f <= k[0]) j = 0; else if (f >= k[n - 1]) i = n - 1; else { while (j - i > 1) { const h = (i + j) >> 1; if (k[h] <= f) i = h; else j = h; } }
    const a = ch.v.subarray(i * d, i * d + d);
    if (i === j || i === n - 1 || j === 0) { const v = j === 0 ? ch.v.subarray(0, d) : a; for (let c = 0; c < d; c++) out[at + c] = v[c]; return; }
    const b = ch.v.subarray(j * d, j * d + d), t = (f - k[i]) / (k[j] - k[i]);
    if (d === 3) { for (let c = 0; c < 3; c++) out[at + c] = a[c] + (b[c] - a[c]) * t; return; }
    let dot = a[0] * b[0] + a[1] * b[1] + a[2] * b[2] + a[3] * b[3], sg = 1;
    if (dot < 0) { dot = -dot; sg = -1; }
    let wa = 1 - t, wb = t * sg;
    if (dot < 0.9995) { const th = Math.acos(dot), sn = Math.sin(th); wa = Math.sin((1 - t) * th) / sn; wb = Math.sin(t * th) / sn * sg; }
    let l = 0;
    for (let c = 0; c < 4; c++) { out[at + c] = a[c] * wa + b[c] * wb; l += out[at + c] * out[at + c]; }
    l = Math.sqrt(l) || 1;
    for (let c = 0; c < 4; c++) out[at + c] /= l;
  }
  let rest = null;
  function inv34(m) {                             // inverse of a 3×4 affine matrix (rows)
    const [a, b, c, tx, d, e, f, ty, g, h, i, tz] = m;
    const A = e * i - f * h, B = -(d * i - f * g), C = d * h - e * g, det = a * A + b * B + c * C || 1;
    const r = [A, -(b * i - c * h), b * f - c * e, B, a * i - c * g, -(a * f - c * d), C, -(a * h - b * g), a * e - b * d].map(x => x / det);
    return [r[0], r[1], r[2], -(r[0] * tx + r[1] * ty + r[2] * tz), r[3], r[4], r[5], -(r[3] * tx + r[4] * ty + r[5] * tz),
      r[6], r[7], r[8], -(r[6] * tx + r[7] * ty + r[8] * tz)];
  }
  // frame the model as it stands now: a monster with the wings closed is much smaller than the pose it was built in
  function fit() {
    const lo = [1e9, 1e9, 1e9], hi = [-1e9, -1e9, -1e9];
    parts.forEach((pt, k) => { const P = pt.cp; if (!P || hidden.has(k)) return; for (let v = 0; v < P.length; v++) { const c = v % 3; if (P[v] < lo[c]) lo[c] = P[v]; if (P[v] > hi[c]) hi[c] = P[v]; } });
    if (hi[0] < lo[0]) return;
    for (let c = 0; c < 3; c++) ctr[c] = (lo[c] + hi[c]) / 2;
    rad = Math.max(...hi.map((v, c) => v - lo[c])) / 2 * 1.05 || rad0;
    draw();
  }
  function applyPose(f) {
    const J = skel.names.length, loc = skel.local.map(l => l.slice());
    for (const ch of mot.data.channels) {
      if (ch.joint >= J || ch.file !== mot.m.file) continue;
      sample(ch, f, loc[ch.joint], ch.kind === 'r' ? 0 : ch.kind === 't' ? 4 : 7);
    }
    // skinned vertices: world × inverse bind; a mesh hanging from one joint is stored where the joint's rest pose
    // (parents × local) puts it, so it moves by world × inverse rest world (some enemies' inverse bind matrices are
    // not the inverse of the rest pose, e.g. e933's shield joints)
    const W = [], S = [], RS = [];
    rest ||= (() => { const R = []; for (let j = 0; j < J; j++) { const l = qm(skel.local[j]), p = skel.parents[j]; R.push(p >= 0 && p < j ? mm(R[p], l) : l); } return R.map(inv34); })();
    for (let j = 0; j < J; j++) {
      const l = qm(loc[j]), p = skel.parents[j];
      W.push(p >= 0 && p < j ? mm(W[p], l) : l);
      S.push(mm(W[j], skel.inverse[j]));
      RS.push(mm(W[j], rest[j]));
    }
    for (const pt of parts) {
      const B = pt.bind;
      if (!B) continue;
      const nv = B.p.length / 3;
      pt.cp ||= new Float32Array(B.p.length); pt.cn ||= new Float32Array(B.p.length);
      if (B.tg) pt.ct ||= new Float32Array(B.tg.length);
      const P = pt.cp, N = pt.cn, T = pt.ct;
      for (let v = 0; v < nv; v++) {
        const x = B.p[3 * v], y = B.p[3 * v + 1], z = B.p[3 * v + 2], nx = B.n[3 * v], ny = B.n[3 * v + 1], nz = B.n[3 * v + 2];
        let px = 0, py = 0, pz = 0, qx = 0, qy = 0, qz = 0, tx = 0, ty = 0, tz = 0;
        const gx = T ? B.tg[4 * v] : 0, gy = T ? B.tg[4 * v + 1] : 0, gz = T ? B.tg[4 * v + 2] : 0;
        for (let q = 0; q < 4; q++) {
          const w = B.sw[4 * v + q];
          if (!w) continue;
          const s = (B.rigid ? RS : S)[B.sj[4 * v + q]];
          px += w * (s[0] * x + s[1] * y + s[2] * z + s[3]); py += w * (s[4] * x + s[5] * y + s[6] * z + s[7]); pz += w * (s[8] * x + s[9] * y + s[10] * z + s[11]);
          qx += w * (s[0] * nx + s[1] * ny + s[2] * nz); qy += w * (s[4] * nx + s[5] * ny + s[6] * nz); qz += w * (s[8] * nx + s[9] * ny + s[10] * nz);
          if (T) { tx += w * (s[0] * gx + s[1] * gy + s[2] * gz); ty += w * (s[4] * gx + s[5] * gy + s[6] * gz); tz += w * (s[8] * gx + s[9] * gy + s[10] * gz); }
        }
        P[3 * v] = px; P[3 * v + 1] = py; P[3 * v + 2] = pz;
        const ln = Math.hypot(qx, qy, qz) || 1; N[3 * v] = qx / ln; N[3 * v + 1] = qy / ln; N[3 * v + 2] = qz / ln;
        if (T) { const lt = Math.hypot(tx, ty, tz) || 1; T[4 * v] = tx / lt; T[4 * v + 1] = ty / lt; T[4 * v + 2] = tz / lt; T[4 * v + 3] = B.tg[4 * v + 3]; }
      }
      gl.bindBuffer(gl.ARRAY_BUFFER, pt.p); gl.bufferSubData(gl.ARRAY_BUFFER, 0, P);
      gl.bindBuffer(gl.ARRAY_BUFFER, pt.n); gl.bufferSubData(gl.ARRAY_BUFFER, 0, N);
      if (pt.game) {
        if (pt.game.gn !== pt.n) { gl.bindBuffer(gl.ARRAY_BUFFER, pt.game.gn); gl.bufferSubData(gl.ARRAY_BUFFER, 0, N); }
        if (T && pt.game.tg) { gl.bindBuffer(gl.ARRAY_BUFFER, pt.game.tg); gl.bufferSubData(gl.ARRAY_BUFFER, 0, T); }
      }
    }
  }
  // motions of the model: data = {channels: [{joint, kind, keys (base64 u16), values (base64 f32)}], motions: [{start, end, loop}]}
  function motion(data, k) {
    if (!skel || !data) return;
    if (!data.channels[0]?.k) data.channels.forEach(c => { c.k = b64(c.keys, Uint16Array); c.v = b64(c.values, Float32Array); });
    if (k == null || k < 0) {                     // back to the bind pose
      mot = null;
      parts.forEach(pt => { if (!pt.bind) return; gl.bindBuffer(gl.ARRAY_BUFFER, pt.p); gl.bufferSubData(gl.ARRAY_BUFFER, 0, pt.bind.p);
        gl.bindBuffer(gl.ARRAY_BUFFER, pt.n); gl.bufferSubData(gl.ARRAY_BUFFER, 0, pt.bind.n);
        if (pt.game && pt.game.gn !== pt.n) { gl.bindBuffer(gl.ARRAY_BUFFER, pt.game.gn); gl.bufferSubData(gl.ARRAY_BUFFER, 0, pt.bind.n); }
        if (pt.game?.tg && pt.bind.tg) { gl.bindBuffer(gl.ARRAY_BUFFER, pt.game.tg); gl.bufferSubData(gl.ARRAY_BUFFER, 0, pt.bind.tg); } });
      draw();
      return;
    }
    const m = data.motions[k];
    mot = {data, m, f: m.start};
    applyPose(mot.f); draw();
    run();
  }
  let playing = true, onFrame = null;
  const hidden = new Set();
  function stepMotion(frames) {                   // the viewer plays the motion over and over
    if (!mot || !playing) return;
    const {m} = mot;
    mot.f += frames * 2 * (m.blend || 0.5);        // the motion's own speed: 60 × speed frames per second (MOT_INFO_START value 2; 0x271188)
    if (mot.f > m.end) mot.f = m.end > m.start ? m.start + (mot.f - m.start) % (m.end - m.start) : m.end;
    applyPose(mot.f);
    if (onFrame) onFrame(mot.f);
  }
  // controls for the export tools: frame, play / pause, meshes shown
  function frame(f) {
    if (!mot) return;
    const {m} = mot;
    mot.f = Math.max(m.start, Math.min(m.end, f));
    applyPose(mot.f); draw();
    if (onFrame) onFrame(mot.f);
  }
  function play(on) { playing = !!on; if (playing) run(); }
  function show(list) { hidden.clear(); parts.forEach((p, k) => { if (!list.includes(k)) hidden.add(k); }); draw(); }
  // blended materials after the others (their pass writes no depth or adds light)
  const order = parts.map((p, k) => k).sort((a, b) => (isBlended(parts[a]) - isBlended(parts[b])) || a - b);
  // view: turn around the vertical axis, tilt, zoom
  const home = {yaw: 0.6, pitch: 0.25, zoom: 1, px: 0, py: 0, roll: 0};
  let view = {...home};
  const mul = (a, b) => { const o = new Array(16).fill(0); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return o; };
  function draw() {
    drawAnims();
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
    const env = sceneConstants(R, M);
    for (const k of order) {
      const pt = parts[k];
      if (hidden.has(k)) continue;
      if (pt.game) { drawGame(pt, env, M); continue; }
      gl.useProgram(prog); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.depthMask(true); gl.enable(gl.DEPTH_TEST);
      for (let a = 0; a < 16; a++) gl.disableVertexAttribArray(a);
      gl.uniformMatrix4fv(loc.m, false, new Float32Array(M));
      gl.uniformMatrix3fv(loc.r, false, new Float32Array([R[0], R[1], R[2], R[4], R[5], R[6], R[8], R[9], R[10]]));
      const at = (l, b, n) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, n, gl.FLOAT, false, 0, 0); };
      at(loc.p, pt.p, 3); at(loc.n, pt.n, 3); if (loc.t >= 0) at(loc.t, pt.t, 2); if (loc.t2 >= 0) at(loc.t2, pt.t2, 2);
      gl.uniform1f(loc.ht, pt.tex ? 1 : 0);
      [['tex', 0, null], ['am', 1, 'hAm'], ['env', 2, 'hEnv'], ['gl', 3, 'hGl']].forEach(([k, unit, flag]) => {
        gl.activeTexture(gl.TEXTURE0 + unit); gl.bindTexture(gl.TEXTURE_2D, pt[k] || null);
        if (flag) gl.uniform1f(loc[flag], pt[k] ? 1 : 0);
      });
      gl.activeTexture(gl.TEXTURE0);
      gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, pt.ib);
      gl.drawElements(gl.TRIANGLES, pt.count, gl.UNSIGNED_SHORT, 0);
    }
    gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE);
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
  // animated textures and motions: redraw while the viewer is on the page, advancing the game's frames (30 per second)
  let running = false;
  function run() {
    if (running) return;
    running = true;
    let last = performance.now();
    const tick = now => {
      if (!document.body.contains(canvas) || (!tanim.length && !(mot && playing))) { running = false; return; }
      const fr = Math.min((now - last) * 30 / 1000, 5); last = now;
      stepAnims(fr); stepMotion(fr); draw(); requestAnimationFrame(tick);
    };
    requestAnimationFrame(tick);
  }
  if (tanim.length) run();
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
  return {draw, set: v => { Object.assign(view, v); draw(); }, ready: Promise.all(loads), snapshot, dispose, motion, fit, skinned: !!skel,
    frame, play, show, onFrame: f => { onFrame = f; }, state: () => ({f: mot ? mot.f : 0, playing, m: mot ? mot.m : null})};
}
