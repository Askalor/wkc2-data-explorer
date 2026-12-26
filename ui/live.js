'use strict';
// ======================================================================
// Live Inventory (Items): the player's items read from RPCS3's memory while the game runs (read only).
// Python side: core/live.py. Memory map: docs/FORMATS.md → Save file → In memory.
// ======================================================================
const LV = {timer: null, last: null, sig: '', places: ''};
const LV_MSG = {
  off: ['off', 'Live Is Off', 'Turn Live on in the top bar to read the game.'],
  unsupported: ['off', 'Not Available', 'Live reading works only on Windows.'],
  no_rpcs3: ['off', 'RPCS3 Is Not Running', 'Open RPCS3 and start White Knight Chronicles II.'],
  no_game: ['warn', 'Game Not Running', 'RPCS3 is open, but White Knight Chronicles II is not running. The US (BLUS30784, update 1.01), European (BCES01085, update 1.01) and Japanese (BCJS30042, update 1.15) versions can be read.'],
  no_access: ['warn', 'Cannot Read RPCS3', 'RPCS3 runs as administrator, so Windows does not let this app read it. Start RPCS3 normally, or start this app as administrator too.'],
  not_chosen: ['warn', 'Another Version Is Running', 'RPCS3 runs {detail}, not the version open in this app. Change the version in the top bar to read it.'],
  other_version: ['warn', 'Version Not Supported', 'RPCS3 runs another version of the game ({detail}). The US (BLUS30784, update 1.01), European (BCES01085, update 1.01) and Japanese (BCJS30042, update 1.15) versions can be read.'],
  no_save: ['warn', 'Waiting for a Save', 'The game is running. Load your save to see your items.'],
  error: ['warn', 'Reading Failed', 'Something went wrong while reading the game. Trying again…'],
};

// one row per item and upgrade level, with every place that holds it
function lvRows(items) {
  const m = new Map();
  for (const it of items) {
    const k = it.id + '+' + it.up;
    const r = m.get(k) || {id: it.id, up: it.up, n: 0, at: new Map()};
    r.n += it.n;
    r.at.set(it.at, (r.at.get(it.at) || 0) + it.n);
    m.set(k, r);
  }
  return [...m.values()].map(r => Object.assign(r, {name: iname(r.id), cat: I(r.id)?.c || ''}));
}

function lvStatus(r) {
  const [dot, title, text] = r.state === 'ok'
    ? ['', 'Reading the Game', `Updated ${new Date().toLocaleTimeString('en-GB')} · Read Only: Nothing in the Game Is Changed`]
    : LV_MSG[r.state] || LV_MSG.error;
    return `<div class="lvstat"><span class="dot ${dot}"></span><b>${esc(title)}</b><span class="sub">${esc(text.replace('{detail}', r.detail || '?'))}</span></div>`;
}

function lvBody(r) {
  if (r.state !== 'ok') return '';
  const rows = lvRows(r.items);
  const per = {};
  for (const it of r.items) per[it.at] = (per[it.at] || 0) + 1;
  const cards = r.places.map(p => `<div class="lvcard"><small>${esc(p)}</small><b>${fmtN(per[p] || 0)}</b></div>`).join('');
  const cols = [
    {l: 'Item', v: r => r.name, s: r => r.name + ' ' + r.cat, h: r => ilink(r.id)},
    {l: 'Type', v: r => r.cat, h: r => `<span class="sub">${esc(r.cat)}</span>`},
    {l: 'Upgrade', n: 1, v: r => r.up, h: r => r.up ? `+${r.up}` : ''},
    {l: 'Quantity', n: 1, v: r => r.n, h: r => fmtN(r.n)},
    {l: 'Where', v: r => [...r.at.keys()].join(' '), h: r => [...r.at].map(([p, n]) => `${esc(p)}${n > 1 ? ` <span class="sub">×${n}</span>` : ''}`).join('<span class="msep">·</span>')},
  ];
  const filter = {opts: [['', 'All Places'], ...r.places.map(p => [p, p])], fn: (row, f) => row.at.has(f)};
  return `<div class="lvcards">${cards}</div>` +
    table('live', cols, rows, {filter, ph: 'Filter items…', sort: 1, keep: true, limit: 500});
}

function lvTick() {
  if (!location.hash.startsWith('#/tools/live')) { clearInterval(LV.timer); LV.timer = null; return; }
  API.live_inventory().then(r => {
    if (!location.hash.startsWith('#/tools/live')) return;
    LV.last = r;
    const st = $('#lvstatus');
    if (st) st.innerHTML = lvStatus(r);
    const sig = r.state === 'ok' ? JSON.stringify(r.items) : r.state;
    if (sig === LV.sig) return;
    LV.sig = sig;
    const places = r.state === 'ok' ? r.places.join('|') : '';
    const body = $('#lvbody');
    if (!body) return;
    // same places: refresh only the numbers, so the filter text and the scroll stay as they are
    if (r.state === 'ok' && places === LV.places && TB.live && $('#tb-live')) {
      TB.live.rows = lvRows(r.items);
      TB.live.rows.forEach(x => { x._s = TB.live.cols.map(c => c.s ? c.s(x) : (c.v ? c.v(x) : '')).join(' ').toLowerCase(); });
      const per = {};
      for (const it of r.items) per[it.at] = (per[it.at] || 0) + 1;
      document.querySelectorAll('.lvcard').forEach((c, i) => { c.querySelector('b').textContent = fmtN(per[r.places[i]] || 0); });
      $('#tb-live').innerHTML = tableBody('live');
    } else {
      LV.places = places;
      body.innerHTML = lvBody(r);
    }
  }).catch(e => console.error(e));
}

P.live = () => {
  crumbs([['Items', '#/'], ['Live Inventory', '#/tools/live']]);
  LV.sig = ''; LV.places = '';
  if (!LV.timer) LV.timer = setInterval(lvTick, 2000);
  setTimeout(lvTick);
  return page(`<h1>Live Inventory</h1>
    <p class="sub">Your items, read from RPCS3's memory while the game runs: Item Storage, Equipment Storage, Key Items,
    Artifacts and each character's own items, with the upgrade level of every weapon and armor piece. Updates every 2 seconds while Live is on.
    Only reads; nothing in the game or in your save is changed.</p>
    <div id="lvstatus">${lvStatus(LV.last || {state: 'no_rpcs3'})}</div>
    <div id="lvbody"></div>
    <p class="note">Works with White Knight Chronicles II (BLUS30784 v1.01, BCES01085 v1.01 or BCJS30042 v1.15) in RPCS3 on Windows. Online Items are not read yet.
    Character names come from a check against the game's Items menu, not from the game code ${PROV}.</p>`);
};

