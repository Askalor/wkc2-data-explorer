'use strict';
// ======================================================================
// Aggro: how much hate the targeted enemy has for each player, read from the running game (core/aggro.py).
// Used by its window over the game (aggro.html) and by its page in the app (Overlays → Aggro Window). Colors: DM_COL (meter.js).
// ======================================================================
function aggroUI(el) {
  const S = {v: null}, ROW = 2.25;          // height of a row, in em
  const draw = () => {
    const f = S.v?.foe;
    if (!f) { if (!el.querySelector('.ag-none')) el.innerHTML = '<div class="ag"><div class="ag-none">No Target</div></div>'; return; }
    if (!el.querySelector('.ag-l')) el.innerHTML = '<div class="ag"><div class="ag-n"></div><div class="ag-l"></div></div>';
    el.querySelector('.ag-n').textContent = `${f.name} (Lv. ${f.lv})`;
    const box = el.querySelector('.ag-l'), top = Math.max(1, ...f.rows.map(r => r.v)), old = new Map([...box.children].map(r => [r.dataset.id, r]));
    box.style.height = ROW * f.rows.length + 'em';
    f.rows.forEach((r, i) => {
      let p = old.get(r.id);
      old.delete(r.id);
      if (!p) {
        p = document.createElement('div');
        p.className = 'ag-p'; p.dataset.id = r.id;
        p.innerHTML = '<i></i><u></u><span></span><b></b>';
        box.append(p);
      }
      p.style.top = ROW * i + 'em';
      // the hate that falls slowly, then (lighter) the one that falls fast; one color while the parts are not known
      const col = DM_COL[r.c % DM_COL.length], one = r.p ?? r.v;
      p.querySelector('i').style.cssText = `width:${100 * one / top}%;background:${col}`;
      p.querySelector('u').style.cssText = `left:${100 * one / top}%;width:${100 * (r.v - one) / top}%;background-color:${col}`;
      p.querySelector('span').textContent = r.n;
      p.querySelector('b').textContent = r.v.toLocaleString('en-US');
    });
    old.forEach(p => p.remove());
  };
  return Object.assign(S, {
    every: 120,
    live: v => !!v.foe,
    show(v) { S.v = v; draw(); },
    height: () => el.firstChild ? el.firstChild.offsetHeight : 0,
  });
}

// ---------- page in the app ----------
if (typeof P !== 'undefined') {
  P.aggroWindow = () => {
    crumbs([['Overlays', '#/'], ['Aggro Window', '#/tools/aggro']]);
    setTimeout(() => {
      const el = $('#agbox');
      if (!el) return;
      const ui = aggroUI(el), here = () => document.body.contains(el);
      const tick = () => { if (here()) API.aggro_view().then(v => { if (here()) { ui.show(v); setTimeout(tick, 250); } }).catch(() => setTimeout(tick, 2000)); };
      const set = o => { $('#agon').checked = o.on; $('#agop').value = o.opacity; $('#agopv').textContent = o.opacity + '%'; };
      API.panel_settings('aggro').then(set);
      $('#agon').onchange = e => API.panel_pref('aggro', 'on', e.target.checked).then(set);
      $('#agop').oninput = e => { $('#agopv').textContent = e.target.value + '%'; };
      $('#agop').onchange = e => API.panel_pref('aggro', 'opacity', +e.target.value);
      tick();
    });
    return page(`<h1>Aggro Window</h1>
      <div class="wlhead"><label><input type="checkbox" id="agon"> Show Over the Game</label>
      <label>Opacity <input type="range" id="agop" min="20" max="100" step="5"> <b id="agopv"></b></label></div>
      <div class="dm-page" id="agbox"></div>`);
  };
}
