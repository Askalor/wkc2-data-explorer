'use strict';
// ======================================================================
// Damage Meter: who dealt, took and healed how much in the quest, read from the running game (core/meter.py).
// Used by its window over the game (meter.html) and by its page in the app (Overlays → Damage Meter).
// ======================================================================
// what the Damage tab counts
const DM_OF = [['Damage', 'All'], ['Large', 'Large Only'], ['Foes', 'By Enemy']];
const DM_TABS = [['Damage', 'Damage'], ['Taken', 'Taken'], ['Healing', 'Healing'], ['MP', 'MP Restored']];
// one color per player (core/meter.py COLORS = 8)
const DM_COL = ['#24498f', '#25694a', '#7a5f28', '#5d357c', '#79342d', '#23626f', '#7c3560', '#556020'];

function meterUI(el) {
  const E = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  const N = v => Number(v).toLocaleString('en-US');
  const S = {tab: 'Damage', of: 'Damage', back: 0, open: new Set(), v: null, sig: '', run: 0};
  const draw = () => {
    const v = S.v, more = v.views.length - 1;
    S.back = Math.max(0, Math.min(more, S.back));
    const sig = JSON.stringify([v.views[S.back], more, S.tab, S.of, S.back, [...S.open]]);
    if (sig === S.sig) return;
    S.sig = sig;
    const q = v.views[S.back], key = S.tab === 'Damage' ? S.of : S.tab, foes = key === 'Foes', rows = q ? q.tabs[key] || [] : [], top = Math.max(1, ...rows.map(r => r.n));
    const y = el.querySelector('.dm-list')?.scrollTop || 0;
    el.innerHTML = `<div class="dm-tabs">${DM_TABS.map(([k, t]) => `<button data-t="${k}"${k === S.tab ? ' class="on"' : ''}>${t}</button>`).join('')}</div>` +
      (S.tab === 'Damage' ? `<div class="dm-of">${DM_OF.map(([k, t]) => `<button data-o="${k}"${k === S.of ? ' class="on"' : ''}>${t}</button>`).join('')}</div>` : '') +
      `<div class="dm-list"><div class="dm-in">${rows.map(r => `<div class="dm-p" data-n="${E(r.id || r.name)}"><i style="width:${100 * r.n / top}%;background:${foes ? '#343c4c' : DM_COL[r.c % DM_COL.length]}"></i><span>${E(r.name)}</span><b>${N(r.n)}</b></div>` +
        (S.open.has(r.id || r.name) ? `<div class="dm-s">${(foes ? r.by : r.sk).map(([n, x, c], _i, l) => `<div><i style="width:${100 * x / l[0][1]}%${foes ? `;background:${DM_COL[c % DM_COL.length]}` : ''}"></i><span>${E(n)}</span><b>${N(x)}</b></div>`).join('')}</div>` : '')).join('')}</div></div>` +
      (more > 0 || q?.name ? `<div class="dm-foot"><button data-b="1"${S.back < more ? '' : ' disabled'}>‹</button><span>${q.name ? `${E(q.name)} · ${E(q.at)}` : 'Now'}</span><button data-b="-1"${S.back ? '' : ' disabled'}>›</button></div>` : '');
    el.querySelector('.dm-list').scrollTop = y;
  };
  el.addEventListener('click', e => {
    const t = e.target.closest('[data-t]'), b = e.target.closest('[data-b]'), p = e.target.closest('[data-n]'), o = e.target.closest('[data-o]');
    if (!S.v) return;
    if (t) S.tab = t.dataset.t;
    else if (o) { S.of = o.dataset.o; window.pywebview?.api.panel_pref('meter', 'of', S.of); }
    else if (b) S.back += +b.dataset.b;
    else if (p) { const n = p.dataset.n; S.open.has(n) ? S.open.delete(n) : S.open.add(n); }
    else return;
    draw();
    if (S.sized) S.sized();
  });
  return Object.assign(S, {
    every: 300,
    live: v => v.quest,
    prefs(o) { if (o.of) S.of = o.of; if (S.v) draw(); },
    show(v) {
      if (v.run !== S.run) S.back = 0;           // a new quest: show it
      S.run = v.run; S.v = v;
      draw();
    },
    // height of the whole content, whatever the window shows of it
    height: () => [...el.children].reduce((h, c) => h + (c.classList.contains('dm-list') ? c.firstChild.offsetHeight : c.offsetHeight), 0),
  });
}

// ---------- page in the app ----------
if (typeof P !== 'undefined') {
  P.meter = () => {
    crumbs([['Overlays', '#/'], ['Damage Meter', '#/tools/meter']]);
    setTimeout(() => {
      const el = $('#dmbox');
      if (!el) return;
      const ui = meterUI(el), here = () => document.body.contains(el);
      const tick = () => { if (here()) API.meter_view().then(v => { if (here()) { ui.show(v); setTimeout(tick, 500); } }).catch(() => setTimeout(tick, 2000)); };
      const set = o => { $('#dmon').checked = o.on; $('#dmop').value = o.opacity; $('#dmopv').textContent = o.opacity + '%'; ui.prefs(o); };
      API.panel_settings('meter').then(set);
      $('#dmon').onchange = e => API.panel_pref('meter', 'on', e.target.checked).then(set);
      $('#dmop').oninput = e => { $('#dmopv').textContent = e.target.value + '%'; };
      $('#dmop').onchange = e => API.panel_pref('meter', 'opacity', +e.target.value);
      tick();
    });
    return page(`<h1>Damage Meter</h1>
      <div class="wlhead"><label><input type="checkbox" id="dmon"> Show Over the Game</label>
      <label>Opacity <input type="range" id="dmop" min="20" max="100" step="5"> <b id="dmopv"></b></label></div>
      <div class="dm dm-page" id="dmbox"></div>`);
  };
}
