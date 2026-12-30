'use strict';
// ======================================================================
// Aggro: how much hate the targeted enemy has for each player, read from the running game (core/aggro.py).
// Used by its window over the game (aggro.html) and by its page in the app (Overlays → Aggro Window).
// ======================================================================
function aggroUI(el) {
  const S = {v: null}, fill = barRows(el);
  const draw = () => {
    const f = S.v?.foe;
    if (!f) { if (!el.querySelector('.ag-none')) el.innerHTML = '<div class="ag"><div class="ag-none">No Target</div></div>'; return; }
    if (!el.querySelector('.ag-l')) el.innerHTML = '<div class="ag"><div class="ag-n"></div><div class="ag-l"></div></div>';
    el.querySelector('.ag-n').textContent = `${f.name} (Lv. ${f.lv})`;
    const box = el.querySelector('.ag-l'), top = Math.max(1, ...f.rows.map(r => r.v)), old = new Map([...box.children].map(r => [r.dataset.id, r]));
    box.style.setProperty('--n', f.rows.length);
    f.rows.forEach((r, i) => {
      let p = old.get(r.id);
      old.delete(r.id);
      if (!p) { p = document.createElement('div'); p.dataset.id = r.id; box.append(p); }
      // the hate that falls slowly, then (lighter) the one that falls fast; one color while the parts are not known
      fill(p, f.id + r.id, {v: r.v, fmt: n => n.toLocaleString('en-US'), c: barMine(r.c, r.me, S.v.mine, f.rows.find(x => x.me)?.c), w: 100 * r.v / top, s: r.p == null || !r.v ? 100 : 100 * r.p / r.v, i, name: r.n, cls: 'ag-p', css: `--i:${i};`});
    });
    old.forEach(p => p.remove());
  };
  barSet(el, {});
  return Object.assign(S, {
    every: 120,
    bars: true,
    prefs(o) { barSet(el, o); },
    live: v => !!v.foe,
    show(v) { S.v = v; draw(); },
    height: () => el.firstChild ? el.firstChild.offsetHeight : 0,
  });
}

// ---------- page in the app ----------
if (typeof P !== 'undefined') {
  P.aggroWindow = () => {
    crumbs([['Overlays', '#/'], ['Aggro Window', '#/tools/aggrowin']]);
    setTimeout(() => {
      const el = $('#agbox');
      if (!el) return;
      const ui = aggroUI(el), here = () => document.body.contains(el);
      const tick = () => { if (here()) API.aggro_view().then(v => { if (here()) { ui.show(v); setTimeout(tick, 250); } }).catch(() => setTimeout(tick, 2000)); };
      const set = o => { $('#agon').checked = o.on; $('#agop').value = o.opacity; $('#agopv').textContent = o.opacity + '%'; ui.prefs(o); };
      const demo = barPreview($('#agdemo'), aggroUI, here), all = o => { set(o); demo(o); };
      API.panel_settings('aggro').then(o => { all(o); barPicker($('#agbars'), o, (k, v) => API.panel_pref('aggro', k, v).then(all)); });
      $('#agon').onchange = e => API.panel_pref('aggro', 'on', e.target.checked).then(set);
      $('#agop').oninput = e => { $('#agopv').textContent = e.target.value + '%'; };
      $('#agop').onchange = e => API.panel_pref('aggro', 'opacity', +e.target.value);
      tick();
    });
    return page(`<h1>Aggro Window</h1>
      <div class="wlhead"><label><input type="checkbox" id="agon"> Show Over the Game</label>
      <label>Opacity <input type="range" id="agop" min="20" max="100" step="5"> <b id="agopv"></b></label></div>
      <div class="bp-cols"><div><div class="dm-page" id="agbox"></div><div class="bp-page" id="agbars"></div></div>
        <div class="bp-demo"><div class="bp-t">Preview</div><div class="dm-page" id="agdemo"></div></div></div>`);
  };
}
