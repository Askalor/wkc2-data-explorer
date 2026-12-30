'use strict';
// ======================================================================
// The small windows over the game that share one look: Damage Meter (meter.html), Enemy (enemy.html) and Aggro (aggro.html): title bar,
// settings, size, corner grip. panelWindow(key, title, ui, extra): ui has show(v), live(v), height(), every (ms).
// ======================================================================
const $ = s => document.querySelector(s);
const CHEV = up => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="${up ? 'M6 15l6-6 6 6' : 'M6 9l6 6 6-6'}"/></svg>`;
let API = null, small = false, FS = 13, fit = '', REL = ['l', 24, 't', 120], UI, KEY;
// the window is as tall as what it shows (up to the size set with the grip)
function size() {
  const h = 38 + ($('#set').hidden ? UI.height() : $('#set').scrollHeight + 1);
  if (h + '|' + innerWidth !== fit) { fit = h + '|' + innerWidth; API.panel_fit(KEY, h, innerWidth); }
}
function tick() {
  API[KEY + '_view'](...(UI.ask ? UI.ask() : [])).then(v => {
    $('#dot').className = 'dot ' + (v.state !== 'ok' ? 'off' : UI.live(v) ? '' : 'warn');
    UI.show(v);
    size();
    setTimeout(tick, v.state === 'ok' ? UI.every : 2000);
  }).catch(() => setTimeout(tick, 2000));
}
function placeGrip() {
  const g = $('#grip'), left = REL[0] === 'r', top = REL[2] === 'b';
  g.style.left = left ? '1px' : ''; g.style.right = left ? '' : '1px';
  g.style.top = top ? '1px' : ''; g.style.bottom = top ? '' : '1px';
  // the drawing points at the corner; the cursor shows the diagonal
  g.style.transform = `scale(${left ? -1 : 1},${top ? -1 : 1})`;
  g.style.cursor = left === top ? 'nwse-resize' : 'nesw-resize';
}
function prefs(o) {
  small = o.small; FS = o.font; REL = o.rel;
  document.body.classList.toggle('small', small);
  $('#min').innerHTML = CHEV(!small); $('#min').dataset.tip = small ? 'Show' : 'Minimize';
  $('#op').value = o.opacity; $('#opv').textContent = o.opacity + '%';
  document.body.style.fontSize = FS + 'px'; $('#fsv').textContent = FS + 'px';
  document.querySelectorAll('[data-m]').forEach(b => b.classList.toggle('on', b.dataset.m === o.mode));
  if (UI.prefs) UI.prefs(o);
  placeGrip();
}
const picker = o => barPicker($('#bars'), o, (k, v) => { API.panel_pref(KEY, k, v).then(o => { prefs(o); size(); }); size(); }, size);
function start() {
  API = window.pywebview.api;
  API.panel_settings(KEY).then(prefs).then(tick);
  setInterval(() => API.panel_settings(KEY).then(o => { if (o.rel.join() !== REL.join()) { REL = o.rel; placeGrip(); } }).catch(() => {}), 2000);
}
function panelWindow(key, title, make, extra = '') {
  KEY = key;
  document.body.insertAdjacentHTML('afterbegin', `
<div class="head pywebview-drag-region">
  <span class="dot off" id="dot"></span><span class="title">${title}</span>${extra}
  <button class="hb" id="gear" data-tip="Settings"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z"/></svg></button>
  <button class="hb" id="min" data-tip="Minimize"></button>
  <button class="hb" id="close" data-tip="Turn off (turn it on again in Overlays → ${title})"><svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2"><path d="M6 6l12 12M18 6L6 18"/></svg></button>
</div>
<div class="set" id="set" hidden>
  <div class="r"><span>Opacity</span><input type="range" id="op" min="20" max="100" step="5"><b id="opv"></b></div>
  <div class="r"><span>Text Size</span><div class="seg" id="fs"><button data-fs="-1">A−</button><button data-fs="1">A+</button></div><b id="fsv"></b></div>
  <div class="r"><span>Show When</span><div class="seg" id="mode"><button data-m="game" data-tip="While the game window can be seen on a screen, even when another window or screen is active">Game Runs</button><button data-m="active" data-tip="Only while the RPCS3 window is the active window">RPCS3 Active</button></div></div>
  <div class="r"><span>Corner</span><div class="seg" id="corner"><button data-c="tl" data-tip="Top left">↖</button><button data-c="tr" data-tip="Top right">↗</button><button data-c="bl" data-tip="Bottom left">↙</button><button data-c="br" data-tip="Bottom right">↘</button></div></div>
  <div id="bars"></div>
</div>
<div class="dm" id="dm"></div>
<div id="grip"><svg viewBox="0 0 16 16" fill="none" stroke="currentColor" stroke-width="1.4"><path d="M15 6L6 15M15 10.5L10.5 15"/></svg></div>
<div id="tip" hidden></div>`);
  UI = make($('#dm'));
  UI.sized = size;
  $('#grip').addEventListener('mousedown', ev => {
    if (ev.button) return;
    ev.preventDefault(); ev.stopPropagation();
    API.panel_grip(KEY);       // the app resizes the window while the button is held
  });
  document.addEventListener('mousemove', ev => {
    const t = ev.target.closest('[data-tip]'), tip = $('#tip');
    if (!t || !t.dataset.tip) { tip.hidden = true; return; }
    tip.textContent = t.dataset.tip;
    tip.hidden = false;
    const w = tip.offsetWidth, h = tip.offsetHeight;
    if (innerHeight < h * 2 + 30) {
      // minimized (only the title bar): beside the cursor, inside the bar
      tip.style.left = Math.max(4, ev.clientX - w - 14) + 'px';
      tip.style.top = Math.max(2, (innerHeight - h) / 2) + 'px';
      return;
    }
    tip.style.left = Math.max(4, Math.min(ev.clientX + 10, innerWidth - w - 4)) + 'px';
    tip.style.top = (ev.clientY + 18 + h > innerHeight ? Math.max(2, ev.clientY - h - 8) : ev.clientY + 18) + 'px';
  });
  document.addEventListener('mouseleave', () => { $('#tip').hidden = true; });
  $('#gear').onclick = () => { if (UI.bars && $('#set').hidden) API.panel_settings(KEY).then(o => { picker(o); size(); }); $('#set').hidden = !$('#set').hidden; $('#dm').hidden = !$('#set').hidden; if (small) $('#min').onclick(); size(); };
  $('#min').onclick = () => API.panel_small(KEY, !small).then(() => API.panel_settings(KEY)).then(prefs);
  $('#close').onclick = () => API.panel_off(KEY);
  $('#op').oninput = e => { $('#opv').textContent = e.target.value + '%'; };
  $('#op').onchange = e => API.panel_pref(KEY, 'opacity', +e.target.value);
  $('#fs').onclick = e => { const b = e.target.closest('[data-fs]'); if (b) API.panel_pref(KEY, 'font', FS + +b.dataset.fs).then(o => { prefs(o); size(); }); };
  $('#mode').onclick = e => { const b = e.target.closest('[data-m]'); if (b) API.panel_pref(KEY, 'mode', b.dataset.m).then(prefs); };
  $('#corner').onclick = e => { const b = e.target.closest('[data-c]'); if (b) API.panel_corner(KEY, b.dataset.c).then(() => API.panel_settings(KEY)).then(prefs); };
  if (window.pywebview?.api) start(); else window.addEventListener('pywebviewready', start);
}
