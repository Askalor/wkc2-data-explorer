'use strict';
// ======================================================================
// The bars of the players in the Damage Meter and Aggro windows: their styles (bars.css) and the picker of the settings.
// ======================================================================
const BARS = [['classic', 'Classic'], ['glass', 'Glass'], ['slim', 'Slim'], ['slanted', 'Slanted'], ['fade', 'Fade'], ['knight', 'Knight'], ['neon', 'Neon'], ['capsule', 'Capsule'], ['aurora', 'Aurora']];
// the light inside the bars; until one is chosen: Halo in Neon, none in the others
const LIGHTS = [['halo', 'Halo'], ['floor', 'Floor'], ['core', 'Core'], ['tip', 'Tip'], ['sweep', 'Sweep'], ['breathe', 'Breathe'], ['off', 'No Light']];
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
function barSet(el, o) {
  el.dataset.bar = o.bar || 'classic'; el.dataset.light = barLight(o);
  if (el.id === 'dm') document.body.classList.toggle('knight', o.bar === 'knight');       // the window's own frame
}
// the choice of style and light, each shown as a bar; set(name, value) keeps it
function barPicker(box, o, set) {
  const one = (k, t, on, bar, light, c) => `<button data-k="${k}"${on ? ' class="on"' : ''} data-bar="${bar}" data-light="${light}"><div class="br${barClass(78, 62)}" style="${barVars(c, 78, 62)}">${barIn(1, t, '')}</div></button>`;
  const draw = () => {
    box.innerHTML = `<div class="bp-t">Bar Style</div><div class="bp" data-p="bar">${BARS.map(([k, t]) => one(k, t, k === o.bar, k, barLight(o, k), 0)).join('')}</div>` +
      `<div class="bp-t">Light</div><div class="bp" data-p="light">${LIGHTS.map(([k, t]) => one(k, t, k === barLight(o), o.bar, k, 0)).join('')}</div>`;
  };
  box.onclick = e => {
    const b = e.target.closest('[data-k]');
    if (!b) return;
    const p = b.parentElement.dataset.p;
    o = {...o, [p]: b.dataset.k};
    draw();
    set(p, b.dataset.k);
  };
  draw();
}
