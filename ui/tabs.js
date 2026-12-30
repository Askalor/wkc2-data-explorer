'use strict';
// ======================================================================
// Tabs, as in a web browser. Each one keeps its page, how it was left (scroll, filters, folds) and its own Back / Forward (NAVH, navState in
// app.js); only the one on screen exists as a page, the others are made again when chosen.
// Middle click or Ctrl + click on a link: a new tab behind this one. Ctrl + T / W / Tab / 1-9, Ctrl + Shift + T (the last one closed).
// ======================================================================
const TAB = {list: [{h: NAVH.cur, t: ''}], at: 0, gone: []};
const TAB_ICON = {items: 'box', item: 'box', enemies: 'skull', enemy: 'skull', maps: 'map', map: 'map', quests: 'scroll', quest: 'scroll', georama: 'house', resident: 'house', skills: 'book', wishlist: 'star', tools: 'tool', gather: 'leaf', craft: 'anvil', recipe: 'anvil', shop: 'coin', concierge: 'coin'};
const tabIcon = h => { const [a, b] = h.slice(2).split('/'); return (a === 'item' && iimg(b)) || icon(TAB_ICON[a] || 'globe', 'currentColor'); };
function tabsDraw() {
  const box = $('#tabs');
  box.hidden = !D;
  if (!D) return;
  const x = TAB.list[TAB.at];
  x.h = NAVH.cur; x.t = $('#crumbs b')?.textContent || 'Home';
  box.innerHTML = TAB.list.map((t, i) => `<div class="btab${i === TAB.at ? ' on' : ''}" data-tab="${i}" title="${esc(t.t)}" draggable="true">${tabIcon(t.h)}<span>${esc(t.t)}</span><button data-tabx="${i}" title="Close (Ctrl + W)">×</button></div>`).join('') +
    '<button class="btabnew" title="New Tab (Ctrl + T)">+</button>';
  box.querySelector('.on').scrollIntoView({block: 'nearest', inline: 'nearest'});
}
const tabKeep = () => Object.assign(TAB.list[TAB.at], {h: NAVH.cur, back: NAVH.back, fwd: NAVH.fwd, s: navState()});
// puts tab i on screen; the one there before must have been kept (tabKeep) or closed
function tabShow(i) {
  const t = TAB.list[TAB.at = i];
  NAVH.back = t.back || []; NAVH.fwd = t.fwd || []; NAVH.cur = t.h;
  NAVH.moving = {h: t.h, s: t.s || null};
  history.replaceState(null, '', t.h);
  dispatchEvent(new HashChangeEvent('hashchange'));
}
function tabGo(i) { if (i !== TAB.at && TAB.list[i] && !NAVH.moving) { tabKeep(); tabShow(i); } }
// a new tab next to this one (after the ones opened from it), behind it or, front, on screen
function tabOpen(h, t, front) {
  if (!D || NAVH.moving) return;
  let i = TAB.at + 1;
  while (!front && TAB.list[i]?.by === TAB.list[TAB.at]) i++;
  TAB.list.splice(front && h === '#/' ? i = TAB.list.length : i, 0, {h, t: t || 'Home', by: front ? null : TAB.list[TAB.at]});
  if (front) tabGo(i); else tabsDraw();
}
function tabClose(i) {
  if (NAVH.moving || !TAB.list[i]) return;
  if (i === TAB.at) tabKeep();
  TAB.gone.push({...TAB.list[i], i});
  TAB.list.splice(i, 1);
  if (i > TAB.at) return tabsDraw();
  if (i < TAB.at) { TAB.at--; return tabsDraw(); }
  if (!TAB.list.length) TAB.list.push({h: '#/', t: 'Home'});
  tabShow(Math.min(i, TAB.list.length - 1));
}
function tabBack() {
  const t = TAB.gone.pop();
  if (!t || NAVH.moving) return;
  const i = Math.min(t.i, TAB.list.length);
  TAB.list.splice(i, 0, t);
  if (i <= TAB.at) TAB.at++;
  tabGo(i);
}

// ---------- the bar ----------
$('#tabs').addEventListener('click', ev => {
  const x = ev.target.closest('[data-tabx]'), t = ev.target.closest('[data-tab]');
  if (x) tabClose(+x.dataset.tabx);
  else if (t) tabGo(+t.dataset.tab);
  else if (ev.target.closest('.btabnew')) tabOpen('#/', '', true);
});
$('#tabs').addEventListener('wheel', ev => { ev.currentTarget.scrollLeft += ev.deltaY || ev.deltaX; ev.preventDefault(); }, {passive: false});
let tabDrag = null;
$('#tabs').addEventListener('dragstart', ev => { tabDrag = +ev.target.closest('[data-tab]').dataset.tab; ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', ''); });
$('#tabs').addEventListener('dragover', ev => { if (tabDrag != null) ev.preventDefault(); });
$('#tabs').addEventListener('dragend', () => { tabDrag = null; });
$('#tabs').addEventListener('drop', ev => {
  const to = ev.target.closest('[data-tab]');
  if (tabDrag == null) return;
  ev.preventDefault();
  const on = TAB.list[TAB.at], [t] = TAB.list.splice(tabDrag, 1);
  TAB.list.splice(to ? +to.dataset.tab : TAB.list.length, 0, t);
  TAB.at = TAB.list.indexOf(on); tabDrag = null;
  tabsDraw();
});

// ---------- links ----------
// what a click there opens: [address, name], or null
function tabLink(el) {
  const p = el.closest('[data-pi]'), a = el.closest('a[href^="#/"]'), r = el.closest('tr[data-href]');
  if (p) return [palHits[+p.dataset.pi].h, palHits[+p.dataset.pi].t];
  if (a) return [a.getAttribute('href'), (a.querySelector('b,h3,.t') || a).textContent.trim()];
  return r ? [r.dataset.href, (r.querySelector('a') || r.cells[0]).textContent.trim()] : null;
}
document.addEventListener('mousedown', ev => { if (ev.button === 1 && (ev.target.closest('[data-tab]') || tabLink(ev.target))) ev.preventDefault(); });      // no scroll cursor
document.addEventListener('auxclick', ev => {
  if (ev.button !== 1) return;
  const t = ev.target.closest('[data-tab]'), l = !t && tabLink(ev.target);
  if (!t && !l) return;
  ev.preventDefault();
  if (t) tabClose(+t.dataset.tab); else tabOpen(...l);
});
document.addEventListener('click', ev => {
  const l = ev.ctrlKey && ev.button === 0 && tabLink(ev.target);
  if (l) { ev.preventDefault(); ev.stopPropagation(); tabOpen(...l); }
}, true);
addEventListener('keydown', ev => {
  if (!ev.ctrlKey || ev.altKey || !D) return;
  const k = ev.key.toLowerCase(), n = TAB.list.length;
  if (k === 't') ev.shiftKey ? tabBack() : tabOpen('#/', '', true);
  else if (k === 'w') tabClose(TAB.at);
  else if (k === 'tab') tabGo((TAB.at + (ev.shiftKey ? n - 1 : 1)) % n);
  else if (/^[1-9]$/.test(k)) tabGo(k === '9' ? n - 1 : k - 1);
  else return;
  ev.preventDefault();
});
