// Skill Tree (#/tools/skilltree): plan the skill points of an avatar. What a skill needs, its cost and the points of each level come from
// the game files (gamedata.skill_tree, docs/FORMATS.md → Skill tree); the family tree is worked out here, the game shows a list.
const ST_KEY = 'wkc2.skilltree';
const ST_COL = {1: '#5b9bff', 2: '#a17cf0', 3: '#f0715f', 4: '#e0b45c', 5: '#4fc98a', 6: '#e07fc8', 7: '#3cc3d2', 8: '#f3d97a'};
let ST = null, STL = {}, STV = {}, STH = 0;
function stLoad() {
  ST = {c: 1, lv: 80, rb: 0, on: {}};
  try { Object.assign(ST, JSON.parse(localStorage.getItem(ST_KEY + (window.WKVER || '')) || '{}')); } catch (e) { /* storage not available */ }
  for (const i of Object.keys(ST.on)) if (!stBy()[i]) delete ST.on[i];
  stStart();
}
const stSave = () => { try { localStorage.setItem(ST_KEY + (window.WKVER || ''), JSON.stringify(ST)); } catch (e) { /* storage not available */ } };
const stBy = () => stBy.d === D ? stBy.m : (STL = {}, stBy.d = D, stBy.m = Object.fromEntries((D.skills?.list || []).filter(r => r.tr).map(r => [r.i, r])));
const stOf = c => Object.values(stBy()).filter(r => r.c === c).sort((a, b) => a.o - b.o);
const stTotal = () => (D.skills.points.lv[ST.lv - 1] || 0) + ST.rb * D.skills.points.rb;
// the 13 skills an avatar always has (0x402530, table 0x1352a24): the ones that cost nothing
const stFree = r => !r.sp;
const stStart = () => { for (const r of Object.values(stBy())) if (stFree(r)) ST.on[r.i] = 1; };
const stSum = ids => ids.reduce((t, i) => t + stBy()[i].sp, 0);
const stUsed = c => stSum(Object.keys(ST.on).filter(i => !c || stBy()[i].c === c));
// the skill and everything it needs that is not learned yet
function stNeed(id, out = new Set()) {
  if (ST.on[id] || out.has(id)) return out;
  for (const q of stBy()[id].rq) stNeed(q, out);
  return out.add(id);
}
// the learned skills that cannot stay without this one, itself included
function stLose(id) {
  const out = new Set([id]);
  for (let more = true; more;) {
    more = false;
    for (const k of Object.keys(ST.on)) if (!out.has(+k) && stBy()[k].rq.some(q => out.has(q))) { out.add(+k); more = true; }
  }
  return out;
}
// ---------- places: a family tree, from the first skill down ----------
const ST_W = 92, ST_H = 100, ST_CW = 84, ST_CH = 66;      // room of a skill and size of its card
function stLayout(c) {
  stBy();
  if (STL[c]) return STL[c];
  const list = stOf(c), inC = new Set(list.map(r => r.i)), req = r => r.rq.filter(q => inC.has(q));
  // parent = the first needed skill in the game's file; the other ones light up under the mouse
  const roots = list.filter(r => !req(r).length && !r.bk), hub = roots.length > 1, kids = {0: hub ? roots.map(r => r.i) : []}, links = [];
  for (const r of list) { const q = req(r)[0]; if (q) { (kids[q] = kids[q] || []).push(r.i); links.push([q, r.i]); } }
  if (hub) for (const r of roots) links.push([0, r.i]);
  // the largest branch in the middle, the others in the game's order around it
  const size = i => 1 + (kids[i] || []).reduce((t, k) => t + size(k), 0);
  for (const i in kids) { const k = kids[i], big = k.reduce((a, b) => size(b) > size(a) ? b : a, k[0]); if (k.length > 2) { k.splice(k.indexOf(big), 1); k.splice(k.length >> 1, 0, big); } }
  // every branch goes as far left as its neighbours let it, row by row; parents stand over the middle of their children
  const pos = {}, join = (parts, d) => {      // parts: [{row: [left, right]}, move]
    const sum = {}, at = [];
    for (const p of parts) { let off = 0; for (const y in p) if (sum[y]) off = Math.max(off, sum[y][1] + 1 - p[y][0]); at.push(off); for (const y in p) { const a = p[y][0] + off, b = p[y][1] + off; sum[y] = sum[y] ? [Math.min(a, sum[y][0]), Math.max(b, sum[y][1])] : [a, b]; } }
    return {sum, at};
  };
  const move = (i, dx) => { pos[i][0] += dx; for (const k of kids[i] || []) move(k, dx); };
  const pack = (i, d) => {
    pos[i] = [0, d];
    const ks = kids[i] || []; if (!ks.length) return {[d]: [0, 0]};
    const {sum, at} = join(ks.map(k => pack(k, d + 1))), mid = (at[0] + at[at.length - 1]) / 2;
    ks.forEach((k, n) => move(k, at[n] - mid));
    for (const y in sum) sum[y] = [sum[y][0] - mid, sum[y][1] - mid];
    sum[d] = [0, 0];
    return sum;
  };
  const tops = [...(hub ? [0] : roots.map(r => r.i)), ...list.filter(r => r.bk && !req(r).length).map(r => r.i)];
  const {at} = join(tops.map(i => pack(i, 0)));
  tops.forEach((i, n) => move(i, at[n]));
  for (const i in pos) pos[i] = [pos[i][0] * ST_W, pos[i][1] * ST_H];
  const xs = Object.values(pos).map(q => q[0]), ys = Object.values(pos).map(q => q[1]);
  return STL[c] = {hub, pos, links, top: pos[tops[0]][0], box: [Math.min(...xs) - ST_W / 2, -ST_CH / 2, Math.max(...xs) + ST_W / 2, Math.max(...ys) + ST_CH / 2]};
}
// ---------- drawing ----------
function stLines(n) {      // a long name in two lines
  if (n.length < 13 || !n.includes(' ')) return [n];
  const w = n.split(' '); let k = 1, b = 99;
  for (let i = 1; i < w.length; i++) { const v = Math.abs(w.slice(0, i).join(' ').length - w.slice(i).join(' ').length); if (v < b) { b = v; k = i; } }
  return [w.slice(0, k).join(' '), w.slice(k).join(' ')];
}
function stSvg() {
  const L = stLayout(ST.c), ic = D.icons?.[DC_CLASS_IC[ST.c]], X = -ST_CW / 2, Y = -ST_CH / 2;
  const line = ([a, b]) => { const p = L.pos[a], q = L.pos[b], y = q[1] - ST_H / 2; return `<path data-a="${a}" data-b="${b}" d="M${p[0]} ${p[1] + ST_CH / 2}V${y}H${q[0]}V${q[1] - ST_CH / 2}"/>`; };
  const card = (i, u, n, sp, cls) => {
    const t = stLines(n), y = t.length > 1 ? 12 : 18;
    return `<g class="stn ${cls}"${i ? ` data-st="${i}"` : ''} transform="translate(${L.pos[i][0]} ${L.pos[i][1]})"><rect class="bd" x="${X}" y="${Y}" width="${ST_CW}" height="${ST_CH}" rx="9"/>${u ? `<image href="${u}" x="-15" y="${Y + 4}" width="30" height="30"/>` : ''}
      ${t.map((s, k) => `<text class="nm" y="${y + 12.5 * k}"${s.length > 14 ? ` textLength="${ST_CW - 6}" lengthAdjust="spacingAndGlyphs"` : ''}>${esc(s)}</text>`).join('')}${i ? `<text class="sp" x="${-X - 6}" y="${Y + 14}">${sp}</text>` : ''}</g>`;
  };
  return `<svg id="stsvg" style="--c:${ST_COL[ST.c]}"><g id="stg"><g class="stl">${L.links.map(line).join('')}</g>${L.hub ? card(0, ic, D.skills.classes.find(x => x.id === ST.c).n, 0, 'on hub') : ''}${stOf(ST.c).map(r => card(r.i, D.skill_icons?.[r.ic], r.n, r.sp, r.bk ? 'bk' : '')).join('')}</g></svg>`;
}
function stPaint() {
  const el = document.getElementById('sttree'); if (!el) return;
  const want = STH && !ST.on[STH] ? stNeed(STH) : null, by = stBy(), free = STH && stFree(by[STH]), lose = STH && ST.on[STH] && !free ? stLose(STH) : null;
  el.querySelectorAll('.stn[data-st]').forEach(g => {
    const i = +g.dataset.st;
    g.classList.toggle('on', !!ST.on[i]);
    g.classList.toggle('can', !ST.on[i] && by[i].rq.every(q => ST.on[q]));
    g.classList.toggle('want', !!want?.has(i));
    g.classList.toggle('lose', !!lose?.has(i));
  });
  el.querySelectorAll('.stl path').forEach(p => {
    const a = +p.dataset.a, b = +p.dataset.b;      // 0 = the class itself
    p.classList.toggle('on', !!ST.on[b] && (!a || !!ST.on[a]));
    p.classList.toggle('want', !!want?.has(b) && (!a || want.has(a) || !!ST.on[a]));
    p.classList.toggle('lose', !!lose?.has(b) && lose.has(a));
  });
  el.querySelectorAll('.stl .want, .stl .lose').forEach(p => p.parentNode.append(p));      // over the grey ones
  el.querySelectorAll('.stl .on').forEach(p => {
    if (!p.matches('.want, .lose')) p.parentNode.append(p);
  });
  const T = stTotal(), U = stUsed(), left = T - U;
  document.getElementById('stsp').innerHTML = `<div class="stbar${left < 0 ? ' over' : ''}"><i style="width:${Math.min(100, U / T * 100)}%"></i></div><span><b>${fmtN(U)}</b> / ${fmtN(T)} SP</span><span class="${left < 0 ? 'neg' : 'left'}"><b>${fmtN(left)}</b> Left</span>`;
  document.querySelectorAll('[data-stc]').forEach(a => { const c = +a.dataset.stc, u = stUsed(c); a.classList.toggle('on', c === ST.c); a.querySelector('small').textContent = u || ''; });
  const inf = document.getElementById('stinf'), r = by[STH];
  if (!r) { inf.hidden = true; return; }
  const [eff, ...rest] = String(r.d || '').split('\\n'), cost = want ? stSum([...want]) : 0;
  const req = r.rq.map(q => by[q]).map(q => `<div class="${ST.on[q.i] ? 'ok' : ''}">${skIco(q)}${esc(q.n)}${q.c !== r.c ? ` <span class="sub">${esc(D.skills.classes.find(x => x.id === q.c).n)}</span>` : ''}</div>`).join('');
  inf.hidden = false;
  inf.classList.toggle('l', STV[ST.c].x + STV[ST.c].k * (stLayout(ST.c).pos[r.i]?.[0] || 0) > el.clientWidth / 2);      // in the bottom corner away from the skill
  inf.innerHTML = `<h3>${skIco(r)}${esc(r.n)}</h3><div class="stt"><span><b>${r.sp}</b> SP</span>${r.mp ? `<span><b>${r.mp}</b> MP</span>` : ''}${r.ac ? `<span><b>${r.ac}</b> AC</span>` : ''}${r.cc && r.dm && !(r.k & 1) ? `<span title="AC it takes from the total of a combo"><b>${r.cc}</b> Combo AC</span>` : ''}${r.k === 3 ? '<span>Passive</span>' : ''}</div>
    <p>${nl(eff)}</p>${rest.length ? `<p class="sub">${nl(rest.join('\\n'))}</p>` : ''}${req ? `<h4>Needs</h4><div class="stq">${req}</div>` : ''}
    ${r.bk ? `<h4>Unlocked By</h4><p>${esc(r.bk[0])}<br><span class="sub">Adventure Book · ${esc(r.bk[1])}, ${esc(r.bk[2])}</span></p>` : ''}
    ${free ? '<div class="stc">Learned From the Start</div>' : want ? `<div class="stc${cost > left ? ' no' : ''}">${cost > left ? 'Not Enough Skill Points' : 'Click to Learn'}<b>${want.size} ${want.size === 1 ? 'Skill' : 'Skills'} · ${fmtN(cost)} SP</b></div>`
      : `<div class="stc lose">Click to Remove<b>${lose.size} ${lose.size === 1 ? 'Skill' : 'Skills'} · ${fmtN(stSum([...lose]))} SP</b></div>`}`;
}
// ---------- moving around ----------
function stMove() { const v = STV[ST.c]; document.getElementById('stg')?.setAttribute('transform', `translate(${v.x} ${v.y}) scale(${v.k})`); }
function stFit() {      // the whole tree, or its top when that would be too small to read
  const el = document.getElementById('sttree'), L = stLayout(ST.c), b = L.box, w = el.clientWidth, h = el.clientHeight, P = 16;
  const k = Math.max(.66, Math.min(1.25, (w - 2 * P) / (b[2] - b[0]), (h - 2 * P) / (b[3] - b[1]))), fits = k * (b[2] - b[0]) <= w;
  STV[ST.c] = {k, x: fits ? w / 2 - k * (b[0] + b[2]) / 2 : Math.max(w - P - k * b[2], Math.min(P - k * b[0], w / 2 - k * L.top)), y: P - k * b[1]};
  stMove();
}
function stZoom(f, x, y) {
  const v = STV[ST.c], k = Math.max(.25, Math.min(2.5, v.k * f)); f = k / v.k;
  STV[ST.c] = {k, x: x - (x - v.x) * f, y: y - (y - v.y) * f}; stMove();
}
function stDraw() {
  const el = document.getElementById('sttree'); if (!el) return;
  STH = 0; el.querySelector('svg')?.remove(); el.insertAdjacentHTML('afterbegin', stSvg());
  STV[ST.c] ? stMove() : stFit(); stPaint();
}
function stClick(id) {
  if (stFree(stBy()[id])) return;
  if (ST.on[id]) for (const i of stLose(id)) delete ST.on[i];
  else {
    const n = [...stNeed(id)];
    if (stSum(n) > stTotal() - stUsed()) { const s = document.getElementById('stsp'); s.classList.remove('shake'); void s.offsetWidth; s.classList.add('shake'); return; }
    for (const i of n) ST.on[i] = 1;
  }
  stSave(); stPaint();
}
function stBind() {
  const el = document.getElementById('sttree'); if (!el) return;
  let drag = null;
  el.addEventListener('wheel', e => { e.preventDefault(); const b = el.getBoundingClientRect(); stZoom(Math.exp(-e.deltaY * .0015), e.clientX - b.left, e.clientY - b.top); }, {passive: false});
  el.addEventListener('pointerdown', e => { if (e.button || e.target.closest('button')) return; drag = {x: e.clientX, y: e.clientY, v: {...STV[ST.c]}, far: false, id: +e.target.closest('.stn')?.dataset.st || 0}; el.setPointerCapture(e.pointerId); });
  el.addEventListener('pointermove', e => {
    if (drag) {
      const dx = e.clientX - drag.x, dy = e.clientY - drag.y;
      if (!drag.far && Math.hypot(dx, dy) < 5) return;
      drag.far = true; el.classList.add('drag'); STV[ST.c] = {...drag.v, x: drag.v.x + dx, y: drag.v.y + dy}; stMove(); return;
    }
    const id = +e.target.closest?.('.stn')?.dataset.st || 0;
    if (id !== STH) { STH = id; stPaint(); }
  });
  const end = click => () => { const d = drag; drag = null; el.classList.remove('drag'); if (click && d && !d.far && d.id) { STH = d.id; stClick(d.id); } };
  el.addEventListener('pointerup', end(true)); el.addEventListener('pointercancel', end(false));
  el.addEventListener('pointerleave', () => { if (!drag && STH) { STH = 0; stPaint(); } });
  el.addEventListener('click', e => { const b = e.target.closest('[data-stz]'); if (!b) return; const z = +b.dataset.stz; z ? stZoom(z > 0 ? 1.25 : .8, el.clientWidth / 2, el.clientHeight / 2) : stFit(); });
}
document.addEventListener('click', e => {
  const c = e.target.closest('[data-stc]'), r = e.target.closest('[data-str]');
  if (c) { ST.c = +c.dataset.stc; stSave(); stDraw(); }
  if (r) { if (r.dataset.str === 'all') ST.on = {}; else for (const x of stOf(ST.c)) if (ST.on[x.i] && !stFree(x)) for (const i of stLose(x.i)) delete ST.on[i]; stStart(); stSave(); stPaint(); }
});
document.addEventListener('change', e => { const k = e.target.dataset?.sts; if (k) { ST[k] = +e.target.value; stSave(); stPaint(); } });
P.skillTree = () => {
  crumbs([['Tools', '#/'], ['Skill Tree', '#/tools/skilltree']]);
  if (!D.skills?.points || !Object.keys(stBy()).length) return page('<h1>Skill Tree</h1><p class="sub">The skill files were not found in the loaded game.</p>');
  if (!ST) stLoad();
  setTimeout(() => { stBind(); stDraw(); }, 0);
  const sel = (k, l, o) => `<label class="cbf"><span>${l}</span><select data-sts="${k}">${o.map(v => `<option${v === ST[k] ? ' selected' : ''}>${v}</option>`).join('')}</select></label>`;
  return `<div class="stpage"><div class="sttop"><h1>Skill Tree</h1><div id="stsp"></div>${sel('lv', 'Level', Array.from({length: 80}, (_, i) => 80 - i))}${sel('rb', 'Rebirths', Array.from({length: D.skills.points.rn + 1}, (_, i) => i))}
      <button class="btn" data-str="class">Reset Class</button><button class="btn" data-str="all">Reset All</button></div>
    <div class="chips">${D.skills.classes.map(c => `<a class="chip" data-stc="${c.id}">${D.icons?.[DC_CLASS_IC[c.id]] ? `<img class="ii" src="${D.icons[DC_CLASS_IC[c.id]]}" width="20" height="20" alt="">` : ''}${esc(c.n)}<small></small></a>`).join('')}</div>
    <div id="sttree"><div id="stinf" hidden></div><div class="stz"><button data-stz="1" title="Zoom In">+</button><button data-stz="-1" title="Zoom Out">−</button><button data-stz="0" title="Show the Whole Tree">⤢</button></div></div></div>`;
};
