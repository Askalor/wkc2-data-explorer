// Skill Tree (#/tools/skilltree): plan the skill points of an avatar. What a skill needs, its cost and the points of each level come from
// the game files (gamedata.skill_tree, docs/FORMATS.md → Skill tree); the places of the skills are worked out here, the game shows a list.
const ST_KEY = 'wkc2.skilltree';
const ST_COL = {1: '#5b9bff', 2: '#a17cf0', 3: '#f0715f', 4: '#e0b45c', 5: '#4fc98a', 6: '#e07fc8', 7: '#3cc3d2', 8: '#f3d97a'};
let ST = null, STL = {}, STV = {}, STH = 0;
function stLoad() {
  ST = {c: 1, lv: 80, rb: 0, on: {}};
  try { Object.assign(ST, JSON.parse(localStorage.getItem(ST_KEY) || '{}')); } catch (e) { /* storage not available */ }
  for (const i of Object.keys(ST.on)) if (!stBy()[i]) delete ST.on[i];
}
const stSave = () => { try { localStorage.setItem(ST_KEY, JSON.stringify(ST)); } catch (e) { /* storage not available */ } };
const stBy = () => stBy.d === D ? stBy.m : (STL = {}, stBy.d = D, stBy.m = Object.fromEntries((D.skills?.list || []).filter(r => r.tr).map(r => [r.i, r])));
const stOf = c => Object.values(stBy()).filter(r => r.c === c).sort((a, b) => a.o - b.o);
const stTotal = () => (D.skills.points.lv[ST.lv - 1] || 0) + ST.rb * D.skills.points.rb;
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
// ---------- places: branches around the first skill of the class ----------
function stLayout(c) {
  stBy();
  if (STL[c]) return STL[c];
  const list = stOf(c), inC = new Set(list.map(r => r.i)), req = r => r.rq.filter(q => inC.has(q));
  const roots = list.filter(r => !req(r).length && !r.bk), hub = roots.length === 1 ? roots[0].i : 0;
  // branch = the needed skill closest to the middle; the other needed skills only get a line
  const up = {}, dep = {[hub]: 0};
  for (let more = true; more;) {
    more = false;
    for (const r of list) {
      if (r.i === hub) continue;
      const p = req(r).length ? req(r).filter(q => q in dep).sort((a, b) => dep[a] - dep[b])[0] : hub;
      if (p !== undefined && !(dep[r.i] <= dep[p] + 1)) { dep[r.i] = dep[p] + 1; up[r.i] = p; more = true; }
    }
  }
  const kids = {}; for (const r of list) if (r.i !== hub) (kids[up[r.i]] = kids[up[r.i]] || []).push(r.i);
  const size = {}, count = i => size[i] = Math.max(1, (kids[i] || []).reduce((t, k) => t + count(k), 0)); count(hub);
  const links = list.flatMap(r => (req(r).length ? req(r) : r.i === hub ? [] : [hub]).map(q => ({a: q, b: r.i, main: up[r.i] === q, bk: !!r.bk})));
  const place = () => {
    const pos = {[hub]: [0, 0]};
    const go = (i, a0, a1) => { let a = a0; for (const k of kids[i] || []) { const w = (a1 - a0) * size[k] / size[i], m = a + w / 2, R = 135 * dep[k]; pos[k] = [R * Math.cos(m), R * Math.sin(m)]; go(k, a, a + w); a += w; } };
    go(hub, -Math.PI / 2, 1.5 * Math.PI);
    return pos;
  };
  // order of the branches: the one with the shortest lines (always the same result: the random numbers start from the class)
  let seed = 7919 * c; const rnd = n => (seed = (seed * 48271) % 2147483647) % n;
  const cost = p => links.reduce((t, l) => t + (l.main ? 0 : Math.hypot(p[l.a][0] - p[l.b][0], p[l.a][1] - p[l.b][1])), 0);
  const fork = Object.values(kids).filter(k => k.length > 1);
  let pos = place(), best = cost(pos);
  for (let n = 0; n < 5000 && fork.length; n++) {
    const k = fork[rnd(fork.length)], i = rnd(k.length), j = rnd(k.length);
    if (i === j) continue;
    [k[i], k[j]] = [k[j], k[i]];
    const p = place(), v = cost(p);
    if (v <= best) { best = v; pos = p; } else [k[i], k[j]] = [k[j], k[i]];
  }
  // then loosen it: lines pull, skills push each other away
  const ids = Object.keys(pos).map(Number), X = pos;
  for (let n = 0; n < 420; n++) {
    const F = Object.fromEntries(ids.map(i => [i, [0, 0]])), cool = 1 - n / 420;
    for (const l of links) {
      const dx = X[l.b][0] - X[l.a][0], dy = X[l.b][1] - X[l.a][1], d = Math.hypot(dx, dy) || 1, f = l.main ? (d - 105) * .09 : Math.max(0, d - 170) * .010;
      F[l.a][0] += dx / d * f; F[l.a][1] += dy / d * f; F[l.b][0] -= dx / d * f; F[l.b][1] -= dy / d * f;
    }
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = X[ids[i]], b = X[ids[j]], dx = b[0] - a[0], dy = b[1] - a[1], d2 = dx * dx + dy * dy + 1;
      if (d2 > 160000) continue;
      const d = Math.sqrt(d2), f = 5200 / d2 * 4 / Math.max(1, d / 90);
      F[ids[i]][0] -= dx / d * f; F[ids[i]][1] -= dy / d * f; F[ids[j]][0] += dx / d * f; F[ids[j]][1] += dy / d * f;
    }
    for (const i of ids) if (i !== hub) { const m = Math.hypot(...F[i]) || 1, s = Math.min(m, 4 + 14 * cool) / m; X[i][0] += F[i][0] * s; X[i][1] += F[i][1] * s; }
  }
  // the longest side lies down, then the tree takes the shape of the screen
  let xx = 0, yy = 0, xy = 0; for (const i of ids) { const [x, y] = X[i]; xx += x * x; yy += y * y; xy += x * y; }
  const t = -Math.atan2(2 * xy, xx - yy) / 2, cs = Math.cos(t), sn = Math.sin(t);
  for (const i of ids) { const [x, y] = X[i]; X[i] = [x * cs - y * sn, x * sn + y * cs]; }
  const span = k => Math.max(...ids.map(i => X[i][k])) - Math.min(...ids.map(i => X[i][k])), wide = Math.sqrt(1.75 * span(1) / span(0));
  for (const i of ids) { X[i][0] *= wide * .94; X[i][1] /= wide / .94; }
  for (let n = 0, hit = true; n < 400 && hit; n++) {      // names never cover another skill
    hit = false;
    for (let i = 0; i < ids.length; i++) for (let j = i + 1; j < ids.length; j++) {
      const a = X[ids[i]], b = X[ids[j]], ox = 96 - Math.abs(b[0] - a[0]), oy = 80 - Math.abs(b[1] - a[1]);
      if (ox <= 0 || oy <= 0) continue;
      hit = true;
      const k = ox < oy ? 0 : 1, v = Math.min(ox, oy) / 2 * (b[k] >= a[k] ? 1 : -1);
      if (ids[i] === hub) b[k] += 2 * v; else if (ids[j] === hub) a[k] -= 2 * v; else { a[k] -= v; b[k] += v; }
    }
  }
  const xs = ids.map(i => X[i][0]), ys = ids.map(i => X[i][1]);
  return STL[c] = {hub, pos: X, links, box: [Math.min(...xs) - 60, Math.min(...ys) - 40, Math.max(...xs) + 60, Math.max(...ys) + 58]};
}
// ---------- drawing ----------
function stLines(n) {      // a long name in two lines
  if (n.length < 13 || !n.includes(' ')) return [n];
  const w = n.split(' '); let k = 1, b = 99;
  for (let i = 1; i < w.length; i++) { const v = Math.abs(w.slice(0, i).join(' ').length - w.slice(i).join(' ').length); if (v < b) { b = v; k = i; } }
  return [w.slice(0, k).join(' '), w.slice(k).join(' ')];
}
function stSvg() {
  const L = stLayout(ST.c), P2 = L.pos, cls = D.skills.classes.find(x => x.id === ST.c);
  const line = l => {
    const [x1, y1] = P2[l.a], [x2, y2] = P2[l.b], mx = (x1 + x2) / 2, my = (y1 + y2) / 2, k = l.main ? .06 : .13;
    return `<path data-a="${l.a}" data-b="${l.b}" class="${l.main ? 'm' : 'x'}${l.bk ? ' bk' : ''}" d="M${x1.toFixed(1)} ${y1.toFixed(1)}Q${(mx - (y2 - y1) * k).toFixed(1)} ${(my + (x2 - x1) * k).toFixed(1)} ${x2.toFixed(1)} ${y2.toFixed(1)}"/>`;
  };
  const node = r => {
    const [x, y] = P2[r.i], u = D.skill_icons?.[r.ic], big = r.i === L.hub, R = big ? 29 : 22, t = stLines(r.n);
    const shape = r.bk ? `<path class="bd" d="M0 ${-R - 5}L${R + 5} 0L0 ${R + 5}L${-R - 5} 0Z"/>` : r.k === 3 ? `<rect class="bd" x="${-R}" y="${-R}" width="${2 * R}" height="${2 * R}" rx="9"/>` : `<circle class="bd" r="${R}"/>`;
    return `<g class="stn" data-st="${r.i}" transform="translate(${x.toFixed(1)} ${y.toFixed(1)})">${shape}${u ? `<image href="${u}" x="${-R * .68}" y="${-R * .68}" width="${R * 1.36}" height="${R * 1.36}"/>` : ''}
      <g class="sp"><circle cx="${R - 3}" cy="${-R + 3}" r="8.5"/><text x="${R - 3}" y="${-R + 6.6}">${r.sp}</text></g>${t.map((s, i) => `<text class="nm" y="${R + 16 + 12 * i}">${esc(s)}</text>`).join('')}</g>`;
  };
  const ic = D.icons?.[DC_CLASS_IC[ST.c]];
  return `<svg id="stsvg" style="--c:${ST_COL[ST.c]}"><g id="stg"><g class="stl">${L.links.filter(l => !l.main).map(line).join('')}${L.links.filter(l => l.main).map(line).join('')}</g>
    ${L.hub ? '' : `<g class="sth"><circle r="34"/>${ic ? `<image href="${ic}" x="-22" y="-22" width="44" height="44"/>` : ''}<text class="nm" y="52">${esc(cls.n)}</text></g>`}${stOf(ST.c).map(node).join('')}</g></svg>`;
}
function stPaint() {
  const el = document.getElementById('sttree'); if (!el) return;
  const want = STH && !ST.on[STH] ? stNeed(STH) : null, lose = STH && ST.on[STH] ? stLose(STH) : null, by = stBy(), hub = stLayout(ST.c).hub;
  el.querySelectorAll('.stn').forEach(g => {
    const i = +g.dataset.st;
    g.classList.toggle('on', !!ST.on[i]);
    g.classList.toggle('can', !ST.on[i] && by[i].rq.every(q => ST.on[q]));
    g.classList.toggle('want', !!want?.has(i));
    g.classList.toggle('lose', !!lose?.has(i));
  });
  el.querySelectorAll('.stl path').forEach(p => {
    const a = +p.dataset.a, b = +p.dataset.b, free = !a || by[b].bk && a === hub;      // a line to the middle that is not a needed skill
    p.classList.toggle('on', !!ST.on[b] && (free || !!ST.on[a]));
    p.classList.toggle('want', !!want?.has(b) && (free || want.has(a) || !!ST.on[a]));
    p.classList.toggle('lose', !!lose?.has(b) && lose.has(a));
  });
  const T = stTotal(), U = stUsed(), left = T - U;
  document.getElementById('stsp').innerHTML = `<div class="stbar${left < 0 ? ' over' : ''}"><i style="width:${Math.min(100, U / T * 100)}%"></i></div><span><b>${fmtN(U)}</b> / ${fmtN(T)} SP</span><span class="${left < 0 ? 'neg' : 'left'}"><b>${fmtN(left)}</b> Left</span>`;
  document.querySelectorAll('[data-stc]').forEach(a => { const c = +a.dataset.stc, u = stUsed(c); a.classList.toggle('on', c === ST.c); a.querySelector('small').textContent = u || ''; });
  const inf = document.getElementById('stinf'), r = by[STH];
  if (!r) { inf.hidden = true; return; }
  const [eff, ...rest] = String(r.d || '').split('\\n'), cost = want ? stSum([...want]) : 0;
  const req = r.rq.map(q => by[q]).map(q => `<div class="${ST.on[q.i] ? 'ok' : ''}">${skIco(q)}${esc(q.n)}${q.c !== r.c ? ` <span class="sub">${esc(D.skills.classes.find(x => x.id === q.c).n)}</span>` : ''}</div>`).join('');
  inf.hidden = false;
  inf.classList.toggle('l', STV[ST.c].x + STV[ST.c].k * (stLayout(ST.c).pos[r.i]?.[0] || 0) > el.clientWidth / 2);      // never over the skill itself
  inf.innerHTML = `<h3>${skIco(r)}${esc(r.n)}</h3><div class="stt"><span><b>${r.sp}</b> SP</span>${r.mp ? `<span><b>${r.mp}</b> MP</span>` : ''}${r.ac ? `<span><b>${r.ac}</b> AC</span>` : ''}${r.k === 3 ? '<span>Passive</span>' : ''}</div>
    <p>${nl(eff)}</p>${rest.length ? `<p class="sub">${nl(rest.join('\\n'))}</p>` : ''}${req ? `<h4>Needs</h4><div class="stq">${req}</div>` : ''}
    ${r.bk ? `<h4>Unlocked By</h4><p>${esc(r.bk[0])}<br><span class="sub">Adventure Book · ${esc(r.bk[1])}, ${esc(r.bk[2])}</span></p>` : ''}
    ${want ? `<div class="stc${cost > left ? ' no' : ''}">${cost > left ? 'Not Enough Skill Points' : 'Click to Learn'}<b>${want.size} ${want.size === 1 ? 'Skill' : 'Skills'} · ${fmtN(cost)} SP</b></div>`
      : `<div class="stc lose">Click to Remove<b>${lose.size} ${lose.size === 1 ? 'Skill' : 'Skills'} · ${fmtN(stSum([...lose]))} SP</b></div>`}`;
}
// ---------- moving around ----------
function stMove() { const v = STV[ST.c]; document.getElementById('stg')?.setAttribute('transform', `translate(${v.x} ${v.y}) scale(${v.k})`); }
function stFit() {
  const el = document.getElementById('sttree'), b = stLayout(ST.c).box, w = el.clientWidth, h = el.clientHeight - 40, k = Math.min(1.3, w / (b[2] - b[0]), h / (b[3] - b[1]));
  STV[ST.c] = {k, x: w / 2 - k * (b[0] + b[2]) / 2, y: h / 2 - k * (b[1] + b[3]) / 2};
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
  if (r) { if (r.dataset.str === 'all') ST.on = {}; else for (const x of stOf(ST.c)) if (ST.on[x.i]) for (const i of stLose(x.i)) delete ST.on[i]; stSave(); stPaint(); }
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
