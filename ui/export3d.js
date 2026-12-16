// Tools → 3D Print and Model Export: pick an enemy, its look, a motion and a frame, the parts; save the file
// (main.py Api.export_model → core/export.py)
let X3 = null;                                     // {view, model, motions, path}
// "?" marks: hover (or click) to read what an option does
const X3HELP = {
 "enemy": "The enemy to save. Only enemies that have a 3D model of their own are listed.",
 "look": "Some enemies have more than one model (colour variants, armour, story versions). Pick the one you want.",
 "motion": "The animation used to pose the model. Bind Pose is the model standing still, as it is stored in the game. Pick a motion, then pick the frame you like with the buttons, the slider or the \u2190 \u2192 keys (Space plays and pauses).",
 "parts": "The pieces the model is made of. Untick a piece to leave it out of the file: it disappears from the viewer at once, so you can see what each one is. All and None tick or untick everything. The number on the right is how many triangles (polygons) the piece has: a big number means a big or detailed piece.",
 "see": "See-Through marks pieces the game draws with transparent or glowing textures: fire, glow, auras, thin feathers. They are flat sheets with no thickness, so a printer cannot make them; they start unticked. Tick one to see what it is.",
 "stl": "The shape only, in one colour. The most common 3D printing file: every printer program and print shop opens it. Good if you print in one colour and paint by hand.",
 "3mf": "The shape with colours, for printers that use several filaments at once. Each colour in the file can be given its own filament in the printer program.",
 "obj": "The shape with the game's full textures (ZIP with OBJ, MTL and PNG). For full-colour print services that print the whole picture, not a few filament colours.",
 "height": "How tall the model comes out, in millimetres (10 mm = 1 cm). Width and depth follow in the same proportion, so the model never gets stretched. It is measured from the lowest to the highest point of the chosen pose. Used by STL and 3MF.",
 "colours": "Only for 3MF: the most colours the file may have. Use the number of filaments the printer can load. Fewer colours are simpler to print; more get closer to the game.",
 "smooth": "Rounds off the flat faces of the game's low-poly model, so curves come out curved. The model's own corners stay where they are, so horns and claws keep their tips. Works together with Detail. STL and 3MF.",
 "detail": "Cuts every game triangle into smaller ones: a rounder shape with Smooth Shape, and 3MF colours that follow the texture closely. More detail means a bigger file: aim for 100,000 to 500,000 triangles in total (a big enemy needs less, a small one can take more). STL and 3MF.",
 "glb": "For 3D programs (Blender, Maya, Unity, Unreal\u2026): the meshes, the textures, the skeleton and the motions, in one file.",
 "objx": "The shape in the current pose with its textures (ZIP with OBJ, MTL and PNG). Opens almost anywhere, but has no skeleton or motions.",
 "anims": "Saves every motion of the enemy in the glTF file. Untick it for a smaller file with the skeleton only."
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
P.export3d = (mode, ei, mi) => {
  const print = mode === 'print';
  const title = print ? '3D Print' : 'Model Export';
  crumbs([['Tools', '#/'], [title, '#/tools/' + mode]]);
  const list = D.enemies.map((e, k) => ({k, n: e.n, mdl: e.mdl || []})).filter(e => e.mdl.length)
    .sort((a, b) => a.n.localeCompare(b.n));
  const cur = ei !== undefined && ei !== '' && D.enemies[+ei]?.mdl?.length ? +ei : null;
  const e = cur !== null ? D.enemies[cur] : null;
  const look = e ? Math.min(+mi || 0, e.mdl.length - 1) : 0;
  const tabs = `<div class="xptabs"><a class="${print ? 'on' : ''}" href="#/tools/print${cur !== null ? '/' + cur + '/' + look : ''}">3D Print</a>` +
    `<a class="${print ? '' : 'on'}" href="#/tools/export${cur !== null ? '/' + cur + '/' + look : ''}">Model Export</a></div>`;
  const pick = `<select id="xpen"><option value="">Choose an Enemy…</option>${list.map(x => `<option value="${x.k}"${x.k === cur ? ' selected' : ''}>${esc(x.n)}</option>`).join('')}</select> ${hq('enemy')}` +
    (e && e.mdl.length > 1 ? ` <select id="xplook">${e.mdl.map((p, k) => `<option value="${k}"${k === look ? ' selected' : ''}>${esc(p.split('/').pop().replace('.hpk', ''))}</option>`).join('')}</select> ${hq('look')}` : '');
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
  const body = !e ? `<p>Choose an enemy to start.</p>` : `<div class="xp"><div>
      <div class="m3d" id="xpbox" title="Drag to turn · Right-drag or Shift+drag to move · Scroll to zoom · Double-click to reset"><span class="sub">Loading 3D model…</span></div>
      <div class="xpbar"><select id="xpmo" title="Motion"><option value="-1">Bind Pose</option></select> ${hq('motion')}
        <button id="xpprev" title="Previous Frame (←)">◀</button><button id="xpplay" title="Play / Pause (Space)">▶</button><button id="xpnext" title="Next Frame (→)">▶|</button>
        <input type="range" id="xpf" min="0" max="0" value="0" step="1"><span id="xpfl" class="sub">Frame 0</span></div></div>
      <div class="xpside"><div class="box"><b>Parts</b> <a href="#" id="xpall">All</a> · <a href="#" id="xpnone">None</a> ${hq('parts')}<div class="xpparts" id="xpparts"><span class="sub">Loading…</span></div></div>
      ${opts}<button class="xpbtn go" id="xpgo">Save File…</button><div id="xpmsg" class="sub"></div></div></div>`;
  setTimeout(() => { x3help(); x3init(mode, cur, e ? e.mdl[look] : null, look); }, 0);
  return page(`<h1>${title}</h1>${tabs}${intro}<p>${pick}</p>${body}`);
};

async function x3init(mode, ei, path, look) {
  const sel = document.getElementById('xpen');
  if (sel) sel.onchange = () => { location.hash = `#/tools/${mode}/${sel.value}`; };
  const lk = document.getElementById('xplook');
  if (lk) lk.onchange = () => { location.hash = `#/tools/${mode}/${ei}/${lk.value}`; };
  if (!path) return;
  const box = document.getElementById('xpbox');
  let m = null;
  try { m = await API.model(path); } catch (err) { m = null; }
  if (!document.body.contains(box)) return;
  if (!m?.meshes?.length) { box.innerHTML = '<span class="sub">This enemy has no model of its own.</span>'; return; }
  box.querySelector('span.sub')?.remove();
  if (X3?.view) X3.view.dispose();
  const cv = document.createElement('canvas'); box.prepend(cv);
  const v = viewModel(cv, m);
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
      mo.innerHTML = '<option value="-1">Bind Pose</option>' + md.motions.map((x, k) => `<option value="${k}">${esc(x.name)} · ${x.end - x.start + 1} Frames</option>`).join('');
    }
  }
  mo.onchange = () => {
    const k = +mo.value;
    v.motion(md, k);
    if (k >= 0) { const x = md.motions[k]; fr.min = x.start; fr.max = x.end; setPlay(false); v.frame(x.start); } else { fr.min = fr.max = 0; label(0); }
  };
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
    const o = {kind, keep, motion: +mo.value, frame: Math.round(v.state().f)};
    if (mode === 'print') { o.height = +document.getElementById('xph').value || 150; o.colours = +document.getElementById('xpc').value || 8; o.smooth = document.getElementById('xpsm').checked; o.detail = +document.getElementById('xpd').value || 1; }
    else o.anims = document.getElementById('xpanim').checked;
    msg.textContent = 'Building the file…';
    try {
      const out = await API.export_model(path, o);
      msg.textContent = out ? 'Saved: ' + out : 'Not saved.';
    } catch (err) { msg.textContent = 'Could not save: ' + err; }
  };
}
