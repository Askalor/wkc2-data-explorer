'use strict';
// ======================================================================
// The bars of the players in the Damage Meter and Aggro windows: their styles, lights and effects (bars.css) and the picker of the settings.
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
// what a row's style says: color (number, null = grey), w: length of the bar in %, s: how much of it is the first part, in %
const barVars = (c, w, s = 100) => { const [o, a, h, k] = c == null ? DM_GREY : DM_COL[c % DM_COL.length]; return `--o:${o};--c:${a};--h:${h};--k:${k};--w:${w};--s:${s};`; };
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
function barPicker(box, o, set) {
  const one = (k, t, on, bar, light, c) => `<button data-k="${k}"${on ? ' class="on"' : ''} data-bar="${bar}" data-light="${light}"><div class="br${barClass(78, 62)}" style="${barVars(c, 78, 62)}">${barIn(1, t, '')}</div></button>`;
  const draw = () => {
    box.innerHTML = `<div class="bp-t">Bar Style</div><div class="bp" data-p="bar">${BARS.map(([k, t]) => one(k, t, k === o.bar, k, barLight(o, k), 0)).join('')}</div>` +
      `<div class="bp-t">Light</div><div class="bp" data-p="light">${LIGHTS.map(([k, t]) => one(k, t, k === barLight(o), o.bar, k, 0)).join('')}</div>` +
      `<div class="bp-t">Effects</div><div class="bp-x">${EFFECTS.map(([k, t, d]) => `<label data-tip="${d}"><input type="checkbox" value="${k}"${(o.fx || []).includes(k) ? ' checked' : ''}> ${t}</label>`).join('')}</div>`;
  };
  box.onclick = e => {
    const b = e.target.closest('[data-k]');
    if (!b) return;
    const p = b.parentElement.dataset.p;
    o = {...o, [p]: b.dataset.k};
    draw();
    set(p, b.dataset.k);
  };
  box.onchange = () => { o = {...o, fx: [...box.querySelectorAll('.bp-x input:checked')].map(x => x.value)}; set('fx', o.fx); };
  draw();
}
