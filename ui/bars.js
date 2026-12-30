'use strict';
// ======================================================================
// The bars of the players in the Damage Meter and Aggro windows: their styles, lights and effects (bars.css) the picker of their pages in the app and the simulated fight beside it.
// ======================================================================
const BARS = [['classic', 'Classic'], ['glass', 'Glass'], ['slim', 'Slim'], ['slanted', 'Slanted'], ['fade', 'Fade'], ['knight', 'Knight'], ['neon', 'Neon'], ['capsule', 'Capsule'], ['aurora', 'Aurora']];
// the light inside the bars; until one is chosen: Halo in Neon, none in the others
const LIGHTS = [['halo', 'Halo'], ['floor', 'Floor'], ['core', 'Core'], ['tip', 'Tip'], ['sweep', 'Sweep'], ['breathe', 'Breathe'], ['off', 'No Light']];
// the effects: any number of them, over any style
const EFFECTS = [['trail', 'Trail', 'A white trail shows what the bar lost'], ['edge', 'Edge Runner', 'A light runs around the bar'], ['flow', 'Flow', 'The color flows along the bar'],
  ['sparks', 'Sparks', 'Sparks come off the end of the bar'], ['lead', 'Leader', 'First place glows and gets a crown'], ['flash', 'Hit Flash', 'The bar flashes when its number goes up'],
  ['mist', 'Mist', 'A light mist drifts inside the bar'], ['end', 'Bright End', 'A bright point at the end of the bar'], ['stars', 'Stars', 'Tiny stars twinkle inside the bar'],
  ['roll', 'Rolling Numbers', 'The number runs up to its new value in half a second']];
const ROLL = 500, HOLD = 450;             // ms: a number's run up to its new value; how long the trail waits
// one color per player (core/meter.py COLORS = 8): Classic, then the color of the other styles, its light one and the second one of Aurora
const DM_COL = [['#24498f', '#2f6df0', '#6fa8ff', '#8a4fe0'], ['#25694a', '#1f9d63', '#5fe0a0', '#14a8b8'], ['#7a5f28', '#c98a1e', '#ffcf6b', '#e0503c'], ['#5d357c', '#8a4fe0', '#c39bff', '#e0489a'],
  ['#79342d', '#d0453a', '#ff9186', '#e08a2e'], ['#23626f', '#1d93ab', '#6fdcf2', '#2f6df0'], ['#7c3560', '#cf4690', '#ff9bd0', '#8a4fe0'], ['#556020', '#8a9a22', '#d8e86a', '#1f9d63']];
const DM_GREY = ['#343c4c', '#4a5468', '#8b96ad', '#5d6a85'];
// colors to choose from for one's own bar; any other can be picked too
const MY_COLORS = [...DM_COL.map(c => c[1]), '#f2c14e', '#7ed957', '#35c4f0', '#e8ecf4'];
// the four colors of a color picked by the player (#rrggbb)
function barOwn(hex) {
  const has = DM_COL.find(c => c[1] === hex);
  if (has) return has;
  const p = [1, 3, 5].map(i => parseInt(hex.slice(i, i + 2), 16)), out = f => '#' + p.map((x, i) => Math.round(f(x, i)).toString(16).padStart(2, '0')).join('');
  const lum = (p[0] * .3 + p[1] * .59 + p[2] * .11) / 255, base = lum > .62 ? .62 / lum : 1;       // the text on it is white: never too light
  return [out(x => x * base * .58), out(x => x * base), out(x => x * base + (255 - x * base) * .45), out((_x, i) => p[(i + 1) % 3] * base * .7 + p[i] * base * .3)];
}
// the color of a row when the player chose one: own rows take it; who had one like it takes the player's (was) instead
const barNear = hex => { const v = h => [1, 3, 5].map(i => parseInt(h.slice(i, i + 2), 16)), a = v(hex); const l = DM_COL.map(c => Math.hypot(...v(c[1]).map((x, i) => x - a[i]))), m = Math.min(...l); return m < 90 ? l.indexOf(m) : -1; };
const barMine = (c, own, mine, was) => !mine ? c : own ? mine : c === barNear(mine) && was != null ? was : c;
const barCol = c => c == null ? DM_GREY : typeof c === 'string' ? barOwn(c) : DM_COL[c % DM_COL.length];
// what a row's style says: color (number, #rrggbb, null = grey), w: length of the bar in %, s: how much of it is the first part, in %
const barVars = (c, w, s = 100) => { const [o, a, h, k] = barCol(c); return `--o:${o};--c:${a};--h:${h};--k:${k};--w:${w};--s:${s};`; };
const barClass = (w, s = 100) => (w > 0 ? '' : ' off') + (s >= 100 ? ' one' : s <= 0 ? ' two' : '');
// the moving lights go on where they were when the rows are drawn again (288 s: a whole number of turns of both)
const barTime = () => `--t:${-(performance.now() / 1000 % 288).toFixed(2)}s;`;
const barIn = (rank, name, value) => `<div class="br-b"><i></i><u></u></div><em>${rank}</em><span>${name}</span><b>${value}</b>`;
const barLight = (o, bar = o.bar) => o.light || (bar === 'neon' ? 'halo' : 'off');
// what the effects need in a row: the ones inside the bar, a copy of the bar's place under it (the trail) and one over it, which may go past its edges
const barFull = (rank, name, value) => barIn(rank, name, value).replace('<u></u></div>', '<u></u><s class="bf-flow"></s><s class="bf-mist"></s><s class="bf-stars"></s><s class="bf-stars"></s><s class="bf-edge"></s></div>' +
  `<div class="br-b br-x">${[0, 1, 2, 3, 4, 5, 6].map(i => `<div class="br-sp" style="right:${-3 + i % 3 * 5}px;top:${15 + i * 11}%;--d:${[1.2, 1.5, 1.8, 2.25][i % 4]}s;--q:${-i * .37}s"></div>`).join('')}<div class="br-pt"></div></div>`)
  .replace('<div', '<div class="br-b br-x br-tr"></div><div');
// the rows of one window: keeps what each shows (by key), so numbers and trails go on when the rows are made again
function barRows(el) {
  const st = new Map(), has = k => el.classList.contains('f-' + k);
  let going = 0;
  const step = now => {
    let more = false;
    for (const x of st.values()) {
      if (!x.r.isConnected) continue;
      if (x.t0) {
        const k = Math.min(1, (now - x.t0) / ROLL), e = 1 - (1 - k) ** 3;
        x.n = has('roll') ? x.from + (x.v - x.from) * e : x.v;
        if (k >= 1 || x.n === x.v) { x.n = x.v; x.t0 = 0; } else more = true;
        x.r.querySelector('b').textContent = x.fmt(Math.round(x.n));
      }
      if (x.q > x.w) {
        if (!has('trail')) x.q = x.w;
        else if (now > x.hold) x.q = x.w + (x.q - x.w) * .5 ** (Math.min(100, now - x.at) / 120);
        if (x.q - x.w < .1) x.q = x.w; else more = true;
        x.tr.style.setProperty('--w', x.q);
      }
      x.at = now;
    }
    going = more ? requestAnimationFrame(step) : 0;
  };
  // r: the row; key: whose; v: the number, fmt: how it is written; c, w, s: see barVars; i: place in the list; css: more style of the row
  return (r, key, {v, fmt, c, w, s = 100, i, name, cls = '', css = ''}) => {
    if (st.size > 300) st.clear();
    const now = performance.now(), x = st.get(key) || {v, n: v, w, q: w, hold: 0, at: now}, up = v > x.v, again = x.r === r;
    if (!r.firstChild) r.innerHTML = barFull('', '', '');
    x.r = r; x.fmt = fmt; x.tr = r.querySelector('.br-tr');
    if (up) { x.from = x.n; x.t0 = now; }
    else if (v < x.v) { x.n = v; x.t0 = 0; }
    x.v = v;
    if (!has('roll')) { x.n = v; x.t0 = 0; }
    if (w < x.w - 2) x.hold = now + HOLD;
    x.q = has('trail') ? Math.max(w, x.q) : w; x.w = w;
    if (!again) x.time = barTime();
    r.className = `br ${cls}${barClass(w, s)}${i || !v ? '' : ' br-first'}`;
    r.style.cssText = css + barVars(c, w, s) + x.time;
    x.tr.style.setProperty('--w', x.q);
    r.querySelector('em').textContent = i + 1;
    r.querySelector('span').textContent = name;
    r.querySelector('b').textContent = fmt(Math.round(x.n));
    if (up && has('flash')) { const b = r.querySelector('.br-b:not(.br-x)'); b.classList.remove('br-hit'); void b.offsetWidth; b.classList.add('br-hit'); }
    st.set(key, x);
    if (!going && (x.t0 || x.q > x.w)) going = requestAnimationFrame(step);
  };
}
function barSet(el, o) {
  el.dataset.bar = o.bar || 'classic'; el.dataset.light = barLight(o);
  EFFECTS.forEach(([k]) => el.classList.toggle('f-' + k, (o.fx || []).includes(k)));
  if (el.id === 'dm') document.body.classList.toggle('knight', o.bar === 'knight');       // the window's own frame
}
// the choice of style and light, each shown as a bar, and of the effects; set(name, value) keeps it
// grown: called when the picker itself gets taller. The sliders are the page's own: the browser's color window could open behind the overlay
function barPicker(box, o, set, grown = () => {}) {
  let any = false, late = 0;
  const one = (k, t, on, bar, light, c) => `<button data-k="${k}"${on ? ' class="on"' : ''} data-bar="${bar}" data-light="${light}"><div class="br${barClass(78, 62)}" style="${barVars(o.mine || c, 78, 62)}">${barIn(1, t, '')}</div></button>`;
  const tell = l => l.forEach(x => { x.nextElementSibling.textContent = x.value; });
  const draw = () => {
    box.innerHTML = `<div class="bp-t">Bar Style</div><div class="bp" data-p="bar">${BARS.map(([k, t]) => one(k, t, k === o.bar, k, barLight(o, k), 0)).join('')}</div>` +
      `<div class="bp-t">Light</div><div class="bp" data-p="light">${LIGHTS.map(([k, t]) => one(k, t, k === barLight(o), o.bar, k, 0)).join('')}</div>` +
      `<div class="bp-t">My Color</div><div class="bp-c"><button data-c=""${o.mine ? '' : ' class="on"'}>Auto</button>${MY_COLORS.map(c => `<button data-c="${c}" style="background:${c}"${c === o.mine ? ' class="on"' : ''}></button>`).join('')}` +
      `<button data-any="1"${o.mine && !MY_COLORS.includes(o.mine) ? ' class="on"' : ''} data-tip="Any Color"></button></div>` +
      (any ? `<div class="bp-rgb"><i style="background:${o.mine || MY_COLORS[0]}"></i><div>${['Red', 'Green', 'Blue'].map((t, i) => `<label><span>${t}</span><input type="range" min="0" max="255" value="${parseInt((o.mine || MY_COLORS[0]).slice(1 + 2 * i, 3 + 2 * i), 16)}"><b></b></label>`).join('')}</div></div>` : '') +
      `<div class="bp-t">Effects</div><div class="bp-x">${EFFECTS.map(([k, t, d]) => `<label data-tip="${d}"><input type="checkbox" value="${k}"${(o.fx || []).includes(k) ? ' checked' : ''}> ${t}</label>`).join('')}</div>`;
    tell([...box.querySelectorAll('.bp-rgb input')]);
  };
  box.onclick = e => {
    const b = e.target.closest('[data-k]'), c = e.target.closest('[data-c]');
    if (c) { o = {...o, mine: c.dataset.c}; draw(); set('mine', o.mine); }
    if (e.target.closest('[data-any]')) { any = !any; draw(); grown(); }
    if (!b) return;
    const p = b.parentElement.dataset.p;
    o = {...o, [p]: b.dataset.k};
    draw();
    set(p, b.dataset.k);
  };
  box.onchange = e => {
    if (e.target.type === 'range') { clearTimeout(late); draw(); return set('mine', o.mine); }
    o = {...o, fx: [...box.querySelectorAll('.bp-x input:checked')].map(x => x.value)}; set('fx', o.fx); };
  box.oninput = e => {
    if (e.target.type !== 'range') return;
    const l = [...box.querySelectorAll('.bp-rgb input')];
    o = {...o, mine: '#' + l.map(x => (+x.value).toString(16).padStart(2, '0')).join('')};
    box.querySelector('.bp-rgb i').style.background = o.mine;
    tell(l);
    clearTimeout(late); late = setTimeout(() => set('mine', o.mine), 80);
  };
  draw();
}
// ---------- the preview: the window itself (make: meterUI, aggroUI) with the numbers of a made-up fight ----------
// Aggro as in the game (0.05 of the damage and the skill's values; 4.5 and 12 a second), but falling 5 times as fast, so it can be seen
function barPreview(el, make, here) {
  const ui = make(el), P = [['You', 0, 1.1], ['Mirelle', 1, 1], ['Torvald', 2, .85], ['Kaede', 3, .55]].map(([n, c, k]) => ({n, c, k, dmg: 0, taken: 0, heal: 0, mp: 0, a: 0, b: 0, sk: {}}));
  const SK = [['Nightmare', 1.6, 35, 0], ['Slash', .7, 10, 0], ['Eclipse Gate', 1.3, 27, 41]], rnd = Math.random;
  let mine = '', last = performance.now(), t = 0;
  ui.demo = true;
  const hit = p => { const [n, k, a, b] = SK[Math.floor(rnd() * 3)], d = Math.round((1500 + rnd() * 4500) * p.k * k); p.dmg += d; p.sk[n] = (p.sk[n] || 0) + d; p.a += a * 3; p.b += b + d * .05; };
  for (let i = 0; i < 9; i++) P.forEach(p => { hit(p); p.taken += Math.round(rnd() * 400); p.heal += Math.round(rnd() * 300 * (2 - p.k)); p.mp += Math.round(rnd() * 40); });
  const rows = (f, sk) => P.map(p => ({name: p.n, n: p[f], c: p.c, d: 0, sk: sk ? Object.entries(p.sk).sort((x, y) => y[1] - x[1]) : []})).filter(r => r.n).sort((x, y) => y.n - x.n);
  const view = () => {
    const D = rows('dmg', true), foes = [['Infernus', .7], ['Greaver', .3]].map(([n, k]) => ({id: n, name: n, n: Math.round(D.reduce((s, r) => s + r.n, 0) * k), by: D.map(r => [r.name, Math.round(r.n * k), r.c])}));
    return {state: 'ok', quest: true, run: 1, now: 1, past: '-', me: 'You', mine, views: [{id: '1', name: 'Simulated Fight', at: 'Preview', fights: [], tabs: {Damage: D, Large: D, Foes: foes, Taken: rows('taken'), Healing: rows('heal'), MP: rows('mp')}}],
      foe: {id: '1', name: 'Infernus', lv: 77, rows: P.map(p => ({id: p.n, n: p.n, c: p.c, me: p.n === 'You', v: Math.round(p.a + p.b), p: Math.round(p.a)})).sort((x, y) => y.v - x.v)}};
  };
  const tick = () => {
    if (!here()) return;
    const now = performance.now(), g = Math.min(1, (now - last) / 1000); last = now; t += g;
    for (const p of P) {
      p.a = Math.max(0, p.a - 22 * g); p.b = Math.max(0, p.b - 60 * g);
      if (rnd() < g * .4) hit(p);
      if (rnd() < g * .1) { p.taken += Math.round(rnd() * 600); p.heal += Math.round(rnd() * 400); p.mp += Math.round(rnd() * 30); }
    }
    if (t > 10) { t = 0; const p = P[Math.floor(rnd() * 4)]; if (rnd() < .5) { p.a += 150; p.b += 150; } else { p.a = Math.max(0, p.a - 200); p.b = Math.max(0, p.b - 200); } }
    if (P[0].dmg > 9e5) P.forEach(q => { q.dmg = Math.round(q.dmg / 10); for (const k in q.sk) q.sk[k] = Math.round(q.sk[k] / 10); });
    ui.show(view()); setTimeout(tick, 200);
  };
  tick();
  return o => { mine = o.mine || ''; ui.prefs({...o, of: undefined}); };
}
