'use strict';
// 3D map viewer (no libraries). scene = core.mapmodel.scene. Drag to look, W A S D (or the arrows) to move, Q / E down
// and up, Shift faster, wheel to go forward and back. Returns {show, home, dispose, stats} or null without WebGL 2.
// Drawn with the game's own shaders (scene.programs, core.rsx) and the light, fog and water values of the map's light
// file (.vsc). Shadows: the pieces the game marks as casters, seen from the light file's shadow direction into a depth
// picture that the game's shaders read. Water: the scene mirrored at the height of the nearest water. Ours: the size of the
// shadow area and picture. Glow: the game's soft focus (0xc24fd0): the materials that glow write how much into the picture's
// alpha; the picture × alpha is blurred at 512 × 320 and added over it.
function viewMap(canvas, scene, on) {
  const gl = canvas.getContext('webgl2', {antialias: false, alpha: false});
  if (!gl) return null;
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
  const TX = {}, DXT1 = new Set();
  const addTexture = ([n, t]) => {
    const x = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, x); TX[n] = x; if (t.f === 1) DXT1.add(n);
    const d = raw(t.d, Uint8Array);
    let mips = false;
    if (!t.f) { gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, t.w, t.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, d); gl.generateMipmap(gl.TEXTURE_2D); mips = true; }
    else if (dxt) {                                    // the picture, then its smaller copies when the file has them all
      const f = {1: dxt.COMPRESSED_RGBA_S3TC_DXT1_EXT, 3: dxt.COMPRESSED_RGBA_S3TC_DXT3_EXT, 5: dxt.COMPRESSED_RGBA_S3TC_DXT5_EXT}[t.f], bs = t.f === 1 ? 8 : 16;
      for (let l = 0, o = 0, w = t.w, h = t.h; ; l++) {
        const n = Math.max(1, (w + 3) >> 2) * Math.max(1, (h + 3) >> 2) * bs;
        if (o + n > d.length) break;
        gl.compressedTexImage2D(gl.TEXTURE_2D, l, f, w, h, 0, d.subarray(o, o + n));
        o += n;
        if (w === 1 && h === 1) { mips = true; break; }
        w = Math.max(1, w >> 1); h = Math.max(1, h >> 1);
      }
    }
    else gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([150, 150, 150, 255]));
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, mips ? gl.LINEAR_MIPMAP_LINEAR : gl.LINEAR);
    if (aniso) gl.texParameterf(gl.TEXTURE_2D, aniso.TEXTURE_MAX_ANISOTROPY_EXT, 4);
  };
  Object.entries(scene.textures).forEach(addTexture);
  const px = c => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(c)); return t; };
  const white = px([255, 255, 255, 255]), black = px([0, 0, 0, 0]), skyCol = px([0, 0, 0, 255]);
  const movers = [movingTextures(gl, scene.tanim || {}, TX)];
  // ---------- the game's shaders ----------
  // where each vertex value goes: [place in the page's program, field, numbers, type, normalized]
  const AT = {0: [0, 'p', 3, gl.FLOAT, false], 2: [1, 'g', 4, gl.BYTE, true], 3: [2, 'c', 4, gl.UNSIGNED_BYTE, true], 8: [3, 't', 2, gl.FLOAT, false], 9: [4, 't2', 2, gl.FLOAT, false], 10: [5, 't3', 2, gl.FLOAT, false], 14: [6, 'tg', 4, gl.BYTE, true], 1: [7], 7: [8]};
  const ATEST = 'uniform int u_afn; uniform float u_aref;\nbool u_pass(float a) { return u_afn == 7 ? true : u_afn == 0 ? false : u_afn == 1 ? a < u_aref : u_afn == 2 ? a == u_aref : u_afn == 3 ? a <= u_aref : u_afn == 4 ? a > u_aref : u_afn == 5 ? a != u_aref : a >= u_aref; }\n';
  const GP = {};
  const SHD = `uniform float u_shs;
float sh1(vec2 u, float z) { return z > texture2D(s4, u).x ? 1.0 : 0.0; }
float shd(vec4 p) { vec3 q = p.xyz / p.w; if (u_shs < 1.0 || q.z >= 1.0 || q.x <= 0.0 || q.y <= 0.0 || q.x >= 1.0 || q.y >= 1.0) return 0.0;
  vec2 c = q.xy * u_shs - 0.5, f = fract(c), b = (floor(c) + 0.5) / u_shs; float e = 1.0 / u_shs;
  return mix(mix(sh1(b, q.z), sh1(b + vec2(e, 0.0), q.z), f.x), mix(sh1(b + vec2(0.0, e), q.z), sh1(b + vec2(e, e), q.z), f.x), f.y); }
`;
  // the program takes the place of each piece (its world matrix) as vertex values, so all uses of a model go in one draw:
  // the registers with LOCAL_WORLD and LOCAL_PROJ (12…15 and 16…19 in the programs without those names) are worked out from it
  function gameProgram(name) {
    if (name in GP) return GP[name];
    const P = scene.programs?.[name];
    if (!P) return (GP[name] = null);
    const wr = P.named.LOCAL_WORLD || (P.named.LOCAL_PROJ || !P.constants.includes(16) ? [] : [16, 17, 18, 19]);
    const pr4 = P.named.LOCAL_PROJ || (P.named.LOCAL_WORLD ? [] : [12, 13, 14, 15]), eye4 = P.named.LOCAL_WORLD && P.constants.includes(12) ? [12, 13, 14, 15] : [];
    let vs = P.vs, head = '', set = '';
    // how much of a shadow shows by distance (2 at the eye, 0 at its end) goes on unclamped in about half of the character programs
    // and clamped in the others: above 1 it would turn the shaded side black
    if (/^chara_/.test(name)) vs = vs.replace(/oTEX5\.w = (\(\(R\d\)\.\w{4} \* \(c46[4-7]\)\.\w{4}\)\.w);/, 'oTEX5.w = min($1, 1.0);');
    const own = (r, v) => { const d = new RegExp(`uniform vec4 c${r};`); if (d.test(vs)) { vs = vs.replace(d, `vec4 c${r};`); set += `  c${r} = ${v};\n`; } };
    [0, 1, 2].forEach(k => { head += `attribute vec3 m${k};\n`; }); head += 'attribute vec3 m3;\nuniform vec4 u_vp[4];\n';
    wr.forEach((r, k) => own(r, k < 3 ? `vec4(m0[${k}], m1[${k}], m2[${k}], m3[${k}])` : 'vec4(0.0, 0.0, 0.0, 1.0)'));
    pr4.forEach((r, k) => own(r, `vec4(dot(u_vp[${k}].xyz, m0), dot(u_vp[${k}].xyz, m1), dot(u_vp[${k}].xyz, m2), dot(u_vp[${k}].xyz, m3) + u_vp[${k}].w)`));
    eye4.forEach((r, k) => own(r, `u_vp[${k}]`));
    // the PS3 takes 0 × infinity as 0, the page does not: no infinities from 1 / √0 and log 0, no direction from a zero vector
    const safe = x => x.replace(/inversesqrt\(/g, 'isq(').replace(/log2\(/g, 'lg2(').replace(/normalize\(/g, 'nrm(')
      .replace(/^(precision highp float;)?/, h => h + '\nfloat isq(float x) { return inversesqrt(max(x, 1e-20)); }\nfloat lg2(float x) { return log2(max(x, 1e-20)); }\nvec3 nrm(vec3 v) { return v * isq(dot(v, v)); }\n');
    vs = safe(vs).replace('void main() {', 'void main() {\n' + set).replace(/^(precision highp float;)?/, x => x + '\n' + head);
    // slot 4 is the shadow picture, read with a depth test (4 neighbours, as the graphics chip does): 1 = in shadow
    const fs = safe(P.fs).replace(/texture2D\(s4, \((.+?)\)\.xy \/ \(\1\)\.w\)/g, 'vec4(shd($1))').replace(/\(texture2D\(s6, (.+) \/ (.+)\)\)\.xyw;/, '(vec3(0.0, 0.0, texture2D(s6, vec2(0.0, 1.0) + vec2(1.0, -1.0) * ($1 / $2)).x * 1.00392));').replace('void main() {', (/shd\(/.test(P.fs) || !/ s4;/.test(P.fs) ? '' : SHD) + ATEST + 'void main() {').replace(/gl_FragColor = (\w+);/, 'if (!u_pass($1.a)) discard; gl_FragColor = $1;');
    const g = gl.createProgram(), v = sh(gl.VERTEX_SHADER, vs), f = sh(gl.FRAGMENT_SHADER, fs);
    gl.attachShader(g, v); gl.attachShader(g, f);
    P.attributes.forEach(a => { if (AT[a]) gl.bindAttribLocation(g, AT[a][0], 'v' + a); });
    [0, 1, 2, 3].forEach(k => gl.bindAttribLocation(g, 9 + k, 'm' + k));
    gl.linkProgram(g);
    if (!gl.getProgramParameter(g, gl.LINK_STATUS)) { console.warn('shader', name, gl.getProgramInfoLog(g), gl.getShaderInfoLog(v), gl.getShaderInfoLog(f)); return (GP[name] = null); }
    const u = {}, n = gl.getProgramParameter(g, gl.ACTIVE_UNIFORMS);
    for (let k = 0; k < n; k++) { const i = gl.getActiveUniform(g, k), nm = i.name.replace(/\[0\]$/, ''); u[nm] = gl.getUniformLocation(g, i.name); }
    gl.useProgram(g);
    P.textures.forEach(t => { if (u['s' + t]) gl.uniform1i(u['s' + t], t); });
    if (u.cA) { const a = new Float32Array(1024); for (let b = 0; b < 60; b++) for (let i = 0; i < 3; i++) a[(68 + 3 * b + i) * 4 + i] = 1; gl.uniform4fv(u.cA, a); }
    return (GP[name] = {pr: g, P, u, eff: /^effect_/.test(name), vb: !P.named.LOCAL_PROJ && !P.named.LOCAL_WORLD && P.constants.includes(16)});
  }
  // the scene's values by register, as the game sets them from the light file (keyword handlers 0x524f2c LIGHT, 0x524d80
  // HEMILIGHT, 0x524388 AMBIENT, 0x5242a8 AMBIENT2, 0x524bb8 SHADOW_COLOR, 0x52625c FOG, 0x5260cc HFOG, 0x525c9c
  // RIVER_PARAMETER, 0x525828 SLOPE_PARAM, 0x525608 CLOUD_SHADOW; register = place in the scene + 108, vertex from 512, pixel from 4608)
  const LK = {CHARA_LIGHT: [247, 11], CHARA_LIGHT_DIR: [219, 20], CHARA_LT_HEMI_SKY_COL: [33, 87], CHARA_LT_HEMI_GRD_COL: [34, 88], CHARA_AMBIENT: [249, 90],
    CHARA_SHADOW: [null, 42], CHARA_SHADOW_SKIN: [null, 95], CHARA_SHADOW_FADE_RATE: [81, 21], CHARA_BACK_LIGHT: [222, 91], CHARA_BACK_LIGHT_SKIN: [196, 94],
    CHARA_REF_LIGHT: [223, 92], AMBIENT_CHARA_SKIN: [215, 93], CHARA_MULTI_PARAM_1: [220, 12], CHARA_RAIN_RATE_1: [102, null], CHARA_RAIN_RATE_2: [103, null]};
  function registers(L) {
    const v = {}, f = {}, m = L?.map || {}, c = L?.chara || {}, col = (a, k = 0) => [a[k] / 255, a[k + 1] / 255, a[k + 2] / 255, 1];
    for (let n = 0; n < 5; n++) { const a = m['LIGHT' + n] || [0, 1, 0, 0, 0, 0]; v[236 + 2 * n] = f[2 * n] = [a[0], a[1], a[2], 1]; v[237 + 2 * n] = f[2 * n + 1] = col(a, 3); }
    const h = m.HEMILIGHT; if (h) { v[32] = f[86] = [h[0], h[1], h[2], 1]; v[33] = f[87] = col(h, 3); v[34] = f[88] = col(h, 6); }
    v[248] = f[16] = col(m.AMBIENT || [120, 120, 120]); v[225] = col(m.AMBIENT2 || [0, 0, 0]);
    const s = m.SHADOW_COLOR || [128, 128, 128, 255]; f[41] = s.map(x => x / 255);
    // FOG near, far, colour, amount near, amount far, middle distance, middle amount, near colour (0x4db4a0, 0x4db530)
    const F = m.FOG;
    if (F && (m.FOG_ENABLE || [1])[0]) {
      const [n, r] = F, a0 = F[5], a1 = F[6], md = F[7] ?? n, ma = F[8] ?? a0, d = n - r;
      v[232] = d * d > 1e-4 ? [(a0 - a1) / d, (r * a0 - n * a1) / (r - n), a0, a1] : [0, 0, a0, a1];
      v[234] = [a0, ma, a1, d * d > 1e-4 ? (md - n) / (r - n) : 0]; v[233] = col(F, 2); v[235] = F.length > 11 ? col(F, 9) : col(F, 2);
      const H = m.HFOG;                             // height fog (0x4db588, 0x4db604, 0x4db650): ground, middle height, full height (0x5260cc)
      if (H && H.length > 14) {
        const [base, mid, high, b0, b1, b2, all, from, to] = H.slice(6), k = high * high > 1e-4, w = (to - from) ** 2 > 1e-4;
        v[94] = [k ? (b0 - b2) / -high : 0, k ? b0 : 0, base, all]; v[95] = [b0, b1, b2, k ? mid / high : 1e30];
        v[96] = w ? [1 / (to - from), -from / (to - from), 0, 0] : [0, 1, 0, 0]; v[97] = [H[0], H[1], H[2], 1]; v[98] = [H[3], H[4], H[5], 1];
      }
    }
    v[95] ||= [0, 0, 0, 0.5]; v[234] ||= [0, 0, 0, 0.5];
    const w = m.RIVER_PARAMETER;
    if (w) {
      v[177] = w.slice(0, 4); f[74] = [w[4], 0, 0, 0]; f[75] = [w[5], 0, 0, 0]; f[77] = [w[6], 0, 0, 0]; f[72] = [w[8], w[9], w[10], w[7]]; f[73] = [w[13], w[14], w[15], w[12]];
      f[71] = [w[17], 0, 0, 0]; v[176] = w.slice(18, 22);
    }
    if (m.SLOPE_PARAM) f[105] = [...m.SLOPE_PARAM, 0, 0].slice(0, 4);
    Object.entries(LK).forEach(([k, [a, b]]) => { const x = c[k]; if (!x) return; const q = [0, 1, 2, 3].map(i => x[i] ?? (i === 3 ? 1 : 0)); if (a != null) v[a] = q; if (b != null) f[b] = q; });
    // SHADOW_PARAM: 7…9 the way to the light that casts, 10 how far along its normal a surface is read (0x525afc)
    const q = m.SHADOW_PARAM; v[74] = [q?.[10] ?? 0.5, 0, 0, 0];
    v[75] = f[43] = v[219] || v[236]; v[224] = [1, 1, 1, 1]; v[165] = v[167] = [1, 1, 1, 1]; f[125] = [1, 1, 0, 0]; f[13] = [0, 0, 0, 0.5]; f[64] = [1000, 50, 0, 0];      // the last: shore water fades where its depth equals the ground's, never here
    // glow: a little of the whole picture, and 5.0 × what glows (INIT_GLARE_PARAM 5.0, 0.6, 1.0, 0.2 of game_system_setting.cfg:
    // all, characters, effects, maps)
    v[175] = [0.6, 1, 0, 0]; v[192] = v[193] = [1, 1, 1, 1]; v[206] = [0, 0, 0, 0];
    v[185] = c.CHARA_BLOOM_CLR || [0, 0, 0, 0]; f[104] = [(m.HDR_SHADOW || [0.3])[0], 5, 0.2, 0];
    return {v, f, soft: !!L && (m.ENABLE_SOFTFOCUS || [1])[0] !== 0, levels: m.LEVELS?.[9] ? m.LEVELS : null, sun: q?.length > 9 ? q.slice(7, 10) : null, fog: v[233] ? v[233].slice(0, 3) : col(m.BGCOLOR2 || [140, 170, 210]).slice(0, 3)};
  }
  const lights = (scene.light?.files || []).map(registers), noLight = registers(null);
  let cur = null, zone = null;                       // the light now, and the file it goes to
  const mixTo = (a, b, k) => {                       // towards the light of another zone (how the game passes from one to the other was not read)
    const o = {v: {}, f: {}, sun: b.sun, soft: b.soft, levels: b.levels, fog: a.fog.map((x, i) => x + (b.fog[i] - x) * k)};
    ['v', 'f'].forEach(t => Object.keys(b[t]).forEach(r => { const p = a[t][r]; o[t][r] = p ? b[t][r].map((x, i) => p[i] + (x - p[i]) * k) : b[t][r]; }));
    return o;
  };
  // the zone of the smallest block box that holds the camera, as the game picks the block (0x2cd0dc); outside every box, the last one
  function zoneAt(e) {
    let best = null;
    for (const b of scene.light?.boxes || []) {
      const k = scene.light.blocks[b[0]];
      if (k == null || (best && b[1] >= best[1]) || !blocks.find(x => x.name === b[0])?.on) continue;
      const d = e.map((v, i) => v - b[2][i]);
      if (b[3].every((a, i) => Math.abs(d[0] * a[0] + d[1] * a[1] + d[2] * a[2]) <= b[4][i])) best = [k, b[1]];
    }
    return best ? best[0] : zone ?? blocks.filter(b => b.on).map(b => scene.light?.blocks[b.name]).find(k => k != null) ?? scene.light?.base ?? null;
  }
  scene.materials.forEach((m, k) => { m.id = k; });
  const addModel = m => {
    let r = 0;
    const parts = m.parts.map(q => {
      const p = raw(q.p, Float32Array), i = raw(q.i, Uint16Array), n = p.length / 3;
      if (!q.cs) for (let k = 0; k < p.length; k += 3) r = Math.max(r, Math.hypot(p[k], p[k + 1], p[k + 2]));
      const arr = (d, T, w) => { const a = d ? raw(d, T) : null; return a && a.length === w * n ? a : null; };
      const t = arr(q.t, Float32Array, 2), c = arr(q.c, Uint8Array, 4), g = arr(q.n, Int8Array, 4), tg = arr(q.g, Int8Array, 4), t2 = arr(q.t2, Float32Array, 2), t3 = arr(q.t3, Float32Array, 2);
      // blended materials with nothing see-through in them are drawn as solid: two mixed textures, or a texture
      // without alpha and full vertex alpha
      const mt = scene.materials[q.m]; let full = true, wy = null;
      if (/^map_river/.test(mt.shader || '')) { wy = 0; for (let k = 1; k < p.length; k += 3) wy += p[k] / n; }
      if (c) for (let k = 3; k < c.length; k += 4) if (c[k] < 250) { full = false; break; }
      const solid = mt.eq[3] === 0 || !!mt.t2 || (mt.eq[3] === 5 && full && DXT1.has(mt.t)), B = a => (a ? buf(a) : null);
      return {np: p.length, ng: g?.length, nt: tg?.length, m: mt, solid, cs: !!q.cs, nc: !!q.nc, wy, n: i.length, p: buf(p), i: buf(i, gl.ELEMENT_ARRAY_BUFFER), t: B(t), c: B(c), g: B(g), tg: B(tg), t2: B(t2) || B(t), t3: B(t3) || B(t2) || B(t)};
    });
    // what casts its shadow: the pieces made only for it and the drawn ones that cast (their mark), without the see-through ones
    const own = parts.filter(q => q.cs), seenOnes = parts.filter(q => !q.cs);
    return {name: m.name, parts: seenOnes, cast: own.concat(seenOnes.filter(q => !q.nc && q.wy == null && (q.solid || (q.m.afunc !== 7 && q.m.write)))), water: seenOnes.find(q => q.wy != null), r};
  };
  const M = scene.models.map(addModel);
  // every use of a model: its matrix (3 axis rows, position)
  const blocks = scene.blocks.map(b => ({name: b.name, on: false, col: b.col ? raw(b.col, Float32Array) : null, crc: String(b.crc), uses: b.uses.map(([k, n, d, c, sw]) => ({k, m: raw(d, Float32Array), n, c: !!c, sw}))}));
  // a person or animal (core.mapmodel.actor) standing at [[x, y, z, angle], …]; they come one by one after the map. scene.models
  // and the others may already be emptied: only the lists used while drawing count
  const folk = {people: {name: '~people', on: true, col: null, uses: []}, enemies: {name: '~enemies', on: true, col: null, uses: []}}, own = b => b.name[0] === '~'; blocks.push(folk.people, folk.enemies);
  const bring = a => {
    Object.entries(a.textures).forEach(addTexture);
    if (Object.keys(a.tanim || {}).length) movers.push(movingTextures(gl, a.tanim, TX));
    scene.programs = scene.programs || {}; Object.entries(a.programs).forEach(([n, x]) => { if (!(n in scene.programs)) scene.programs[n] = x; });
    const at = scene.materials.length; a.materials.forEach((m, k) => { m.id = at + k; scene.materials.push(m); });
    a.model.parts.forEach(q => { q.m += at; });
    M.push(addModel(a.model));
  };
  function add(a, places, kind = 'people') {
    const size = a.size || 1;
    bring(a);
    const m = new Float32Array(places.flatMap(([x, y, z, r]) => { const c = Math.cos(r) * size, s = Math.sin(r) * size; return [c, 0, -s, 0, size, 0, s, 0, c, x, y, z]; }));
    folk[kind].uses.push({k: M.length - 1, m, n: places.length, c: true});
    regroup();
  }
  // snow and rain (core.mapmodel.weather): a model at [[block name, matrices], …], shown with its block and at its time of day
  const wblock = {name: '~weather', on: true, col: null, uses: []}; blocks.push(wblock);
  let when = scene.light?.times?.[scene.light.now]?.name || null;
  function weather(a, at, time) {
    bring(a);
    at.forEach(([b, m]) => wblock.uses.push({k: M.length - 1, m: new Float32Array(m), n: m.length / 12, c: false, of: blocks.find(x => x.name === b), time}));
    regroup();
  }
  // people that move (core.mapmodel.motion): each corner goes with up to 4 joints, as the game does it; only those near the camera
  const alive2 = new Map(); let moving = false, clock = 0;
  function motion(k, d) {
    alive2.set(k, {rate: d.rate, n: d.n, m: raw(d.m, Float32Array), parts: d.parts.map(q => ({p: raw(q.p, Float32Array), g: raw(q.g, Int8Array), tg: raw(q.tg, Int8Array), j: raw(q.j, Uint8Array), w: raw(q.w, Float32Array)})), at: null});
  }
  function skin(k, a, time) {
    const steps = a.m.length / 12 / a.n, t = steps > 1 ? (time * a.rate) % (steps - 1) : 0, s = Math.floor(t), f = t - s, A = s * a.n * 12, B = A + a.n * 12, J = a.J || (a.J = new Float32Array(a.n * 12));
    if (a.at === t) return; a.at = t;
    for (let i = 0; i < J.length; i++) J[i] = f ? a.m[A + i] * (1 - f) + a.m[B + i] * f : a.m[A + i];
    M[k].parts.forEach((q, i) => {
      const d = a.parts[i]; if (!d) return;
      const n = d.p.length / 3, P = d.P || (d.P = new Float32Array(n * 3)), G = d.G || (d.G = new Int8Array(n * 4)), H = d.H || (d.H = d.tg.slice()), m = new Float32Array(12);
      for (let v = 0; v < n; v++) {
        m.fill(0);
        for (let c = 0; c < 4; c++) { const w = d.w[4 * v + c]; if (w) { const o = d.j[4 * v + c] * 12; for (let e = 0; e < 12; e++) m[e] += J[o + e] * w; } }
        const x = d.p[3 * v], y = d.p[3 * v + 1], z = d.p[3 * v + 2];
        for (let r = 0; r < 3; r++) P[3 * v + r] = m[4 * r] * x + m[4 * r + 1] * y + m[4 * r + 2] * z + m[4 * r + 3];
        for (const [from, to] of [[d.g, G], [d.tg, H]]) {
          const a0 = from[4 * v], b0 = from[4 * v + 1], c0 = from[4 * v + 2], X = m[0] * a0 + m[1] * b0 + m[2] * c0, Y = m[4] * a0 + m[5] * b0 + m[6] * c0, Z = m[8] * a0 + m[9] * b0 + m[10] * c0, l = 127 / (Math.sqrt(X * X + Y * Y + Z * Z) || 1);
          to[4 * v] = X * l; to[4 * v + 1] = Y * l; to[4 * v + 2] = Z * l;
        }
      }
      [[q.p, P, q.np], [q.g, G, q.ng], [q.tg, H, q.nt]].forEach(([b, l, len]) => { if (b && len === l.length) { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.bufferSubData(gl.ARRAY_BUFFER, 0, l); } });
    });
  }
  const nearest = k => { let d = 1e9; folk.people.uses.forEach(u => { if (u.k === k) for (let i = 0; i < u.m.length; i += 12) d = Math.min(d, Math.hypot(u.m[i + 9] - eye[0], u.m[i + 11] - eye[2])); }); return d; };
  const moves = () => moving && folk.people.on && [...alive2.keys()].some(k => nearest(k) < 450);
  function pace(n) { clock += n / 30; alive2.forEach((a, k) => { if (nearest(k) < 450) skin(k, a, clock); }); }
  // what is drawn: the uses of a model in all the blocks shown, together (the sky apart)
  // off: what the quest keeps hidden, blocks (their crc) and single places (block crc:place crc)
  let groups = [], off = new Set();
  function regroup() {
    groups.forEach(g => { gl.deleteBuffer(g.b); if (g.all) gl.deleteBuffer(g.all); g.vao.forEach(v => gl.deleteVertexArray(v)); });
    const by = new Map();
    blocks.forEach(b => { if (b.on && !off.has(b.crc)) b.uses.forEach(u => { if (u.sw && off.has(u.sw) || u.of && (!u.of.on || off.has(u.of.crc)) || u.time && when && !when.startsWith(u.time)) return; const s = isSky(b), k = u.k + (s ? 'sky' : u.c ? 'cast' : ''), f = own(b) && b !== wblock; if (!by.has(k)) by.set(k, {k: u.k, sky: s, cast: u.c && !s, folk: f, l: []}); by.get(k).l.push(u.m); }); });
    groups = [...by.values()].map(g => {
      const m = new Float32Array(g.l.reduce((a, x) => a + x.length, 0)); let at = 0; g.l.forEach(x => { m.set(x, at); at += x.length; });
      return {k: g.k, sky: g.sky, cast: g.cast, folk: g.folk, all: g.cast ? buf(m) : null, m, n: m.length / 12, vis: new Float32Array(m.length), nv: 0, d: 0, b: gl.createBuffer(), vao: new Map()};
    });
    shAt = null;
  }
  let eye = [0, 60, 0], yaw = 0, pitch = -0.15, far = 9000, lo, hi;
  const GL_FACT = [gl.ZERO, gl.ONE, gl.SRC_COLOR, gl.ONE_MINUS_SRC_COLOR, gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.DST_ALPHA, gl.ONE_MINUS_DST_ALPHA, gl.DST_COLOR, gl.ONE_MINUS_DST_COLOR, gl.SRC_ALPHA_SATURATE];
  const GL_EQ = [gl.FUNC_ADD, gl.MIN, gl.MAX, gl.FUNC_SUBTRACT, gl.FUNC_REVERSE_SUBTRACT];
  const isSky = b => /^sk\d/.test(b.name);
  function bounds() {
    lo = [1e9, 1e9, 1e9]; hi = [-1e9, -1e9, -1e9];
    blocks.filter(b => b.on && !own(b) && !isSky(b)).forEach(b => b.uses.forEach(u => { for (let j = 0; j < u.n; j++) for (let c = 0; c < 3; c++) {
      const v = u.m[12 * j + 9 + c]; if (u.n > 1 || b.uses.length < 4) { lo[c] = Math.min(lo[c], v); hi[c] = Math.max(hi[c], v); } } }));
  }
  function home() {
    bounds();
    const c = lo.map((v, k) => (v + hi[k]) / 2), r = Math.max(hi[0] - lo[0], hi[2] - lo[2], 300);
    if (lo[0] > hi[0]) return;
    eye = [c[0], hi[1] + r * 0.32, c[2] + r * 0.62]; yaw = 0; pitch = -0.42; draw();
  }
  const mul = (a, b) => { const o = new Float32Array(16); for (let i = 0; i < 4; i++) for (let j = 0; j < 4; j++) for (let k = 0; k < 4; k++) o[j * 4 + i] += a[k * 4 + i] * b[j * 4 + k]; return o; };
  function invert(m) {                                // of a 4 × 4 matrix
    const a = Array.from(m), o = [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1];
    for (let c = 0; c < 4; c++) {
      let p = c; for (let r = c + 1; r < 4; r++) if (Math.abs(a[r * 4 + c]) > Math.abs(a[p * 4 + c])) p = r;
      for (let k = 0; k < 4; k++) { [a[c * 4 + k], a[p * 4 + k]] = [a[p * 4 + k], a[c * 4 + k]]; [o[c * 4 + k], o[p * 4 + k]] = [o[p * 4 + k], o[c * 4 + k]]; }
      const d = a[c * 4 + c] || 1e-12; for (let k = 0; k < 4; k++) { a[c * 4 + k] /= d; o[c * 4 + k] /= d; }
      for (let r = 0; r < 4; r++) if (r !== c) { const f = a[r * 4 + c]; for (let k = 0; k < 4; k++) { a[r * 4 + k] -= f * a[c * 4 + k]; o[r * 4 + k] -= f * o[c * 4 + k]; } }
    }
    return o;
  }
  const fwd = () => [-Math.sin(yaw) * Math.cos(pitch), Math.sin(pitch), -Math.cos(yaw) * Math.cos(pitch)];
  let stats = {draws: 0, tris: 0}, FOG = [0.55, 0.68, 0.82], frame = 0;
  // the collision itself, see-through: floors green, walls orange
  function drawCol(V) {
    gl.useProgram(pr);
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
    gl.disable(gl.CULL_FACE); gl.enable(gl.BLEND); gl.blendFuncSeparate(gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA, gl.ZERO, gl.ZERO); gl.depthMask(false);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-3, -300);
    for (let k = 1; k < 13; k++) { gl.disableVertexAttribArray(k); gl.vertexAttribDivisor(k, 0); }
    gl.vertexAttrib4f(1, 0, 0, 0, 0);
    [[1, 0, 0], [0, 1, 0], [0, 0, 1], [0, 0, 0]].forEach((m, k) => gl.vertexAttrib3f(3 + k, ...m));
    gl.bindBuffer(gl.ARRAY_BUFFER, cbuf.p); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 3, gl.FLOAT, false, 0, 0);
    gl.bindBuffer(gl.ARRAY_BUFFER, cbuf.c); gl.enableVertexAttribArray(2); gl.vertexAttribPointer(2, 4, gl.UNSIGNED_BYTE, true, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, cn);
    gl.disable(gl.POLYGON_OFFSET_FILL); gl.depthMask(true);
  }
  let asked = 0, jump = false;
  const redraw = () => { if (!asked) asked = requestAnimationFrame(() => { asked = 0; draw(); }); };   // at most once a frame
  // the shadow picture: depth seen from the light, over an area around a point ahead of the camera (its size is ours). Drawn again
  // only when that point or the light changes
  const SR = 1600, SD = 5000, SN = Math.min(4096, gl.getParameter(gl.MAX_TEXTURE_SIZE)); let shAt = null, shTex = null, shFb = null, shPr = null, shU = null, shM = null;
  function shadows(sun) {
    if (!sun || !groups.some(u => u.cast && M[u.k].cast.length)) { shM = null; return; }
    const l = Math.hypot(...sun) || 1, b = sun.map(x => x / l), x0 = Math.abs(b[1]) > 0.99 ? [1, 0, 0] : [b[2], 0, -b[0]], xl = Math.hypot(...x0), r = x0.map(v => v / xl);
    const t = [b[1] * r[2] - b[2] * r[1], b[2] * r[0] - b[0] * r[2], b[0] * r[1] - b[1] * r[0]], dot = (p, q) => p[0] * q[0] + p[1] * q[1] + p[2] * q[2];
    const c = [eye[0] - Math.sin(yaw) * SR * 0.5, eye[1], eye[2] - Math.cos(yaw) * SR * 0.5], g = Math.floor(SN / 32) * 2 * SR / SN, S = q => Math.round(dot(c, q) / g) * g, k = [S(r), S(t), S(b)];
    const key = [...k, ...b.map(x => x.toFixed(3))].join();
    if (key === shAt) return;
    shAt = key;
    // rows: right, up and towards the light, the area going from -1 to 1
    shM = [[...r.map(x => x / SR), -k[0] / SR], [...t.map(x => x / SR), -k[1] / SR], [...b.map(x => -x / SD), k[2] / SD], [0, 0, 0, 1]];
    if (!shTex) {
      shTex = gl.createTexture(); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, shTex); gl.texStorage2D(gl.TEXTURE_2D, 1, gl.DEPTH_COMPONENT24, SN, SN);
      [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(([n, v]) => gl.texParameteri(gl.TEXTURE_2D, n, v));
      shFb = gl.createFramebuffer(); gl.bindFramebuffer(gl.FRAMEBUFFER, shFb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, shTex, 0);
      shPr = gl.createProgram();
      gl.attachShader(shPr, sh(gl.VERTEX_SHADER, `attribute vec3 p; attribute vec2 t; attribute vec3 m0, m1, m2, m3; uniform vec4 r[3]; varying vec2 vt;
        void main() { vec4 w = vec4(m0 * p.x + m1 * p.y + m2 * p.z + m3, 1.0); vt = t; gl_Position = vec4(dot(w, r[0]), dot(w, r[1]), dot(w, r[2]), 1.0); }`));
      gl.attachShader(shPr, sh(gl.FRAGMENT_SHADER, 'precision mediump float; varying vec2 vt; uniform sampler2D a; uniform float cut; void main() { if (cut > 0.0 && texture2D(a, vt).a < cut) discard; gl_FragColor = vec4(1.0); }'));
      ['p', 't', 'm0', 'm1', 'm2', 'm3'].forEach((n, i) => gl.bindAttribLocation(shPr, i, n)); gl.linkProgram(shPr);
      shU = {}; ['r', 'a', 'cut'].forEach(n => { shU[n] = gl.getUniformLocation(shPr, n); });
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, shFb); gl.viewport(0, 0, SN, SN); gl.drawBuffers([gl.NONE]); gl.enable(gl.DEPTH_TEST); gl.depthMask(true); gl.disable(gl.BLEND); gl.disable(gl.CULL_FACE); gl.clear(gl.DEPTH_BUFFER_BIT);
    gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(1.5, 4);
    // the game's shaders read the picture with y downwards
    gl.useProgram(shPr); gl.uniform4fv(shU.r, [...shM[0], ...shM[1].map(x => -x), ...shM[2]]); gl.uniform1i(shU.a, 0); gl.activeTexture(gl.TEXTURE0);
    // only the uses inside the area
    groups.forEach(u => {
      if (!u.cast) return;
      const a = u.m, rad = M[u.k].r; let c = 0;
      for (let j = 0; j < u.n; j++) {
        const o = 12 * j, p = [a[o + 9], a[o + 10], a[o + 11]], big = rad * Math.max(Math.hypot(a[o], a[o + 1], a[o + 2]), Math.hypot(a[o + 3], a[o + 4], a[o + 5]), Math.hypot(a[o + 6], a[o + 7], a[o + 8]));
        if (Math.abs(dot(p, r) - k[0]) < SR + big && Math.abs(dot(p, t) - k[1]) < SR + big) u.vis.set(a.subarray(o, o + 12), 12 * c++);
      }
      u.ns = c;
      if (c) { gl.bindBuffer(gl.ARRAY_BUFFER, u.all); gl.bufferData(gl.ARRAY_BUFFER, u.vis.subarray(0, 12 * c), gl.DYNAMIC_DRAW); }
    });
    groups.forEach(u => { if (u.cast && u.ns) M[u.k].cast.forEach(q => {
      const key = 'sh' + M[u.k].cast.indexOf(q), T = q.t && q.m.afunc !== 7 ? TX[q.m.tx[0]] : null; let va = u.vao.get(key);
      if (!va) {
        u.vao.set(key, va = gl.createVertexArray()); gl.bindVertexArray(va);
        const at = (l, b, k) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, k, gl.FLOAT, false, 0, 0); };
        at(0, q.p, 3); if (q.t) at(1, q.t, 2);
        gl.bindBuffer(gl.ARRAY_BUFFER, u.all); for (let k = 0; k < 4; k++) { gl.enableVertexAttribArray(2 + k); gl.vertexAttribPointer(2 + k, 3, gl.FLOAT, false, 48, 12 * k); gl.vertexAttribDivisor(2 + k, 1); }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, q.i);
      }
      gl.bindVertexArray(va); gl.bindTexture(gl.TEXTURE_2D, T); gl.uniform1f(shU.cut, T ? Math.max(0.02, q.m.aref / 255) : 0);
      gl.drawElementsInstanced(gl.TRIANGLES, q.n, gl.UNSIGNED_SHORT, 0, u.ns);
    }); });
    gl.bindVertexArray(null); gl.disable(gl.POLYGON_OFFSET_FILL); gl.drawBuffers([gl.COLOR_ATTACHMENT0]); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
  }
  // the scene mirrored in the water, at half size, with y downwards as the water's shaders read it
  let mir = null;
  function mirror(w, h) {
    w = Math.max(1, w >> 1); h = Math.max(1, h >> 1);
    if (mir && mir.w === w && mir.h === h) return mir;
    if (mir) { gl.deleteTexture(mir.t); gl.deleteRenderbuffer(mir.d); gl.deleteFramebuffer(mir.fb); }
    mir = {w, h, t: gl.createTexture(), d: gl.createRenderbuffer(), fb: gl.createFramebuffer()};
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, mir.t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(([n, v]) => gl.texParameteri(gl.TEXTURE_2D, n, v));
    gl.bindRenderbuffer(gl.RENDERBUFFER, mir.d); gl.renderbufferStorage(gl.RENDERBUFFER, gl.DEPTH_COMPONENT24, w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, mir.fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, mir.t, 0); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.RENDERBUFFER, mir.d);
    gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    return mir;
  }
  function draw() {
    const z0 = zoneAt(eye), to = lights[z0] || null;
    if (!cur || z0 !== zone || jump) { if (!cur || !to || jump) cur = to; zone = z0; jump = false; }
    if (cur) FOG = cur.fog;
    movers.forEach(m => m.draw());
    shadows(cur?.sun);
    gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, skyCol); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, 1, 1, 0, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array([...FOG.map(x => Math.min(255, Math.round(x * 255))), 255]));
    const dpr = window.devicePixelRatio || 1, w = Math.max(1, Math.round(canvas.clientWidth * dpr)), h = Math.max(1, Math.round(canvas.clientHeight * dpr));
    if (canvas.width !== w || canvas.height !== h) { canvas.width = w; canvas.height = h; }
    const f = 1 / Math.tan(0.5), n = 2, z = far * 3, asp = w / h;
    const P = new Float32Array([f / asp, 0, 0, 0, 0, f, 0, 0, 0, 0, (z + n) / (n - z), -1, 0, 0, 2 * z * n / (n - z), 0]);
    const cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    const R = [cy, sy * sp, sy * cp, 0, 0, cp, -sp, 0, -sy, cy * sp, cy * cp, 0, 0, 0, 0, 1];
    const view = e => mul(P, mul(R, [1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1, 0, -e[0], -e[1], -e[2], 1]));
    const V = view(eye), S0 = view([0, 0, 0]);
    stats = {draws: 0, tris: 0};
    // the nearest water in sight that lies below the eye
    let wet = null;
    groups.forEach(u => { const q = M[u.k].water; if (!q || u.sky) return; for (let j = 0; j < u.n; j++) {
      const o = 12 * j, y = u.m[o + 10] + u.m[o + 4] * q.wy, d = Math.max(0, Math.hypot(u.m[o + 9] - eye[0], u.m[o + 11] - eye[2]) - M[u.k].r), big = M[u.k].r * 1.5;
      const cw = V[3] * u.m[o + 9] + V[7] * u.m[o + 10] + V[11] * u.m[o + 11] + V[15];
      if (y < eye[1] && cw > -big && (!wet || d < wet.d || (d === wet.d && y > wet.y))) wet = {d, y}; } });
    if (wet) {
      const m = mirror(w, h), e = [eye[0], 2 * wet.y - eye[1], eye[2]], F = [1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 0, 0, 1], up = [1, 0, 0, 0, 0, -1, 0, 0, 0, 0, 1, 0, 0, 2 * wet.y, 0, 1];
      const W = mul(F, mul(V, up)), W0 = mul(F, mul(S0, F)), row = i => [W[i], W[4 + i], W[8 + i], W[12 + i]];
      // the near plane becomes the water itself, so nothing under it is mirrored (oblique near plane, E. Lengyel)
      const c = [0, 1, 0, -wet.y - 0.5], w4 = row(3), inv = invert(W), sg = Math.sign, q = [0, 1, 2, 3].map(i => sg(c[0] * inv[0] + c[1] * inv[1] + c[2] * inv[2] + c[3] * inv[3]) * inv[i] + sg(c[0] * inv[4] + c[1] * inv[5] + c[2] * inv[6] + c[3] * inv[7]) * inv[4 + i] + inv[8 + i] + inv[12 + i]);
      const k = 2 * (w4[0] * q[0] + w4[1] * q[1] + w4[2] * q[2] + w4[3] * q[3]) / (c[0] * q[0] + c[1] * q[1] + c[2] * q[2] + c[3] * q[3]);
      for (let i = 0; i < 4; i++) W[4 * i + 2] = c[i] * k - w4[i];
      gl.bindFramebuffer(gl.FRAMEBUFFER, m.fb); gl.viewport(0, 0, m.w, m.h);
      paint(W, W0, e, true, null);
      gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    }
    const own = picture(w, h);
    gl.bindFramebuffer(gl.FRAMEBUFFER, own.fb); gl.viewport(0, 0, w, h);
    paint(V, S0, eye, false, wet ? mir.t : null);
    if (seeCol && T3?.length) drawCol(V);
    glow(own);
    // where a place of the map is on screen: [x, y in pixels, distance], null when it is behind the eye
    const place = q => { const c = V[3] * q[0] + V[7] * q[1] + V[11] * q[2] + V[15]; return c < 1 ? null : [((V[0] * q[0] + V[4] * q[1] + V[8] * q[2] + V[12]) / c + 1) / 2 * canvas.clientWidth, (1 - (V[1] * q[0] + V[5] * q[1] + V[9] * q[2] + V[13]) / c) / 2 * canvas.clientHeight, c]; };
    on?.({eye, yaw, pitch, stats, place});
  }
  // ---------- the glow ----------
  // the picture is drawn in its own place first, since its alpha says what glows
  let pic = null, gp = null;
  const target = (w, h) => {
    const t = gl.createTexture(), fb = gl.createFramebuffer();
    gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA8, w, h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
    [[gl.TEXTURE_MIN_FILTER, gl.LINEAR], [gl.TEXTURE_MAG_FILTER, gl.LINEAR], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(([n, v]) => gl.texParameteri(gl.TEXTURE_2D, n, v));
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0);
    return {t, fb, w, h};
  };
  function picture(w, h) {
    if (pic && pic.w === w && pic.h === h) return pic;
    if (pic) { if (pic.dt) { gl.deleteTexture(pic.dt); gl.deleteFramebuffer(pic.dfb); } gl.deleteTexture(pic.out.t); gl.deleteFramebuffer(pic.out.fb); gl.deleteRenderbuffer(pic.c); gl.deleteRenderbuffer(pic.d); gl.deleteFramebuffer(pic.fb); }
    gl.activeTexture(gl.TEXTURE0);
    pic = {w, h, out: target(w, h), fb: gl.createFramebuffer(), c: gl.createRenderbuffer(), d: gl.createRenderbuffer()};
    const n = Math.min(4, gl.getParameter(gl.MAX_SAMPLES));
    gl.bindFramebuffer(gl.FRAMEBUFFER, pic.fb);
    [[pic.c, gl.RGBA8, gl.COLOR_ATTACHMENT0], [pic.d, gl.DEPTH_COMPONENT24, gl.DEPTH_ATTACHMENT]].forEach(([b, k, at]) => {
      gl.bindRenderbuffer(gl.RENDERBUFFER, b); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, n, k, w, h); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, at, gl.RENDERBUFFER, b);
    });
    return pic;
  }
  // how far the scene drawn so far is, for the effects that fade where they touch it (unit 6)
  function sceneDepth() {
    const p = pic;
    if (!p.dt) {
      p.dt = gl.createTexture(); p.dfb = gl.createFramebuffer(); gl.activeTexture(gl.TEXTURE6); gl.bindTexture(gl.TEXTURE_2D, p.dt);
      gl.texImage2D(gl.TEXTURE_2D, 0, gl.DEPTH_COMPONENT24, p.w, p.h, 0, gl.DEPTH_COMPONENT, gl.UNSIGNED_INT, null);
      [[gl.TEXTURE_MIN_FILTER, gl.NEAREST], [gl.TEXTURE_MAG_FILTER, gl.NEAREST], [gl.TEXTURE_WRAP_S, gl.CLAMP_TO_EDGE], [gl.TEXTURE_WRAP_T, gl.CLAMP_TO_EDGE]].forEach(([n, v]) => gl.texParameteri(gl.TEXTURE_2D, n, v));
      gl.bindFramebuffer(gl.FRAMEBUFFER, p.dfb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.DEPTH_ATTACHMENT, gl.TEXTURE_2D, p.dt, 0); gl.drawBuffers([gl.NONE]);
    }
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, p.fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, p.dfb);
    gl.blitFramebuffer(0, 0, p.w, p.h, 0, 0, p.w, p.h, gl.DEPTH_BUFFER_BIT, gl.NEAREST);
    gl.bindFramebuffer(gl.FRAMEBUFFER, p.fb);
    return p.dt;
  }
  // as hs_extract, hs_gauss (twice), hs_blur and hs_composi do it. hs_blur keeps half of the glow of the frame before:
  // this page draws only when something changes, so it goes round until the glow has settled
  function glow(p) {
    gl.bindFramebuffer(gl.READ_FRAMEBUFFER, p.fb); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, p.out.fb);
    gl.blitFramebuffer(0, 0, p.w, p.h, 0, 0, p.w, p.h, gl.COLOR_BUFFER_BIT, gl.NEAREST);
    gl.activeTexture(gl.TEXTURE0);
    if (!gp) {
      const V = sh(gl.VERTEX_SHADER, 'attribute vec2 p; varying vec2 u; void main() { u = p * 0.5 + 0.5; gl_Position = vec4(p, 0.0, 1.0); }');
      const mk = f => {
        const g = gl.createProgram(); gl.attachShader(g, V); gl.attachShader(g, sh(gl.FRAGMENT_SHADER, 'precision highp float; varying vec2 u; uniform sampler2D a, b; uniform vec2 d;\n' + f));
        gl.bindAttribLocation(g, 0, 'p'); gl.linkProgram(g); gl.useProgram(g); gl.uniform1i(gl.getUniformLocation(g, 'a'), 0); gl.uniform1i(gl.getUniformLocation(g, 'b'), 1);
        const u = {}; ['d', 'c', 'k', 'l', 'lo', 'hi', 'gm'].forEach(n => { u[n] = gl.getUniformLocation(g, n); });
        return {g, u};
      };
      gp = {
        take: mk('vec3 q(vec2 o) { vec4 c = texture2D(a, u + o); return c.rgb * c.a; } void main() { gl_FragColor = vec4((q(vec2(0.0)) + q(vec2(d.x, 0.0)) + q(vec2(-d.x, 0.0)) + q(vec2(0.0, d.y)) + q(vec2(0.0, -d.y))) * 0.2, 1.0); }'),
        gauss: mk('vec4 q(float k) { return texture2D(a, u + d * k) + texture2D(a, u - d * k); } void main() { gl_FragColor = texture2D(a, u) * 0.15317 + q(1.0) * 0.144893 + q(2.0) * 0.122649 + q(3.0) * 0.092902 + q(4.0) * 0.06297; }'),
        blur: mk('vec3 q(vec2 o) { return texture2D(b, u + o).rgb; } void main() { gl_FragColor = vec4(texture2D(a, u).rgb * 0.7 + (q(vec2(0.0)) + q(2.0 * d) + q(4.0 * d) + q(-2.0 * d) + q(-4.0 * d)) * 0.1, 1.0); }'),
        mix: mk('uniform vec3 c, lo, hi, gm; uniform float k, l; void main() { vec3 x = min(texture2D(a, u).rgb * (c + 1.0) + texture2D(b, u).rgb * k, 1.0); if (l > 0.5) x = pow(clamp((x - lo) / (hi - lo), 0.0, 1.0), 1.0 / gm); gl_FragColor = vec4(x, 1.0); }'),
        quad: buf(new Float32Array([-1, -1, 3, -1, -1, 3])), va: gl.createVertexArray(), a: target(512, 320), b: target(512, 320), c: target(512, 320), e: target(512, 320),
      };
      gl.bindVertexArray(gp.va); gl.bindBuffer(gl.ARRAY_BUFFER, gp.quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0);
    }
    gl.disable(gl.BLEND); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.POLYGON_OFFSET_FILL); gl.bindVertexArray(gp.va);
    const go = (m, to, a, b, dx, dy) => {
      gl.bindFramebuffer(gl.FRAMEBUFFER, to ? to.fb : null); gl.viewport(0, 0, to ? to.w : p.w, to ? to.h : p.h); gl.useProgram(m.g);
      gl.activeTexture(gl.TEXTURE1); gl.bindTexture(gl.TEXTURE_2D, b || black); gl.activeTexture(gl.TEXTURE0); gl.bindTexture(gl.TEXTURE_2D, a); gl.uniform2f(m.u.d, dx, dy); gl.drawArrays(gl.TRIANGLES, 0, 3);
    };
    const L = cur, soft = !!L?.soft;
    if (soft) {
      go(gp.take, gp.a, p.out.t, null, 1 / 1280, 1 / 720);
      go(gp.gauss, gp.b, gp.a.t, null, 0, 1 / 320); go(gp.gauss, gp.a, gp.b.t, null, 1 / 512, 0);
      for (let i = 0; i < 6; i++) { go(gp.blur, gp.c, gp.a.t, gp.e.t, 1 / 512, 1 / 320); [gp.c, gp.e] = [gp.e, gp.c]; }
    }
    const m = gp.mix, c = soft ? L.v[185] : [0, 0, 0], v = L?.levels; gl.useProgram(m.g);
    gl.uniform3f(m.u.c, c[0], c[1], c[2]); gl.uniform1f(m.u.k, soft ? L.f[104][1] : 0); gl.uniform1f(m.u.l, v ? 1 : 0);
    if (v) { gl.uniform3f(m.u.lo, ...v.slice(0, 3)); gl.uniform3f(m.u.hi, ...v.slice(3, 6)); gl.uniform3f(m.u.gm, ...v.slice(6, 9)); }
    go(m, null, p.out.t, gp.e.t, 0, 0);
    gl.bindVertexArray(null); gl.enable(gl.DEPTH_TEST);
  }
  function paint(V, S0, eye, mirrored, water) {
    const f = 1 / Math.tan(0.5), asp = canvas.width / canvas.height, cy = Math.cos(yaw), sy = Math.sin(yaw), cp = Math.cos(pitch), sp = Math.sin(pitch);
    gl.disable(gl.BLEND); gl.clearColor(...FOG, 0); gl.depthMask(true); gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT); gl.enable(gl.DEPTH_TEST);
    gl.useProgram(pr); gl.uniform3fv(U.eye, eye); gl.uniform3fv(U.fog, FOG); gl.uniform1f(U.far, far);
    // the uses in sight, once for all the parts of a model: not behind the eye, not outside the sides, not too small
    const seen = (u, s) => {
      const r = M[u.k].r, a = u.m; let c = 0;
      for (let j = 0; j < u.n; j++) {
        const o = 12 * j;
        if (!s) {
          const x = a[o + 9], y = a[o + 10], q = a[o + 11], big = r * Math.max(Math.hypot(a[o], a[o + 1], a[o + 2]), Math.hypot(a[o + 3], a[o + 4], a[o + 5]), Math.hypot(a[o + 6], a[o + 7], a[o + 8]));
          const cw = V[3] * x + V[7] * y + V[11] * q + V[15], cx = V[0] * x + V[4] * y + V[8] * q, cyy = V[1] * x + V[5] * y + V[9] * q + V[13];
          if (cw < -big || big / Math.max(cw, 1) < (u.folk ? 0.012 : 0.004)) continue;      // people and enemies end nearer: hundreds of them, with many triangles
          if (Math.abs(cx + V[12]) > Math.max(cw, 0) + big * 2.6 * Math.max(1, f / asp) || Math.abs(cyy) > Math.max(cw, 0) + big * 2.6 * f) continue;
        }
        u.vis.set(a.subarray(o, o + 12), 12 * c++);
      }
      u.nv = c;
      if (c) { gl.bindBuffer(gl.ARRAY_BUFFER, u.b); gl.bufferData(gl.ARRAY_BUFFER, u.vis.subarray(0, 12 * c), gl.DYNAMIC_DRAW); }
      return c;
    };
    const list = [];
    groups.forEach(u => {
      if (!seen(u, u.sky)) return;
      // see-through pieces from far to near, by the nearest use of each model
      u.d = 1e9; for (let j = 0; j < u.nv; j++) u.d = Math.min(u.d, Math.hypot(u.vis[12 * j + 9] - eye[0], u.vis[12 * j + 10] - eye[1], u.vis[12 * j + 11] - eye[2]));
      M[u.k].parts.forEach(q => (mirrored && q.wy != null) || list.push([u.sky ? 0 : q.solid ? 1 : q.m.afunc !== 7 && q.m.write ? 2 : 3, q, u]));
    });
    list.sort((a, b) => a[0] - b[0] || (a[0] === 3 ? b[2].d - a[2].d : 0) || a[1].m.off - b[1].m.off || (a[0] === 0 ? 0 : a[1].m.id - b[1].m.id));
    const L = cur || noLight, rows = m => new Float32Array([0, 1, 2, 3].flatMap(i => [m[i], m[4 + i], m[8 + i], m[12 + i]]));
    const RV = rows(V), RS = rows(S0), right = [cy, 0, -sy, 0], up = [sy * sp, cp, cy * sp, 0], back = [sy * cp, -sp, cy * cp, 0], E = [...eye, 1];
    // the shadow picture's place, and where shadows end (they fade over the second half of that way)
    const sh4 = shM || [[0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 0], [0, 0, 0, 1]], sd = shM ? SR * 1.2 : 1e5;
    const vc = {...L.v, 252: sh4[0], 253: sh4[1], 254: sh4[2], 255: sh4[3], 69: [sd, 0, 0, 0], 250: E, 251: back, 213: up, 63: right, 70: right, 71: up, 168: [frame, 0, 0, 0]}, fc = {...L.f, 56: [1.5 / SN, 1.5 / SN, 0, 0], 36: E, 37: back, 38: up, 39: right, 106: right, 107: up};
    const MT = {MT_DIFFUSE: 0, MT_AMBIENT: 1, MT_SPECULAR: 2, MT_FOG_FLAG: 3}, Z = [0, 0, 0, 0], done = new Set();
    let was = null, wasSky = null, deep = null;
    for (const [, q, u] of list) {
      const m = q.m, s = u.sky, G = m.shader ? gameProgram(m.shader) : null, bind = (n, t) => { gl.activeTexture(gl.TEXTURE0 + n); gl.bindTexture(gl.TEXTURE_2D, t); };
      if (was !== m || wasSky !== s) {                // the material, once for the meshes that share it
      was = m; wasSky = s;
      gl.useProgram(G ? G.pr : pr);
      if (G) {
        const P = G.P, U2 = G.u, put = (n, x) => { if (U2[n]) gl.uniform4fv(U2[n], x); }, par = k => m.params[k] || Z;
        if (!done.has(G)) {                         // once a frame for each shader
          done.add(G);
          P.constants.forEach(r => put('c' + r, P.literal[r] || vc[r] || Z));
          Object.entries(P.funiforms).forEach(([c, n]) => put(n, fc[+c.slice(1)] || Z));
        }
        if (U2.u_vp) gl.uniform4fv(U2.u_vp, s ? RS : RV);
        if (U2.u_shs) gl.uniform1f(U2.u_shs, shM && !s ? SN : 0);
        Object.entries(P.named).forEach(([n, rs]) => { const k = n in MT ? MT[n] : /^MT_PARAM(\d+)$/.test(n) ? +RegExp.$1 : null; if (k != null) rs.forEach((r, i) => put('c' + r, par(k + i))); });
        if (G.vb) for (let k = 0; k < 12; k++) if (P.constants.includes(40 + k)) put('c' + (40 + k), par(k));
        // effects: c40 the colour, c48 = parameter 4 (how much light, glow and added white; the values of the files fit, not read in the code)
        if (G.eff) { put('c40', par(0)); put('c48', par(4)); const fa = far * 3; put('fc64', [4 * fa / (fa - 2) ** 2, (fa + 2) / (fa - 2), -2 / (fa - 2), 0]); if (P.textures.includes(6)) { if (!mirrored && !deep) deep = sceneDepth(); gl.useProgram(G.pr); } }
        P.textures.forEach(t => bind(t, /^map_river/.test(m.shader) && t === 5 ? water || skyCol : /^map_river/.test(m.shader) && t === 6 ? black : G.eff && t === 6 ? (mirrored ? white : deep) : /^map_/.test(m.shader) && t === 7 ? black : t === 4 ? (shM ? shTex : black) : TX[m.tx[t]] || black));
        if (m.reg) Object.entries(m.reg).forEach(([r, x]) => put('c' + r, x));   // skin, hair, eyes… of a person
        gl.uniform1i(U2.u_afn, m.afunc); gl.uniform1f(U2.u_aref, m.aref / 255);
      } else {
        gl.uniformMatrix4fv(U.vp, false, s ? S0 : V);
        gl.uniform1f(U.sky, s ? 1 : 0); gl.uniform1f(U.ht, TX[m.t] ? 1 : 0); gl.uniform1f(U.two, TX[m.t2] ? 1 : 0);
        gl.uniform1f(U.cut, m.afunc !== 7 ? Math.max(0.02, m.aref / 255) : 0); gl.uniform1f(U.solid, q.solid ? 1 : 0);
        bind(1, TX[m.t2] || TX[m.t] || null); bind(0, TX[m.t] || null);
      }
      gl.depthMask(!s && m.write);
      // layers lying on another surface (paths, moss…): the material's depth offset brings them forward, n / 256 steps
      // of 50 units (materials named …zp1 to …zp5 = 256 to 1280)
      if (m.off && !s) { gl.enable(gl.POLYGON_OFFSET_FILL); gl.polygonOffset(-m.off / 256, -50 * m.off / 256); } else gl.disable(gl.POLYGON_OFFSET_FILL);
      if (m.cull && !s) { gl.enable(gl.CULL_FACE); gl.cullFace(gl.BACK); } else gl.disable(gl.CULL_FACE);
      // the alpha has its own blending: it stays 0 but for the materials that glow
      gl.enable(gl.BLEND); gl.blendEquationSeparate(q.solid ? gl.FUNC_ADD : GL_EQ[m.eq[0]] ?? gl.FUNC_ADD, GL_EQ[m.eq[1]] ?? gl.FUNC_ADD);
      gl.blendFuncSeparate(q.solid ? gl.ONE : GL_FACT[m.eq[2]] ?? gl.SRC_ALPHA, q.solid ? gl.ZERO : GL_FACT[m.eq[3]] ?? gl.ONE_MINUS_SRC_ALPHA, GL_FACT[m.eq[4]] ?? gl.ZERO, GL_FACT[m.eq[5]] ?? gl.ZERO);
      }
      let va = u.vao.get(q);
      if (!va) {                                    // where the vertex values and the places come from, kept for the next frames
        u.vao.set(q, va = gl.createVertexArray()); gl.bindVertexArray(va);
        const at = (l, b, k, t, nm) => { gl.bindBuffer(gl.ARRAY_BUFFER, b); gl.enableVertexAttribArray(l); gl.vertexAttribPointer(l, k, t, nm, 0, 0); };
        const place = l0 => { gl.bindBuffer(gl.ARRAY_BUFFER, u.b); for (let k = 0; k < 4; k++) { gl.enableVertexAttribArray(l0 + k); gl.vertexAttribPointer(l0 + k, 3, gl.FLOAT, false, 48, 12 * k); gl.vertexAttribDivisor(l0 + k, 1); } };
        if (G) { for (const a of G.P.attributes) { const x = AT[a]; if (x?.[1] && q[x[1]]) at(x[0], q[x[1]], x[2], x[3], x[4]); } place(9); }
        else { at(0, q.p, 3, gl.FLOAT, false); if (q.t) at(1, q.t, 2, gl.FLOAT, false); if (q.c) at(2, q.c, 4, gl.UNSIGNED_BYTE, true); place(3); }
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, q.i);
      }
      gl.bindVertexArray(va);
      // what a mesh does not have in the file
      if (G) { for (const a of G.P.attributes) { const x = AT[a]; if (x && !(x[1] && q[x[1]])) gl.vertexAttrib4f(x[0], ...(a === 3 ? [1, 1, 1, 1] : a === 1 ? [1, 0, 0, 0] : a === 2 ? [0, 1, 0, 0] : a === 14 ? [1, 0, 0, 1] : Z)); } }
      else { if (!q.t) gl.vertexAttrib4f(1, 0, 0, 0, 0); if (!q.c) gl.vertexAttrib4f(2, 0.6, 0.6, 0.6, 1); }
      gl.drawElementsInstanced(gl.TRIANGLES, q.n, gl.UNSIGNED_SHORT, 0, u.nv);
      stats.draws++; stats.tris += q.n / 3 * u.nv;
    }
    gl.bindVertexArray(null); gl.blendEquation(gl.FUNC_ADD);
    gl.depthMask(true);
  }
  // collision (core.mapmodel.collision of the blocks shown): the camera flies as always, but as a ball of this radius
  // that stops at every surface
  const RAD = 4, CELL = 64;
  let solid = false, seeCol = false, T3 = null, grid = null, cbuf = null, cn = 0;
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
  function pushOut(e) {
    for (let it = 0; it < 5; it++) {
      let hit = false;
      for (const t of near(e[0], e[2], RAD)) {
        const c = closest(e, t), d = Math.hypot(e[0] - c[0], e[1] - c[1], e[2] - c[2]);
        if (d >= RAD - 1e-3 || d < 1e-5) continue;
        const x = e[0] - c[0], y = e[1] - c[1], z = e[2] - c[2], l = Math.hypot(x, z);
        if (l > 0.5 * d) {                        // a wall: pushed back sideways only, so the camera does not climb it
          const k = Math.sqrt(RAD * RAD - y * y) / l; e[0] = c[0] + x * k; e[2] = c[2] + z * k;
        } else e[1] = c[1] + Math.sign(y) * Math.sqrt(RAD * RAD - l * l);     // floor or ceiling: up or down
        hit = true;
      }
      if (!hit) return true;
    }
    return false;                                 // squeezed between surfaces
  }
  // moves the camera; with collision in steps shorter than the ball, sliding along what it touches
  function move(d) {
    if (!solid || !T3?.length) { eye = eye.map((x, i) => x + d[i]); return; }
    const n = Math.max(1, Math.ceil(Math.hypot(...d) / (RAD * 0.5)));
    for (let k = 0; k < n; k++) { const e = eye.map((x, i) => x + d[i] / n); if (!pushOut(e)) return; eye = e; }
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
    if (!keys.size || !document.body.contains(canvas)) { run = false; return; }
    const dt = Math.max(0, Math.min((now - last) / 1000, 0.1)), v = dt * (fast ? 900 : 260), k = c => +keys.has(c); last = now;
    const f = fwd(), r = [Math.cos(yaw), 0, -Math.sin(yaw)], a = k('KeyW') + k('ArrowUp') - k('KeyS') - k('ArrowDown'), b = k('KeyD') + k('ArrowRight') - k('KeyA') - k('ArrowLeft'), c = k('KeyE') - k('KeyQ');
    move([0, 1, 2].map(i => v * (f[i] * a + r[i] * b + (i === 1 ? c : 0))));
    draw(); requestAnimationFrame(tick);
  }
  // the game's own frames (30 a second): moving textures and water, and the light passing to the camera's zone in about a second
  const alive = () => movers.some(m => m.n > 0) || Object.keys(scene.programs || {}).some(n => /^map_river/.test(n)); let lastF = performance.now(), dead = false;
  function step(now) {
    if (dead || !document.body.contains(canvas)) return;
    const n = Math.min((now - lastF) * 30 / 1000, 5), to = lights[zone], pass = to && cur && cur !== to;
    if (n >= 0.95 && !document.hidden && (alive() || pass || moves())) {
      lastF = now; if (moves()) pace(n); frame += n; movers.forEach(m => m.step(n));
      if (pass) { cur = mixTo(cur, to, Math.min(1, n / 10)); if (cur.fog.every((x, i) => Math.abs(x - to.fog[i]) < 0.003)) cur = to; }
      if (!run) draw();
    } else if (n >= 0.95) lastF = now;
    requestAnimationFrame(step);
  }
  requestAnimationFrame(step);
  window.addEventListener('keydown', down); window.addEventListener('keyup', up); window.addEventListener('blur', blur);
  window.addEventListener('keydown', shift); window.addEventListener('keyup', shift);
  canvas.addEventListener('contextmenu', e => e.preventDefault());
  canvas.addEventListener('pointerdown', e => { drag = [e.clientX, e.clientY]; canvas.setPointerCapture(e.pointerId); });
  canvas.addEventListener('pointermove', e => { if (!drag) return; yaw += (e.clientX - drag[0]) * 0.004; pitch = Math.max(-1.55, Math.min(1.55, pitch + (e.clientY - drag[1]) * 0.004)); drag = [e.clientX, e.clientY]; redraw(); });
  canvas.addEventListener('pointerup', () => { drag = null; });
  canvas.addEventListener('wheel', e => { e.preventDefault(); const f = fwd(), v = -Math.sign(e.deltaY) * (fast ? 200 : 60); move(f.map(x => x * v)); redraw(); }, {passive: false});
  const ro = new ResizeObserver(() => draw()); ro.observe(canvas);
  function dispose() {
    dead = true;
    ro.disconnect(); ['keydown', 'keyup'].forEach(t => { window.removeEventListener(t, down); window.removeEventListener(t, up); window.removeEventListener(t, shift); }); window.removeEventListener('blur', blur);
    gl.getExtension('WEBGL_lose_context')?.loseContext();
  }
  return {motion, moving: v => { moving = v; if (!v) alive2.forEach((a, k) => skin(k, a, 0)); draw(); }, weather: l => { l.forEach(x => weather(...x)); draw(); }, add: (a, places, kind) => { add(a, places, kind); draw(); return M.length - 1; }, folk: (kind, v) => { folk[kind].on = v; regroup(); draw(); }, hide: l => { off = new Set(l); }, show: names => { blocks.forEach(b => { if (!own(b)) b.on = names.includes(b.name); }); regroup(); bounds(); far = Math.max(9000, hi[0] - lo[0], hi[2] - lo[2]); buildCol(); jump = true; draw(); },
    time: k => { const t = scene.light?.times?.[k]; if (t) { scene.light.blocks = t.blocks; when = t.name; jump = true; if (wblock.uses.length) regroup(); draw(); } }, collide: v => { solid = v; }, showCol: v => { seeCol = v; draw(); }, hasCol: () => !!T3?.length, home, dispose, draw,
    at: (e, y, p) => { eye = [...e]; yaw = y; pitch = p; jump = true; draw(); }, move, eye: () => eye, stats: () => stats, blocks: blocks.filter(b => !own(b)).map(b => b.name), dxt: !!dxt};
}

// textures the game draws every frame from its texture animations (FORMATS "Texture animation"; same rules as viewModel).
// tex gets one texture for each. Returns {n, draw, step(frames)}
function movingTextures(gl, tanim, tex) {
  const list = Object.entries(tanim).map(([name, d]) => {
    const make = () => { const t = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, t); gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA, d.w, d.h, 0, gl.RGBA, gl.UNSIGNED_BYTE, null);
      [gl.TEXTURE_MIN_FILTER, gl.TEXTURE_MAG_FILTER].forEach(k => gl.texParameteri(gl.TEXTURE_2D, k, gl.LINEAR)); return t; };
    const init = tex[name] || null, t = make(), copy = make(), fb = gl.createFramebuffer();
    gl.bindFramebuffer(gl.FRAMEBUFFER, fb); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, t, 0); gl.bindFramebuffer(gl.FRAMEBUFFER, null);
    tex[name] = t;
    return {name, copy, fb, init, w: d.w, h: d.h, anims: d.anims.map(ls => ({idx: 0, time: 0, layers: ls.map(l => ({...l, pos: [0, 0]}))}))};
  });
  if (!list.length) return {n: 0, draw() {}, step() {}};
  const sh = (type, src) => { const s = gl.createShader(type); gl.shaderSource(s, src); gl.compileShader(s); return s; };
  const pr = gl.createProgram();
  gl.attachShader(pr, sh(gl.VERTEX_SHADER, 'attribute vec2 q; uniform vec4 dr; varying vec2 lq; void main() { lq = q; gl_Position = vec4((dr.xy + q * dr.zw) * 2.0 - 1.0, 0.0, 1.0); }'));
  gl.attachShader(pr, sh(gl.FRAGMENT_SHADER, `precision mediump float; varying vec2 lq; uniform sampler2D src; uniform vec4 sr, col; uniform vec2 off; uniform float scroll, aref; uniform int afn;
    void main() { vec2 f = scroll > 0.5 ? fract(lq - off) : lq; vec4 c = texture2D(src, sr.xy + f * sr.zw) * col; float a = c.a;
      bool ok = afn < 0 || afn == 1 ? true : afn == 0 || afn == 5 ? a >= aref : afn == 2 ? a < aref : afn == 3 ? a <= aref : afn == 4 ? a == aref : afn == 6 ? a > aref : a != aref;
      if (!ok) discard; gl_FragColor = c; }`));
  gl.bindAttribLocation(pr, 0, 'q'); gl.linkProgram(pr);
  const U = {}; ['dr', 'src', 'sr', 'off', 'scroll', 'col', 'afn', 'aref'].forEach(n => { U[n] = gl.getUniformLocation(pr, n); });
  const quad = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([0, 0, 1, 0, 0, 1, 1, 1]), gl.STATIC_DRAW);
  const BL = {1: [gl.FUNC_ADD, gl.SRC_ALPHA, gl.ONE_MINUS_SRC_ALPHA], 2: [gl.FUNC_ADD, gl.SRC_ALPHA, gl.ONE], 3: [gl.FUNC_REVERSE_SUBTRACT, gl.SRC_ALPHA, gl.ONE], 4: [gl.FUNC_ADD, gl.ONE, gl.ZERO]};
  function layer(l, t) {
    const b = BL[l.blend] || BL[1], f = l.samp ? gl.NEAREST : gl.LINEAR;
    gl.blendEquationSeparate(b[0], gl.FUNC_ADD); gl.blendFuncSeparate(b[1], b[2], gl.ONE, gl.ZERO); gl.bindTexture(gl.TEXTURE_2D, t);
    gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, f); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, f);
    gl.uniform4fv(U.dr, l.dr); gl.uniform4fv(U.sr, l.sr); gl.uniform2fv(U.off, l.pos); gl.uniform1f(U.scroll, l.mode === 1 ? 1 : 0);
    gl.uniform4fv(U.col, l.col.map(x => x / 128)); gl.uniform1i(U.afn, l.afn); gl.uniform1f(U.aref, l.aref / 255); gl.drawArrays(gl.TRIANGLE_STRIP, 0, 4);
  }
  function draw() {
    gl.useProgram(pr); gl.disable(gl.DEPTH_TEST); gl.disable(gl.CULL_FACE); gl.disable(gl.POLYGON_OFFSET_FILL); gl.enable(gl.BLEND);
    for (let k = 0; k < 13; k++) { gl.disableVertexAttribArray(k); gl.vertexAttribDivisor(k, 0); }
    gl.bindBuffer(gl.ARRAY_BUFFER, quad); gl.enableVertexAttribArray(0); gl.vertexAttribPointer(0, 2, gl.FLOAT, false, 0, 0); gl.activeTexture(gl.TEXTURE0); gl.uniform1i(U.src, 0);
    for (const a of list) {
      gl.bindFramebuffer(gl.FRAMEBUFFER, a.fb); gl.viewport(0, 0, a.w, a.h);
      if (a.init) { layer({blend: 4, afn: -1, aref: 0, col: [128, 128, 128, 128], sr: [0, 0, 1, 1], dr: [0, 0, 1, 1], pos: [0, 0]}, a.init); a.init = null; }
      for (const an of a.anims) for (let k = an.idx; k < an.layers.length; k++) {
        const l = an.layers[k];
        if (l.mode === 0 || l.mode === 1) {
          let t = tex[l.src] || null;
          if (l.src === a.name) { gl.bindTexture(gl.TEXTURE_2D, a.copy); gl.copyTexSubImage2D(gl.TEXTURE_2D, 0, 0, 0, 0, 0, a.w, a.h); t = a.copy; }
          layer(l, t);
        }
        if (l.wait) break;
      }
    }
    gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.disable(gl.BLEND); gl.blendEquation(gl.FUNC_ADD);
  }
  function step(n) {
    for (const a of list) for (const an of a.anims) {
      an.time += n;
      for (let k = an.idx; k < an.layers.length; k++) {
        const l = an.layers[k];
        if (l.mode === 1 || l.mode === 2) { l.pos[0] = ((l.pos[0] + l.sc[0] * n) % 1 + 1) % 1; l.pos[1] = ((l.pos[1] - l.sc[1] * n) % 1 + 1) % 1; }
        if (l.wait === 0) continue;
        if (l.wait < 0) { an.time = 0; break; }
        if (an.time >= l.wait) { an.time -= l.wait; an.idx = k + 1 < an.layers.length ? k + 1 : 0; }
        break;
      }
    }
  }
  return {n: list.length, draw, step};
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
