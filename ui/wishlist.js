'use strict';
// ======================================================================
// Wishlist: items you want (copies, upgrade level) and the materials still missing, counted from the running game
// (Live). Plan: core/wishlist.py. Also the Live button of the top bar.
// ======================================================================
const WL = {list: [], ids: null, timer: null, hide: false, last: null, open: new Set()};
const WL_PATHS = [['base', 'Normal'], ['Fire', 'Fire'], ['Water', 'Water'], ['Wind', 'Wind'], ['Earth', 'Earth']];
const PATHS_ = WL_PATHS;
// a mixed upgrade: one box per level, painted with a path (pick one, then click or drag over the levels)
const PCOL = {base: '#6b7385', Fire: '#e0644f', Water: '#4f8fe0', Wind: '#4fbf7a', Earth: '#c99a4a'};
let BRUSH = 'Fire', PAINT = null;
function pathStrip(w, attrs) {
  if (w.path !== 'mixed' || !w.lv) return '';
  const ps = w.paths || [];
  const runs = [];
  for (let l = 1; l <= w.lv; l++) {
    const p = ps[l - 1] || 'base', r = runs[runs.length - 1];
    if (r && r[0] === p) r[2] = l; else runs.push([p, l, l]);
  }
  const lab = p => (PATHS_.find(x => x[0] === p) || [p, p])[1];
  return `<div class="pstrip" ${attrs}><div class="pbr">${PATHS_.map(([k, l]) => `<button class="pb${k === BRUSH ? ' on' : ''}" data-brush="${k}" style="--pc:${PCOL[k]}">${l}</button>`).join('')}<span class="sub">Pick one, then click or drag over the levels (click a level again to set it back to Normal)</span></div>` +
    `<div class="pcells">${Array.from({length: w.lv}, (_, i) => `<span class="pc" data-lv="${i + 1}" style="--pc:${PCOL[ps[i] || 'base']}" title="+${i + 1}: ${lab(ps[i] || 'base')}">${i + 1}</span>`).join('')}</div>` +
    `<div class="sub">${runs.map(([p, a, b]) => `${lab(p)} +${a}${b > a ? '–+' + b : ''}`).join(' · ')}</div></div>`;
}
function stripDown(e, list, save) {
  const br = e.target.closest('[data-brush]');
  if (br) { BRUSH = br.dataset.brush; br.parentElement.querySelectorAll('[data-brush]').forEach(b => b.classList.toggle('on', b === br)); e.preventDefault(); return true; }
  const c = e.target.closest('.pc');
  if (!c) return false;
  const st = c.closest('.pstrip'), w = list[+st.dataset.i];
  if (!w) return false;
  e.preventDefault();
  PAINT = {w, save};
  w.paths = w.paths || [];
  while (w.paths.length < w.lv) w.paths.push('base');
  // a level that already has the picked path goes back to Normal (and so does the rest of that drag)
  const put = BRUSH !== 'base' && w.paths[+c.dataset.lv - 1] === BRUSH ? 'base' : BRUSH;
  const paint = cell => { const l = +cell.dataset.lv; w.paths[l - 1] = put; cell.style.setProperty('--pc', PCOL[put]); cell.title = '+' + l + ': ' + (PATHS_.find(x => x[0] === put) || [put, put])[1]; };
  paint(c);
  const over = ev => { const x = ev.target.closest('.pc'); if (x && x.closest('.pstrip') === st) paint(x); };
  const up = () => { document.removeEventListener('mouseover', over); document.removeEventListener('mouseup', up); PAINT = null; save(); };
  document.addEventListener('mouseover', over);
  document.addEventListener('mouseup', up);
  return true;
}

const LIVE_TXT = {
  off: ['off', 'Live Is Off', 'Turn Live on (top bar) to count what you own from the running game.'],
  no_rpcs3: ['off', 'RPCS3 Is Not Running', 'Owned counts appear when the game runs in RPCS3.'],
  no_game: ['warn', 'Game Not Running', 'RPCS3 is open, but White Knight Chronicles II is not running. The US (BLUS30784, update 1.01), European (BCES01085, update 1.01) and Japanese (BCJS30042, update 1.15) versions can be read.'],
  no_access: ['warn', 'Cannot Read RPCS3', 'RPCS3 runs as administrator, so Windows does not let this app read it. Start RPCS3 normally, or start this app as administrator too.'],
  not_chosen: ['warn', 'Another Version Is Running', 'RPCS3 runs {detail}, not the version open in this app. Change the version in the top bar to read it.'],
  other_version: ['warn', 'Version Not Supported', 'RPCS3 runs another version of the game ({detail}). The US (BLUS30784, update 1.01), European (BCES01085, update 1.01) and Japanese (BCJS30042, update 1.15) versions can be read.'],
  no_save: ['warn', 'Waiting for a Save', 'Load your save to count what you own.'],
  unsupported: ['off', 'Not Available', 'Reading the game works only on Windows.'],
  error: ['warn', 'Reading Failed', 'Trying again…'],
  ok: ['', 'Reading the Game', 'Owned counts are live: bag and every character, equipped or not.'],
};

// ---------- Live button (top bar): on / off, with a light ----------
const LIVE = {on: true, state: 'off'};
function liveButton() {
  const b = $('#livebtn');
  if (!b) return;
  const [dot, title, text] = LIVE.on ? LIVE_TXT[LIVE.state] || LIVE_TXT.error : LIVE_TXT.off;
  b.innerHTML = `<span class="dot ${LIVE.on ? dot : 'off'}"></span> Live`;
  b.title = `${title}. ${text} Click to turn Live ${LIVE.on ? 'off' : 'on'}.`;
  b.classList.toggle('on', LIVE.on);
}
function livePing() {
  if (!API || !LIVE.on) return;
  API.live_inventory().then(r => { LIVE.state = r.state; liveButton(); }).catch(() => {});
}
function liveInit() {
  const b = $('#livebtn');
  if (!b || !API || LIVE.init) return;
  LIVE.init = true;
  API.overlay_settings().then(o => { LIVE.on = o.live; liveButton(); livePing(); });
  b.onclick = () => API.set_live(!LIVE.on).then(o => { LIVE.on = o.live; LIVE.state = 'off'; liveButton(); livePing(); if (location.hash.startsWith('#/wishlist')) wlTick(); });
  setInterval(livePing, 3000);
}
liveButton();
if (API) liveInit(); else window.addEventListener('pywebviewready', () => setTimeout(liveInit, 300));

// ---------- page ----------
function wlSave() { return API.set_wishlist(WL.list).then(l => { WL.list = l; wlTick(); }); }

// equipment: start from one of your own copies (its upgrade level) instead of a new one. The choice is kept by the
// copy's list and number there (core/wishlist.pick_base), so it is found again after the game or the app restarts.
function wlFromSel(w, attrs) {
  if (!w.eq || !w.maxlv) return '';
  const bs = w.bases || [], cs = [...(w.copies || [])];
  bs.forEach(b => { if (b && !cs.some(c => c.at === b.at && c.sn === b.sn)) cs.push({lv: b.lv, at: b.at, sn: b.sn, gone: !b.found}); });
  if (!cs.length) return '';
  // one choice per copy, for as many copies as you own (the others are new)
  const m = Math.min(w.n, Math.max(cs.length, bs.length));
  const same = (c, b) => b && c.at === b.at && c.sn === b.sn;
  let h = '';
  for (let j = 0; j < m; j++) {
    const b = bs[j];
    const used = c => bs.some((o, k) => k !== j && same(c, o));
    h += `<label title="Count the materials from one of your own copies (its current upgrade level) instead of a new one">${w.n > 1 ? `Copy ${j + 1} From` : 'Start From'} <select ${attrs} data-k="base" data-j="${j}">` +
      `<option value=""${b ? '' : ' selected'}>New Copy</option>` +
      cs.map(c => `<option value="${esc(JSON.stringify({lv: c.lv, at: c.at, sn: c.sn}))}"${same(c, b) ? ' selected' : ''}${used(c) ? ' disabled' : ''}>Your +${c.lv} (${esc(c.at || '?')})${c.gone ? ' — not found' : same(c, b) && b.found === 2 ? ' — check' : ''}</option>`).join('') + '</select></label>';
    if (b && b.found === 2) h += `<span style="color:var(--gold)">Copy ${j + 1}: your +${b.was.lv} (${esc(b.was.at)}) is not where it was: using this one. Change it if it is another.</span>`;
  }
  return h;
}

document.addEventListener('mousedown', e => {
  if (!e.target.closest('#wlrows .pstrip')) return;
  stripDown(e, WL.list, () => { $('#wlrows').dataset.sig = ''; wlSave(); });
});

function wlRows(v) {
  if (!WL.list.length) return '<p class="sub">Nothing here yet. Search for an item above, or use “Add to Wishlist” on an item page.</p>';
  return `<div class="wlrows">${v.wishes.map((w, i) => {
    const lvSel = w.maxlv ? `<label>Upgrade <select data-wl="${i}" data-k="lv">${Array.from({length: w.maxlv + 1}, (_, l) => `<option value="${l}"${l === w.lv ? ' selected' : ''}>+${l}</option>`).join('')}</select></label>
      <label>Path <select data-wl="${i}" data-k="path">${WL_PATHS.map(([k, l]) => `<option value="${k}"${k === w.path ? ' selected' : ''}>${l}</option>`).join('')}<option value="mixed"${w.path === 'mixed' ? ' selected' : ''}>Mixed (Per Level)</option></select></label>${pathStrip(w, `data-i="${i}"`)}` : '';
    const craft = w.canCraft && !w.eq ? `<label title="Count the materials to craft it instead of the item itself"><input type="checkbox" data-wl="${i}" data-k="craft"${w.craft ? ' checked' : ''}> Craft</label>` : '';
    return `<div class="wlrow" data-dg="wishes" data-dk="${i}"><div class="wln"><button class="wltog${WL.open.has(String(i)) ? ' on' : ''}" data-wltog="${i}" title="Show what it needs">${icon('chev', 'currentColor')}</button>${ilink(w.id)}${w.lv ? plus(w.lv) : ''}</div>
      <div class="wlc"><label>${w.eq || w.craft ? 'Copies' : 'Goal'} <input type="number" min="1" max="999" value="${w.n}" data-wl="${i}" data-k="n"></label>${lvSel}${wlFromSel(w, `data-wl="${i}"`)}${craft}</div>
      <div class="wlr" id="wlr${i}"></div><button class="hb" data-wldel="${i}" title="Remove">✕</button>
      <div class="wltree" id="wlt${i}"${WL.open.has(String(i)) ? '' : ' hidden'}></div></div>`;
  }).join('')}</div>`;
}

function wlReady(v) {
  v.wishes.forEach((w, i) => {
    const e = document.getElementById('wlr' + i);
    if (!e) return;
    const done = w.ready >= w.n;
    e.innerHTML = `<span class="pill ${done ? 'ok' : ''}" title="${w.eq || w.craft ? 'Copies you can finish now with what you own' : 'How many you own'}">${done ? 'Ready ' : ''}${fmtN(Math.min(w.ready, w.n))} / ${fmtN(w.n)}</span>`;
  });
}

// the tree under a wish: its materials, then each piece of equipment it needs with that piece's own materials
const WL_SRC = {own: f => `You Have It${f ? ` (+${f})` : ''}`, enhance: f => `Upgrade Yours From +${f}`, craft: () => 'Craft', buy: () => 'Not Craftable: Buy or Find, Then Upgrade'};
const WL_SUM = {own: 'Already Owned', enhance: 'to Upgrade From Yours', craft: 'to Craft', buy: 'to Buy or Find, Then Upgrade'};
function wlTree(t, path) {
  const mats = t.mats.map(m => `<div class="wtm${m.have < m.need ? ' short' : ' got'}" data-dg="${esc(t.key)}#m" data-dk="${esc(m.id)}">${ilink(m.id)}<span class="q"><b>${fmtN(Math.min(m.have, m.need))}</b> / ${fmtN(m.need)}</span></div>`).join('');
  const kids = t.kids.map((k, j) => {
    const p = path + '/' + k.ck, more = k.mats.length || k.kids.length, open = WL.open.has(p);
    return `<div class="wtk" data-dg="${esc(t.key)}#k" data-dk="${esc(k.ck)}"><div class="wth">${more ? `<button class="wltog${open ? ' on' : ''}" data-wltog="${p}" title="Show what it needs">${icon('chev', 'currentColor')}</button>` : '<span class="wltsp"></span>'}${
      k.count > 1 && k.have == null ? `<span class="sub">${k.count} ×</span> ` : ''}${ilink(k.id)}${k.lv ? plus(k.lv) : ''}<span class="pill${k.src === 'own' ? ' ok' : ''}">${
      k.have != null ? `${k.have} / ${k.count}${k.have < k.count ? ' · Craft ' + (k.count - k.have) : ''}` : esc(WL_SRC[k.src]?.(k.frm) || '')}</span></div>${
      more && open ? `<div class="wtb">${wlTree(k, p)}</div>` : ''}</div>`;
  }).join('');
  return mats + kids;
}
function wlTrees(v) {
  v.wishes.forEach((w, i) => {
    const e = document.getElementById('wlt' + i);
    if (!e || e.hidden) return;
    const src = Object.entries(w.tree.src || {}).map(([k, n]) => `${n} ${WL_SUM[k] || k}`).join(' · ');
    const bs = (w.bases || []).filter(Boolean), nb = bs.length;
    const from = nb ? `<div class="wtown"><span class="pill${bs.every(b => b.found === 1 || !b.at) ? ' ok' : ''}">Starting From Your ${bs.map(b => '+' + b.lv).join(', ')}</span> <span class="sub">${
      bs.map(b => esc(b.at || '') + (b.found === 0 && WL.last?.state === 'ok' ? ' (not found in the game now: counted from +' + b.lv + ')' : '') +
        (b.found === 2 ? ` (your +${b.was.lv} from ${esc(b.was.at)} is not where it was: this is the highest copy at that level or above; change it in Start From if it is another)` : '')).join(', ')}${
      w.n > nb ? `; the other ${w.n - nb} ${w.n - nb > 1 ? 'copies are' : 'copy is'} new` : ''}.</span></div>` : '';
    const b = nb;
    const own = w.owned?.length ? `<div class="wtown"><span class="pill ok">You ${b ? 'Also ' : 'Already '}Have ${w.owned.length}</span> <span class="sub">${
      w.owned.map(l => `+${l}`).join(', ')} — not counted${b ? '' : `: the list below is for ${w.n > 1 ? 'new copies' : 'a new one'}`}. Pick one in Start From to count from it.</span></div>` : '';
    e.innerHTML = from + own + (src ? `<div class="wtsrc sub">${esc(src)}</div>` : '') + (wlTree(w.tree, String(i)) || '<div class="sub">Nothing more is needed.</div>');
  });
}

function wlMats(v) {
  const rows = v.mats.filter(m => !WL.hide || m.miss);
  if (!v.mats.length) return '';
  return `<table><thead><tr><th>Material</th><th class="n">Have</th><th class="n">Need</th><th class="n">Missing</th></tr></thead><tbody>${rows.map(m =>
    `<tr class="${m.miss ? '' : 'done'}" data-dg="total" data-dk="${esc(m.ck)}"><td>${ilink(m.id)}${m.lv ? plus(m.lv) : ''}${m.buy ? ' <span class="sub">(Not Craftable: Buy or Find)</span>' : ''}</td><td class="n">${fmtN(m.have)}</td><td class="n">${fmtN(m.need)}</td><td class="n">${m.miss ? `<b class="miss">${fmtN(m.miss)}</b>` : '✓'}</td></tr>`).join('')}</tbody></table>`;
}

function wlStatus(v) {
  const [dot, title, text] = LIVE_TXT[v.state] || LIVE_TXT.error;
  return `<div class="lvstat"><span class="dot ${dot}"></span><b>${esc(title)}</b><span class="sub">${esc(text.replace('{detail}', v.detail || '?'))}</span></div>`;
}

function wlTick() {
  if (!location.hash.startsWith('#/wishlist')) { clearInterval(WL.timer); WL.timer = null; return; }
  if (DRAG.on) return;
  API.wishlist_view().then(v => {
    WL.last = v;
    if ($('#wlstat')) $('#wlstat').innerHTML = wlStatus(v);
    const sig = JSON.stringify([WL.list, v.wishes.map(w => w.copies)]);
    if ($('#wlrows') && $('#wlrows').dataset.sig !== sig) {
      $('#wlrows').innerHTML = wlRows(v);
      $('#wlrows').dataset.sig = sig;
    }
    wlReady(v);
    wlTrees(v);
    if ($('#wlmats')) $('#wlmats').innerHTML = wlMats(v);
  }).catch(e => console.error(e));
}

// the item page's button shows whether the item is in the wishlist
function wlButton(b) {
  const on = WL.list.some(w => w.id === b.dataset.wlitem);
  b.classList.toggle('on', on);
  b.innerHTML = `${icon('star', 'currentColor')} ${on ? 'In Wishlist' : 'Add to Wishlist'}`;
  b.title = on ? 'Click to take it out of the wishlist' : 'Add this item to the wishlist';
}
function wlButtons() {
  const bs = document.querySelectorAll('[data-wlitem]');
  if (bs.length && API) API.get_wishlist().then(l => { WL.list = l; bs.forEach(wlButton); });
}
addEventListener('hashchange', () => setTimeout(wlButtons, 50));

function wlAdd(id) {
  const it = I(id), eq = it?.g === 'Equipment';
  const craft = !eq && it?.g !== 'Materials' && !!X.madeBy?.[id];
  if (!WL.list.some(w => w.id === id && !eq)) WL.list.push({id, n: 1, lv: 0, path: 'base', craft});
  return wlSave();
}

function wlSearch(q) {
  const box = $('#wlres');
  if (!box) return;
  q = q.trim().toLowerCase();
  if (!q || !WL.ids) { box.innerHTML = ''; box.hidden = true; return; }
  const hits = WL.ids.filter(id => iname(id).toLowerCase().includes(q)).slice(0, 40);
  box.hidden = false;
  box.innerHTML = hits.length ? hits.map(id => `<a data-wladd="${id}">${iimg(id)}<span>${esc(iname(id))}</span><small>${esc(I(id)?.c || '')}</small></a>`).join('')
    : '<div class="sub" style="padding:8px 10px">No item that can be crafted, enhanced or used as material.</div>';
}

P.wishlist = () => {
  crumbs([['Overlays', '#/'], ['Wishlist', '#/wishlist']]);
  if (!WL.ids) API.wishlist_items().then(ids => { WL.ids = ids; });
  API.get_wishlist().then(l => { WL.list = l; if ($('#wlrows')) $('#wlrows').dataset.sig = ''; wlTick(); });
  API.overlay_settings().then(o => { const c = $('#wlov'); if (c) c.checked = o.on; if ($('#wlop')) { $('#wlop').value = o.opacity; $('#wlopv').textContent = o.opacity + '%'; } });
  if (!WL.timer) WL.timer = setInterval(wlTick, 2000);
  return page(`<h1>Wishlist</h1>
    <p class="sub">Add what you want to make — how many copies and up to which upgrade level — and loose materials you want to collect.
    The missing materials are counted from the running game (Live) and shown in the overlay while you play.</p>
    <div id="wlstat">${wlStatus(WL.last || {state: LIVE.on ? LIVE.state : 'off'})}</div>
    <div class="wladd"><input id="wlq" placeholder="Add an item: weapon, armor, Artifact, Georama part or material…" autocomplete="off"><div class="wlres" id="wlres" hidden></div></div>
    <div id="wlrows" data-sig=""></div>
    <div class="wlhead"><h2>Materials</h2><label><input type="checkbox" id="wlhide"${WL.hide ? ' checked' : ''}> Hide Complete</label>
    <label title="A small window in the corner of the screen with the missing materials. It appears while the game runs in RPCS3 (or only while RPCS3 is the active window: overlay settings). Its + button adds items without opening the app."><input type="checkbox" id="wlov"> Show Overlay</label>
    <label title="How solid the overlay is: lower lets you see the game through it">Overlay Opacity <input type="range" id="wlop" min="20" max="100" step="5"> <b id="wlopv"></b></label></div>
    <div class="tbl" id="wlmats"></div>
    <p class="note">Crafted equipment is counted as starting at +0, and equipment you own is upgraded from its current level (highest first).
    Element paths use the element material at every level. When an item has more than one recipe, the first one is used.</p>`);
};

document.addEventListener('input', ev => { if (ev.target.id === 'wlq') wlSearch(ev.target.value); if (ev.target.id === 'wlop') $('#wlopv').textContent = ev.target.value + '%'; });
document.addEventListener('change', ev => {
  const t = ev.target;
  if (t.id === 'wlhide') { WL.hide = t.checked; if (WL.last) $('#wlmats').innerHTML = wlMats(WL.last); return; }
  if (t.id === 'wlov') { API.set_overlay(t.checked); return; }
  if (t.id === 'wlop') { API.set_overlay_opacity(+t.value); return; }
  if (t.dataset.wl === undefined) return;
  const w = WL.list[+t.dataset.wl], k = t.dataset.k;
  if (!w) return;
  if (k === 'path' && t.value === 'mixed' && w.path !== 'mixed') w.paths = Array(w.lv || 1).fill(w.path || 'base');
  if (k === 'lv' && w.path === 'mixed') { const ps = w.paths || []; w.paths = Array.from({length: Math.max(1, +t.value || 0)}, (_, i) => ps[i] || ps[ps.length - 1] || 'base'); }
  if (k === 'base') {
    const bs = w.bases ? [...w.bases] : w.base ? [w.base] : [], j = +t.dataset.j || 0;
    while (bs.length <= j) bs.push(null);
    bs[j] = t.value ? JSON.parse(t.value) : null;
    while (bs.length && !bs[bs.length - 1]) bs.pop();
    delete w.base;
    if (bs.length) w.bases = bs; else delete w.bases;
  }
  else w[k] = k === 'craft' ? t.checked : k === 'path' ? t.value : Math.max(k === 'n' ? 1 : 0, +t.value || 0);
  $('#wlrows').dataset.sig = '';
  wlSave();
});
document.addEventListener('click', ev => {
  const a = ev.target.closest('[data-wladd]');
  if (a) { $('#wlq').value = ''; wlSearch(''); $('#wlrows').dataset.sig = ''; wlAdd(a.dataset.wladd); return; }
  const tg = ev.target.closest('[data-wltog]');
  if (tg) { const k = tg.dataset.wltog; WL.open.has(k) ? WL.open.delete(k) : WL.open.add(k);
    tg.classList.toggle('on', WL.open.has(k)); if (!k.includes('/')) $('#wlt' + k).hidden = !WL.open.has(k);
    if (WL.last) wlTrees(WL.last); return; }
  const d = ev.target.closest('[data-wldel]');
  if (d) { WL.list.splice(+d.dataset.wldel, 1); WL.open.clear(); $('#wlrows').dataset.sig = ''; wlSave(); return; }
  const b = ev.target.closest('[data-wlitem]');
  if (b) {
    // the item page's button: adds the item, or takes it out again when it is already in the wishlist
    const id = b.dataset.wlitem;
    API.get_wishlist().then(l => {
      WL.list = l;
      if (l.some(w => w.id === id)) { WL.list = l.filter(w => w.id !== id); return API.set_wishlist(WL.list).then(x => { WL.list = x; }); }
      return wlAdd(id);
    }).then(() => wlButton(b));
  }
  if (!ev.target.closest('.wladd') && $('#wlres')) $('#wlres').hidden = true;
});

// ---------- drag to reorder: wishlist items, each list inside a tree, and the materials list ----------
// Rows carry data-dg (their list) and data-dk (their key); a row moves only among rows of its own list.
const DRAG = {on: false};
function dragRows(onDrop) {
  document.addEventListener('dragstart', e => { if (e.target.closest?.('[data-dg]')) e.preventDefault(); });
  document.addEventListener('mousedown', ev => {
    const el = ev.target.closest('[data-dg]');
    if (!el || ev.button || ev.target.closest('input,select,button,textarea,label')) return;
    const g = el.dataset.dg, y0 = ev.clientY;
    let moved = false;
    const move = e => {
      if (!moved && Math.abs(e.clientY - y0) < 6) return;
      if (!moved) { moved = DRAG.on = true; el.classList.add('dragging'); document.body.classList.add('dragging'); }
      e.preventDefault();
      const over = document.elementFromPoint(e.clientX, e.clientY)?.closest(`[data-dg="${CSS.escape(g)}"]`);
      if (over && over !== el && over.parentElement === el.parentElement) {
        const r = over.getBoundingClientRect();
        over.parentElement.insertBefore(el, e.clientY > r.top + r.height / 2 ? over.nextSibling : over);
      }
    };
    const up = () => {
      document.removeEventListener('mousemove', move);
      document.removeEventListener('mouseup', up);
      if (!moved) return;
      el.classList.remove('dragging'); document.body.classList.remove('dragging');
      // a drag is not a click: keep the link under the mouse from opening
      document.addEventListener('click', e => { e.preventDefault(); e.stopPropagation(); }, {capture: true, once: true});
      setTimeout(() => { DRAG.on = false; });
      onDrop(g, [...document.querySelectorAll(`[data-dg="${CSS.escape(g)}"]`)].map(x => x.dataset.dk));
    };
    document.addEventListener('mousemove', move);
    document.addEventListener('mouseup', up);
  });
}
dragRows((g, keys) => {
  if (!location.hash.startsWith('#/wishlist')) return;
  if (g === 'wishes') {
    const old = keys.map(Number), map = new Map(old.map((o, n) => [String(o), String(n)]));
    WL.list = old.map(o => WL.list[o]);
    WL.open = new Set([...WL.open].map(k => { const [a, ...r] = k.split('/'); return [map.get(a) ?? a, ...r].join('/'); }));
    $('#wlrows').dataset.sig = '';
    wlSave();
  } else {
    API.set_order(g, keys).then(() => wlTick());
  }
});
