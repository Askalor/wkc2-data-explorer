// Misc → 3D Print and Model Export: pick an enemy, its look, a motion and a frame, the parts; save the file
// (main.py Api.export_model → core/export.py)
let X3 = null;                                     // {view, model, motions, path}
// "?" marks: hover (or click) to read what an option does
const X3HELP = {
 "enemy": "The enemy or statue to export. Type part of its name, or open the list with the arrow.",
 "look": "Some enemies have more than one model, or a Georama statue. Pick one.",
 "motion": "Pick an animation, then the frame you like (buttons, slider or ← →). Bind Pose is the model standing still.",
 "parts": "The pieces of the model. Untick one to leave it out. The number is its triangle (polygon) count.",
 "see": "Glow, fire or transparent pieces. Too thin to print, so they start unticked.",
 "stl": "Shape only, one colour. Opens in any printer program.",
 "3mf": "Shape with colours, for printers with several filaments.",
 "obj": "Shape with the full game textures, for full-colour print services.",
 "height": "Final height in mm (10 mm = 1 cm). Width keeps the same proportion.",
 "colours": "Most colours in the 3MF file. Use the number of filaments you have.",
 "smooth": "Rounds off the flat faces.",
 "detail": "Cuts each triangle (polygon) into smaller ones: rounder shape and sharper colours, bigger file. 3×3 or 4×4 is enough for most enemies.",
 "glb": "For Blender, Unity and other 3D programs: model, textures, skeleton and motions.",
 "objx": "Model in the current pose with textures. No skeleton or motions.",
 "anims": "Also save every motion. Untick for a smaller file."
};
const hq = k => `<span class="hq" data-hq="${k}" tabindex="0">?</span>`;
function x3help() {
  let tip = document.getElementById('hqtip');
  if (!tip) { tip = document.createElement('div'); tip.id = 'hqtip'; document.body.appendChild(tip); }
  const show = el => {
    tip.textContent = X3HELP[el.dataset.hq] || '';
    tip.style.display = 'block';
    const r = el.getBoundingClientRect(), w = tip.offsetWidth, h = tip.offsetHeight;
    tip.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left + r.width / 2 - w / 2)) + 'px';
    tip.style.top = (r.bottom + 6 + h > innerHeight ? r.top - h - 6 : r.bottom + 6) + 'px';
  };
  const hide = () => { tip.style.display = 'none'; };
  document.querySelectorAll('.hq').forEach(el => {
    el.onmouseenter = el.onfocus = () => show(el);
    el.onmouseleave = el.onblur = hide;
    el.onclick = ev => { ev.preventDefault(); ev.stopPropagation(); show(el); };  // inside a label: do not tick
  });
  hide();
}
// what can be exported: enemies (key = their number) and Georama statues (key = s + item id). looks: [label, model];
// an enemy's statue (same name) is one of its looks
const x3name = n => n.toLowerCase().replace(/ \(.*\)$/, '');
function x3all() {
  const st = Object.entries(D.items).filter(([, x]) => x.s === 'Statues' && x.mdl), by = {};
  st.forEach(([, x]) => { by[x3name(x.n)] ??= x.mdl; });
  return [...D.enemies.map((e, k) => ({k: String(k), n: e.n, looks: (e.mdl || []).map(p => [p.split('/').pop().replace('.hpk', ''), p]), st: by[x3name(e.n)]}))
    .map(e => ({...e, looks: e.looks.length && e.st ? [...e.looks, ['Statue', e.st]] : e.looks})),
  ...st.map(([id, x]) => ({k: 's' + id, n: x.n + ' (Statue)', looks: [['Statue', x.mdl]], file: x.n + ' Statue'}))]
    .filter(e => e.looks.length).sort((a, b) => a.n.localeCompare(b.n));
}
P.export3d = (mode, ei, mi) => {
  const print = mode === 'print';
  const title = print ? '3D Print' : 'Model Export';
  crumbs([['Misc', '#/'], [title, '#/tools/' + mode]]);
  const list = x3all(), e = list.find(x => x.k === ei) || null, cur = e ? e.k : null;
  const look = e ? Math.min(+mi || 0, e.looks.length - 1) : 0;
  const tabs = `<div class="xptabs"><a class="${print ? 'on' : ''}" href="#/tools/print${cur !== null ? '/' + cur + '/' + look : ''}">3D Print</a>` +
    `<a class="${print ? '' : 'on'}" href="#/tools/export${cur !== null ? '/' + cur + '/' + look : ''}">Model Export</a></div>`;
  const pick = `<span class="xpcombo"><input id="xpen" type="text" autocomplete="off" spellcheck="false" placeholder="Type or Pick an Enemy or Statue…" value="${e ? esc(e.n) : ''}"><button id="xpenb" type="button" tabindex="-1" title="Show the List">▾</button><span id="xpenl" class="xpenl"></span></span> ${hq('enemy')}` +
    (e && e.looks.length > 1 ? ` <select id="xplook">${e.looks.map(([l], k) => `<option value="${k}"${k === look ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select> ${hq('look')}` : '');
  const intro = print
    ? '<p class="sub">Pose the enemy with any frame of its motions and save it for a 3D printer. STL is the shape only (one colour, to paint by hand); 3MF keeps one colour per triangle for multi-colour printers; Smooth Shape and Detail cut the game\'s triangles into smaller ones, rounding the flat faces and following the texture colours more closely; OBJ keeps the textures, for full-colour print services. Flat parts the game draws with see-through textures (fire, feathers, glowing patterns) are left out by default: they are too thin to print.</p>'
    : '<p class="sub">Save the model for Blender, Maya, 3ds Max, ZBrush, Substance Painter, Unity or Unreal. glTF (.glb) keeps the meshes, the textures, the skeleton and every motion of the enemy; OBJ (.zip) is the shape in the current pose with its textures. Textures are saved as PNG with the game\'s names (…nm = normal map, …sp / …am = shine, …gl = glow mask).</p>';
  const opts = print
    ? `<div class="box"><b>File</b><div class="xpside" style="gap:6px;margin-top:6px">
        <label><input type="radio" name="xpk" value="stl" checked> STL · Shape Only ${hq('stl')}</label>
        <label><input type="radio" name="xpk" value="3mf"> 3MF · With Colours ${hq('3mf')}</label>
        <label><input type="radio" name="xpk" value="obj"> OBJ · With Textures (ZIP) ${hq('obj')}</label>
        <label>Height <input type="number" id="xph" value="150" min="10" max="2000" step="5"> mm ${hq('height')}</label>
        <label>Colours (3MF) <input type="number" id="xpc" value="8" min="1" max="64"> ${hq('colours')}</label>
        <label><input type="checkbox" id="xpsm" checked> Smooth Shape ${hq('smooth')}</label>
        <label>Detail <select id="xpd">${[1, 2, 3, 4, 6, 8].map(n => `<option value="${n}"${n === 4 ? ' selected' : ''}>${n === 1 ? 'Game Triangles' : n + '×' + n + ' Per Triangle'}</option>`).join('')}</select> ${hq('detail')}</label></div></div>`
    : `<div class="box"><b>File</b><div class="xpside" style="gap:6px;margin-top:6px">
        <label><input type="radio" name="xpk" value="glb" checked> glTF Binary (.glb) · Skeleton and Motions ${hq('glb')}</label>
        <label><input type="radio" name="xpk" value="obj"> OBJ · Current Pose (ZIP) ${hq('objx')}</label>
        <label><input type="checkbox" id="xpanim" checked> Include Every Motion (glTF) ${hq('anims')}</label></div></div>`;
  const body = !e ? `<p>Choose an enemy or statue to start.</p>` : `<div class="xp"><div>
      <div class="m3d" id="xpbox" title="Drag to turn · Right-drag or Shift+drag to move · Scroll to zoom · Double-click to reset"><span class="sub">Loading 3D model…</span></div>
      <div class="xpbar"><select id="xpmo" title="Motion"><option value="-1">Bind Pose</option></select> ${hq('motion')}
        <button id="xpprev" title="Previous Frame (←)">◀</button><button id="xpplay" title="Play / Pause (Space)">▶</button><button id="xpnext" title="Next Frame (→)">▶|</button>
        <input type="range" id="xpf" min="0" max="0" value="0" step="1"><span id="xpfl" class="sub">Frame 0</span></div></div>
      <div class="xpside"><div class="box"><b>Parts</b> <a href="#" id="xpall">All</a> · <a href="#" id="xpnone">None</a> ${hq('parts')}<div class="xpparts" id="xpparts"><span class="sub">Loading…</span></div></div>
      ${opts}<button class="xpbtn go" id="xpgo">Save File…</button><div id="xpmsg" class="sub"></div></div></div>`;
  setTimeout(() => { x3help(); x3init(mode, cur, e ? e.looks[look][1] : null, look, e?.looks[look][0] === 'Statue' ? e.file || e.n + ' Statue' : ''); }, 0);
  return page(`<h1>${title}</h1>${tabs}${intro}<p>${pick}</p>${body}`);
};

// enemy box: type to filter, or open the whole list with the arrow; Enter or a click opens the enemy
function x3combo(mode, ei) {
  const inp = document.getElementById('xpen'), btn = document.getElementById('xpenb'), box = document.getElementById('xpenl');
  if (!inp) return;
  const all = x3all(), cur = all.find(x => x.k === ei)?.n || '';
  let shown = [], at = -1;
  const fold = t => t.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  const draw = q => {
    const f = fold(q || '');
    shown = f ? all.filter(x => fold(x.n).includes(f)) : all;
    at = shown.length ? 0 : -1;
    box.innerHTML = shown.length ? shown.map((x, i) => `<span data-i="${i}"${i === at ? ' class="on"' : ''}>${esc(x.n)}</span>`).join('')
      : '<span class="sub">Nothing with that name.</span>';
    box.style.display = 'block';
  };
  const mark = () => box.querySelectorAll('[data-i]').forEach(d => { d.classList.toggle('on', +d.dataset.i === at); if (+d.dataset.i === at) d.scrollIntoView({block: 'nearest'}); });
  const close = () => { box.style.display = 'none'; };
  const go = i => { const x = shown[i]; if (!x) return; close(); inp.value = x.n; location.hash = `#/tools/${mode}/${x.k}`; };
  inp.onfocus = () => { inp.select(); draw(''); };
  inp.oninput = () => draw(inp.value);
  inp.onkeydown = ev => {
    if (ev.key === 'ArrowDown') { ev.preventDefault(); if (box.style.display !== 'block') draw(inp.value); else if (at < shown.length - 1) { at++; mark(); } }
    else if (ev.key === 'ArrowUp') { ev.preventDefault(); if (at > 0) { at--; mark(); } }
    else if (ev.key === 'Enter') { ev.preventDefault(); go(at); }
    else if (ev.key === 'Escape') { close(); inp.value = cur; inp.blur(); }
  };
  inp.onblur = () => setTimeout(() => { close(); inp.value = cur; }, 150);
  btn.onmousedown = ev => { ev.preventDefault(); if (box.style.display === 'block') close(); else { inp.focus(); draw(''); } };
  box.onmousedown = ev => { ev.preventDefault(); const d = ev.target.closest('[data-i]'); if (d) go(+d.dataset.i); };
}

async function x3init(mode, ei, path, look, file) {
  x3combo(mode, ei);
  const lk = document.getElementById('xplook');
  if (lk) lk.onchange = () => { location.hash = `#/tools/${mode}/${ei}/${lk.value}`; };
  if (!path) return;
  const box = document.getElementById('xpbox');
  let m = null;
  try { m = await API.model(path); } catch (err) { m = null; }
  if (!document.body.contains(box)) return;
  if (!m?.meshes?.length) { box.innerHTML = '<span class="sub">This model could not be read.</span>'; return; }
  box.querySelector('span.sub')?.remove();
  if (X3?.view) X3.view.dispose();
  const cv = document.createElement('canvas'); box.prepend(cv);
  const v = viewModel(cv, m);
  if (!m.skeleton) document.querySelector('.xpbar').hidden = true;      // a statue is already posed: no motions
  X3 = {view: v, model: m, path, motions: null};
  // parts: the material each mesh uses; see-through and glowing parts start unticked for printing
  const flat = me => { const st = m.materials[me.mat]?.state; return !!st && (st.afunc !== 7 || st.eq?.[3] === 1 || !st.depth_write); };
  const pl = document.getElementById('xpparts');
  pl.innerHTML = m.meshes.map((me, k) => {
    const mat = m.materials[me.mat];
    const nm = (mat?.name || 'Part ' + (k + 1)).replace(/^DefaultLib\d*\./, '');
    const on = mode === 'print' ? !flat(me) : true;
    return `<label><input type="checkbox" value="${k}"${on ? ' checked' : ''}> ${esc(nm)}${flat(me) ? ` <span class="sub">· See-Through</span> ${hq('see')}` : ''}<span class="sub">${fmtN(me.i.length / 3)}</span></label>`;
  }).join('');
  const parts = () => [...pl.querySelectorAll('input:checked')].map(x => +x.value);
  pl.onchange = () => v.show(parts());
  v.show(parts());
  x3help();
  document.getElementById('xpall').onclick = ev => { ev.preventDefault(); pl.querySelectorAll('input').forEach(x => { x.checked = true; }); v.show(parts()); };
  document.getElementById('xpnone').onclick = ev => { ev.preventDefault(); pl.querySelectorAll('input').forEach(x => { x.checked = false; }); v.show(parts()); };
  // motions
  const mo = document.getElementById('xpmo'), fr = document.getElementById('xpf'), fl = document.getElementById('xpfl'), pb = document.getElementById('xpplay');
  let md = null;
  const setPlay = on => { v.play(on); pb.textContent = on ? '❚❚' : '▶'; };
  const label = f => { const s = v.state(); fl.textContent = s.m ? `Frame ${Math.round(f - s.m.start)} / ${s.m.end - s.m.start}` : 'Frame 0'; fr.value = Math.round(f); };
  v.onFrame(label);
  if (v.skinned) {
    try { md = await API.motions(path); } catch (err) { md = null; }
    if (md?.motions?.length) {
      X3.motions = md;
      mo.innerHTML = '<option value="-1">Bind Pose</option>' + motionList(md, path).map(([k, n]) => `<option value="${k}">${esc(n)} · ${md.motions[k].end - md.motions[k].start + 1} Frames</option>`).join('');
    }
  }
  mo.onchange = () => {
    const k = +mo.value;
    v.motion(md, k);
    if (k >= 0) { const x = md.motions[k]; fr.min = x.start; fr.max = x.end; setPlay(false); v.frame(x.start); } else { fr.min = fr.max = 0; label(0); }
  };
  if (md?.idle != null) { mo.value = md.idle; mo.onchange(); v.fit(); }
  const step = d => { if (+mo.value < 0) return; setPlay(false); v.frame(Math.round(v.state().f) + d); };
  document.getElementById('xpprev').onclick = () => step(-1);
  document.getElementById('xpnext').onclick = () => step(1);
  pb.onclick = () => { if (+mo.value >= 0) setPlay(!v.state().playing); };
  fr.oninput = () => { if (+mo.value >= 0) { setPlay(false); v.frame(+fr.value); } };
  setPlay(false);
  const keys = ev => {
    if (!document.body.contains(box)) { window.removeEventListener('keydown', keys); return; }
    if (['INPUT', 'SELECT', 'TEXTAREA'].includes(document.activeElement?.tagName) && document.activeElement.type !== 'range' && document.activeElement.type !== 'checkbox') return;
    if (ev.key === 'ArrowLeft') { step(-1); ev.preventDefault(); } else if (ev.key === 'ArrowRight') { step(1); ev.preventDefault(); } else if (ev.key === ' ') { pb.click(); ev.preventDefault(); }
  };
  window.addEventListener('keydown', keys);
  // save
  document.getElementById('xpgo').onclick = async () => {
    const msg = document.getElementById('xpmsg');
    const kind = document.querySelector('input[name=xpk]:checked').value;
    const keep = parts();
    if (!keep.length) { msg.textContent = 'Tick at least one part.'; return; }
    const o = {kind, keep, name: file, motion: +mo.value, frame: Math.round(v.state().f)};
    if (mode === 'print') { o.height = +document.getElementById('xph').value || 150; o.colours = +document.getElementById('xpc').value || 8; o.smooth = document.getElementById('xpsm').checked; o.detail = +document.getElementById('xpd').value || 1; }
    else o.anims = document.getElementById('xpanim').checked;
    msg.textContent = 'Building the file…';
    try {
      const out = await API.export_model(path, o);
      msg.textContent = out ? 'Saved: ' + out : 'Not saved.';
    } catch (err) { msg.textContent = 'Could not save: ' + err; }
  };
}
