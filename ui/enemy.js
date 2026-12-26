'use strict';
// ======================================================================
// Enemy: level, HP and body parts of the targeted enemy, read from the running game (core/foe.py).
// Used by its window over the game (enemy.html) and by its page in the app (Overlays → Enemy Window).
// ======================================================================
function enemyUI(el) {
  const E = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
  const N = v => Number(v).toLocaleString('en-US'), W = (a, b) => `width:${b ? Math.max(0, Math.min(100, 100 * a / b)) : 0}%`;
  const LOW = .25;                  // a bar blinks from here down
  const S = {parts: true, v: null, sig: ''};
  const draw = () => {
    const f = S.v?.foe, sig = JSON.stringify([f, S.parts]);
    if (sig === S.sig) return;
    S.sig = sig;
    // the same rows are kept while the enemy is the same, so the bars slide
    const rows = f && S.parts ? f.parts : [], shape = f && [f.id, f.mmp > 0, rows.map(p => [p.n, p.k, p.wait])].join('|');
    if (!f) el.innerHTML = '<div class="en"><div class="en-none">No Target</div></div>';
    else if (shape !== S.shape || !el.querySelector('.en-m')) {
      el.innerHTML = `<div class="en"><div class="en-m"><i></i><u></u><span>${E(f.name)} (Lv. ${f.lv})</span><b></b></div>` +
        (f.mmp ? '<div class="en-mp"><i></i></div>' : '') +
        (rows.length ? `<div class="en-l">${rows.map(p => `<div class="en-p ${p.k}${p.wait ? ' wait' : ''}"><i></i><span>${E(p.n)}</span><em>${p.k}</em><b></b></div>`).join('')}</div>` : '') + '</div>';
    }
    S.shape = shape;
    if (!f) return;
    el.querySelector('.en-m u').textContent = f.parts.length ? (S.parts ? '▾' : '▸') : '';
    el.querySelector('.en-m i').style.cssText = W(f.hp, f.max);
    el.querySelector('.en-m b').textContent = N(f.hp);
    el.querySelector('.en-m').classList.toggle('low', f.hp > 0 && f.hp <= f.max * LOW);
    if (f.mmp) el.querySelector('.en-mp i').style.cssText = W(f.mp, f.mmp);
    el.querySelectorAll('.en-p').forEach((r, i) => {
      r.classList.toggle('low', rows[i].hp > 0 && rows[i].hp <= rows[i].max * LOW);
      r.querySelector('i').style.cssText = W(rows[i].hp, rows[i].max);
      r.querySelector('b').textContent = N(rows[i].hp);
    });
  };
  el.addEventListener('click', e => {
    if (!e.target.closest('.en-m')) return;
    S.parts = !S.parts;
    window.pywebview?.api.panel_pref('enemy', 'parts', S.parts);
    draw();
    if (S.sized) S.sized();
  });
  return Object.assign(S, {
    every: 120,
    live: v => !!v.foe,
    prefs(o) { S.parts = o.parts; if (S.v) draw(); },
    show(v) { S.v = v; draw(); },
    height: () => el.firstChild ? el.firstChild.offsetHeight : 0,
  });
}

// ---------- page in the app ----------
if (typeof P !== 'undefined') {
  P.enemyWindow = () => {
    crumbs([['Overlays', '#/'], ['Enemy Window', '#/tools/enemy']]);
    setTimeout(() => {
      const el = $('#enbox');
      if (!el) return;
      const ui = enemyUI(el), here = () => document.body.contains(el);
      const tick = () => { if (here()) API.enemy_view().then(v => { if (here()) { ui.show(v); setTimeout(tick, 250); } }).catch(() => setTimeout(tick, 2000)); };
      const set = o => { $('#enon').checked = o.on; $('#enop').value = o.opacity; $('#enopv').textContent = o.opacity + '%'; ui.prefs(o); };
      API.panel_settings('enemy').then(set);
      $('#enon').onchange = e => API.panel_pref('enemy', 'on', e.target.checked).then(set);
      $('#enop').oninput = e => { $('#enopv').textContent = e.target.value + '%'; };
      $('#enop').onchange = e => API.panel_pref('enemy', 'opacity', +e.target.value);
      tick();
    });
    return page(`<h1>Enemy Window</h1>
      <div class="wlhead"><label><input type="checkbox" id="enon"> Show Over the Game</label>
      <label>Opacity <input type="range" id="enop" min="20" max="100" step="5"> <b id="enopv"></b></label></div>
      <div class="dm-page" id="enbox"></div>`);
  };
}
