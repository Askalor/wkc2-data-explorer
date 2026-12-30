'use strict';
// ======================================================================
// Damage Meter: who dealt, took and healed how much in the quest, read from the running game (core/meter.py).
// Used by its window over the game (meter.html) and by its page in the app (Overlays → Damage Meter).
// ======================================================================
// what the Damage tab counts: in the whole quest, and in one encounter (large enemies only)
const DM_OF = [['Damage', 'All'], ['Large', 'Large Only'], ['Foes', 'By Enemy']], DM_OF1 = [['Damage', 'Players'], ['Foes', 'By Enemy']];
// boss fight
const DM_SKULL = '<svg class="dm-skull" viewBox="0 0 24 24"><path fill-rule="evenodd" d="M12 2C6.8 2 3 5.7 3 10.4c0 2.9 1.4 5.2 3.6 6.6V20c0 .9.7 1.6 1.6 1.6h7.6c.9 0 1.6-.7 1.6-1.6v-3c2.2-1.4 3.6-3.7 3.6-6.6C21 5.7 17.2 2 12 2zM8.3 9a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6zm7.4 0a2.3 2.3 0 1 1 0 4.6 2.3 2.3 0 0 1 0-4.6zM12 13.8l1.400 2.600h-2.800zM9.900 18.400h1.200v3.200H9.900zm3 0h1.200v3.200h-1.200z"/></svg>';
const DM_TABS = [['Damage', 'Damage'], ['Taken', 'Taken'], ['Healing', 'Healing'], ['MP', 'MP Restored']];

function meterUI(el) {
  const E = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  const N = v => Number(v).toLocaleString('en-US');
  const fill = barRows(el);
  const T = s => `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
  // back: quest shown (0 = newest), fight: encounter shown ('' = the whole quest), menu: the list of quests and encounters is open
  const S = {tab: 'Damage', of: 'Damage', back: 0, fight: '', menu: false, open: new Set(), v: null, past: [], key: '', sig: '', run: 0};
  const subs = (r, foes, was) => (foes ? r.by : r.sk).map(([n, x, c], _i, l) => `<div><i style="width:${100 * x / l[0][1]}%${foes ? `;background:${barCol(barMine(c, n === S.v.me, S.v.mine, was))[0]}` : ''}"></i><span>${E(n)}</span><b>${N(x)}</b></div>`).join('');
  const list = rows => `<div class="dm-list"><div class="dm-in">${rows.map(r => `<div data-n="${E(r.id || r.name)}"></div>${S.open.has(r.id || r.name) ? '<div class="dm-s"></div>' : ''}`).join('')}</div></div>`;
  // the color the player's own avatar would have in this quest
  const own = q => { const t = q?.tabs || {}; return Object.entries(t).flatMap(([k, l]) => k === 'Foes' ? l.flatMap(r => r.by.map(([n, , c]) => [n, c])) : l.map(r => [r.name, r.c])).find(([n]) => n === S.v.me)?.[1]; };
  // the numbers, in the rows made by list
  const put = (rows, foes, dps, key, was) => {
    const top = Math.max(1, ...rows.map(r => r.n)), at = el.querySelectorAll('.dm-in>[data-n]');
    rows.forEach((r, i) => {
      fill(at[i], key + (r.id || r.name), {v: r.n, fmt: n => N(n) + (dps ? ` · ${N(r.d)} DPS` : ''), c: foes ? null : barMine(r.c, r.name === S.v.me, S.v.mine, was), w: 100 * r.n / top, i, name: r.name, cls: 'dm-p'});
      if (S.open.has(r.id || r.name)) at[i].nextElementSibling.innerHTML = subs(r, foes, was);
    });
  };
  const menu = (vs, f) => `<div class="dm-list dm-menu${S.up ? ' up' : ''}"><div class="dm-in">${vs.map((q, i) => `<h4><span>${E(q.name || 'Now')}</span><span>${E(q.at)}</span></h4>` +
    [{id: '', name: 'Whole Quest'}, ...q.fights].map(x => `<button data-q="${i}" data-f="${E(x.id)}"${i === S.back && x.id === (f ? f.id : '') ? ' class="on"' : ''}><em>${x.boss ? DM_SKULL : ''}</em><span>${E(x.name)}</span><b>${x.id ? T(x.n) : ''}</b></button>`).join('')).join('')}</div></div>`;
  const draw = () => {
    const vs = S.v.views, more = vs.length - 1;
    S.back = Math.max(0, Math.min(more, S.back));
    const q = vs[S.back], f = q?.fights.find(x => x.id === S.fight), sig = JSON.stringify([S.menu ? vs : q, more, S.tab, S.of, S.back, S.fight, S.menu, [...S.open], S.v.mine, S.v.me]);
    if (sig === S.sig) return;
    S.sig = sig;
    const of = f ? DM_OF1 : DM_OF, on = of.some(([k]) => k === S.of) ? S.of : 'Damage', key = S.tab === 'Damage' ? on : S.tab;
    const foes = key === 'Foes', y = el.querySelector('.dm-list')?.scrollTop || 0, same = !!el.querySelector('.dm-menu') === S.menu;
    const rows = q ? (f || q).tabs[key] || [] : [], foot = more > 0 || q?.name || q?.fights.length ? `<div class="dm-foot"><button data-b="1"${S.back < more ? '' : ' disabled'}>‹</button><button class="dm-q" data-list="1">${f?.boss ? DM_SKULL : ''}<span>${f ? `${E(f.name)} · ${T(f.n)}` : q.name ? `${E(q.name)} · ${E(q.at)}` : 'Now'}</span>` +
        `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4"><path d="${S.menu ? 'M6 9l6 6 6-6' : 'M6 15l6-6 6 6'}"/></svg></button><button data-b="-1"${S.back ? '' : ' disabled'}>›</button></div>` : '';
    // the same rows are kept while only their numbers change
    const shape = JSON.stringify([S.menu ? vs : rows.map(r => r.id || r.name), S.tab, on, !!f, S.menu, !!foot, [...S.open]]), kept = shape === S.shape && !S.menu;
    S.shape = shape;
    if (kept) { if (foot) el.lastElementChild.outerHTML = foot; }
    else el.innerHTML = `<div class="dm-tabs">${DM_TABS.map(([k, t]) => `<button data-t="${k}"${k === S.tab ? ' class="on"' : ''}>${t}</button>`).join('')}</div>` +
      (S.menu ? menu(vs, f) : (S.tab === 'Damage' ? `<div class="dm-of">${of.map(([k, t]) => `<button data-o="${k}"${k === on ? ' class="on"' : ''}>${t}</button>`).join('')}</div>` : '') + list(rows)) + foot;
    if (!S.menu) put(rows, foes, f && key === 'Damage', [q?.id, q?.at, key, f?.id, ''].join(), own(q));
    if (kept) return;
    S.up = false;
    if (same) el.querySelector('.dm-list').scrollTop = y;
    else if (S.menu) { const l = el.querySelector('.dm-menu'); l.scrollTop = l.querySelector('.on')?.offsetTop - l.offsetTop - l.offsetHeight / 3; }
  };
  el.addEventListener('click', e => {
    const t = e.target.closest('[data-t]'), b = e.target.closest('[data-b]'), p = e.target.closest('[data-n]'), o = e.target.closest('[data-o]'), m = e.target.closest('[data-list]'), f = e.target.closest('[data-f]');
    if (!S.v) return;
    if (m) S.menu = S.up = !S.menu;
    else if (f) { S.back = +f.dataset.q; S.fight = f.dataset.f; S.menu = false; }
    else if (t) { S.tab = t.dataset.t; S.menu = false; }
    else if (o) { S.of = o.dataset.o; if (!S.demo) window.pywebview?.api.panel_pref('meter', 'of', S.of); }
    else if (b) { S.back += +b.dataset.b; S.fight = ''; }
    else if (p) { const n = p.dataset.n; S.open.has(n) ? S.open.delete(n) : S.open.add(n); }
    else return;
    draw();
    if (S.sized) S.sized();
  });
  barSet(el, {});
  return Object.assign(S, {
    every: 300,
    bars: true,
    ask: () => [S.key],         // the finished quests it has: they are not sent again
    live: v => v.quest,
    prefs(o) { barSet(el, o); if (o.of) S.of = o.of; if (S.v) draw(); },
    show(v) {
      if (v.run !== S.run) { S.back = 0; S.fight = ''; }      // a new quest: show it
      if (v.views.length > v.now || v.past !== S.key) { S.past = v.views.slice(v.now); S.key = v.past; }
      S.run = v.run; S.v = {...v, views: [...v.views.slice(0, v.now), ...S.past]};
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
      const tick = () => { if (here()) API.meter_view(...ui.ask()).then(v => { if (here()) { ui.show(v); setTimeout(tick, 500); } }).catch(() => setTimeout(tick, 2000)); };
      const set = o => { $('#dmon').checked = o.on; $('#dmop').value = o.opacity; $('#dmopv').textContent = o.opacity + '%'; ui.prefs(o); };
      const demo = barPreview($('#dmdemo'), meterUI, here), all = o => { set(o); demo(o); };
      API.panel_settings('meter').then(o => { all(o); barPicker($('#dmbars'), o, (k, v) => API.panel_pref('meter', k, v).then(all)); });
      $('#dmon').onchange = e => API.panel_pref('meter', 'on', e.target.checked).then(set);
      $('#dmop').oninput = e => { $('#dmopv').textContent = e.target.value + '%'; };
      $('#dmop').onchange = e => API.panel_pref('meter', 'opacity', +e.target.value);
      tick();
    });
    return page(`<h1>Damage Meter</h1>
      <div class="wlhead"><label><input type="checkbox" id="dmon"> Show Over the Game</label>
      <label>Opacity <input type="range" id="dmop" min="20" max="100" step="5"> <b id="dmopv"></b></label></div>
      <div class="bp-cols"><div><div class="dm dm-page" id="dmbox"></div><div class="bp-page" id="dmbars"></div></div>
        <div class="bp-demo"><div class="bp-t">Preview</div><div class="dm dm-page" id="dmdemo"></div></div></div>`);
  };
}
