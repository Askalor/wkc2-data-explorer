'use strict';
// WKC2 Data Explorer — interface. Data comes from Python (window.pywebview.api), read from the game folder.
// Headings use Title Case.

let API = null, D = null;
// the website (web/web.js): only the Town Calculator, from exported data; names are text, not links to app pages
const WEB = !!window.WKC2_WEB;
const $ = s => document.querySelector(s);
const esc = s => String(s ?? '').replace(/[&<>"]/g, c => ({'&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;'}[c]));
// game text: \n becomes a line break; icon codes such as [ico_dsta12] become the game's own icon
// (read from the game textures; codes without an available icon are hidden)
const nl = s => esc(String(s ?? '').replace(/\\n/g, '\n')).replace(/\[(ico_[a-z0-9_]+)\]/gi, (m, k) =>
  D?.icons?.[k] ? `<img class="gi" src="${D.icons[k]}" alt="" title="${k}">` : '');
const lv = a => a[0] === a[1] ? `${a[0]}` : `${a[0]}–${a[1]}`;
const fmtW = w => String(Math.round(w * 100) / 100);
// a computed chance: one decimal, two below 1% (0.05%)
const fmtB = c => String(c >= 1 ? Math.round(c * 10) / 10 : c >= 0.01 ? Math.round(c * 100) / 100 : c > 0 ? '<0.01' : 0);
const fmtN = n => Number(n).toLocaleString('en-US');
const fmtSize = b => b > 1 << 30 ? (b / (1 << 30)).toFixed(2) + ' GB' : (b / (1 << 20)).toFixed(1) + ' MB';
const PROV = '<span class="pill prov" title="Likely interpretation, not yet confirmed in the game code">likely</span>';
// Georama stats (Flowers … Insects, Bugs … Lizards) with the game's icons; gathering items belong to stats 1-9
// through the Georama gathering tables (D.gcat). Items outside them (Pebble, quest items, monster parts) are "Other".
const statName = k => D.gstats?.[k - 1] || `Stat ${k}`;
const statIcon = k => D.icons?.['ico_dsta' + String(k - 1).padStart(2, '0')] || '';
const statImg = (k, cls = 'gi') => statIcon(k) ? `<img class="${cls}" src="${statIcon(k)}" alt="" title="${esc(statName(k))}">` : '';
const gcats = id => D.gcat?.[String(id).split('@')[0]] || [];
const gtype = id => { const c = gcats(id); return c.length ? c.map(k => `<span class="gt">${statImg(k)}${esc(statName(k))}</span>`).join(' ') : '<span class="sub">Other</span>'; };
// filter used by every gathering table: rows give their item with r => id
const gfilter = idOf => ({opts: [['', 'All Types'], ...[1, 2, 3, 4, 5, 6, 7, 8, 9].map(k => [String(k), statName(k)]), ['0', 'Other']],
  fn: (r, f) => f === '0' ? !gcats(idOf(r)).length : gcats(idOf(r)).includes(+f),
  icon: v => +v ? statImg(+v, 'ii') : ''});
// main type of a gathering point: the stat with the most weight among its items (items in several stats count little)
function spotType(g) {
  const sc = {};
  (g?.it || []).forEach(([id, w]) => { const c = gcats(id); c.forEach(k => { sc[k] = (sc[k] || 0) + (c.length === 1 ? w : w / 100); }); });
  const best = Object.entries(sc).sort((a, b) => b[1] - a[1])[0];
  return best ? +best[0] : 0;
}
const WEIGHT_NOTE = 'Drop weight = chance in % per draw; an enemy draws several times per kill (see the enemy page).';

// ======================================================================
// indexes
// ======================================================================
let X = {};
function buildIndex() {
  X = {cats: {}, dropBy: {}, gatherAt: {}, madeBy: {}, usedIn: {}, soldAt: {}, maps: {}, quests: {}};
  // "quests" that are not quests (story chapters, free roaming, lobbies) are shown as such instead of Quest
  (D.enemies || []).forEach(e => e.vars.forEach(v => v.places.forEach(p => { if (p.t === 'quest') p.t = qplace(p.q); })));
  // a shop at every Adventurer's Guild counter (Dahlia Exchange): one row per counter clerk, like other shops
  for (const [sid, sh] of Object.entries(D.shops || {})) sh.it.forEach(([id, cond, own]) => (sh.at ? sh.at.map(([map, npc]) => ({...sh, map: ['t04l', 't04r'].includes(map) ? 't04c' : map, npc})) : [sh])
    .forEach(s => (X.soldAt[id] ||= []).push({sid, sh: s, cond, own})));
  X.tradeOf = {}; (D.trades?.it || []).forEach(t => X.tradeOf[t[0]] = t);
  // items of the scripts (only of quests and chapters the game lists) and the pieces of the costumes
  const listed = c => c.startsWith('map_') || D.quests[c];
  X.given = {}; Object.entries(D.scripts?.given || {}).forEach(([i, l]) => { l = l.filter(v => listed(v[0]) && !(v[0] === 'qm1000' && (D.start?.[i] || []).some(x => x.startsWith('bag:')))); if (l.length) X.given[i] = l; });
  X.scriptUse = {}; Object.entries(D.scripts?.used || {}).forEach(([i, l]) => { l = l.filter(listed); if (l.length) X.scriptUse[i] = l; });
  X.wornBy = {}; Object.entries(D.costumes || {}).forEach(([c, l]) => l.forEach(i => { if (I(i)) (X.wornBy[i] ||= []).push(c); }));
  X.chestIn = {}; X.rewardOf = {}; X.appraisedFrom = {}; X.gift = new Set(D.gifts || []);
  (D.chests || []).forEach(([map, id, n, q, pct, run]) => (X.chestIn[id] ||= []).push({map, n, q, pct, run}));
  for (const [q, list] of Object.entries(D.rewards || {})) list.forEach(([id, w]) => (X.rewardOf[id] ||= []).push({q, w}));
  for (const [src, list] of Object.entries(D.appraise || {})) list.forEach(id => (X.appraisedFrom[id] ||= []).push(src));
  // materials used to enhance each item: one entry per (material, item, path) with the total from +1 to the limit
  X.upgradeUse = {};
  const ELEM_COL = {Fire: 2, Water: 3, Wind: 4, Earth: 5};
  for (const [iid, ups] of Object.entries(D.enhance || {})) {
    const armor = 'def' in (I(iid)?.st || {});
    const acc = {};
    const add = (m, q, lv, path) => {
      const k = m + '|' + path, a = (acc[k] ||= {mat: String(m), id: iid, path, total: 0, from: lv, to: lv});
      a.total += q; a.to = lv;
    };
    for (const [lv, need, , , , gq, tier] of ups) {
      need.forEach(([m, q]) => add(m, q, lv, ''));
      const t = D.enhance_tiers?.[tier];
      if (gq && t) {
        add(t[armor ? 1 : 0], gq, lv, '');
        for (const [el, col] of Object.entries(ELEM_COL)) add(t[col], gq, lv, el);
      }
    }
    Object.values(acc).forEach(a => (X.upgradeUse[a.mat] ||= []).push(a));
  }
  const GROUPS = ['Equipment', 'Consumables', 'Materials', 'Artifacts', 'Other'];
  for (const [id, it] of Object.entries(D.items)) {
    if (!it.n) continue;
    (X.cats[it.c] ||= {name: it.c, g: it.g, ids: []}).ids.push(id);
  }
  const ORDER = Object.keys(CAT_ICON);
  X.groups = GROUPS.map(g => ({g, cats: Object.values(X.cats).filter(c => c.g === g).sort((a, b) => ORDER.indexOf(a.name) - ORDER.indexOf(b.name))})).filter(x => x.cats.length);

  const mapI = m => (X.maps[m] ||= {code: m, enemies: [], quests: new Set(), gather: {}});
  const questI = q => (X.quests[q] ||= {code: q, maps: new Set(), enemies: [], gather: {}});
  // every named map, even without enemies or gathering (most towns), plus the quests played there
  for (const m of Object.keys(D.maps)) mapI(m);
  for (const [q, x] of Object.entries(D.quests)) (x.maps || []).forEach(m => { if (X.maps[m]) X.maps[m].quests.add(q); });
  for (const [sid, sh] of Object.entries(D.shops || {})) {
    if (sh.map) (mapI(sh.map).shops ||= []).push({sid, ...sh});
    // a shop shared by several counters (Dahlia Exchange): listed on each of their maps
    for (const [m, npc] of sh.at || []) (mapI(m).shops ||= []).push({sid, ...sh, npc});
  }
  D.enemies.forEach((e, ei) => e.vars.forEach((v, vi) => {
    const t = D.drops[v.drop];
    if (t) t.forEach(b => b.it.forEach(([id, w]) => (X.dropBy[id] ||= []).push({ei, vi, b, w})));
    v.places.forEach(p => {
      const m = mapI(p.map);
      if (p.t === 'field') m.enemies.push({ei, vi, p});
      if (p.q) { m.quests.add(p.q); const q = questI(p.q); q.maps.add(p.map); q.enemies.push({ei, vi, p}); }
    });
  }));
  X.gtab = {};
  D.gather.forEach(g => {
    if (g.id) X.gtab[g.map + '|' + g.id + '|' + (g.q || '')] = g;
    const m = mapI(g.map);
    const tgt = g.q ? questI(g.q).gather : m.gather;
    if (g.q) { m.quests.add(g.q); questI(g.q).maps.add(g.map); }
    // chance per gathering at a point using this table: weight / total weight (0x346a14)
    const tot = g.it.reduce((a, x) => a + x[1], 0), sum = {};
    g.it.forEach(([id, w]) => { sum[id] = (sum[id] || 0) + w; });
    g.it.forEach(([id, w]) => {
      const x = (tgt[id] ||= {n: 0, w: 0}); x.n++; x.w = Math.max(x.w, w);
      const c = g.seq || !tot ? 0 : 100 * sum[id] / tot;
      const arr = (X.gatherAt[id] ||= []);
      const k = g.map + '|' + (g.q || '');
      const ex = arr.find(a => a.k === k);
      if (ex) { ex.w = Math.max(ex.w, w); ex.c = Math.max(ex.c, c); } else arr.push({k, map: g.map, q: g.q, w, c});
    });
  });
  // maps without a name in world_map: use the most common "Area:" in that map's quest descriptions
  X.mapGuess = {};
  for (const m of Object.values(X.maps)) {
    if (D.maps[m.code]) continue;
    const votes = {};
    m.quests.forEach(q => { const a = /Area: ([^\\\n]+)/.exec(D.quests[q]?.info || D.quests[q]?.d || ''); if (a) votes[a[1].trim()] = (votes[a[1].trim()] || 0) + 1; });
    const best = Object.entries(votes).sort((a, b) => b[1] - a[1])[0];
    if (best) X.mapGuess[m.code] = best[0];
  }
  D.recipes.forEach((r, ri) => {
    (X.madeBy[r.out] ||= []).push(ri);
    r.mats.forEach(([id]) => (X.usedIn[id] ||= []).push(ri));
  });
}
const I = id => D.items[id];
const iname = id => (I(id) && (I(id).n || I(id).k)) || '#' + id;
// item type icon from the game (sheet mmico01); falls back to a simple line icon
const iimg = (id, cls = 'ii') => { const k = I(id)?.ic; return k && D.item_icons?.[k] ? `<img class="${cls}" src="${D.item_icons[k]}" alt="">` : ''; };
const iicon = id => iimg(id, 'big') || icon(CAT_ICON[I(id)?.c] || 'box');
const ilink = id => WEB ? `<span class="il">${iimg(id)}${esc(iname(id))}</span>` : `<a href="#/item/${id}" class="il">${iimg(id)}${esc(iname(id))}</a>`;
// recipe material: name, required upgrade level (+N) and quantity
const plus = n => n ? `<b class="plus">+${n}</b>` : '';
const MSEP = '<span class="csep">,</span>';   // comma between materials, with room before the next icon
const matlink = ([id, q, up]) => `${ilink(id)}${plus(up)}${q > 1 ? ' ×' + q : ''}`;
const mname = m => D.maps[m] || X.mapGuess?.[m] || m.toUpperCase();
const mlink = m => WEB ? esc(mname(m)) : `<a href="#/map/${m}">${esc(mname(m))}</a>`;
const qname = q => D.quests[q]?.t || q;
const qlink = q => `<a href="#/quest/${q}">${esc(qname(q))}</a> <span class="pill">${q}</span>${chapTag(q)}`;
// ---------- story chapters (D.story, read from the scripts of the story quests: core/gamedata.py story_chapters) ----------
// [first, last] chapter of a story quest (qm…) or of the time a Free Roaming map (qf…) is open; null for everything else
const chapOf = q => { const S = D.story, m = /^qm(\d+)$/.exec(q || ''), n = m ? Math.floor(m[1] / 1000) : 0; return !S || !D.quests[q] ? null : m ? (S.at[n] ? [n, n] : null) : S.ch[q] || null; };
const chapEnd = () => Math.max(...Object.keys(D.story.at));
const chapTxt = ([a, b]) => a === b ? `Chapter ${a}` : b === chapEnd() ? `Chapter ${a}+` : `Chapter ${a}–${b}`;
const chapTag = q => { const c = chapOf(q); return c ? ` <span class="pill chap" tabindex="0" data-chap="${q}">${chapTxt(c)}</span>` : ''; };
// the box of the tag, the same for story and Free Roaming: where the chapter starts and ends, its maps and enemy levels.
// Bosses are left out on purpose (spoilers). A tag of several chapters shows only the start and the end
function chapTip(q) {
  const S = D.story, [a, b] = chapOf(q), num = x => Math.floor(x.slice(2) / 1000), at = x => `${esc(qname(x))} <small>${x}</small>`;
  const row = (l, v) => v ? `<div><span>${l}</span><b>${v}</b></div>` : '';
  const line = (n, l0, l1) => { const x = S.at[n]; return x ? row(num(x) === n ? l0 : l1, at(x)) : ''; };
  let h = `<h4>${chapTxt([a, b])}</h4>` + line(a, 'Starts In', 'Starts After') + (line(b + 1, 'Ends Before', 'Ends With') || row('Ends With', 'End of the Story'));
  if (a === b) {
    const qs = Object.keys(D.quests).filter(x => /^qm\d+$/.test(x) && num(x) === a).sort((x, y) => x.slice(2) - y.slice(2));
    const maps = [...new Set(qs.flatMap(x => (D.quests[x].maps || []).filter(m => D.maps[m]).map(mname)))];
    const l = qs.flatMap(x => (X.quests[x]?.enemies || []).filter(e => e.p.t !== 'boss').flatMap(e => e.p.lv));
    h += row('Maps', esc(maps.join(', '))) + (l.length ? row('Enemy Level', lv([Math.min(...l), Math.max(...l)])) : '');
  }
  return h;
}
let CHAPEL = null;
function chapShow(t) {
  if (!t) { CHAPEL?.remove(); return; }
  CHAPEL ||= Object.assign(document.createElement('div'), {className: 'chaptip'});
  CHAPEL.innerHTML = chapTip(t.dataset.chap); document.body.appendChild(CHAPEL);
  const b = t.getBoundingClientRect(), h = CHAPEL.offsetHeight, w = CHAPEL.offsetWidth;
  CHAPEL.style.left = Math.max(8, Math.min(innerWidth - w - 8, b.left)) + 'px';
  CHAPEL.style.top = (b.bottom + 6 + h > innerHeight ? Math.max(8, b.top - h - 6) : b.bottom + 6) + 'px';
}
for (const [on, off] of [['mouseover', 'mouseout'], ['focusin', 'focusout']]) {
  document.addEventListener(on, e => { const t = e.target.closest?.('[data-chap]'); if (t) chapShow(t); });
  document.addEventListener(off, e => { if (e.target.closest?.('[data-chap]')) chapShow(null); });
}
addEventListener('hashchange', () => chapShow(null)); addEventListener('scroll', () => chapShow(null), true);
// the enemy's main drop table (the common table used in the most places); other tables are quest- or boss-specific
const mainVar = e => e._main !== undefined ? e._main : (e._main = [...e.vars].filter(v => v.drop)
  .sort((a, b) => (b.drop.startsWith('c:') - a.drop.startsWith('c:')) || b.places.filter(released).length - a.places.filter(released).length || b.places.length - a.places.length)[0] || null);
// a place of the released game: the field, or an entry players can open (not left-over test content)
const released = p => !p.q || isQuest(p.q) || qplace(p.q) !== 'quest';
// an enemy met only in entries that players cannot open
const foeReal = e => e.vars.some(v => v.places.some(released));
const unrelTag = '<span class="pill" title="In the files, but the game never offers it">Unreleased</span>';
const elink = (ei, vi) => { const e = D.enemies[ei], v = vi !== undefined ? e.vars[vi] : null;
  return `<a href="#/enemy/${ei}">${esc(e.n)}</a>` + (v && v !== mainVar(e) && v.drop ? ` <span class="pill" title="Uses its own drop table">${varLabel(v, v.places)}</span>` : ''); };
const TYPE_LABEL = {field: 'Field', quest: 'Quest', boss: 'Boss', story: 'Story', roam: 'Free Roaming', lobby: 'Lobby'};
// quest kind (quest_summary) -> place type: story chapters (qm…), the field at a point of the story (qf…), lobbies (ql…)
const qplace = q => { const k = D.quests[q]?.k; return k === 0 ? 'story' : k === 1 && q.startsWith('qf') ? 'roam' : k === 4 || k === 5 ? 'lobby' : 'quest'; };
const qshort = q => qplace(q) === 'quest' ? QTYPE[D.quests[q]?.k] || 'Quest' : TYPE_LABEL[qplace(q)];
const tpill = t => `<span class="pill ${t}">${TYPE_LABEL[t] || t}</span>`;

// ======================================================================
// model pictures in item lists: saved ones come from the settings folder; missing ones are drawn here,
// one at a time, from the item's 3D model, and saved for the next time
// ======================================================================
const THC = {}, THQ = [];
let thBusy = false;
const thumbCell = id => { const m = I(id)?.mdl; return m ? `<span class="th3" data-mdl="${esc(m)}">${THC[m] ? `<img src="${THC[m]}" alt="">` : iimg(id, 'big')}</span>` : `<span class="th3">${iimg(id, 'big')}</span>`; };
async function fillThumbs() {
  const els = [...document.querySelectorAll('.th3[data-mdl]:not([data-done])')];
  if (!els.length || !API) return;
  const want = [...new Set(els.map(e => e.dataset.mdl))].filter(p => !THC[p]);
  if (want.length) Object.assign(THC, await API.thumbs(want) || {});
  els.forEach(e => { const p = e.dataset.mdl; if (THC[p]) { e.innerHTML = `<img src="${THC[p]}" alt="">`; e.dataset.done = 1; } });
  want.filter(p => !THC[p] && !THQ.includes(p)).forEach(p => THQ.push(p));
  if (!thBusy) drawThumbs();
}
async function drawThumbs() {
  thBusy = true;
  while (THQ.length) {
    const p = THQ.shift();
    if (THC[p] || !document.querySelector(`.th3[data-mdl="${CSS.escape(p)}"]`)) continue;   // left the page
    const box = Object.assign(document.createElement('div'), {style: 'position:fixed;left:-10000px;top:0;width:192px;height:192px'});
    box.innerHTML = '<canvas style="width:192px;height:192px"></canvas>';
    document.body.appendChild(box);
    try {
      const m = await API.model(p, false);
      const v = m?.meshes?.length ? viewModel(box.firstChild, m) : null;
      if (v) {
        await v.ready;
        const url = v.snapshot();
        // an empty picture is not kept. Checked on the picture taken, not on the 3D canvas: once drawn, the
        // browser clears that canvas, so it always looked empty (no list pictures were kept)
        if (!(await blankUrl(url))) { THC[p] = url; API.save_thumb(p, url); }
        v.dispose();
      }
    } catch (e) { /* keep the class icon */ }
    box.remove();
    document.querySelectorAll(`.th3[data-mdl="${CSS.escape(p)}"]`).forEach(e => { e.dataset.done = 1; if (THC[p]) e.innerHTML = `<img src="${THC[p]}" alt="">`; });
  }
  thBusy = false;
}

// ======================================================================
// generic table (click a header to sort, type to filter)
// ======================================================================
const TB = {};
let NAVR = null;      // going back or forward: how the page was left (navState)
function table(id, cols, rows, opt = {}) {
  TB[id] = {cols, rows, opt, st: NAVR?.tb[id] || (opt.keep && TB[id]?.st) || {k: opt.sort ?? null, d: opt.dir ?? 1, q: '', f: '', lim: opt.limit || 300}};
  rows.forEach(r => { r._s ??= cols.map(c => c.s ? c.s(r) : (c.v ? c.v(r) : '')).join(' ').toLowerCase(); });
  const st = TB[id].st;
  // filter as chips (icon + name + count) instead of a drop-down when the filter gives icons
  const fc = opt.filter?.icon ? `<div class="chips sm tchips" data-tcid="${id}">` + opt.filter.opts.map(([v, l]) => {
    const n = v ? rows.filter(r => opt.filter.fn(r, v)).length : rows.length;
    return n || !v ? `<a class="chip${st.f === v ? ' on' : ''}" data-tc="${id}" data-v="${v}">${opt.filter.icon(v)}${esc(l)} <small>${fmtN(n)}</small></a>` : '';
  }).join('') + `</div>` : '';
  // a second filter, always as chips (e.g. enemy size)
  const fc2 = opt.filter2 ? `<div class="chips sm tchips">` + opt.filter2.opts.map(([v, l]) => {
    const n = v ? rows.filter(r => opt.filter2.fn(r, v)).length : rows.length;
    return n || !v ? `<a class="chip${(st.f2 || '') === v ? ' on' : ''}" data-tc2="${id}" data-v="${v}">${esc(l)} <small>${fmtN(n)}</small></a>` : '';
  }).join('') + `</div>` : '';
  const tools = opt.search === false ? fc + fc2 : fc + fc2 + `<div class="tools"><input data-tq="${id}" placeholder="${esc(opt.ph || 'Filter…')}" value="${esc(st.q)}">${
    opt.filter && !opt.filter.icon ? `<select data-tf="${id}">${opt.filter.opts.map(([v, l]) => `<option value="${v}"${st.f === v ? ' selected' : ''}>${esc(l)}</option>`).join('')}</select>` : ''
  }<span class="count" id="tc-${id}"></span></div>`;
  return `${tools}<div class="tbl" id="tb-${id}">${tableBody(id)}</div>`;
}
function tableBody(id) {
  const {cols, rows, opt, st} = TB[id];
  let out = rows;
  if (st.q) { const q = st.q.toLowerCase(); out = out.filter(r => r._s.includes(q)); }
  if (st.f && opt.filter) out = out.filter(r => opt.filter.fn(r, st.f));
  if (st.f2 && opt.filter2) out = out.filter(r => opt.filter2.fn(r, st.f2));
  if (st.k !== null) {
    const c = cols[st.k], v = c.v || (() => '');
    out = [...out].sort((a, b) => { const x = v(a), y = v(b); return (typeof x === 'number' && typeof y === 'number' ? x - y : String(x).localeCompare(String(y))) * st.d; });
  }
  setTimeout(() => { const e = document.getElementById('tc-' + id); if (e) e.textContent = fmtN(out.length) + (out.length === 1 ? ' result' : ' results'); fillSquares(); fillThumbs(); });
  const head = cols.map((c, i) => `<th class="${c.n ? 'n ' : ''}${c.cls ? c.cls + ' ' : ''}${c.v ? 's' : ''}" ${c.v ? `data-ts="${id}:${i}"` : ''}>${esc(c.l)}${st.k === i ? `<span class="ar">${st.d > 0 ? '▲' : '▼'}</span>` : ''}</th>`).join('');
  const body = out.slice(0, st.lim).map(r => `<tr${opt.rowlink ? ` data-href="${opt.rowlink(r)}" style="cursor:pointer"` : ''}>${cols.map(c => `<td class="${c.n ? 'n' : ''}${c.cls ? ' ' + c.cls : ''}">${c.h(r)}</td>`).join('')}</tr>`).join('');
  return `<table><thead><tr>${head}</tr></thead><tbody>${body || `<tr><td colspan="${cols.length}" class="sub">No results.</td></tr>`}</tbody></table>` +
    (out.length > st.lim ? `<div class="more"><a data-tm="${id}">Show More (${fmtN(out.length - st.lim)} remaining)</a></div>` : '');
}
document.addEventListener('input', ev => {
  const q = ev.target.dataset.tq;
  if (q) { TB[q].st.q = ev.target.value; TB[q].st.lim = TB[q].opt.limit || 300; $('#tb-' + q).innerHTML = tableBody(q); }
});
document.addEventListener('change', ev => {
  const f = ev.target.dataset.tf;
  if (f) { TB[f].st.f = ev.target.value; $('#tb-' + f).innerHTML = tableBody(f); }
});
document.addEventListener('click', ev => {
  const s = ev.target.closest('[data-ts]');
  if (s) { const [id, i] = s.dataset.ts.split(':'); const st = TB[id].st; st.d = st.k === +i ? -st.d : 1; st.k = +i; $('#tb-' + id).innerHTML = tableBody(id); return; }
  const go = ev.target.closest('[data-gopen]');
  if (go && !ev.target.closest('a')) { go.closest('.gspot').classList.toggle('open'); return; }
  const qt = ev.target.closest('[data-qtab]');
  if (qt) { TABS[qt.dataset.tabof] = qt.dataset.qtab;
    document.querySelectorAll('[data-qtab]').forEach(b => { b.classList.toggle('on', b === qt); b.setAttribute('aria-selected', b === qt); });
    document.querySelectorAll('[data-qpane]').forEach(p => { p.hidden = p.dataset.qpane !== qt.dataset.qtab; }); return; }
  const gr = ev.target.closest('[data-grade]');
  if (gr) { QGRADE = gr.dataset.grade; const y = $('#view').scrollTop; route(); $('#view').scrollTop = y; return; }
  const en = ev.target.closest('[data-enh]');
  if (en) { ENH_PATH = en.dataset.enh; const y = $('#view').scrollTop; route(); $('#view').scrollTop = y; return; }
  const tc = ev.target.closest('[data-tc]');
  if (tc) { const id = tc.dataset.tc; TB[id].st.f = tc.dataset.v; TB[id].st.lim = TB[id].opt.limit || 300;
    document.querySelectorAll(`[data-tc="${id}"]`).forEach(c => c.classList.toggle('on', c.dataset.v === tc.dataset.v));
    $('#tb-' + id).innerHTML = tableBody(id); return; }
  const tc2 = ev.target.closest('[data-tc2]');
  if (tc2) { const id = tc2.dataset.tc2; TB[id].st.f2 = tc2.dataset.v; TB[id].st.lim = TB[id].opt.limit || 300;
    document.querySelectorAll(`[data-tc2="${id}"]`).forEach(c => c.classList.toggle('on', c.dataset.v === tc2.dataset.v));
    $('#tb-' + id).innerHTML = tableBody(id); return; }
  const m = ev.target.closest('[data-tm]');
  if (m) { TB[m.dataset.tm].st.lim += 500; $('#tb-' + m.dataset.tm).innerHTML = tableBody(m.dataset.tm); return; }
  const r = ev.target.closest('tr[data-href]');
  if (r && !ev.target.closest('a')) location.hash = r.dataset.href;
});

// ======================================================================
// sidebar
// ======================================================================
const NAV = [
  {t: 'Items', i: 'box', items: [['Weapons', '#/items/Weapons'], ['Armor', '#/items/Armor'], ['Shields', '#/items/Shields'], ['Accessories', '#/items/Accessories'], ['Consumables', '#/items/Consumables'], ['Materials', '#/items/Materials'], ['Others', '#/items/group/Other'], ['Crafting Recipes', '#/craft'], ['Guild Concierge', '#/concierge'], ['Live Inventory', '#/tools/live']]},
  {t: 'Knight', i: 'shield', items: [['Weapons', '#/items/Artifact%20Weapons'], ['Armor', '#/items/Artifact%20Armor'], ['Shields', '#/items/Artifact%20Shields'], ['Accessories', '#/items/Artifact%20Accessories']]},
  {t: 'World', i: 'globe', items: [['Maps', '#/maps'], ['Gathering Points', '#/gather'], ['Enemies', '#/enemies'], ['Quests', '#/quests']]},
  {t: 'Skills', i: 'book', items: [['Sword', '#/skills/1'], ['Longsword', '#/skills/2'], ['Axe', '#/skills/3'], ['Spear', '#/skills/4'], ['Bow', '#/skills/5'], ['Staff', '#/skills/6'], ['Elemental Magic', '#/skills/7'], ['Divine Magic', '#/skills/8'], ['Buffs', '#/skills/buffs'], ['Debuffs', '#/skills/debuffs']]},
  {t: 'Georama', i: 'house', items: [['Town Stats', '#/georama/stats'], ['Georama Levels', '#/georama/levels'], ['Residents', '#/georama/residents'], ['Houses', '#/georama/houses'], ['Job Parts', '#/georama/jobs'], ['Scenery Parts', '#/georama/scenery'], ['Foundation Parts', '#/georama/foundation'], ['Statues', '#/georama/statues']]},
  {t: 'Overlays', i: 'layers', items: [['Wishlist', '#/wishlist'], ['Damage Meter', '#/tools/meter'], ['Enemy Window', '#/tools/enemy'], ['Aggro Window', '#/tools/aggrowin']]},
  {t: 'Tools', i: 'tool', items: [['Damage Calculator', '#/tools/damage'], ['Damage Optimizer', '#/tools/optimizer'], ['Skill Tree', '#/tools/skilltree'], ['Combos', '#/tools/combos'], ['Town Calculator', '#/tools/georama']]},
  {t: 'Misc', i: 'file', items: [['Game Formulas', '#/tools/formulas'], ['Aggro', '#/tools/aggro'], ['Stagger', '#/tools/stagger'], ['3D Print', '#/tools/print'], ['Model Export', '#/tools/export'], ['3D Maps (Test)', '#/tools/map3d/g01'], ['Loaded Files', '#/tools/files'], ['Table Inspector', '#/tools/inspector']]},
];
const navOpen = new Set(['Items', 'Overlays']);
let navAt = '';
function renderNav() {
  const h = location.hash || '#/', on = href => h === href || h.startsWith(href + '/');
  if (navAt !== h) {      // another page: its group opens by itself
    navAt = h;
    const g = NAV.find(x => x.items.some(i => on(i[1])));
    if (g) navOpen.add(g.t);
  }
  $('#nav').innerHTML = NAV.map(g => `<div class="grp${navOpen.has(g.t) ? ' open' : ''}"><button data-grp="${esc(g.t)}">${icon(g.i, 'currentColor')}<span>${esc(g.t)}</span><svg class="chev" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${ICON_PATHS.chev}</svg></button><ul>${
    g.items.map(([l, href, tag]) => `<li><a href="${href}" class="${on(href) ? 'on' : ''}">${esc(l)}${tag ? `<span class="navtag">${tag}</span>` : ''}</a></li>`).join('')}</ul></div>`).join('');
}
document.addEventListener('click', ev => {
  const b = ev.target.closest('[data-grp]');
  if (b) { const t = b.dataset.grp; navOpen.has(t) ? navOpen.delete(t) : navOpen.add(t); renderNav(); }
});
function renderFoot() {
  const f = $('#foot');
  if (!D) { f.innerHTML = '<span class="dot off"></span><span>No folder loaded</span>'; return; }
  const g = D.game, ov = g.packages.some(p => p.override);
  f.innerHTML = `<span class="dot${ov ? ' warn' : ''}"></span><span>${esc(g.id || '?')} · Game v${esc(g.ver || '?')} · ${g.packages.length} Packages${ov ? ' · Package swapped' : ''}</span>`;
}
$('#foot').onclick = () => { if (D) location.hash = '#/tools/files'; };

function crumbs(list) {
  $('#crumbs').innerHTML = [['Home', '#/'], ...list].map(([l, h], i, a) => i === a.length - 1 ? `<b>${esc(l)}</b>` : `<a href="${h}">${esc(l)}</a>`).join('<i>›</i>');
}

// ======================================================================
// pages
// ======================================================================
const P = {};
const page = html => `<div class="page">${html}</div>`;
const sec = (title, sub, color) => `<div class="sec"><span class="bul" style="${color ? 'background:' + color : ''}"></span><h2>${esc(title)}</h2>${sub ? `<small>${esc(sub)}</small>` : ''}<hr></div>`;
const card = (href, ic, title, sub) => `<a class="card" href="${href}"><div class="ic">${ic}</div><b>${esc(title)}</b><small>${esc(sub)}</small></a>`;
// counts are labels: the word gets Title Case ("12 Gatherable Items")
const count = (n, one, many) => `${fmtN(n)} ${(n === 1 ? one : many).replace(/\b[a-z]/g, ch => ch.toUpperCase())}`;

P.home = () => {
  crumbs([]);
  const nItems = Object.values(D.items).filter(x => x.n).length;
  return page(`<h1>${esc(D.game.title || 'White Knight Chronicles II')}</h1><p class="lead">Data read directly from the game files in <code>${esc(D.game.usrdir)}</code>.</p>
  ${sec('Items', '', 'var(--accent)')}<div class="cards">
    ${card('#/items', icon('sword'), 'Items', count(nItems, 'item', 'items'))}
    ${card('#/items/group/Artifacts', icon('shield'), 'Knight', 'Artifact Weapons, Armor, Shields, Accessories')}
    ${card('#/craft', icon('hammer'), 'Crafting Recipes', count(D.recipes.length, 'recipe', 'recipes'))}
    ${D.trades?.it?.length ? card('#/concierge', icon('swap'), 'Guild Concierge', count(D.trades.it.length, 'trade', 'trades')) : ''}
    ${card('#/tools/live', icon('box'), 'Live Inventory', 'Your Items, Read From RPCS3 While You Play')}
  </div>
  ${sec('World', '', 'var(--green)')}<div class="cards">
    ${card('#/maps', icon('map'), 'Maps', count(Object.keys(X.maps).length, 'map', 'maps'))}
    ${card('#/gather', icon('leaf'), 'Gathering Points', count(Object.keys(X.gatherAt).length, 'gatherable item', 'gatherable items'))}
    ${card('#/enemies', icon('skull'), 'Enemies', count(D.enemies.length, 'enemy', 'enemies'))}
    ${card('#/quests', icon('scroll'), 'Quests', count(Object.keys(D.quests).filter(isQuest).length, 'quest', 'quests'))}
  </div>
  ${sec('Georama', '', 'var(--accent)')}<div class="cards">
    ${card('#/georama', icon('house'), 'Georama', 'Residents, Houses, Job Parts, Stats')}
  </div>
  ${sec('Overlays', '', 'var(--red)')}<div class="cards">
    ${card('#/wishlist', icon('star'), 'Wishlist', 'What You Want to Make and the Materials Still Missing')}
    ${card('#/tools/meter', icon('tool'), 'Damage Meter', 'Who Dealt, Took and Healed How Much, While You Play')}
    ${card('#/tools/enemy', icon('tool'), 'Enemy Window', 'Level, HP and Body Parts of Your Target, While You Play')}
    ${card('#/tools/aggrowin', icon('tool'), 'Aggro Window', 'How Much Aggro Each Player Has on Your Target, While You Play')}
  </div>
  ${sec('Tools', '', 'var(--violet)')}<div class="cards">
    ${card('#/tools/damage', icon('tool'), 'Damage Calculator', 'Hit, Critical and Damage Against an Enemy')}
    ${card('#/tools/optimizer', icon('tool'), 'Damage Optimizer', 'The Best Weapon, Upgrades and Armor for a Skill')}
    ${card('#/tools/skilltree', icon('book'), 'Skill Tree', 'Plan Your Skill Points, With What Each Skill Needs')}
    ${card('#/tools/combos', icon('tool'), 'Combos', 'The Best Combo of Each Weapon for the AC You Want to Spend')}
    ${card('#/tools/georama', icon('tool'), 'Town Calculator', 'Georama Stats Planner')}
  </div>
  ${sec('Misc', '', 'var(--gold)')}<div class="cards">
    ${card('#/tools/formulas', icon('table'), 'Game Formulas', 'Damage and Other Rules')}
    ${card('#/tools/aggro', icon('table'), 'Aggro', 'Who the Enemy Attacks and the Hate of Every Skill')}
    ${card('#/tools/stagger', icon('table'), 'Stagger', 'How to Ignore It and What Every Attack Does')}
    ${card('#/tools/print', icon('tool'), '3D Print', 'An Enemy in Any Pose, for 3D Printers')}
    ${card('#/tools/export', icon('file'), 'Model Export', 'Enemy Models for Blender and Other 3D Programs')}
    ${card('#/tools/files', icon('file'), 'Loaded Files', count(D.game.packages.length, 'package', 'packages'))}
    ${card('#/tools/inspector', icon('table'), 'Table Inspector', 'Raw Game Tables')}
  </div>`);
};

// ---------- items ----------
// item groups as the sidebar names them; Artifacts = the Knight's gear
const GRP_NAME = {Artifacts: 'Knight', Other: 'Others'};
// first breadcrumb of a category or item page: Knight for artifact gear, Items for the rest
const catRoot = g => g === 'Artifacts' ? ['Knight', '#/items/group/Artifacts'] : g === 'Other' ? ['Others', '#/items/group/Other'] : ['Items', '#/items'];
P.items = grp => {
  crumbs(grp ? [[GRP_NAME[grp] || grp, '']] : [['Items', '#/items']]);
  const COL = {Equipment: 'var(--accent)', Consumables: 'var(--green)', Materials: 'var(--teal)', Artifacts: 'var(--violet)', Other: 'var(--gold)'};
  const gs = grp ? X.groups.filter(g => g.g === grp) : X.groups;
  const title = grp === 'Artifacts' ? 'Knight Gear' : grp === 'Other' ? 'Other Items' : 'Item Categories';
  return page(`<h1>${title}</h1><p class="lead">Game items organized by type. Click a category to see its items.</p>` +
    gs.map(g => sec(GRP_NAME[g.g] || g.g, count(g.cats.length, 'category', 'categories'), COL[g.g]) +
      `<div class="cards">${g.cats.map(c => card('#/items/' + encodeURIComponent(c.name), catIcon(c), c.name, count(c.ids.length, 'item', 'items'))).join('')}</div>`).join(''));
};
// category icon: the icon of its first subcategory, else the most common game icon among its items
function catIcon(c) {
  const so = D.sub_order && !Array.isArray(D.sub_order) ? D.sub_order[c.name] || [] : [];
  const first = so.find(g => c.ids.some(id => I(id).s === g && I(id).ic && D.item_icons?.[I(id).ic]));
  if (first) return groupIcon(c.ids.filter(id => I(id).s === first), 'big');
  const n = {};
  c.ids.forEach(id => { const k = I(id).ic; if (k) n[k] = (n[k] || 0) + 1; });
  const k = Object.keys(n).sort((a, b) => n[b] - n[a])[0];
  return k && D.item_icons?.[k] ? `<img class="big" src="${D.item_icons[k]}" alt="">` : icon(CAT_ICON[c.name] || 'box');
}
// where a script belongs: story chapter, quest or something that happens on a map
const SCRIPT_KIND = c => c.startsWith('map_') ? 'Map Event' : c.startsWith('qm') ? 'Story' : 'Quest';
// no way to get it, but the game does something with it: '' when nothing is known
const itemUse = id => X.wornBy[id] ? 'Costume Piece' : X.scriptUse[id] ? 'Used in ' + [...new Set(X.scriptUse[id].map(SCRIPT_KIND))].join(' · ') : D.carried?.[id] ? 'Worn by Characters' : '';
// never finished or only for tests: no way to get it, and made or given only by content that is not in the game (the "Dlc Material" of quests
// that the game does not list), or no name, a placeholder name, "Debug" or 配信用 ("for distribution"),
// or a Georama part still described as "Job Part (? ? ?)"
const itemUnreleased = id => { const n = I(id)?.n || ''; return !inGame(id) && !X.wornBy[id] && ((X.madeBy[id] || X.rewardOf[id]) && !X.scriptUse[id] || /Debug|デバッグ|配信用/.test(n) || I(id).c === 'Georama Parts' && /[?？]\s*[?？]\s*[?？]/.test(I(id).d || '') || !X.scriptUse[id] && (!n.trim() || /^Name_/.test(n))); };
const inGame = id => !(X.no ||= new Set(D.no || [])).has(String(id));      // something in the game gives it (gamedata.no_source)
function itemSources(id) {
  if (!inGame(id)) return '';
  return [D.start?.[id] && (I(id)?.g === 'Equipment' ? 'Starting Equipment' : 'Starting Items'), (I(id)?.c === 'Trade Goods' || D.packs?.[id]) && 'Online Store', X.gift.has(String(id)) && 'Georama Gift',
    (D.gprod?.[id]?.length || D.gdio?.[id]) && 'Georama', D.statues?.[id] !== undefined && 'Statue Commission', X.soldAt[id] && 'Shop', X.tradeOf[id] && 'Guild Concierge', D.stones?.pts?.[id] && 'Guild Tokens', X.chestIn[id] && 'Chest', X.rewardOf[id] && 'Quest Reward', X.appraisedFrom[id] && 'Appraisal',
    X.dropBy[id] && 'Drop', X.gatherAt[id] && 'Gathering', X.madeBy[id] && 'Crafting', ...new Set((X.given[id] || []).map(v => SCRIPT_KIND(v[0])))].filter(Boolean).join(' · ');
}
// icon shown for a group of items: the most common game icon among them
function groupIcon(ids, cls = 'ii') {
  const n = {};
  ids.forEach(id => { const k = I(id).ic; if (k) n[k] = (n[k] || 0) + 1; });
  const k = Object.keys(n).sort((a, b) => n[b] - n[a])[0];
  return k && D.item_icons?.[k] ? `<img class="${cls}" src="${D.item_icons[k]}" alt="">` : '';
}
// A category splits into subcategories (first row of buttons, one at a time) and item types
// (Sword / Shortsword / Cleaver, Light / Medium / Heavy: second row, several can be on; All = everything).
P.cat = (name, sub, typ) => {
  name = decodeURIComponent(name);
  sub = sub && sub !== '_' ? decodeURIComponent(sub) : '';
  const picked = typ ? decodeURIComponent(typ).split(',').filter(Boolean) : [];
  const c = X.cats[name];
  if (!c) return page('<h1>Category Not Found</h1>');
  const base = '#/items/' + encodeURIComponent(name);
  crumbs([catRoot(c.g), [name, base], ...(sub ? [[sub, '']] : [])]);
  // subcategories present in this category, in the order defined by the app
  const groups = {};
  c.ids.forEach(id => { const g = I(id).s; if (g) (groups[g] ||= []).push(id); });
  const so = D.sub_order || {};
  const order = (Array.isArray(so) ? so : so[name] || []).filter(g => groups[g]);
  let ids = sub && groups[sub] ? groups[sub] : c.ids;
  // second level: item types inside the current list
  const tOf = id => I(id).t || 'Other';
  const types = {};
  ids.forEach(id => (types[tOf(id)] ||= []).push(id));
  const tOrder = [...(D.type_order || []).filter(t => types[t]), ...(types.Other ? ['Other'] : [])];
  const typeLevel = tOrder.length > 1 && (sub || order.length <= 1);   // types only below a subcategory (or a category without them)
  const on = tOrder.filter(t => picked.includes(t));
  let chips2 = '';
  if (typeLevel) {
    const b2 = base + '/' + (sub ? encodeURIComponent(sub) : '_');
    // each type button toggles itself; the result keeps the game's type order
    const toggle = t => { const next = on.includes(t) ? on.filter(x => x !== t) : tOrder.filter(x => x === t || on.includes(x)); return next.length ? b2 + '/' + encodeURIComponent(next.join(',')) : b2; };
    chips2 = `<div class="chips sm">` + `<a class="chip${!on.length ? ' on' : ''}" href="${b2}">All <small>${fmtN(ids.length)}</small></a>` +
      tOrder.map(t => `<a class="chip${on.includes(t) ? ' on' : ''}" href="${toggle(t)}">${esc(t)} <small>${fmtN(types[t].length)}</small></a>`).join('') + `</div>`;
    if (on.length) ids = on.flatMap(t => types[t]);
  }
  const chips = order.length > 1 ? `<div class="chips">` +
    `<a class="chip${!sub ? ' on' : ''}" href="${base}">All <small>${fmtN(c.ids.length)}</small></a>` +
    order.map(g => `<a class="chip${sub === g ? ' on' : ''}" href="${base}/${encodeURIComponent(g)}">${groupIcon(groups[g])}${esc(g)} <small>${fmtN(groups[g].length)}</small></a>`).join('') +
    `</div>` : '';
  const rows = ids.map(id => ({id, n: iname(id), k: I(id).k, s: I(id).s || '', t: tOf(id), st: I(id).st, o: I(id).o || 0}));
  const stats = rows.some(r => r.st?.lv || r.st?.bonus || r.st?.atk || r.st?.def);   // equipment and Artifacts
  const armor = stats && rows.some(r => r.st && 'def' in r.st);
  // weapons: the game lists them by level, then GR, then its own order; other items by name
  rows.sort(stats ? (a, b) => (reqKey(a.st) - reqKey(b.st)) || (a.o - b.o)
                  : (a, b) => (/^[?(]/.test(a.n) - /^[?(]/.test(b.n)) || a.n.localeCompare(b.n));
  const pics = ids.some(id => I(id).mdl);   // weapons and armor: a picture of the 3D model
  const col1 = order.length > 1 && !sub, col2 = typeLevel && on.length !== 1, typeCol = col1 || col2;
  const cols = [
    ...(pics ? [{l: '', cls: 'thc', h: r => thumbCell(r.id)}] : []),
    // with model pictures, the game's item icon (it shows the class) goes beside the type, or the name when there is no type column
    {l: 'Name', v: r => r.n, s: r => r.n + ' ' + r.k, h: r => (pics && typeCol ? `<a href="#/item/${r.id}" class="il">${esc(r.n)}</a>` : ilink(r.id)) + ` <code class="code">${esc(r.k)}</code>`},
    ...(col1 ? [{l: 'Type', v: r => r.s, h: r => `<span class="sub tyi">${pics ? iimg(r.id) : ''}${esc(r.s)}</span>`}] : []),
    ...(col2 ? [{l: tOrder.some(t => ['Light', 'Medium', 'Heavy'].includes(t)) ? 'Weight' : 'Type', v: r => r.t, h: r => `<span class="sub tyi">${pics && !col1 ? iimg(r.id) : ''}${esc(r.t)}</span>`}] : []),
    ...(stats ? [
      ...(rows.some(r => r.st?.lv || r.st?.gr) ? [
        {l: 'Level', n: 1, v: r => reqKey(r.st), h: r => r.st?.lv || ''},
        {l: 'GR', n: 1, v: r => reqKey(r.st), h: r => r.st?.gr || ''}] : []),
      ...(armor ? [
        {l: 'DEF', n: 1, v: r => r.st?.def ?? -1, h: r => r.st?.def || ''},
        {l: '', cls: 'elc', v: r => elemText(r.st), h: r => elemHtml(r.st)},   // elemental resistance, beside DEF
        {l: 'RES', n: 1, v: r => r.st?.res ?? -1, h: r => r.st?.res || ''},
        {l: 'Attributes', v: r => bonusText(r.st), h: r => bonusHtml(r.st)},
        {l: 'Resists', v: r => (r.st?.ares || []).map(a => a[0]).join(' '), h: r => (r.st?.ares || []).map(([n, v, ic]) => gameIcon(ic, `${n} +${v}`)).join('')},
      ] : rows.some(r => r.st?.atk) ? [
        {l: 'ATK', n: 1, v: r => r.st?.atk ?? -1, h: r => r.st?.atk || ''},
        {l: '', cls: 'elc', v: r => elemText(r.st), h: r => elemHtml(r.st)},   // elemental damage, beside ATK as in the game
        {l: 'MAG', n: 1, v: r => r.st?.mag ?? -1, h: r => r.st?.mag || ''},
        {l: 'Attributes', v: r => bonusText(r.st), h: r => bonusHtml(r.st)},
        {l: 'Effects', v: r => effText(r.st), h: r => effIcons(r.st)},
      ] : [
        {l: 'Attributes', v: r => bonusText(r.st), h: r => bonusHtml(r.st)},   // Artifact accessories
        {l: 'Effect', v: r => I(r.id).d || '', h: r => `<span class="sub">${nl(I(r.id).d || '')}</span>`},
      ]),
    ] : []),
    {l: 'How to Obtain', v: r => itemSources(r.id) || itemUse(r.id) || 'No Known Source', h: r => `<span class="sub">${itemSources(r.id) || itemUse(r.id) || 'No Known Source'}</span>`},
  ];
  const heroIcon = (sub && groupIcon(groups[sub], 'big')) || catIcon(c);
  return page(`<div class="hero"><div class="ic">${heroIcon}</div><div><h1>${esc(sub || name)}</h1><div class="meta">${sub ? esc(name) : esc(c.g)} · ${count(ids.length, 'item', 'items')}</div></div></div>` +
    chips + chips2 + table('cat', cols, rows.filter(r => !itemUnreleased(r.id)), {ph: 'Filter by name or code…', rowlink: r => '#/item/' + r.id}) +
    (rows.some(r => itemUnreleased(r.id)) ? `<h3>${UNREL}</h3>` + table('catun', cols.slice(0, -1), rows.filter(r => itemUnreleased(r.id)), {search: false, rowlink: r => '#/item/' + r.id}) : ''));
};
// ---------- equipment stats (item_weapon rows; see docs/FORMATS.md) ----------
// Laid out like the game's Information window: page 1 = ATK/MAG + elemental damage + stat bonuses,
// page 2 = weight + added effects.
const reqKey = st => st ? st.lv * 1000 + (st.gr || 0) : 1e9;
const gameIcon = (ic, title) => D.icons?.[ic] ? `<img class="gi eff" src="${D.icons[ic]}" title="${esc(title)}" alt="${esc(title)}">` : '';
const bonusList = st => Object.entries(st?.bonus || {});
const bonusText = st => bonusList(st).map(([k, v]) => k + (v > 0 ? '+' : '') + v).join(' ');
const bonusHtml = st => bonusList(st).map(([k, v]) => `<span class="bon${v < 0 ? ' neg' : ''}">${esc(k)}${v > 0 ? '+' : ''}${v}</span>`).join(' ');
const elemHtml = st => (st?.elem || []).map(([n, v, ic]) => `<span class="elem">${gameIcon(ic, n)}+${v}</span>`).join(' ');
const elemText = st => (st?.elem || []).map(([n, v]) => n + '+' + v).join(' ');
const effText = st => (st?.eff || []).map(([n]) => n).join(' ');
const effIcons = st => (st?.eff || []).map(([n, ic]) => gameIcon(ic, n) || `<span class="attr">${esc(n)}</span>`).join('');
// upgrade levels (+1 … +20): stats after each level and the materials it takes.
// Path: the normal enhancement (ATK/DEF) or one element used from +1 to the end. An elemental level adds the
// element value and leaves ATK unchanged (confirmed in game); it uses that element's material in place of the
// Chromium/Guardian gem (Likely).
const ENH_PATHS = [['base', null], ['Fire', 'ico_attr_f', 2], ['Water', 'ico_attr_i', 3], ['Wind', 'ico_attr_w', 4], ['Earth', 'ico_attr_e', 5]];
let ENH_PATH = 'base';
function enhanceBox(id, st) {
  const ups = D.enhance?.[id];
  if (!ups || !st) return '';
  const armor = 'def' in st, path = ENH_PATHS.find(p => p[0] === ENH_PATH) || ENH_PATHS[0];
  const [L1, L2] = armor ? ['DEF', 'RES'] : ['ATK', 'MAG'];
  let a = armor ? st.def : st.atk, b = armor ? st.res : st.mag;
  let el = path[1] ? ((st.elem || []).find(e => e[0] === path[0])?.[1] || 0) : 0;
  const bon = {...(st.bonus || {})};
  const up = d => d ? ` <span class="upd">+${d}</span>` : '';
  const elIcon = path[1] ? gameIcon(path[1], path[0]) : '';
  const line = (d1, d2, add, de) => `<span class="us">${L1} <b>${a}</b>${up(d1)}</span>` + (b || d2 ? `<span class="us">${L2} <b>${b}</b>${up(d2)}</span>` : '') +
    (path[1] && (el || de) ? `<span class="us elem">${elIcon}<b>+${el}</b>${up(de)}</span>` : '') +
    (!path[1] ? elemHtml(st) : (st.elem || []).filter(e => e[0] !== path[0]).map(([n, v, ic]) => `<span class="us elem">${gameIcon(ic, n)}+${v}</span>`).join('')) +
    Object.entries(bon).map(([k, v]) => `<span class="us">${esc(k)}${v > 0 ? '+' : ''}${v}${up(add?.[k])}</span>`).join('');
  const tabs = `<div class="seg enh">` + ENH_PATHS.map(([p, ic]) => `<a class="${p === path[0] ? 'on' : ''}" data-enh="${p}" title="${p === 'base' ? (armor ? 'Defense' : 'Attack') + ' enhancement' : p + ' enhancement, every level'}">${ic ? gameIcon(ic, p) : L1}</a>`).join('') + `</div>`;
  let h = `<div class="upg"><div class="ur base"><div class="ul">Base</div><div class="ub"><div class="ust">${line()}</div></div></div>`;
  ups.forEach(([lv, need, d1, d2, add, gq, tier, de]) => {
    let dA = d1, dB = d2, dE = 0;
    if (path[1]) { dA = 0; dB = 0; dE = de; el += de; } else { a += 0; }
    a += dA; b += dB;
    for (const [k, v] of Object.entries(add || {})) bon[k] = (bon[k] || 0) + v;
    const t = D.enhance_tiers?.[tier];
    const gem = gq && t ? [[String(path[1] ? t[path[2]] : t[armor ? 1 : 0]), gq]] : [];
    h += `<div class="ur"><div class="ul">+${lv}</div><div class="ub"><div class="ust">${line(dA, dB, add, dE)}</div>` +
      `<div class="um">${[...gem, ...need].map(([m, q]) => `${ilink(String(m))} <span class="sub">×${q}</span>`).join('<span class="msep">·</span>')}</div></div></div>`;
  });
  return `<div class="enhh"><h3>Enhancement <span class="sub" style="text-transform:none;letter-spacing:0">up to +${ups.length}</span></h3>${tabs}</div>${h}</div>`;
}
// who can equip an item (D.calc.eq u, game code 0x3c4db4 / 0x3b90dc): the faces of the party members and the avatar, Male / Female
// when only that sex can, and a skill class to master. Nothing when everybody can
const PARTY = ['Leonard', 'Yulie', 'Eldore', 'Kara', 'Caesar', 'Scardigne'];
function usedBy(id) {
  const u = D.calc?.eq?.[id]?.u;
  if (!u) return '';
  const [m, av, cl] = u, all = (m & 31) === 31, out = [], im = (k, t) => D.icons?.[k] ? `<img class="uface" src="${D.icons[k]}" alt="${t}" title="${t}">` : `<span class="pill">${t}</span>`;
  if (!all) PARTY.forEach((n, i) => { if (m >> i & 1 && !(i === 5 && m & 31)) out.push(im('ico_cn_0' + (i + 1), n)); });
  if (av === 85) out.push(im('ico_man', 'Male')); else if (av === 170) out.push(im('ico_woman', 'Female')); else if (av && !all) out.push(im('ico_cn_00', 'Avatar'));
  if (cl) out.push(`<span class="pill" title="Every ${esc(D.skills?.classes?.find(x => x.id === cl)?.n || '')} skill learned">Needs ${esc(D.skills?.classes?.find(x => x.id === cl)?.n || '')} Mastered <span class="sub">likely</span></span>`);
  return out.join('');
}
function statBox(st, id) {
  if (!st) return '';
  const row = h => `<div class="irow">${h}</div>`;
  const main = 'def' in st ? `DEF <b>${st.def}</b>${st.res ? ` &nbsp;RES <b>${st.res}</b>` : ''} ${elemHtml(st)}` : 'atk' in st ? `ATK <b>${st.atk}</b>${st.mag ? ` &nbsp;MAG <b>${st.mag}</b>` : ''} ${elemHtml(st)}` : '';
  const p1 = (st.lv || st.gr ? row(`${st.lv ? `<b>Lv. ${st.lv}+</b>` : ''}${st.gr ? `<b>GR ${st.gr}+</b>` : ''}`) : '') + (usedBy(id) ? row(`Used by ${usedBy(id)}`) : '') +
    (main ? row(main) : '') +
    (bonusList(st).length ? row(bonusHtml(st)) : '');
  const p2 = (st.wt ? row(`Weight: ${esc(st.wt)}`) : '') +
    (st.eff || []).map(([n, ic]) => row(`Added Effect: ${gameIcon(ic, n)}${esc(n)}`)).join('') +
    (st.ares?.length ? row(`Resists: ${st.ares.map(([n, v, ic]) => `${gameIcon(ic, n)}${esc(n)} <span class="sub">+${v}</span>`).join(' / ')}`) : '');
  if (!p1) return `<div class="info2"><div class="info"><div class="ih">Information</div>${p2}</div></div>`;     // accessories
  return `<div class="info2"><div class="info"><div class="ih">Information <span>1/2</span></div>${p1}</div>` +
    `<div class="info"><div class="ih">Information <span>2/2</span></div>${p2 || row('<span class="sub">—</span>')}</div></div>`;
}
function recipeTable(id, list, hl) {
  return table(id, [
    {l: 'Result', v: r => iname(r.out), h: r => `<a href="#/recipe/${r.i}">${esc(iname(r.out))}</a>${r.qty > 1 ? ' ×' + r.qty : ''}`},
    {l: 'Materials', s: r => r.mats.map(m => iname(m[0])).join(' '), h: r => r.mats.map(m => m[0] == hl ? `<b>${matlink(m)}</b>` : matlink(m)).join(MSEP)},
    {l: 'Where', v: r => r.at || '', h: r => `<span class="sub">${esc(r.at || '')}</span>`},
    {l: 'Cost', n: 1, v: r => r.cost, h: r => r.cost ? fmtN(r.cost) + ' G' : ''},
  ], list.map(i => ({...D.recipes[i], i})), {search: list.length > 12, limit: 100});
}
// the 3D model in a page's header (box #m3d): list = [[label, model path]…]; with several models, buttons switch
// between them. The page's icon becomes a picture of the first model, also kept for the lists (THC).
// true when a canvas has no drawn pixel (a model picture that came out empty)
function blankPic(cv) {
  try {
    const c = document.createElement('canvas'); c.width = 48; c.height = 48;
    const x = c.getContext('2d'); x.drawImage(cv, 0, 0, 48, 48);
    const d = x.getImageData(0, 0, 48, 48).data;
    for (let i = 3; i < d.length; i += 4) if (d[i] > 8) return false;
    return true;
  } catch (e) { return false; }
}
const blankUrl = url => new Promise(res => { const im = new Image(); im.onload = () => res(blankPic(im)); im.onerror = () => res(true); im.src = url; });
// the motions worth listing: [[number, name]…], the one the monster stands with first. A weapon has an entry for each motion of who carries it,
// most of them with no movement (core.anim.still), and some twice: only the ones where it moves, once each
function motionList(md, path) {
  const all = md.motions.map((m, k) => [k, m.name]);
  if (!/\/weapon\//.test(path)) return md.idle == null ? all : [[md.idle, `Idle · ${md.motions[md.idle].name}`], ...all.filter(([k]) => k !== md.idle)];
  const seen = new Set(); let n = 0;
  return all.filter(([k]) => { const m = md.motions[k], id = [m.file, m.start, m.end].join(); return !m.still && !seen.has(id) && seen.add(id); })
    .map(([k, t]) => [k, /^(警戒)?戦闘立ち.*入$/.test(t) ? 'Draw' : /^(警戒)?戦闘立ち.*戻$/.test(t) ? 'Put Away' : `Attack ${++n}`]);
}
// full screen: the viewer over the whole window, and the window over the whole screen. Esc or the button closes it
function modelFull(box, view) {
  const b = Object.assign(document.createElement('button'), {className: 'm3dfs', title: 'Full Screen (Esc to Close)'});
  b.innerHTML = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M9 3H3v6M15 3h6v6M9 21H3v-6M15 21h6v-6"/></svg>';
  const redraw = () => requestAnimationFrame(() => view()?.draw());
  const set = on => {
    if (on === box.classList.contains('full')) return;
    box.classList.toggle('full', on); document.documentElement.classList.toggle('m3dopen', on);
    if (WEB) { if (on) box.requestFullscreen?.().catch(() => {}); else if (document.fullscreenElement) document.exitFullscreen(); } else API.fullscreen?.(on);
    const f = on ? window.addEventListener : window.removeEventListener;
    f.call(window, 'keydown', key, true); f.call(window, 'hashchange', off); f.call(window, 'resize', redraw);
    redraw(); setTimeout(redraw, 300);
  };
  const off = () => set(false), key = e => { if (e.key === 'Escape') { e.preventDefault(); e.stopPropagation(); off(); } };
  if (WEB) document.addEventListener('fullscreenchange', () => { if (!document.fullscreenElement) off(); });
  b.addEventListener('pointerdown', e => e.stopPropagation()); b.addEventListener('dblclick', e => e.stopPropagation());
  b.addEventListener('click', () => set(!box.classList.contains('full')));
  box.appendChild(b);
}
function attachModel(list, note = '') {
  setTimeout(() => {
    const box = document.getElementById('m3d');
    if (!box) return;
    if (list.length > 1) {
      const sw = Object.assign(document.createElement('div'), {className: 'm3dsw'});
      sw.innerHTML = list.map(([l, p], k) => `<a class="${k ? '' : 'on'}" data-m="${esc(p)}">${esc(l)}</a>`).join('') + note;
      sw.addEventListener('pointerdown', e => e.stopPropagation());
      sw.addEventListener('click', e => {
        const a = e.target.closest('a[data-m]');
        if (!a || a.classList.contains('on')) return;
        sw.querySelectorAll('a').forEach(x => x.classList.toggle('on', x === a));
        show(a.dataset.m, false);
      });
      box.appendChild(sw);
    }
    let cur = null;
    async function show(path, icon) {
      box.querySelector('canvas')?.remove();
      if (cur) cur.dispose();
      const cv = document.createElement('canvas');
      box.prepend(cv);
      let m = null;
      try { m = await API.model(path); } catch (e) { m = null; }
      if (!document.body.contains(box)) return;
      if (!m || !m.meshes?.length) { if (icon) box.remove(); return; }
      if (!box.querySelector('.m3dfs')) modelFull(box, () => cur);
      box.querySelector('span.sub')?.remove();
      const v = cur = viewModel(cv, m);
      box.querySelector('select.m3dmo')?.remove();
      // a skinned model (enemies) can play the game's motions (its *_mot.hpk files)
      if (v?.skinned && API.motions) API.motions(path).then(md => {
        if (!md?.motions?.length || cur !== v || !document.body.contains(box)) return;
        const list = motionList(md, path); if (!list.length) return;
        const sel = Object.assign(document.createElement('select'), {className: 'm3dmo', title: 'Motion'});
        sel.innerHTML = '<option value="-1">Bind Pose</option>' + list.map(([k, n]) => `<option value="${k}">${esc(n)} · ${md.motions[k].end - md.motions[k].start + 1} Frames</option>`).join('');
        sel.addEventListener('pointerdown', e => e.stopPropagation());
        sel.addEventListener('change', () => v.motion(md, +sel.value));
        // a monster stands as it does in the game, not in the pose it was built in
        if (md.idle != null) { sel.value = md.idle; v.motion(md, md.idle); v.fit(); }
        box.appendChild(sel);
      }).catch(() => {});
      // the page's icon becomes a picture of the model (only on this page)
      if (v && icon) v.ready.then(() => setTimeout(() => {
        const ic = document.querySelector('.hero > .ic');
        if (!ic || !document.body.contains(box)) return;
        const url = v.snapshot(), im = new Image();
        // a picture that came out empty is not used: the item keeps its own icon
        im.onload = () => {
          if (blankPic(im) || !document.body.contains(box)) return;
          ic.innerHTML = `<img class="m3dic" src="${url}" alt="">`;
          if (!THC[path]) { THC[path] = url; API.save_thumb(path, url); }   // also the picture in lists
        };
        im.src = url;
      }, 50));
    }
    show(list[0][1], true);
  });
}
// attack items (runtime effect 21, 0x58ef7c): the spell formula with your MAG and the enemy's SPR set to 0 (block +36 / +40), so the base is
// always the lowest one, power × 1.2; then × (1 + m) and up to 5% less (0x5631b0). The queue has no hit roll, critical or guard (0x58d89c)
function itemDamage(it) {
  const a = it.ad, G = D.formulas?.mg; if (!a || !G) return '';
  const E = ['Fire', 'Water', 'Wind', 'Earth', 'Holy'], ei = Math.max(0, a.v.slice(4).findIndex(x => x > 0)), el = E[ei], c = a.v[3] + a.v[4 + ei];
  const f = Math.fround, base = f(a.p * f(G.lo));
  const dm = res => { const m = Math.max(G.mlo, Math.min(G.mhi, f((c - res) * f(G.k)))), n = Math.trunc(Math.min(9999, f(f(base * m) + base))), x = f(n * f(G.sp)), lo = n - Math.max(0, Math.ceil(n >= 3 && x < 1 ? 2 : x) - 1); return lo === n ? fmtN(n) : `${fmtN(lo)}–${fmtN(n)}`; };
  return `<h3>Damage</h3><div class="gcstats dctiles"><div class="gcs"><span>Normal Enemy</span><b>${dm(0)}</b></div><div class="gcs"><span>Weak to ${el} (50%)</span><b>${dm(-50)}</b></div><div class="gcs"><span>Resists ${el} (50%)</span><b>${dm(50)}</b></div></div>
    <div class="fbox">Damage = ${a.p} × ${G.lo} × (1 + m)<br>m = ${G.k} × (${c} + Your ${el} Attack + Your Magic Attack − Enemy's ${el} and Magic Resistance)</div>
    <p class="note">${a.p} is the item's power. Your level, ATK, MAG and stats do not count, nor do the enemy's defences; only the ${el} and Magic values of your weapon and accessories do (0 in the figures above).
      It never misses, is never critical, and the result varies by up to ${G.sp * 100}%. Explosive Expertise (with a bow) adds 50%.${a.u ? ` It also takes away an undead's resistance to damage for ${a.u} seconds.` : ''}
      Game code: <code>0x58ef7c</code>, <code>0x5aba94</code>.</p>`;
}
P.item = id => {
  const it = I(id);
  if (!it) return page('<h1>Item Not Found</h1>');
  crumbs([catRoot(it.g), [it.c, '#/items/' + encodeURIComponent(it.c)], ...(it.s ? [[it.s, '#/items/' + encodeURIComponent(it.c) + '/' + encodeURIComponent(it.s)]] : []), [iname(id), '']]);
  const has3d = !!it.mdl;
  let h = `<div class="hero"><div class="ic">${iicon(id)}</div><div class="hmain"><h1>${esc(iname(id))}</h1><div class="meta"><span>${esc(it.c)}${it.s ? ' · ' + esc(it.s) : ''}</span><span>Code <code>${esc(it.k)}</code></span><span>ID <code>${id}</code></span></div></div>${has3d ? (b => it.s === 'Statues' ? `<div class="m3dcol">${b}<div class="m3dbtn"><a href="#/tools/print/s${id}">${icon('tool')} 3D Print</a><a href="#/tools/export/s${id}">${icon('file')} Export Model</a></div></div>` : b)(`<div class="m3d" id="m3d" title="Drag to turn · Right-drag or Shift+drag to move · Scroll to zoom · Double-click to reset"><span class="sub">Loading 3D model…</span></div>`) : ''}</div>`;
  if (!WEB && (X.madeBy[id] || D.enhance?.[id] || X.usedIn[id] || it.g === 'Materials'))
    h = h.replace('<div class="meta">', `<div class="meta"><button class="btn sm" data-wlitem="${id}">${icon('star', 'currentColor')} Add to Wishlist</button>`);
  if (has3d) attachModel(it.mdl2 ? [['Male', it.mdl], ['Female', it.mdl2]] : [['', it.mdl]]);
  // weapon descriptions are the game's page 2 (weight, added effect), already shown by statBox
  if (it.d && (!it.st || it.g === 'Artifacts' || it.c === 'Accessories' && !/^Resists:[^\\]*$/.test(it.d))) h += `<div class="box">${nl(it.d)}</div>`;   // Artifacts: the description is the effect
  h += statBox(it.st, id) || (usedBy(id) ? `<p class="uline">Used by ${usedBy(id)}</p>` : '');
  h += enhanceBox(id, it.st);
  h += itemDamage(it);
  if (it.base) h += `<div class="note">Quest-specific item: it only exists in ${it.qs.map(qlink).join(', ')}. The game stores it in the generic slot ${ilink(it.base)} and gives it this name inside the quest.</div>`;
  if (it.qv) h += `<div class="note">Generic quest item slot. The game's item list calls it “${esc(it.slot_name)}”, but that is only a placeholder: each quest gives it its own name.</div>` +
    `<h3>Names in Quests</h3>` + table('islot', [
      {l: 'Name', v: r => iname(r.id), h: r => ilink(r.id)},
      {l: 'Quests', v: r => I(r.id).qs.join(' '), h: r => I(r.id).qs.map(qlink).join(', ')},
    ], it.qv.map(id => ({id})), {search: false, sort: 0});
  const dr = X.dropBy[id] || [];
  if (dr.length) {
    const by = {};
    dr.forEach(d => (by[d.ei + ':' + d.vi] ||= {ei: d.ei, vi: d.vi, br: []}).br.push(d));
    h += `<h3>Dropped By</h3>` + table('idrop', [
      {l: 'Enemy', v: r => D.enemies[r.ei].n, h: r => elink(r.ei, r.vi)},
      {l: 'Enemy Level → Weight', h: r => r.br.map(d => `Lv ${lv(d.b.lv)}: <b>${fmtW(d.w)}</b>`).join(' · ')},
      {l: 'Highest Weight', n: 1, v: r => Math.max(...r.br.map(d => d.w)), h: r => fmtW(Math.max(...r.br.map(d => d.w)))},
    ], Object.values(by), {search: false, sort: 2, dir: -1});
  }
  // Georama stat steps (same as the shop thresholds); weight columns for Georama gathering tables
  // the gathering table's column = how many of its steps (diorama_search_lot_table 510: 7, 17, 29, 39, 50, 60) are
  // below the town stat (EBOOT 0x444a0c): 1–7, 8–17, 18–29, 30–39, 40–50, 51+
  const GSTEPS = [1, 8, 18, 30, 40, 51], GLBL = ['1–7', '8–17', '18–29', '30–39', '40–50', '51+'];
  const stepCols = w => GSTEPS.map((s, i) => ({l: GLBL[i], n: 1, v: r => w(r)[i] || 0, h: r => w(r)[i] ? fmtN(w(r)[i]) : '<span class="sub">·</span>'}));
  const dgp = D.items[id]?.dgp, poly = D.items[id]?.poly;
  const recruits = (D.residents || []).filter(r => r.need === id);
  if (recruits.length) h += `<h3>Georama Residents</h3><p>Needed to bring ${recruits.map(r => `${rlink(D.residents.indexOf(r))} (${esc(GJOB(r.job))}, found in ${mlink(r.map)}${r.sq ? ' ' + [r.sq, ...(r.alt || []).map(x => x[0])].join(' or ') : ''}${r.mv ? ', moves around the town' : ''}${r.lv > 1 ? `, Georama Lv. ${r.lv}+` : ''})`).join(', ')} to live in your Georama.</p>`;
  if (poly?.[0]) h += `<h3>Polyn</h3><p>Placing this part uses <b>${poly[0]}</b> Polyn; each extra copy of it uses <b>${poly[1]}</b>.${D.items[id].cap ? ` It houses up to ${D.items[id].cap} residents.` : ''} <a href="#/georama/levels">Polyn limit by Georama level</a></p>`;
  if (dgp) h += `<h3>Georama Gathering Point</h3><p>Once placed in your town it can be searched for ${statImg(dgp[0])}${esc(statName(dgp[0]))} materials. Each time the point appears it gives ${dgp[1]}–${dgp[2]} items (statues can add more). Each column is the item's weight at that ${esc(statName(dgp[0]))} level of your town.</p>` +
    table('idgp', [
      {l: 'Item', v: r => iname(r[0]), h: r => ilink(r[0])},
      ...stepCols(r => r[1]),
    ], dgp[3], {search: false});
  const ga = X.gatherAt[id] || [];
  const gp = D.gprod?.[id], stat = D.statues?.[id];
  if (X.madeBy[id]) h += `<h3>How to Craft</h3>` + recipeTable('imade', X.madeBy[id]);
  // Georama gathering: the parts whose gathering point can give it, weight per stat step (D.gdio)
  // Georama: what unlocks it in your town (gathering at its parts, the general store), then the details
  const gd = D.gdio?.[id] || [];
  if (gd.length || gp?.length) {
    const sImg = (k, v) => `<span class="gt">${statImg(k)}${esc(statName(k))} ${v}</span>`;
    const need = r => [r[0], r[1]].filter(s => s && s[0]).map(([k, v]) => sImg(k, v)).join('<span class="plus">+</span>');
    // gathering: from the first stat step with a weight, until the step after the last one (if it stops)
    let gUnlock = '';
    if (gd.length) {
      const cols = gd.flatMap(r => r[4].map((w, i) => w ? i : -1)).filter(i => i >= 0);
      const lo = Math.min(...cols), hi = Math.max(...cols);
      gUnlock = sImg(gd[0][1], GSTEPS[lo]) + (hi < GSTEPS.length - 1 ? ` <span class="sub">(until ${esc(statName(gd[0][1]))} ${GSTEPS[hi + 1] - 1})</span>` : '');
    }
    const store = Object.entries(D.items).find(([, x]) => x.k === 'dp02_2405');
    const keeper = store && /run by ([^.]+)\./.exec(store[1].d || '');
    h += `<h3>Georama</h3><p class="sub">Unlocks when your town's stats reach:</p><ul class="gunl">` +
      (gd.length ? `<li><b>Gathering</b>${gUnlock}</li>` : '') +
      // an extra condition: GR as one more chip, other text as plain words
      (gp?.length ? `<li><b>Shop</b>${gp.map(r => need(r) + (r[2] ? '<span class="plus">+</span>' + (/^GR \d+\+?$/.test(r[2]) ? `<span class="gt">${esc(r[2])}</span>` :
        `<span class="sub">${esc(r[2][0].toLowerCase() === r[2][0] || /^Georama/.test(r[2]) ? r[2] : r[2][0].toLowerCase() + r[2].slice(1))}</span>`) : '')).join('<span class="sub">or</span>')}</li>` : '') + `</ul>` +
      // town stats stop at 50 unless a statue bonus raises the limit to 60 (EBOOT 0x3cbaec; statue_bonus_parameter)
      ((gd.length && GSTEPS[Math.min(...gd.flatMap(r => r[4].map((w, i) => w ? i : 9)))] > 50) || gp?.some(r => [r[0], r[1]].some(s => s && s[1] > 50))
        ? `<p class="sub">Town stats stop at 50 until a statue gives the bonus "Max Georama stat raised (to 60)".</p>` : '');
    if (gd.length) h += `<h4>Gathering</h4><p>${gd.map(r => `${ilink(r[0])} <span class="sub">${r[2]}–${r[3]} items</span>`).join(' · ')}</p>` +
      `<p class="sub">Items = how many items each point gives once it appears (statues can add more).</p>` +
      `<details class="fold"><summary>Weight at Each ${esc(statName(gd[0][1]))} Level</summary>` + table('igdio', [
        {l: 'Georama Part', v: r => iname(r[0]), h: r => ilink(r[0])},
        ...stepCols(r => r[4]),
      ], gd, {search: false}) + `</details>`;
    if (gp?.length) {
      const stats = [...new Set(gp.flatMap(r => [r[0], r[1]].filter(s => s && s[0]).map(s => s[0])))];
      const parts = k => Object.entries(D.items).filter(([, x]) => (x.dsk || []).some(s => s[0] === k))
        .map(([pid, x]) => [pid, x.dsk.find(s => s[0] === k)[1]]).sort((a, b) => b[1] - a[1]);
      h += `<h4>Shop</h4><p>${store ? ilink(store[0]) : 'General Store'}${keeper ? ` <span class="sub">(${esc(keeper[1])})</span>` : ''}` +
        `${D.items[id]?.price ? ` · ${fmtN(D.items[id].price)} G` : ''}</p>` +
        stats.map(k => { const ps = parts(k); return ps.length ? `<details class="fold"><summary>${statImg(k)} Job Parts That Raise ${esc(statName(k))} <span class="sub">(${ps.length} parts)</span></summary>` +
          `<p class="sub">The first one placed adds the value shown; each extra copy of the same part adds 1 (up to 5 copies).</p><p>${ps.map(([pid, v]) => `${ilink(pid)} <span class="sub">+${v}</span>`).join(' · ')}</p></details>` : ''; }).join('');
    }
  }
  if (ga.length) h += `<h3>Gathering</h3><p class="sub">Type: ${gtype(id)}</p>` + table('igather', [
    {l: 'Map', v: r => mname(r.map), h: r => mlink(r.map)},
    {l: 'Where', v: r => r.q || '', h: r => r.q ? qlink(r.q) : tpill('field')},
    {l: 'GR', n: 1, v: r => r.q ? D.quests[r.q]?.gr ?? -1 : -1, h: r => r.q && D.quests[r.q]?.gr ? D.quests[r.q].gr + '+' : ''},
    {l: 'Grid Squares', h: r => `<span data-gsq="${r.map}|${r.q || ''}|${id}"><span class="sub">…</span></span>`},
    {l: 'Best Chance', n: 1, v: r => r.c, h: r => r.c ? fmtB(r.c) + '%' : ''},
  ], ga, {search: ga.length > 12, sort: 1}) + loadSquares();
  const so = X.soldAt[id] || [];
  if (so.length) h += `<h3>Sold At</h3>` + table('isold', [
    {l: 'Merchant', v: r => r.sh.npc || '', h: r => `<a href="#/shop/${r.sid}">${esc(r.sh.npc || (r.sh.at ? r.sh.at.length + ' counter clerks' : r.sid))}</a>`},
    {l: 'Place', v: r => r.sh.map ? mname(r.sh.map) : r.sh.at ? 'Adventurer\'s Guild counters' : '', h: r => r.sh.map ? mlink(r.sh.map) : r.sh.at ? `<span class="sub">Every Adventurer's Guild counter (${r.sh.at.length})</span>` : '<span class="sub">—</span>'},
    {l: 'Shop', v: r => r.sh.kind || r.sid, h: r => `${esc(r.sh.kind || 'Shop')} <span class="pill">${esc(r.sid)}</span>`},
    {l: 'Price', n: 1, v: r => shopPrice(r.sh, id, r.own)[0], h: r => shopPrice(r.sh, id, r.own)[1]},
    {l: 'Availability', v: r => r.cond || '', h: r => !r.cond ? 'Always' : typeof r.cond === 'string' ? esc(r.cond) : `<span class="sub">After a condition</span>`},
  ], so, {search: false, sort: 1});
  const tr = X.tradeOf[id], zg = Object.keys(D.trades?.group || {}).find(g => D.trades.group[g].includes(+id));
  if (tr) h += `<h3>Guild Concierge</h3><p class="sub">Traded for zodiac stones by your guild's concierge. ${TRADE_DAY} <a href="#/concierge">See every trade</a></p>` + table('itrade', tradeCols(false), [tradeRow(tr)], {search: false});
  if (D.stones?.pts?.[id]) h += `<h3>Guild Tokens</h3><p class="sub">${STONE_HOW()} Chance of each stone to be this one, by the result of the quest:</p>` +
    table('istones', [{l: 'Quest', h: g => stoneQuest(g)}, ...STONE_RANKS.map(([l, k]) => ({l, n: 1, h: g => stoneChance(g, k, id)}))], D.stones.it, {search: false});
  if (zg) h += `<h3>Used at the Guild Concierge</h3><p class="sub">One of the stones of Group ${zg}. <a href="#/concierge">See what it pays for</a></p>`;
  const ch = X.chestIn[id] || [], rw = X.rewardOf[id] || [], ap = X.appraisedFrom[id] || [], apTo = D.appraise?.[id] || [];
  const stG = D.start?.[id], gift = X.gift.has(String(id)), store = it.c === 'Trade Goods', pk = D.packs?.[id];
  if (pk) h += `<h3>Online Store</h3><p>Comes in these Online Store packs: ${pk.map(ilink).join(' · ')}</p>` +
    (D.pack_max?.[id] ? `<p class="sub">With the packs, you own at most <b>${D.pack_max[id]}</b> of this part: the game gives the count of the largest pack you have; packs do not add up.</p>` : '');
  // the scripts: who gives it, or what uses it; and the costumes it is a piece of (or the pieces of this costume)
  const sw = c => c.startsWith('map_') ? mlink(c.slice(4)) : qlink(c);
  if (X.given[id]) h += `<h3>Story and Quests</h3>` + table('igiven', [
    {l: 'Given In', h: r => sw(r[0])},
    {l: 'Type', h: r => SCRIPT_KIND(r[0])},
    {l: 'Quantity', n: 1, h: r => r[1] || ''},
  ], X.given[id], {search: false});
  else if (X.scriptUse[id]) h += `<h3>Used In</h3><p>${X.scriptUse[id].map(sw).join(' · ')}</p>`;
  if (X.wornBy[id]) h += `<h3>Costume Piece</h3><p>Worn with ${X.wornBy[id].map(ilink).join(' · ')}</p>`;
  if (D.costumes?.[id]) h += `<h3>Costume Pieces</h3><p>${D.costumes[id].filter(I).map(ilink).join(' · ')}</p>`;
  // what owning this item unlocks (every game condition that checks for it, and the parts its pack gives)
  const ul = D.unlocks?.[id];
  if (ul?.length) {
    const rows = [], shopRow = {};
    for (const u of ul) {
      if (u[0] === 'part') rows.push({o: 0, k: 'Georama Part', w: ilink(u[1]) + ` <span class="sub">×${u[2]}</span>`, d: 'Added to your Georama parts'});
      else if (u[0] === 'shop') {
        const sh = D.shops?.[u[2]], who = `<a href="#/shop/${u[2]}">${esc(sh?.npc || (sh?.at ? 'Dahlia Exchange' : u[2]))}</a>`;
        if (shopRow[u[1]]) { if (!shopRow[u[1]].sh.includes(who)) shopRow[u[1]].sh.push(who); }
        else rows.push(shopRow[u[1]] = {o: 1, k: 'Sold in Shops', w: ilink(u[1]), sh: [who]});
      } else if (u[0] === 'recipe') rows.push({o: 2, k: 'Crafting Recipe', w: ilink(u[1]), d: esc(u[2])});
      else if (u[0] === 'color') rows.push({o: 3, k: 'Knight Color', w: `<span class="kcol" style="background:#${u[2]}"></span> Color ${u[1]}`, d: 'Knight color menu'});
      else if (u[0] === 'concierge') rows.push({o: 4, k: 'Guild Concierge', w: 'A guild concierge you can hire', d: 'Guild'});
      else if (u[0] === 'land') rows.push({o: 5, k: 'Georama Land', w: esc(u[1]), d: 'A land you can build your town on'});
    }
    rows.forEach(r => { if (r.sh) r.d = r.sh.join(' · '); });
    rows.sort((a, b) => a.o - b.o);
    h += `<h3>Unlocks</h3>` + table('iunl', [
      {l: 'Type', v: r => r.o, h: r => esc(r.k)},
      {l: 'What', h: r => r.w},
      {l: 'Where', h: r => r.d || ''},
    ], rows, {search: rows.length > 12, sort: 0});
  }
  if (Array.isArray(stat)) {
    const tot = Object.values(D.statues).filter(v => v[0] === stat[0]).reduce((a, v) => a + v[1], 0);
    h += `<h3>Statue Commission</h3><p>In <a href="#/georama/statues"><b>Statue Pack ${stat[0]}</b></a> at the Georama statue maker: ${tot ? `about <b>${(stat[1] / tot * 100).toFixed(1)}%</b> chance each time you commission that pack` : ''}.</p>`;
  }
  if (stG) {
    // names = who wears it at the start; 'bag:<n>' = in the avatar's bag when a new game starts
    const wear = stG.filter(x => !x.startsWith('bag:')), bag = stG.find(x => x.startsWith('bag:'));
    h += `<h3>${it.g === 'Equipment' ? 'Starting Equipment' : 'Starting Items'}</h3>${wear.length ? `<p>At the start of a new game, with ${wear.map(esc).join(', ')}.</p>` : ''}${bag ? `<p>In the avatar's bag when a new game starts from WKC1${+bag.slice(4) > 1 ? ` (×${bag.slice(4)})` : ''}</p>` : ''}`;
  }
  if (store) h += `<h3>Online Store</h3><p>Sold in the game's Online Store (downloadable content).</p>`;
  if (gift) h += `<h3>Georama Gift</h3><p>Residents of your Georama can give it as a present.</p>`;
  if (ch.length) h += `<h3>Treasure Chests</h3>` + table('ichest', [
    {l: 'Where', v: r => r.q ? qname(r.q) : mname(r.map), h: r => r.q ? qlink(r.q) : mlink(r.map)},
    {l: 'Map', v: r => mname(r.map), h: r => r.q ? mlink(r.map) : ''},
    {l: 'Chance per Chest', n: 1, v: r => r.pct ?? 101, h: r => r.pct != null ? r.pct + '%' : '<span class="sub">Fixed</span>'},
    ...(ch.some(r => r.run != null) ? [{l: 'Chance per Run', n: 1, v: r => r.run ?? 101, h: r => r.run != null ? `${r.run}%` : ''}] : []),
    {l: 'Quantity', n: 1, v: r => r.n, h: r => r.n},
  ], ch, {search: false, sort: 0});
  // the reward tables mix two lists whose weights are on different scales, so only the quests are shown
  if (rw.length) h += `<h3>Quest Reward</h3>` + table('ireward', questCols(true), rw, {search: rw.length > 12, sort: 2, rowlink: r => '#/quest/' + r.q});
  if (ap.length) h += `<h3>From Appraisal</h3><p class="sub">Appraising one of these unidentified items can give this one.</p>` + ap.map(ilink).join(' · ');
  if (apTo.length) h += `<h3>Appraisal Results</h3><p class="sub">Take it to an appraiser: it becomes one of these.</p>` + table('iappr', [
    {l: 'Item', v: r => iname(r.id), h: r => ilink(r.id)},
    {l: 'Level', n: 1, v: r => reqKey(I(r.id)?.st), h: r => I(r.id)?.st?.lv ?? ''},
  ], apTo.map(id => ({id: String(id)})), {search: false, sort: 1});
  if (X.usedIn[id]) h += `<h3>Used to Craft</h3>` + recipeTable('iused', X.usedIn[id], id);
  const uu = X.upgradeUse[id] || [];
  const uuCols = [
    {l: 'Item', v: r => iname(r.id), h: r => ilink(r.id)},
    {l: 'Levels', n: 1, v: r => r.from * 100 + r.to, h: r => r.from === r.to ? `+${r.from}` : `+${r.from} – +${r.to}`},
    ...(uu.some(r => r.path) ? [{l: 'Enhancement', v: r => r.path || 'Normal', h: r => r.path ? `${gameIcon(ENH_PATHS.find(p => p[0] === r.path)[1], r.path)} ${esc(r.path)}` : 'Normal'}] : []),
    {l: 'Total Needed', n: 1, v: r => r.total, h: r => `<b>×${fmtN(r.total)}</b>`},
  ];
  if (uu.length) h += `<h3>Used to Enhance</h3><p class="sub">How many of this material each item needs, in total, across the levels listed.</p>` +
    table('iupg', uuCols, uu, {search: uu.length > 12, sort: uuCols.length - 1, dir: -1, ph: 'Filter items…'});
  const cb = D.carried?.[id];
  if (!stG && !store && !pk && gp === undefined && stat === undefined && !gift && !so.length && !tr && !D.stones?.pts?.[id] && !ch.length && !rw.length && !ap.length && !dr.length && !ga.length && !X.madeBy[id] && !X.given[id] && !X.scriptUse[id] && !X.wornBy[id])
    h += `<div class="note">No way to obtain it was found in the game tables${cb ? `. It is only seen equipped on ${cb.map(esc).join(', ')}` : ' (it may be given in a story event, or be unused)'}.</div>`;
  if (dr.length) h += `<div class="note">${WEIGHT_NOTE}</div>`;
  return page(h);
};

// ---------- enemies ----------
const eLv = e => { const al = e.vars.flatMap(v => v.places), ok = al.filter(released), ps = ok.length ? ok : al; return [Math.min(...ps.map(p => p.lv[0])), Math.max(...ps.map(p => p.lv[1]))]; };
// enemy size class (chara_visual 330 — likely): 0 Scorpions, Vespids…; 1 Trolls, Fenrir…; 2 the biggest bosses
// chara_visual 330: 0 small, 1 large, 2 the biggest bosses; the game itself only separates 0 from 1–2
const SIZE_LABEL = ['Small', 'Large', 'Large · Giant'];
P.enemies = () => {
  crumbs([['World', '#/'], ['Enemies', '#/enemies']]);
  const rows = D.enemies.map((e, i) => ({i, e, lv: eLv(e), pl: e.vars.flatMap(v => v.places).filter(p => released(p) || !foeReal(e))})).map(r => ({...r, types: [...new Set(r.pl.map(p => p.t))], np: r.pl.length}));
  const out = rows.filter(r => !foeReal(r.e));
  const cols = [
    {l: 'Name', v: r => r.e.n, h: r => `<a href="#/enemy/${r.i}">${esc(r.e.n)}</a>`},
    {l: 'Level', n: 1, v: r => r.lv[0], h: r => lv(r.lv)},
    {l: 'Appears In', s: r => r.types.map(t => TYPE_LABEL[t]).join(' '), h: r => r.types.map(tpill).join(' ')},
    {l: 'Size', v: r => r.e.size ?? 9, h: r => r.e.size != null ? SIZE_LABEL[r.e.size] : ''},
    {l: 'Places', n: 1, v: r => r.np, h: r => r.np},
    {l: 'Drops', v: r => r.e.vars.filter(v => v.drop).length, h: r => { const n = r.e.vars.filter(v => v.drop).length; return n > 1 ? n + ' tables' : n ? 'Yes' : '<span class="sub">—</span>'; }},
  ];
  return page(`<h1>Enemies</h1><p class="lead">Every enemy that appears on maps and in quests, with levels and drop tables.</p>` +
    table('en', cols, rows.filter(r => foeReal(r.e)), {ph: 'Filter enemies…', rowlink: r => '#/enemy/' + r.i, limit: 400,
      filter: {opts: [['', 'All'], ['field', 'On the Field'], ['story', 'In the Story'], ['roam', 'Free Roaming'], ['quest', 'In Quests'], ['boss', 'Bosses']], fn: (r, f) => r.types.includes(f)},
      filter2: {opts: [['', 'All Sizes'], ['0', 'Small Enemies'], ['1', 'Large Enemies']], fn: (r, f) => f === '0' ? r.e.size === 0 : r.e.size >= 1}}) +
    (out.length ? sec(UNREL, count(out.length, 'enemy', 'enemies'), 'var(--mute)') + `<p class="sub">Only in quests that are not in the game's list.</p>` + table('enun', cols, out, {search: false, rowlink: r => '#/enemy/' + r.i}) : ''));
};
// Drops are shown by tier, the way the community sorts them: a tier is a set of monster parts (Mini Scorpion
// parts, then Scorpion parts, then Scorpion …+ parts, then Exoskeleton). The game's drop tables are split by enemy
// level; the tiers are found from where the parts change, and each tier shows the levels that give it.
const TIERS = [[1, 35], [36, 50], [51, 80], [81, 999]];
const lvTxt = r => r[1] >= 99 ? `Lv ${r[0]}+` : `Lv ${lv(r)}`;
const isParts = id => I(id)?.s === 'Monster Parts';
// the items that define a tier: monster parts, else anything but Pearls/Gems and elemental shards (human enemies)
function tierItems(b) {
  const p = b.it.map(x => x[0]).filter(isParts);
  return new Set(p.length ? p : b.it.map(x => x[0]).filter(id => !['Pearls', 'Elemental'].includes(I(id)?.s)));
}
// split a table into (at most) four tiers at the three biggest changes of tier items between level brackets;
// ties go to the usual tier lines (Lv 36, 51, 81)
function dropCols(tab) {
  // no monster parts at all (human enemies: potions, Pearls, Gems): the usual tier lines, Lv 36, 51 and 81
  if (!tab.some(b => b.it.some(([id]) => isParts(id)))) {
    return TIERS.map(([a, z], k) => {
      const br = tab.filter(b => b.lv[0] >= a && b.lv[0] <= z);
      return br.length ? {t: k + 1, br, lv: [br[0].lv[0], br[br.length - 1].lv[1]]} : null;
    }).filter(Boolean);
  }
  const sets = tab.map(tierItems);
  const cuts = [];
  for (let k = 1; k < tab.length; k++) {
    const A = sets[k - 1], B = sets[k], uni = new Set([...A, ...B]);
    const same = [...A].filter(x => B.has(x)).length;
    const d = uni.size ? 1 - same / uni.size : 0;
    if (d > 0) cuts.push({k, d: d + ([36, 51, 81].includes(tab[k].lv[0]) ? 0.01 : 0)});
  }
  const at = cuts.sort((x, y) => y.d - x.d).slice(0, 3).map(c => c.k).sort((x, y) => x - y);
  const cols = [];
  [0, ...at].forEach((s, i) => { const br = tab.slice(s, i < at.length ? at[i] : tab.length); cols.push({br, lv: [br[0].lv[0], br[br.length - 1].lv[1]]}); });
  // four groups = Tiers 1–4; fewer: name each by the usual tier its levels start in
  cols.forEach((c, i) => { c.t = cols.length === 4 ? i + 1 : TIERS.findIndex(([a, z]) => c.lv[0] >= a && c.lv[0] <= z) + 1; });
  cols.forEach((c, i) => { if (i && c.t <= cols[i - 1].t) c.t = cols[i - 1].t + 1; });
  return cols;
}
// How a kill drops items (EBOOT 0x3c14dc, Confirmed): the game draws N times, N = random from the bracket's
// min to max (row 221), +1 with the Item Drop Ticket. The items are first sorted by weight, lowest first (equal
// weights keep table order, list insert 0x3a8dc4); in each draw the game goes down that list and gives the first
// item that passes. The weights are turned into chances first so that each item comes out with exactly its
// weight in % per draw. If the weights add up to less than 100, the rest is "nothing" for that draw; if they add
// up to more, the most common items only get what is left.
const gameOrder = b => b.it.map((x, j) => j).sort((a, c) => b.it[a][1] - b.it[c][1] || a - c);
function drawChances(b) {
  let left = 100;
  const ch = [];
  gameOrder(b).forEach(j => { const c = Math.max(0, Math.min(b.it[j][1], left)); left -= c; ch[j] = c; });
  return ch;
}
// Breaking a part (Head, Tail…) gives one item, once per fight per part (game code, see FORMATS). The game runs the same roll
// as a kill (N draws) and keeps only the first item of the result, which is in the sorted order above: the rarest
// item that came out in any draw. Chance of item i = average over N of (1 − A)^N − (1 − A − c)^N, where c is its
// chance per draw and A the chances of the rarer items before it. Without the Item Drop Ticket.
function breakChances(b) {
  const ch = drawChances(b), q = b.q || [1, 1], out = [];
  let A = 0;
  gameOrder(b).forEach(j => {
    const a = 1 - A / 100, z = Math.max(0, a - ch[j] / 100);
    let s = 0;
    for (let n = q[0]; n <= q[1]; n++) s += a ** n - z ** n;
    out[j] = 100 * s / (q[1] - q[0] + 1);
    A += ch[j];
  });
  return out;
}
// items of one column: an item found only in part of the column gets the enemy levels that give it
// pick: a click on the row selects the item on the enemy page (see dropBody); its name and icon open the item's page
const itemGo = id => WEB ? `${iimg(id)}<i class="dn">${esc(iname(id))}</i>` : `<a class="igo" href="#/item/${id}">${iimg(id)}<i class="dn">${esc(iname(id))}</i></a>`;
// extra: ids shown as extra items (special drops)
function dropItems(br, span, brk, pick, extra) {
  const rows = new Map();
  br.forEach(b => { const bl = [Math.max(b.lv[0], span[0]), Math.min(b.lv[1], span[1])], ch = drawChances(b), bk = brk ? breakChances(b) : []; b.it.forEach(([id, w], j) => {
    const r = rows.get(id) || rows.set(id, {id, ws: [], cs: [], bk: [], lv: [...bl], bs: new Set()}).get(id);
    r.ws.push(w); r.cs.push(ch[j]); if (brk) r.bk.push(bk[j]); r.lv = [Math.min(r.lv[0], bl[0]), Math.max(r.lv[1], bl[1])]; r.bs.add(b);
  }); });
  // monster parts first; Pearls, Gems, shards, potions… under "Other Items", by the enemy levels that give them
  const kindOf = r => iname(r.id).replace(/ Lv\. \d+$/, ''), all = [...rows.values()], parts = all.filter(r => isParts(r.id)), rest = all.filter(r => !isParts(r.id));
  const kinds = [...new Set(rest.map(kindOf))];
  rest.sort((a, b) => a.lv[0] - b.lv[0] || a.lv[1] - b.lv[1] || kinds.indexOf(kindOf(a)) - kinds.indexOf(kindOf(b)));
  const rng = (a, f) => { const lo = Math.min(...a), hi = Math.max(...a); return f(lo) === f(hi) ? f(lo) : f(lo) + '–' + f(hi); };
  const whenOf = r => r.lv[0] <= span[0] && r.lv[1] >= span[1] && r.bs.size === br.length ? '' : `Enemy Lv ${lv(r.lv)}`;
  const row = (r, inGroup) => {
    const pct = rng(r.cs, fmtW) + '%', when = inGroup ? '' : whenOf(r);
    const name = pick ? `<span class="dit">${itemGo(r.id)}</span>` : ilink(r.id);
    const cut = r.cs.some((c, k) => c < r.ws[k]);
    return `<div class="drow${pick && String(r.id) === EDROP?.id ? ' sel' : ''}${extra?.has(r.id) ? ' extra' : ''}"${pick ? ` data-dsel="${r.id}" role="button" tabindex="0"` : ''}><span>${name}${when ? ` <span class="lvq">${when}</span>` : ''}</span><b title="Chance per draw. Weight in the game table: ${rng(r.ws, fmtW)}${cut ? ' (the weights before it already use up the 100%)' : ''}">${pct}</b>${brk ? `<b class="brk" title="Chance that breaking a part gives this item (one item per part): ${rng(r.bk, fmtB)}%">${rng(r.bk, fmtB).includes('–') ? rng(r.bk, x => x < 10 ? fmtB(x) : String(Math.round(x))) : fmtB(r.bk[0])}%</b>` : ''}</div>`;
  };
  // draws per kill (row 221) and the chance that a draw gives nothing
  const q = br.filter(b => b.q).map(b => b.q), none = br.map(b => Math.max(0, 100 - b.it.reduce((s, x) => s + x[1], 0)));
  const draws = q.length ? rng(q.map(x => x[0]), String) === rng(q.map(x => x[1]), String) && q.every(x => x[0] === x[1]) ? String(q[0][0])
    : `${Math.min(...q.map(x => x[0]))}–${Math.max(...q.map(x => x[1]))}` : '?';
  return `<div class="dinfo"><span title="Draws per kill: random from min to max, +1 with the Item Drop Ticket">${draws} draw${draws === '1' ? '' : 's'} per kill</span>` +
    `${Math.max(...none) > 0 ? `<span title="Chance that one draw gives nothing">nothing ${rng(none, fmtW)}%</span>` : ''}</div>` +
    `<div class="drow dhead"><span></span><b>Per Draw</b>${brk ? '<b class="brk">On Break</b>' : ''}</div>` + parts.map(r => row(r)).join('') +
    rest.map((r, k) => { const w = whenOf(r), first = !k || w !== whenOf(rest[k - 1]);
      return (first && (parts.length || w) ? `<div class="dsub">${parts.length ? 'Other Items' : ''}${w ? `<span class="lvq">${w}</span>` : ''}</div>` : '') + row(r, true); }).join('');
}
// where a drop table is used, in a few words
function varLabel(v, places) {
  const qs = [...new Set(places.map(p => p.q).filter(Boolean))];
  const ty = places.some(p => p.t === 'boss') ? 'Boss' : qs.length ? qshort(qs[0]) : 'Field';
  const what = qs.length ? qs.slice(0, 2).map(q => esc(qname(q))).join(', ') + (qs.length > 2 ? ` +${qs.length - 2} more` : '') : [...new Set(places.map(p => mname(p.map)))].map(esc).join(', ');
  return `${ty}: ${what}`;
}
// weaknesses and resistances of the whole body (ene_btl_param 161, first part), by level bracket:
// [[level min, max], [Slash, Thrust, Strike, Fire, Water, Wind, Earth]]; positive = resists (takes less damage),
// negative = weak (takes more) — game code: damage ×(1 + 0.01 × (ATK − DEF − resist)), kept between ×0.5 and ×2 (0x5abb74). Colours for the player: weak = good (green), resists = bad (red)
const RES_KIND = [['Slash', 'ico_attr_s'], ['Thrust', 'ico_attr_t'], ['Strike', 'ico_attr_a'], ['Fire', 'ico_attr_f'], ['Water', 'ico_attr_i'], ['Wind', 'ico_attr_w'], ['Earth', 'ico_attr_e']];
const AIL_KIND = [['Poison', 'ico_ab_poi'], ['Paralysis', 'ico_ab_par'], ['Sleep', 'ico_ab_sle'], ['Silence', 'ico_ab_sil'], ['Shackle', 'ico_ab_bin'], ['KO', 'ico_ab_gro']];
// the values of an enemy by drop tier: [{t, l: levels it has there, g: [{l: levels, w: places, parts: [[name, 7 values]], s: [[level, place, 6 ailments]]}]}].
// g has one entry for each different set of values: by level, or by quest when the same level has several
function resTiers(e, cols) {
  const at = new Map();
  for (const [sk, pl] of Object.entries(D.calc?.mons?.[e.n] || {})) for (const [w, ls] of Object.entries(pl)) for (const l of ls) {
    const f = dcFoe(sk, l);
    if (!f) continue;
    const pn = D.calc.pn?.[sk] || [], by = new Map();
    // parts with the same values share a row; the first part (whole body) has no value of its own when there are others
    f.parts.forEach((p, i) => {
      if (!i && f.parts.length > 1) return;
      const v = RES_KIND.map(([k]) => p[k]), k = v.join();
      (by.get(k) || by.set(k, {v, n: []}).get(k)).n.push(f.parts.length > 1 ? pn[i] || `Part ${i}` : 'Whole Body');
    });
    // "Head (1), Head (2)" → "Head" and "Right Leg, Left Leg" → "Legs", only when the whole group is in the same row
    const rows = [...by.values()], base = n => n.replace(/ \(\d+\)$/, '').replace(/^(?:Right|Left) (\w+)$/, '$1s'), all = rows.map(x => x.n.map(base));
    const parts = rows.map((x, i) => [[...new Set(x.n.map(n => all.some((o, j) => j !== i && o.includes(base(n))) ? n : base(n)))].join(', '), x.v]).sort((a, b) => a[1][0] + a[1][1] + a[1][2] - b[1][0] - b[1][1] - b[1][2]);
    const ail = D.calc.ail?.[sk], key = JSON.stringify(parts);
    const o = at.get(key) || at.set(key, {parts, s: []}).get(key);
    o.s.push([l, w, ail && ail.join()]);
  }
  return cols.map((c, i) => {
    const hi = i === cols.length - 1 ? Infinity : c.lv[1];
    const g = [...at.values()].map(o => ({parts: o.parts, s: o.s.filter(([l]) => l >= c.lv[0] && l <= hi)})).filter(o => o.s.length)
      .map(o => ({...o, l: [Math.min(...o.s.map(x => x[0])), Math.max(...o.s.map(x => x[0]))], w: [...new Set(o.s.map(x => x[1]))]})).sort((a, b) => a.l[0] - b.l[0] || a.l[1] - b.l[1]);
    return g.length ? {t: c.t, g, l: [g[0].l[0], Math.max(...g.map(x => x.l[1]))]} : null;
  }).filter(Boolean);
}
let ERES = null;      // the enemy page's tables: {T: resTiers, t: open tier, g: open set, x: other quests' status effects shown}
function resBody() {
  const {T, t, g} = ERES, c = T[t], x = c.g[g], th = ([n, ic]) => `<th><span>${ic ? gameIcon(ic, n) : ''}${n}</span></th>`;
  const cell = v => v < 0 ? `<td class="weak">+${-v}%</td>` : v > 0 ? `<td class="strong">−${v}%</td>` : '<td>—</td>';
  // sets that follow one another by level get buttons; several sets at the same level are told apart by their quests
  const byLv = c.g.every((o, i) => !i || o.l[0] > c.g[i - 1].l[1]);
  const pick = c.g.length < 2 ? '' : byLv ? `<div class="gseg reslv">${c.g.map((o, i) => `<button data-resg="${i}"${i === g ? ' class="on"' : ''}>Lv. ${lv(o.l)}</button>`).join('')}</div>`
    : `<select class="reslv" data-resg>${c.g.map((o, i) => `<option value="${i}"${i === g ? ' selected' : ''}>Lv. ${lv(o.l)} · ${esc([...new Set(o.w.map(dcPlaceName))].slice(0, 3).join(', '))}${new Set(o.w.map(dcPlaceName)).size > 3 ? '…' : ''}</option>`).join('')}</select>`;
  return `<div class="chips sm">${T.map((o, i) => `<a class="chip${i === t ? ' on' : ''}" data-rest="${i}">Tier ${o.t} <small>Lv. ${lv(o.l)}</small></a>`).join('')}</div>${pick}
    <div class="restbl"><table><tr><th>Body Part</th>${RES_KIND.map(th).join('')}</tr>${x.parts.map(([n, v]) => `<tr><td class="lv">${esc(n)}</td>${v.map(cell).join('')}</tr>`).join('')}</table></div>` +
    ailHtml(x.s, th, cell);
}
// resistance to the ailments: the values most places share; the quests with other values open with a click on the arrow
function ailHtml(s, th, cell) {
  const by = new Map();
  s.forEach(([, w, a]) => { if (a) (by.get(a) || by.set(a, new Set()).get(a)).add(dcPlaceName(w)); });
  if (!by.size) return '';
  const rows = [...by].sort((a, b) => b[1].size - a[1].size), many = rows.length > 1, vals = a => a.split(',').map(v => +v >= 100 ? '<td class="strong">Immune</td>' : cell(+v)).join('');
  const names = w => esc([...w].join(', '));
  return `<h3>Status Effects</h3><div class="restbl ailtbl"><table><tr>${many ? '<th></th>' : ''}${AIL_KIND.map(th).join('')}</tr>
    <tr${many ? ` class="ailgen${ERES.x ? ' open' : ''}" data-resx` : ''}>${many ? `<td class="lv">${icon('chev', 'currentColor')}${rows[0][1].size > 1 ? 'General' : names(rows[0][1])}</td>` : ''}${vals(rows[0][0])}</tr>
    ${many && ERES.x ? rows.slice(1).map(([a, w]) => `<tr><td class="lv sub2">${names(w)}</td>${vals(a)}</tr>`).join('') : ''}</table></div>`;
}
function resHtml(e, cols) {
  const T = resTiers(e, cols);
  if (!T.length) return '';
  ERES = {T, t: T.length - 1, g: 0};
  return `<h3>Weaknesses &amp; Resistances</h3><div id="eres">${resBody()}</div>`;
}
document.addEventListener('click', ev => {
  const b = ev.target.closest?.('[data-rest],button[data-resg],[data-resx]');
  if (!b || !ERES) return;
  if ('resx' in b.dataset) ERES.x = !ERES.x; else if (b.dataset.rest) { ERES.t = +b.dataset.rest; ERES.g = 0; } else ERES.g = +b.dataset.resg;
  b.closest('#eres').innerHTML = resBody();
});
document.addEventListener('change', ev => { if (ev.target.matches?.('select[data-resg]') && ERES) { ERES.g = +ev.target.value; ev.target.closest('#eres').innerHTML = resBody(); } });
// ---------- the enemy page's drops ----------
// {i: enemy, pl: its places (enemyPlaces), main: its main drop table, id: picked item}
let EDROP = null;
const lvsOf = p => p.ls || [...new Set(p.lv)];                                  // the enemy's exact levels in a place
const brAt = (v, l) => v?.drop ? D.drops[v.drop].find(b => l >= b.lv[0] && l <= b.lv[1]) : null;
const brSig = b => b ? JSON.stringify([b.q, b.it]) : '';
// every place of the enemy with the brackets of the drop table its levels use there, the tiers of those levels, and
// sp: its drops are not the ones the main table gives at the same level
function enemyPlaces(e, main) {
  const cols = main ? dropCols(D.drops[main.drop]) : [];
  return e.vars.flatMap(v => v.places.map(p => {
    const ls = lvsOf(p), br = [...new Set(ls.map(l => brAt(v, l)).filter(Boolean))];
    return {p, v, br, sp: br.length > 0 && v !== main && ls.some(l => brSig(brAt(v, l)) !== brSig(brAt(main, l))),
      ts: [...new Set(ls.map(l => cols.find(c => l >= c.lv[0] && l <= c.lv[1])?.t).filter(Boolean))].sort((a, b) => a - b)};
  }));
}
// one row per place: enemies of the same name can have different drop tables there (os)
function byPlace(list) {
  const by = new Map();
  list.forEach(o => {
    const k = [o.p.t, o.p.map, o.p.q].join('|'), r = by.get(k) || by.set(k, {p: {...o.p, lv: [...o.p.lv]}, os: [], sp: false, tier: false, ts: []}).get(k);
    r.p.lv = [Math.min(r.p.lv[0], o.p.lv[0]), Math.max(r.p.lv[1], o.p.lv[1])];
    if (!o.br.length) return;
    r.os.push(o);
    if (o.sp) r.sp = true; else { r.tier = true; r.ts = [...new Set([...r.ts, ...o.ts])].sort((a, b) => a - b); }
  });
  return [...by.values()];
}
const PLACE_BASE = [
  {l: 'Type', v: r => TYPE_LABEL[r.p.t] || r.p.t, h: r => tpill(r.p.t)},
  {l: 'Map', v: r => mname(r.p.map), h: r => mlink(r.p.map)},
  {l: 'Quest', v: r => r.p.q ? qname(r.p.q) + ' ' + r.p.q : '', h: r => r.p.q ? qlink(r.p.q) : '—'},
  {l: 'GR', n: 1, v: r => D.quests[r.p.q]?.gr || 0, h: r => D.quests[r.p.q]?.gr || ''},
  {l: 'Level', n: 1, v: r => r.p.lv[0], h: r => lv(r.p.lv)},
];
const PLACE_COLS = [...PLACE_BASE,
  {l: 'Drops', v: r => !r.os.length ? 9 : r.tier ? r.ts[0] || 0 : 8, s: r => !r.os.length ? 'none' : r.ts.map(t => 'tier ' + t).join(' ') + (r.sp ? ' special' : ''),
    h: r => { if (!r.os.length) return '<span class="sub">None</span>';
      const t = r.tier ? (r.ts.length ? 'Tier ' + (r.ts.length > 1 ? r.ts[0] + '–' + r.ts[r.ts.length - 1] : r.ts[0]) : 'All Levels') : '';
      return `<span class="dkind">${t}${t && r.sp ? ' + ' : ''}${r.sp ? '<a data-gosp>Special</a>' : ''}</span>`; }}];
// a table of places; the left-over test content folded under it
function placeLists(id, cols, pl, old) {
  if (cols === PLACE_COLS) { pl = byPlace(pl); old = byPlace(old); }
  const t = (id, l) => table(id, cols, l, {search: l.length > 10, sort: 4, limit: 100,
    filter: l.length > 10 && cols === PLACE_COLS ? {opts: [['', 'All'], ...['field', 'story', 'roam', 'quest', 'boss'].filter(k => l.some(o => o.p.t === k)).map(k => [k, TYPE_LABEL[k]]), ...(l.some(o => o.sp) ? [['sp', 'Special Drops']] : [])], fn: (r, f) => f === 'sp' ? r.sp : r.p.t === f} : null});
  return (pl.length ? t(id, pl) : '') + (old.length ? `<details class="fold"${pl.length ? '' : ' open'}><summary>${QKIND[3][1]} <span class="sub">${old.length}</span></summary>${t(id + 'x', old)}</details>` : '');
}
// the places that give an item: one row per place, with the draws and the chances of the brackets that have it
function itemPlaces(id) {
  const by = new Map();
  EDROP.pl.forEach(o => o.br.forEach(b => {
    const js = b.it.map((x, j) => String(x[0]) === id ? j : -1).filter(j => j >= 0);
    if (!js.length) return;
    const ls = lvsOf(o.p).filter(l => l >= b.lv[0] && l <= b.lv[1]), k = [o.p.t, o.p.map, o.p.q].join('|');
    const r = by.get(k) || by.set(k, {p: {...o.p, lv: [999, 0]}, qs: [], c: [], bk: []}).get(k);
    r.p.lv = [Math.min(r.p.lv[0], ...ls), Math.max(r.p.lv[1], ...ls)];
    if (b.q) r.qs.push(...b.q);
    const ch = drawChances(b), bk = breakChances(b), sum = a => js.reduce((n, j) => n + a[j], 0);
    r.c.push(sum(ch)); r.bk.push(sum(bk));
  }));
  return [...by.values()];
}
// the items of a bracket that the main table does not give at the same level (shown in another color)
const extraItems = (b, l) => { const N = new Set((brAt(EDROP.main, l)?.it || []).map(x => x[0])); return new Set(b.it.map(x => x[0]).filter(id => !N.has(id))); };
// the drops that are not the tiers' ones: one card per quest or place (places with the same drops share it), with one
// list per drop table there. Returns [number of places, html]
function specialCards(list, brk) {
  const place = new Map(), rows = new Map();
  list.filter(o => o.sp).forEach(o => {
    const k = [o.p.t, o.p.map, o.p.q].join('|'), r = place.get(k) || place.set(k, {p: o.p, lv: [], lines: new Map()}).get(k);
    o.br.forEach(b => {
      const ls = lvsOf(o.p).filter(l => l >= b.lv[0] && l <= b.lv[1] && brSig(b) !== brSig(brAt(EDROP.main, l)));
      if (!ls.length) return;
      r.lv.push(...ls);
      const extra = extraItems(b, ls[0]), g = brSig(b) + [...extra], x = r.lines.get(g) || r.lines.set(g, {b, g, extra, ls: []}).get(g);
      x.ls.push(...ls);
    });
  });
  const span = a => lv([Math.min(...a), Math.max(...a)]);
  [...place.values()].sort((a, b) => Math.min(...a.lv) - Math.min(...b.lv)).forEach(r => {
    const ln = [...r.lines.values()].sort((a, b) => Math.min(...a.ls) - Math.min(...b.ls));
    ln.forEach((x, k) => { x.lab = ln.length < 2 ? '' : new Set(ln.map(y => span(y.ls))).size === 1 ? D.enemies[EDROP.i].n + ' ' + String.fromCharCode(65 + k) : 'Lv ' + span(x.ls); });
    const key = ln.map(x => x.lab + x.g).join('~'), g = rows.get(key) || rows.set(key, {ln, at: []}).get(key);
    g.at.push({p: r.p, lv: span(r.lv)});
  });
  const where = ({p, lv}) => `<div class="spat">${p.q ? qlink(p.q) : mlink(p.map)}<small>${p.t === 'boss' ? 'Boss · ' : ''}${p.q ? mlink(p.map) + ' · ' : ''}Lv ${lv}${D.quests[p.q]?.gr ? ' · GR ' + D.quests[p.q].gr : ''}</small></div>`;
  return [place.size, !rows.size ? '' : `<div class="tiers sptiers${brk ? ' brk' : ''}">${[...rows.values()].map(g => {
    return `<div class="tier${g.ln.length > 1 ? ' wide' : ''}"><div class="sphead"><div class="spats">${g.at.map(where).join('')}</div></div>${
      g.ln.length > 1 ? `<div class="spcols">${g.ln.map(x => `<div><div class="splab">${esc(x.lab)}</div>${dropItems([x.b], x.b.lv, brk, true, x.extra)}</div>`).join('')}</div>`
        : dropItems([g.ln[0].b], g.ln[0].b.lv, brk, true, g.ln[0].extra)}</div>`; }).join('')}</div>`];
}
// the special drops stay folded until opened, then open on every enemy
let SPOPEN = false;
document.addEventListener('toggle', ev => { if (ev.target.classList?.contains('spfold')) SPOPEN = ev.target.open; }, true);
function dropBody() {
  const e = D.enemies[EDROP.i], main = EDROP.main = mainVar(e), cols = dropCols(D.drops[main.drop]), brk = !!e.brk?.length;
  const live = EDROP.pl.filter(o => released(o.p)), old = EDROP.pl.filter(o => !released(o.p));
  // DLC and Free Monster quests need only GR 1 whatever their level, so they are left out of the GR range
  const grOf = q => { const x = D.quests[q]; return x?.gr && !(x.gr === 1 && (x.lv || 0) > 20) ? x.gr : null; };
  const grTxt = pl => { const g = [...new Set(pl.map(p => grOf(p.q)).filter(x => x))].sort((a, b) => a - b);
    return g.length ? `GR ${g[0] === g[g.length - 1] ? g[0] : g[0] + '–' + g[g.length - 1]}` : ''; };
  const rng = (a, f) => { const lo = Math.min(...a), hi = Math.max(...a); return f(lo) === f(hi) ? f(lo) : f(lo) + '–' + f(hi); };
  // only the levels this enemy really has: brackets no place uses are left out
  const cards = cols.map((c, k) => {
    const ls = main.places.flatMap(lvsOf).filter(l => l >= c.lv[0] && l <= c.lv[1]);
    const used = c.br.filter(b => ls.some(l => l >= b.lv[0] && l <= b.lv[1]));
    const span = ls.length ? [Math.min(...ls), Math.max(...ls)] : c.lv;
    const gr = grTxt(main.places.filter(p => lvsOf(p).some(l => l >= c.lv[0] && l <= c.lv[1])));
    return `<div class="tier${used.length ? '' : ' off'}"><div class="th"><b>${cols.length > 1 ? 'Tier ' + c.t : 'All Levels'}</b> <span>${lvTxt(span)}${gr ? ' · ' + gr : ''}</span></div>${
      used.length ? dropItems(used, span, brk, true) : '<div class="sub">—</div>'}</div>`;
  }).join('');
  let h = `${brk ? `<div class="dbrk" title="Breaking the part gives one more item from the same table, once per fight: column On Break">Breakable: <b>${esc(e.brk.join(', '))}</b></div>` : ''}<div class="tiers">${cards}</div>`;
  const close = '<button class="dx" data-dsel="" title="Close">✕</button>';
  if (EDROP.id) {
    const l = itemPlaces(EDROP.id);
    h += `<div id="ewhere"><h3 class="dwh">Where to Get ${ilink(EDROP.id)}${close}</h3>` + placeLists('ewhere', [...PLACE_BASE,
      {l: 'Draws per Kill', n: 1, v: r => Math.max(0, ...r.qs), h: r => r.qs.length ? rng(r.qs, String) : '?'},
      {l: 'Per Draw', n: 1, v: r => Math.max(...r.c), h: r => `<b>${rng(r.c, fmtW)}%</b>`},
      ...(brk ? [{l: 'On Break', n: 1, v: r => Math.max(...r.bk), h: r => `<b class="brkc">${rng(r.bk, fmtB)}%</b>`}] : []),
    ], l.filter(r => released(r.p)), l.filter(r => !released(r.p))) + '</div>';
  }
  const [n, sl] = specialCards(live, brk), [n2, so] = specialCards(old, brk);
  if (sl || so) h += `<details class="fold spfold" id="espec"${SPOPEN ? ' open' : ''}><summary>Special Drops <span class="sub">${n || QKIND[3][1]}</span></summary>${sl}${
    so ? (sl ? `<details class="fold"><summary>${QKIND[3][1]} <span class="sub">${n2}</span></summary>${so}</details>` : so) : ''}</details>`;
  return h;
}
function dropPick(id) {
  EDROP.id = id || undefined;
  $('#edrop').innerHTML = dropBody();
  fillSquares();
  if (id) $('#ewhere')?.scrollIntoView({block: 'nearest', behavior: 'smooth'});
}
document.addEventListener('click', ev => {
  if (!EDROP || ev.target.closest('a.igo')) return;
  const s = ev.target.closest('#edrop [data-dsel]');
  if (s) { return dropPick(s.dataset.dsel === EDROP.id ? '' : s.dataset.dsel); }
  if (ev.target.closest('[data-gosp]')) { $('[data-qtab=drops]')?.click(); const x = $('#espec'); if (x) { x.open = true; x.scrollIntoView({block: 'start', behavior: 'smooth'}); } }
});
document.addEventListener('keydown', ev => { if (ev.key === 'Enter' && ev.target.matches?.('#edrop [data-dsel]')) ev.target.click(); });
// attacks of an enemy (its AI script, core/think.py): what they hit with, their stagger and when they are chosen
function foeAttacks(e) {
  const [z, l] = D.stagger?.[e.n] || [];
  if (!l) return '';
  const kind = r => r[3] < 0 ? '<span class="sub">No Damage</span>' : [r[3] ? 'Magic' : r[4].filter(k => k < 3).map(k => SK_V[k]).join(' + ') || 'Physical', ...r[4].filter(k => k > 3).map(k => SK_V[k])].join(' · ');
  const st = r => { if (r[3] < 0) return '<span class="sub">—</span>'; const f = t => stgName(stgReact(r[1], z, t)); return r[2] ? `<span class="sub">Knight</span> ${f(1)}` : f(0) === f(1) ? f(0) : `${f(0)} <span class="sub">· Knight</span> ${f(1)}`; };
  return `<div class="tbl"><table><thead><tr><th>Attack</th><th>Type</th><th>Stagger</th><th>When</th></tr></thead><tbody>${l.map(r => `<tr><td><b>${esc(r[0].replace(/^\+/, ''))}</b></td><td>${kind(r)}</td><td>${st(r)}</td><td>${r[5].length ? esc(r[5].join(' · ')) : '<span class="sub">Any Time</span>'}</td></tr>`).join('')}</tbody></table></div>
    <p class="sub"><a href="#/tools/stagger">How Stagger Works</a></p>`;
}
P.enemy = i => {
  const e = D.enemies[i];
  if (!e) return page('<h1>Enemy Not Found</h1>');
  crumbs([['World', '#/'], ['Enemies', '#/enemies'], [e.n, '']]);
  // main table: the common table used in the most places; the others are shown inside each tier, folded
  const main = mainVar(e);
  const mdl = (e.mdl || []).slice(0, 8);
  const meta = `<h1>${esc(e.n)}</h1><div class="meta">${foeReal(e) ? '' : unrelTag}${e.size != null ? `<span>${SIZE_LABEL[e.size]} Enemy</span>` : ''}<span>Level ${lv(eLv(e))}</span><span>Codes ${e.bases.map(b => `<code>${esc(b)}</code>`).join(' ') || '?'}</span></div>`;
  // HP at the lowest and highest level the enemy appears at (with its main drop table)
  const hp = main?.hp.length ? (([l0, h0, l1, h1]) => `<div class="stats"><div class="stat"><small>HP</small><b>${l0 === l1 ? fmtN(h0) : `${fmtN(h0)} – ${fmtN(h1)}`}</b><small>${l0 === l1 ? `Lv ${l0}` : `Lv ${l0} – Lv ${l1}`}</small></div></div>`)(main.hp) : '';
  const res = resHtml(e, main ? dropCols(D.drops[main.drop]) : TIERS.map((l, k) => ({t: k + 1, lv: l})));
  let h;
  if (mdl.length) {
    // the model takes the place of the icon; name and HP beside it, weaknesses in a third column
    h = `<div class="hero ehero"><div class="m3dcol"><div class="m3d" id="m3d" title="Drag to turn · Right-drag or Shift+drag to move · Scroll to zoom · Double-click to reset"><span class="sub">Loading 3D model…</span></div><div class="m3dbtn"><a href="#/tools/print/${i}">${icon('tool')} 3D Print</a><a href="#/tools/export/${i}">${icon('file')} Export Model</a></div></div><div class="hmain">${meta}${hp}</div>${res ? `<div class="eres">${res}</div>` : ''}</div>`;
    // several models (other looks of the same enemy): buttons named by the model package
    attachModel(mdl.map(p => [p.split('/').pop().replace('.hpk', ''), p]));
  } else h = `<div class="hero"><div class="ic">${icon('skull')}</div><div class="hmain">${meta}</div></div>` + hp + res;
  // Drops (by tier, and where to get the picked item) and every place it appears
  if (EDROP?.i !== i) EDROP = {i};
  EDROP.pl = enemyPlaces(e, main);
  const pl = EDROP.pl.filter(o => released(o.p)), old = EDROP.pl.filter(o => !released(o.p));
  h += tabBox('e', [...(main ? [['drops', 'Drops', '', `<div id="edrop">${dropBody()}</div>`]] : []),
    ...(D.stagger?.[e.n]?.[1].length ? [['attacks', 'Attacks', D.stagger[e.n][1].length, foeAttacks(e)]] : []),
    ['places', 'Where It Appears', byPlace(pl.length ? pl : old).length, placeLists('eplaces', PLACE_COLS, pl, old)]]);
  return page(h);
};

// ---------- maps ----------
P.maps = () => {
  crumbs([['World', '#/'], ['Maps', '#/maps']]);
  // Greede's districts (t04l, t04r) are shown inside Greede (t04c); maps without a name are test maps
  // maps the game never names (no world-map entry, no map_name_ text, no lobby quest) are test or unreleased maps
  const all = Object.values(X.maps).filter(m => !GREEDE_PARTS.includes(m.code)).sort((a, b) => a.code.localeCompare(b.code));
  const kind = m => !D.maps[m.code] ? 'Unreleased & Test Content' : m.code[0] === 't' ? 'Towns' : m.code[0] === 'f' ? 'Fields' : /^[deg]\d/.test(m.code) ? 'HomeTowns' : 'Other';
  return page(`<h1>Maps</h1><p class="lead">Game areas. Each map shows its enemies along the story, gathering points and the quests that take place there.</p>` +
    ['Fields', 'Towns', 'HomeTowns', 'Other', 'Unreleased & Test Content'].map(k => {
      const ms = all.filter(m => kind(m) === k);
      if (!ms.length) return '';
      return sec(k, count(ms.length, 'map', 'maps'), k === 'Fields' ? 'var(--green)' : k === 'Towns' ? 'var(--gold)' : k.startsWith('Unreleased') ? 'var(--mute)' : 'var(--violet)') +
        (k.startsWith('Unreleased') ? `<p class="sub">Maps the game never names or shows (no world-map entry, no name text, no lobby quest): left over from development.</p>` : '') +
        `<div class="cards">${ms.map(m => card('#/map/' + m.code, mapPic(m.code, icon(k === 'Towns' || k === 'HomeTowns' ? 'house' : 'map')), mname(m.code), `${m.code.toUpperCase()}${[...m.quests].some(isQuest) ? ' · ' + count([...m.quests].filter(isQuest).length, 'quest', 'quests') : ''}`)).join('')}</div>`;
    }).join('')) + loadMapPics();
};
// map pictures (the game's quest-menu images) are fetched one by one after the page is drawn
const MAPPIC = {};
const mapPic = (code, fallback) => `<span class="mappic" data-mappic="${code}">${MAPPIC[code] ? `<img src="${MAPPIC[code]}" alt="">` : fallback}</span>`;
// the map screen (R2) picture, built from /data/minimap (core/minimap.py); click to see it full size
const MINIMAP = {};
// points placed on the map (map_layout_<map>), by the game's group names; colors and labels are placeholders for now
const MMPT = {
  SearchPoint: ['Search Points (Not Gathering)', '#4fd67a'], TreasureBox: ['Treasure Boxes', '#f2c94c'],
  InitPos: ['Entry Points', '#5aa0ff'], LogicStone: ['Logic Stones', '#b07cff'], Board: ['Boards', '#ff9f43'],
  EnemySpawnPoint: ['Enemy Spawn Points', '#ff5b5b'], BossSpawnPoint: ['Boss Spawn Points', '#c0392b'], MiniMapIcon: ['Other Map Icons', '#ff7ac6'],
  UnusedEnemySpawnPoint: ['Unused Spawn Points', '#8a6a6a'], UnusedBossSpawnPoint: ['Unused Boss Spawn Points', '#7a5a5a'],
  MiniMapMarker: ['Map Exits', '#e0e0e0'], FreePoint: ['Free Points', '#8a94a6'],
  NextEpisodeMarker: ['Next Episode Markers', '#38d9d9'], Gateway: ['Gateways', '#ffffff'],
};
const MMHIDE = new Set();
const mmpt = g => MMPT[g] || [g, '#c0c0c0'];
// a point's legend key: gathering points go under the Georama stat of their items (G1…G9; G0 = other items)
const gtabOf = (code, q, lot) => lot && X.gtab[code + '|' + lot + '|' + (q || '')];
const mmkey = (code, p, q) => { const g = p[0] === 'SearchPoint' && gtabOf(code, q, p[4]); return g ? 'G' + spotType(g) : p[0] === 'MiniMapIcon' && p[5] >= 0 ? 'I' + p[5] : p[0]; };
const mmlabel = g => /^G\d+$/.test(g) ? (+g.slice(1) ? statName(+g.slice(1)) : 'Gathering (Other Items)') : /^I\d+$/.test(g) ? MMINAME[g.slice(1)] || 'Map Icon ' + g.slice(1) : mmpt(g)[0];
// the game's own map screen icon for a kind of point, where we have it
// MiniMapIcon points carry the game's icon number (map_<map>_minimap 120): key I<number>
const MMICON = {LogicStone: 'mm_icon08'};
// names as the game shows them (town place names in map_<town>_system_text; workshops from main_menu_text)
const MMINAME = {0: 'Armories', 1: 'General Stores', 2: 'Binding Posts', 3: 'Jewelers', 4: "Adventurer's Guilds", 5: 'Pubs',
  6: 'Map Icon 6', 7: 'Map Icon 7', 8: 'Logic Stones', 9: 'Papitaur Workshop', 10: 'Map Icon 10', 11: 'Target Monsters', 12: 'Darkgates',
  13: 'Incorruptus Workshops'};
const mmicon = g => /^G[1-9]$/.test(g) ? statIcon(+g.slice(1)) : /^I\d+$/.test(g) ? D.icons?.['mm_icon' + g.slice(1).padStart(2, '0')] || '' : D.icons?.[MMICON[g]] || '';
const mmmark = (g, cls) => mmicon(g) ? `<img class="${cls} ic" src="${mmicon(g)}" alt="">`
  : `<i class="${cls}" style="background:${/^G\d+$/.test(g) ? mmpt('SearchPoint')[1] : mmpt(g)[1]}"></i>`;
// the map with its points; with a quest, the quest's version (its own gathering tables, entry points…).
// el: the element to fill (id). Grid as on the game's map screen: letters across, numbers down.
const MMOFF = new Set(['EnemySpawnPoint', 'BossSpawnPoint']);   // many points: hidden until asked for
const mmGet = (code, q, images = true) => {
  const k = code + '|' + (q || '') + (images ? '' : '|n');
  // one request per map/quest, shared by everything that asks while it runs
  return MINIMAP[k] ||= API.minimap(code, q || null, images).then(r => r || [], () => []);
};
// pin: {k: layer, px, py: position in the layer's full grid, label} — only that layer and one marker, no legend
// opts.only(key): show only these kinds of point (with their own on/off legend); opts.spawns: enemy points list what
// can spawn there (ene_gen, see D.spawns)
function loadMinimap(code, q = null, elId = 'minimap', title = 'Map', pin = null, opts = {}) {
  setTimeout(async () => {
    let ls = await mmGet(code, q);
    // pin.alt: other spots [layer, px, py] (an NPC placed elsewhere at another point of the story)
    if (pin) { const all = [pin, ...(pin.alt || []).map(([k, px, py]) => ({k, px, py, label: pin.label2 || pin.label}))];
      ls = [...new Set(all.map(x => x.k))].filter(k => ls[k]).map(k => ({...ls[k], points: [], pins: all.filter(x => x.k === k)})); }
    const el = document.getElementById(elId);
    if (!el || !ls.length || !ls[0].url) return;
    const cnt = {};
    if (opts.only) ls = ls.map(l => ({...l, points: (l.points || []).filter(p => opts.only(mmkey(code, p, q)))}));
    // enemy maps: a spawn point that no ene_gen / boss_gen entry of this map or quest lists (row 421) is never used by
    // the spawner (0x956848 picks only among an entry's own points, +60) — its own kind, hidden at first
    const SPD = opts.spawns ? D.spawns?.[q ? q + '|' + code : code] || {} : null;
    ls.forEach(l => (l.points || []).forEach(p => {
      p.key = mmkey(code, p, q);
      if (SPD && /SpawnPoint$/.test(p[0]) && !SPD[String(p[8])]) p.key = 'Unused' + p[0];
      cnt[p.key] = (cnt[p.key] || 0) + 1;
    }));
    const off = new Set(opts.spawns ? ['UnusedEnemySpawnPoint', 'UnusedBossSpawnPoint'] : []);      // with opts.only: this map's own on/off
    const hidden = g => opts.only ? off.has(g) : MMHIDE.has(g) || (MMOFF.has(g) && !MMHIDE.has('+' + g));
    const order = [...[1, 2, 3, 4, 5, 6, 7, 8, 9, 0].map(k => 'G' + k), ...Object.keys(MMPT), ...Object.keys(MMINAME).map(k => 'I' + k)];
    const groups = order.filter(g => cnt[g]).concat(Object.keys(cnt).filter(g => !order.includes(g)));
    // the items of a gathering table with the chance of each (weight / total weight, game code 0x346a14);
    // tables in mode 1 give their items in turn
    const items = g => {
      if (!g) return '';
      const tot = g.it.reduce((a, x) => a + x[1], 0), by = new Map();
      g.it.forEach(([id, w]) => by.set(id, (by.get(id) || 0) + w));
      const rows = [...by].map(([id, w]) => [id, tot ? 100 * w / tot : 0]);
      if (!g.seq) rows.sort((a, b) => b[1] - a[1]);
      return '<div class="mtl">' + rows.map(([id, c]) => `<div><span>${esc(iname(id))}</span>${g.seq ? '' : `<b>${fmtB(c)}%</b>`}</div>`).join('') +
        (g.seq ? '<div class="sub">One per gathering, in turn</div>' : '') + '</div>' +
        (g.n ? `<div class="sub">${g.n[0] === g.n[1] ? g.n[0] : g.n[0] + '–' + g.n[1]} items per point</div>` : '');
    };
    const spawnTip = p => {
      const l = D.spawns?.[q ? q + '|' + code : code]?.[String(p[8])];
      if (!l) return '';
      return '<div class="mtl">' + l.map(([i, a, b]) => `<div><span>${esc(D.enemies[i].n)}</span><b>Lv. ${a === b ? a : a + '–' + b}</b></div>`).join('') + '</div>' +
        `<div class="sub">Can spawn here</div>`;
    };
    // a point that switches tables: its own list until the story chapter, then the other one
    const chap = (c, pre) => { const m = /chapter (\d+)/i.exec(c); return m ? (pre ? `Chapter 1–${m[1] - 1}` : `Chapter ${m[1]}+`) : (pre ? 'Before: ' : 'When: ') + c; };
    const one = t => t.replace(/Boxes$/, 'Box').replace(/(Points|Stones|Exits|Markers|Gateways|Boards|Icons)$/, w => w.slice(0, -1));
    const tip = p => `<div class="mth">${mmmark(p.key, 'mk')}<b>${esc(one(mmlabel(p.key)))}</b><span class="sub">${esc(p[6])}</span></div>` +
      (opts.spawns && /SpawnPoint$/.test(p[0]) ? (p.key.startsWith('Unused') ? '<div class="sub">Nothing spawns here in this map or quest</div>' : spawnTip(p)) : '') +
      ((p[7] || []).length && gtabOf(code, q, p[4]) ? `<div class="dsub">${esc(chap(p[7][0][1], true))}</div>` : '') + items(gtabOf(code, q, p[4])) +
      (p[7] || []).map(([lot, cond]) => gtabOf(code, q, lot) ? `<div class="dsub">${esc(chap(cond, false))}</div>` + items(gtabOf(code, q, lot)) : '').join('');
    const legend = !pin && groups.length ? `<div class="mmleg">${groups.map(g => `<button class="mmkey${hidden(g) ? ' off' : ''}" data-g="${g}" title="Show or hide">` +
      `${mmmark(g, 'mk')}${esc(mmlabel(g))} <span class="mute">${cnt[g]}</span></button>`).join('')}</div>` : '';
    const grid = l => {
      const c = l.cell, X0 = l.x0, Y0 = l.y0, out = [];
      for (let i = Math.floor(X0 / c); i * c < X0 + l.W; i++) {
        const x = (i * c - X0) / l.W * 100, xm = ((i + .5) * c - X0) / l.W * 100;
        if (x > 0) out.push(`<i class="gl gv" style="left:${x}%"></i>`);
        if (xm > 1 && xm < 99) out.push(`<b class="gn gx" style="left:${xm}%">${String.fromCharCode(65 + i)}</b>`);
      }
      for (let j = Math.floor(Y0 / c); j * c < Y0 + l.H; j++) {
        const y = (j * c - Y0) / l.H * 100, ym = ((j + .5) * c - Y0) / l.H * 100;
        if (y > 0) out.push(`<i class="gl gh" style="top:${y}%"></i>`);
        if (ym > 1 && ym < 99) out.push(`<b class="gn gy" style="top:${ym}%">${j + 1}</b>`);
      }
      return out.join('');
    };
    const PTS = [];
    el.innerHTML = `<h3>${esc(title)}</h3>${legend}<div class="mmaps">${ls.map((l, k) => `<figure class="mmap"><div class="mmwrap"><img class="mmbase" src="${l.url}" alt="" title="Click to zoom">` + grid(l) +
      (l.points || []).map(p => { const g = p.key, ic = mmicon(g), pos = `left:${p[2]}%;top:${p[3]}%`;
        PTS.push(p);
        const sp = opts.spawns && D.spawns?.[q ? q + '|' + code : code]?.[String(p[8])];
        const a = `class="mmpt${ic ? ' ic' : ''}${hidden(g) ? ' off' : ''}" data-g="${g}" data-n="${esc(p[1])}" data-pi="${PTS.length - 1}"${sp ? ` data-e=",${sp.map(x => x[0]).join(',')},"` : ''}`;
        return ic ? `<img ${a} src="${ic}" alt="" style="${pos}">` : `<i ${a} style="${pos};background:${/^G\d+$/.test(g) ? mmpt('SearchPoint')[1] : mmpt(g)[1]}"></i>`; }).join('') +
      (l.pins || []).map(pn => `<i class="mmpin" style="left:${(pn.px - l.x0) / l.W * 100}%;top:${(pn.py - l.y0) / l.H * 100}%" title="${esc(pn.label || '')}"></i>`).join('') +
      `</div>${ls.length > 1 ? `<figcaption>Part ${k + 1}</figcaption>` : ''}</figure>`).join('')}</div>`;
    el._tip = i => tip(PTS[i]);
    // several parts: one shown large (Part 1 first, as the game's map screen opens), the others small beside it;
    // a click on a small part makes it the large one, a click on the large one opens the map viewer
    const figs = [...el.querySelectorAll('.mmap')];
    const focus = figs.length > 1;
    if (focus) {
      el.querySelector('.mmaps').classList.add('focus');
      figs[0].classList.add('act');
    }
    figs.forEach(f => f.addEventListener('click', e => {
      if (e.target.classList.contains('mmpt')) return;
      if (focus && !f.classList.contains('act')) mmFocus(f);
      else mapView(f, el, title);
    }));
    // tooltip drawn by the page (a point's items with their chance, or what spawns there)
    el.addEventListener('mouseover', e => { const t = e.target.closest('.mmpt'); if (t) mmTip(tip(PTS[+t.dataset.pi]), t); });
    el.addEventListener('mouseout', e => { if (e.target.closest('.mmpt')) mmTip(null); });
    el.querySelectorAll('.mmkey').forEach(b => b.addEventListener('click', () => {
      const g = b.dataset.g, hide = !hidden(g);
      if (opts.only) { hide ? off.add(g) : off.delete(g); }
      else if (MMOFF.has(g)) { hide ? MMHIDE.delete('+' + g) : MMHIDE.add('+' + g); } else { hide ? MMHIDE.add(g) : MMHIDE.delete(g); }
      b.classList.toggle('off', hide);
      el.querySelectorAll(`.mmpt[data-g="${g}"]`).forEach(i => i.classList.toggle('off', hide));
      el.closest('.qgmap')?.querySelectorAll(`.gspot[data-g="${g}"]`).forEach(c => { c.hidden = hide; });
    }));
    // every part at the same scale, the biggest one fitting in 560 px
    const imgs = [...el.querySelectorAll('.mmap img.mmbase')];
    await Promise.all(imgs.map(i => i.decode().catch(() => {})));
    const k = Math.min(1, 560 / Math.max(...imgs.map(i => Math.max(i.naturalWidth, i.naturalHeight))));
    imgs.forEach(i => { i.style.width = Math.round(i.naturalWidth * k) + 'px'; });
    // focus mode: the large part fills up to 560 px (and 62% of the window height) at its own scale, so a small
    // area grows when it is the one shown
    if (imgs.length > 1) imgs.forEach(i => {
      const w = i.naturalWidth, h = i.naturalHeight, f = Math.min(3, 560 / Math.max(w, h), .62 * innerHeight / h);
      i.style.setProperty('--bw', Math.round(w * f) + 'px');
    });
  });
  return '';
}
// a map opened over the page: drag to move, wheel or +/- to zoom, Fit, Esc or ✕ to close. The points keep their
// size on screen and their tooltips.
function mapView(fig, src, title) {
  document.getElementById('mapview')?.remove();
  const m = document.createElement('div');
  m.id = 'mapview';
  m.innerHTML = `<div class="mvbar"><b>${esc(title)}</b><span class="sub">Drag to move · Wheel to zoom</span>` +
    `<span class="sub mvhint">Click outside the map to close</span><button data-mv="out" title="Zoom out">−</button><button data-mv="in" title="Zoom in">+</button><button data-mv="fit" title="Fit to screen">Fit</button>` +
    `<button data-mv="close" title="Close (Esc)">✕</button></div><div class="mvstage"></div>`;
  document.body.appendChild(m);
  const stage = m.querySelector('.mvstage'), can = fig.querySelector('.mmwrap').cloneNode(true);
  can.classList.add('mvcan');
  const img = can.querySelector('img.mmbase');
  img.style.width = img.naturalWidth + 'px';
  stage.appendChild(can);
  const W = img.naturalWidth, H = img.naturalHeight, v = {x: 0, y: 0, z: 1};
  const put = () => { can.style.transform = `translate(${v.x}px,${v.y}px) scale(${v.z})`; can.style.setProperty('--ps', Math.min(2.2, 1.35 / v.z)); };
  const fit = () => { const r = stage.getBoundingClientRect(); v.z = Math.min(r.width / W, r.height / H) * .94; v.x = (r.width - W * v.z) / 2; v.y = (r.height - H * v.z) / 2; put(); };
  const zoom = (f, cx, cy) => { const r = stage.getBoundingClientRect(); cx ??= r.width / 2; cy ??= r.height / 2;
    const z = Math.max(.2, Math.min(8, v.z * f)); v.x = cx - (cx - v.x) * z / v.z; v.y = cy - (cy - v.y) * z / v.z; v.z = z; put(); };
  fit();
  const close = () => { m.remove(); mmTip(null); document.removeEventListener('keydown', key); };
  const key = e => { if (e.key === 'Escape') close(); };
  document.addEventListener('keydown', key);
  m.querySelector('.mvbar').addEventListener('click', e => { const b = e.target.closest('[data-mv]'); if (!b) return;
    ({out: () => zoom(1 / 1.3), in: () => zoom(1.3), fit, close})[b.dataset.mv](); });
  stage.addEventListener('wheel', e => { e.preventDefault(); const r = stage.getBoundingClientRect(); zoom(e.deltaY < 0 ? 1.15 : 1 / 1.15, e.clientX - r.left, e.clientY - r.top); }, {passive: false});
  stage.addEventListener('mousedown', e => {
    if (e.button) return;
    e.preventDefault();
    const x0 = e.clientX - v.x, y0 = e.clientY - v.y, sx = e.clientX, sy = e.clientY;
    let moved = false;
    stage.classList.add('drag'); mmTip(null);
    const mv = ev => { if (Math.abs(ev.clientX - sx) + Math.abs(ev.clientY - sy) > 4) moved = true; v.x = ev.clientX - x0; v.y = ev.clientY - y0; put(); };
    const up = ev => {
      stage.classList.remove('drag'); document.removeEventListener('mousemove', mv); document.removeEventListener('mouseup', up);
      // a click (no drag) outside the map picture closes the viewer, like clicking the page behind it
      const r = img.getBoundingClientRect();
      if (!moved && (ev.clientX < r.left || ev.clientX > r.right || ev.clientY < r.top || ev.clientY > r.bottom)) close();
    };
    document.addEventListener('mousemove', mv); document.addEventListener('mouseup', up);
  });
  stage.addEventListener('mouseover', e => { const t = e.target.closest('.mmpt'); if (t && !stage.classList.contains('drag')) mmTip(src._tip(+t.dataset.pi), t); });
  stage.addEventListener('mouseout', e => { if (e.target.closest('.mmpt')) mmTip(null); });
  addEventListener('resize', fit, {once: true});
}
// the map points' tooltip (HTML), placed next to the point and kept inside the window
function mmTip(html, at) {
  let t = document.getElementById('mmtip');
  if (!t) { t = document.createElement('div'); t.id = 'mmtip'; document.body.appendChild(t); }
  if (!html) { t.hidden = true; return; }
  t.innerHTML = html; t.hidden = false;
  const r = at.getBoundingClientRect(), w = t.offsetWidth, h = t.offsetHeight;
  let x = r.right + 10, y = r.top - 6;
  if (x + w > innerWidth - 8) x = r.left - w - 10;
  if (y + h > innerHeight - 8) y = innerHeight - h - 8;
  t.style.left = Math.max(8, x) + 'px'; t.style.top = Math.max(8, y) + 'px';
}
// grid squares of the gathering points that give an item, per map/quest: fills [data-gsq="map|quest|item"] cells.
// Runs after every table redraw (filter, sort, show more), so new cells get filled too.
async function fillSquares() {
  for (const el of document.querySelectorAll('[data-gsq]:not([data-done])')) {
    el.dataset.done = '1';
    const [map, q, id] = el.dataset.gsq.split('|');
    try {
      const ls = await mmGet(map, q || null, false);
      // squares by when they give the item: '' = the point's own table, else the condition of a table the point
      // switches to (sp_exchange, e.g. from a story chapter)
      const by = {}, has = lot => { const g = gtabOf(map, q, lot); return g && g.it.some(([i]) => String(i) === id); };
      ls.forEach(l => (l.points || []).forEach(p => {
        if (p[0] !== 'SearchPoint') return;
        // a point that switches tables keeps its own one only until then
        const alt = p[7] || [];
        if (has(p[4])) (by[alt.length ? 'pre|' + alt[0][1] : ''] ||= new Set()).add(p[6]);
        alt.forEach(([lot, cond]) => { if (has(lot)) (by[cond] ||= new Set()).add(p[6]); });
      }));
      const pills = s => [...s].sort((a, b) => a.localeCompare(b, 'en', {numeric: true})).map(x => `<span class="pill">${esc(x)}</span>`).join(' ');
      // "Story chapter 8 (story mode)" -> Chapter 1–7 / Chapter 8+; anything else as written
      const label = k => { const pre = k.startsWith('pre|'), c = pre ? k.slice(4) : k, m = /chapter (\d+)/i.exec(c);
        const txt = m ? (pre ? (+m[1] > 2 ? `Chapter 1–${m[1] - 1}` : 'Chapter 1') : `Chapter ${m[1]}+`) : (pre ? 'Before: ' : 'When: ') + c;
        return `<span class="sub" title="${esc(pre ? 'Until: ' + c : c)}">${esc(txt)}:</span> `; };
      const rank = k => k === '' ? 0 : k.startsWith('pre|') ? 1 : 2;
      const keys = Object.keys(by).sort((a, b) => rank(a) - rank(b) || a.localeCompare(b));
      el.innerHTML = keys.length ? keys.map(k => (k ? label(k) : '') + pills(by[k])).join('<br>')
        : ls.length ? '<span class="sub" title="Its gathering table is not used by any point placed on this map">No point on the map</span>' : '<span class="sub" title="No map picture for this map">—</span>';
    } catch (e) { el.innerHTML = '<span class="sub">—</span>'; }
  }
}
function loadSquares() { setTimeout(fillSquares); return ''; }

// Gathering by point: the map's gathering points grouped by the table they use (same table = same items), each with
// its grid squares and the chance of each item. Game code (0x346a14, Confirmed): one gathering gives one item,
// picked with weight / total weight (always an item); tables in mode 1 give their items in turn. A point holds
// random(min..max) items (sp_item 311): each item given takes 1 off (0x3453f0), and at 0 it gives nothing more. Tables no point uses (quest items, scripted spots) come last.
function gatherSpots(map, q, elId, sub = '', compact = false) {
  setTimeout(async () => {
    const el = document.getElementById(elId);
    if (!el) return;
    let ls = [];
    try { ls = await mmGet(map, q || null, false); } catch (e) {}
    const tabs = D.gather.filter(g => g.map === map && (g.q || null) === (q || null));
    const groups = new Map(), used = new Set();
    ls.forEach(l => (l.points || []).forEach(p => {
      if (p[0] !== 'SearchPoint') return;
      const own = gtabOf(map, q, p[4]), alt = (p[7] || []).filter(([lot]) => gtabOf(map, q, lot));
      if (!own && !alt.length) return;
      // points whose tables give the same items (and change the same way) are one kind of point
      const sig = t => t ? JSON.stringify([t.seq || 0, t.n, [...t.it].sort((x, y) => String(x[0]).localeCompare(String(y[0])) || x[1] - y[1])]) : '';
      const k = sig(own) + '|' + alt.map(([lot, c]) => sig(gtabOf(map, q, lot)) + '~' + c).join(',');
      const g = groups.get(k) || groups.set(k, {own, alt: alt.map(([lot, c]) => [gtabOf(map, q, lot), c]), sq: new Set(), pn: new Set()}).get(k);
      g.sq.add(p[6]);
      g.pn.add(p[1]);
      if (own) used.add(own); alt.forEach(([lot]) => used.add(gtabOf(map, q, lot)));
    }));
    // tables of the point switches (sp_exchange) are reached through their point; the rest have no point placed
    const loose = [...new Map(tabs.filter(t => !used.has(t)).map(t => [JSON.stringify([t.seq || 0, t.n, t.it]), t])).values()];
    const chap = (c, pre) => { const m = /chapter (\d+)/i.exec(c); return m ? (pre ? (+m[1] > 2 ? `Chapter 1–${m[1] - 1}` : 'Chapter 1') : `Chapter ${m[1]}+`) : (pre ? 'Before: ' : 'When: ') + c; };
    const items = t => {
      const tot = t.it.reduce((a, x) => a + x[1], 0);
      // an item listed twice in a table: its chances add up
      const by = new Map();
      t.it.forEach(([id, w]) => { const r = by.get(id) || by.set(id, {id, w: 0}).get(id); r.w += w; });
      const rows = [...by.values()].map(r => ({...r, c: tot ? 100 * r.w / tot : 0}));
      if (!t.seq) rows.sort((a, b) => b.c - a.c);
      return rows.map(r => `<div class="drow"><span>${ilink(r.id)}</span><b title="Weight ${fmtW(r.w)} of ${fmtW(tot)}">${t.seq ? '' : fmtB(r.c) + '%'}</b></div>`).join('') +
        (t.seq ? '<div class="sub">Gives these items in turn, one per gathering.</div>' : '');
    };
    const times = t => t?.n ? `<span title="How many items the point gives">${t.n[0] === t.n[1] ? t.n[0] : t.n[0] + '–' + t.n[1]} items</span>` : '';
    const pills = sq => [...sq].sort((a, b) => a.localeCompare(b, 'en', {numeric: true})).map(x => `<span class="pill">${esc(x)}</span>`).join(' ');
    const typeOf = t => { const k = spotType(t); return k ? `${statImg(k)}<b>${esc(statName(k))}</b>` : '<b>Other</b>'; };
    const card = (g, sq) => {
      const t0 = g.own || g.alt[0][0];
      let body = '';
      if (g.own && g.alt.length) body += `<div class="dsub">${esc(chap(g.alt[0][1], true))}</div>`;
      if (g.own) body += items(g.own);
      g.alt.forEach(([t, c]) => { body += `<div class="dsub">${esc(chap(c, false))}</div>` + items(t); });
      if (compact) {
        // one line: kind and how many squares; the items with their chance open on click
        return `<div class="tier gspot gc"${g.pn ? ` data-pn="${esc([...g.pn].join('|'))}"` : ''} data-g="G${spotType(t0)}"><div class="th" data-gopen>${typeOf(t0)}` +
          `<span class="gcn">${sq ? `${sq.size} square${sq.size > 1 ? 's' : ''}` : 'No point'}</span>` +
          `${icon('chev', 'currentColor')}</div>` +
          `<div class="gcb"><div class="gsq">${sq ? pills(sq) : '<span class="sub">No point on the map</span>'}<span class="sub">${times(t0)}</span></div>${body}</div></div>`;
      }
      return `<div class="tier gspot"${g.pn ? ` data-pn="${esc([...g.pn].join('|'))}"` : ''}><div class="th">${typeOf(t0)}<span>${times(t0)}</span></div>` +
        `<div class="gsq">${sq ? pills(sq) : '<span class="sub">No point on the map</span>'}</div>${body}</div>`;
    };
    const list = [...groups.values()].sort((a, b) => spotType(a.own || a.alt[0][0]) - spotType(b.own || b.alt[0][0]) ||
      [...a.sq].sort()[0].localeCompare([...b.sq].sort()[0], 'en', {numeric: true}));
    const html = list.map(g => card(g, g.sq)).join('') + loose.map(t => card({own: t, alt: []}, ls.length ? null : new Set(['—']))).join('');
    el.innerHTML = html ? sub + `<div class="tiers">${html}</div><div class="note">Each card is one kind of gathering point: the grid squares where it is, how many items it gives, and the chance of each one (weight / total weight, from the game code). A point that changes with the story shows both lists.</div>` : '';
  });
  return '';
}
function loadMapPics() {
  setTimeout(async () => {
    for (const el of document.querySelectorAll('[data-mappic]')) {
      const c = el.dataset.mappic;
      if (!(c in MAPPIC)) { try { MAPPIC[c] = await API.map_image(c); } catch (e) { MAPPIC[c] = null; } }
      if (MAPPIC[c]) { el.innerHTML = `<img src="${MAPPIC[c]}" alt="">`; el.classList.add('has'); }
    }
  });
  return '';
}
const GREEDE_PARTS = ['t04l', 't04r'];
// the price a shop asks: its own price (Dahlia Exchange, in Dahlia) or the item's normal price in Gold
const shopPrice = (sh, id, own) => sh.cur === 'D' && own != null ? [own, fmtN(own) + ' D'] : I(id)?.price ? [I(id).price, fmtN(I(id).price) + ' G'] : [0, ''];
P.shop = sid => {
  const sh = D.shops?.[sid];
  if (!sh) return page('<h1>Shop Not Found</h1>');
  const map = sh.map && GREEDE_PARTS.includes(sh.map) ? 't04c' : sh.map;
  crumbs([['World', '#/'], ['Maps', '#/maps'], ...(map ? [[mname(map), '#/map/' + map]] : []), [sh.kind || 'Shop', '']]);
  const rows = sh.it.map(([id, cond, own]) => ({id: String(id), cond, own}));
  const at = (sh.at || []).map(([m, npc]) => `${esc(npc || '')} (${mlink(GREEDE_PARTS.includes(m) ? 't04c' : m)})`).join(' · ');
  return page(`<div class="hero"><div class="ic">${icon('house')}</div><div><h1>${esc(sh.kind || 'Shop')}${sh.npc ? ' — ' + esc(sh.npc) : ''}</h1>` +
    `<div class="meta"><span>Code <code>${sid}</code></span>${map ? mlink(map) : ''}<span>${count(rows.length, 'item', 'items')}</span></div>` +
    (at ? `<p class="sub">At every Adventurer's Guild counter: ${at}</p>` : '') + `</div></div>` +
    table('shopit', [
      {l: 'Item', v: r => iname(r.id), s: r => iname(r.id) + ' ' + (I(r.id)?.k || ''), h: r => ilink(r.id)},
      {l: 'Category', v: r => I(r.id)?.s || I(r.id)?.c || '', h: r => `<span class="sub">${esc(I(r.id)?.s || I(r.id)?.c || '')}</span>`},
      {l: 'Price', n: 1, v: r => shopPrice(sh, r.id, r.own)[0], h: r => shopPrice(sh, r.id, r.own)[1]},
      {l: 'Availability', v: r => typeof r.cond === 'string' ? r.cond : r.cond ? 'Condition' : '', h: r => !r.cond ? 'Always' : typeof r.cond === 'string' ? esc(r.cond) : '<span class="sub">After a condition</span>'},
    ], rows, {ph: 'Filter items…'}));
};
// ---------- guild concierge: items traded for zodiac Quartz and Gems (core/gamedata.guild_trades) ----------
const TRADE_DAY = 'What is there changes every day and depends on the guild.';
const tradeRow = t => ({id: String(t[0]), n: t[1], lo: t[2], hi: t[3], top: t[4], pay: D.trades.price[t[5]] || []});
const tradeLv = r => r.lo === r.hi ? r.lo : r.hi >= 10 ? r.lo > 1 ? r.lo + '+' : 'Any' : `${r.lo}–${r.hi}`;
// short: the group's number (the page lists the groups); long: the names of the stones, any of them
function tradePay(r, long) {
  const name = g => (D.trades.group[g] || []).map(i => ilink(i)).join(', ');
  if (!long) return r.pay.map(([g, q]) => `<span class="pill" title="${esc((D.trades.group[g] || []).map(iname).join(', '))}">${q}× Group ${g}</span>`).join(' + ');
  return r.pay.length > 1 && r.pay.every(p => p[0] === r.pay[0][0]) ? `${r.pay.map(p => p[1]).join(' + ')} of two different ones: ${name(r.pay[0][0])}`
    : r.pay.map(([g, q]) => `<div>${q}× one of ${name(g)}</div>`).join('');
}
const tradeCols = short => [
  ...(short ? [{l: 'Item', v: r => iname(r.id), s: r => iname(r.id) + ' ' + (I(r.id)?.k || ''), h: r => ilink(r.id)},
    {l: 'Category', v: r => I(r.id)?.s || I(r.id)?.c || '', h: r => `<span class="sub">${esc(I(r.id)?.s || I(r.id)?.c || '')}</span>`}] : []),
  {l: 'Quantity', n: 1, v: r => r.n, h: r => '×' + r.n},
  {l: 'Price', v: r => r.pay.map(p => p[0] + '' + p[1]).sort().reverse().join(' '), s: r => r.pay.map(p => 'group ' + p[0]).join(' '), h: r => tradePay(r, !short)},
  {l: 'Guild Level', n: 1, v: r => r.lo * 100 + r.hi, s: () => '', h: tradeLv},
  {l: 'Guild Ranking', n: 1, v: r => r.top || 999, s: () => '', h: r => r.top ? 'Top ' + r.top : 'Any'},
];
// the stones themselves: rewards of a quest cleared with Guild Tokens (core/gamedata.guild_stones)
const STONE_HOW = () => { const n = Object.entries(D.stones.n), [a, b] = n[0][1], most = n.at(-1);
  return `Clear a quest with Guild Tokens spent on it: ${a === b ? a : `${a}–${b}`} stones for 1 token, up to ${most[1][1]} for ${most[0]}.`; };
const stoneQuest = g => `Required GR ${g[1] ? `${g[0]}–${g[1]}` : g[0] + '+'}${g[2] ? ' <span class="pill">Designated Quest</span>' : ''}`;
// one column per result rank, D to S. A table of the file has its rows from S to D
const stoneChance = (g, k, id) => { const rank = g[3][k] || [], w = rank.find(x => x[0] === +id)?.[1];
  return w ? (100 * w / rank.reduce((a, x) => a + x[1], 0)).toFixed(1) + '%' : '<span class="sub">—</span>'; };
const STONE_RANKS = [['D', 4], ['C', 3], ['B', 2], ['A', 1], ['S', 0]];
// every chance at once: the GR ranges side by side, a table for normal and one for designated quests
function stonePane() {
  const T = D.stones, ids = Object.values(D.trades.group).flat().filter(i => T.pts[i]);
  return `<p class="sub">${STONE_HOW()} Chance of each stone, by the quest's Required GR and its result:</p>` + [0, 1].map(des => {
    const gs = T.it.filter(g => g[2] === des).sort((a, b) => a[0] - b[0]);
    return `<h3>${des ? 'Designated Quests' : 'Normal Quests'}</h3><div class="tbl zst"><table><thead><tr><th rowspan="2">Stone</th><th rowspan="2" class="n">Prestige</th>${
      gs.map(g => `<th colspan="5" class="gr">GR ${g[1] ? `${g[0]}–${g[1]}` : g[0] + '+'}</th>`).join('')}</tr><tr>${gs.map(() => STONE_RANKS.map(([l], i) => `<th class="n${i ? '' : ' gr'}">${l}</th>`).join('')).join('')}</tr></thead><tbody>${
      ids.map(id => `<tr><td>${ilink(id)}</td><td class="n">${T.pts[id]}</td>${gs.map(g => STONE_RANKS.map(([, k], i) => `<td class="n${i ? '' : ' gr'}">${stoneChance(g, k, id)}</td>`).join('')).join('')}</tr>`).join('')}</tbody></table></div>`;
  }).join('');
}
P.concierge = () => {
  crumbs([['Items', '#/'], ['Guild Concierge', '']]);
  const T = D.trades, rows = (T?.it || []).map(tradeRow), kinds = [...new Set(rows.map(r => I(r.id)?.c).filter(Boolean))];
  if (!rows.length) return page('<h1>Guild Concierge</h1><p class="lead">The concierge\'s trades were not found in the loaded files.</p>');
  const head = `<h1>Guild Concierge</h1><p class="lead">Items the concierge at the ${D.maps.g01 ? mlink('g01') : 'Guild HomeTown'} trades for zodiac stones. ${TRADE_DAY}</p>`;
  const list = table('tgroups', [{l: 'Stones', h: g => `<b>Group ${g}</b>`}, {l: 'Any of These', h: g => T.group[g].map(i => ilink(i)).join(' · ')}], Object.keys(T.group).sort().map(g => new String(g)), {search: false}) +
    `<p class="sub">“2× Group 1 + 2× Group 1” asks for two different stones of Group 1, two of each. Which ones is also random.</p>` +
    table('trades', tradeCols(true), rows, {ph: 'Filter items…', limit: 1000,
      filter2: {opts: [['', 'All'], ...['Weapons', 'Shields', 'Armor', 'Accessories', 'Consumables', 'Materials'].filter(k => kinds.includes(k)).map(k => [k, k])], fn: (r, v) => I(r.id)?.c === v}});
  return page(head + (D.stones?.it ? tabBox('cg', [['trades', 'Trades', rows.length, list], ['stones', 'Zodiac Stones', '', stonePane()]]) : list));
};
// ---------- a map's enemies and gathering at each point of the game ----------
// The map's own enemy list holds only its Target Monsters: its spawn points are named eg_tm<number> and sit by the map icons
// MiniMapIcon_tm<number>. The other enemies come with the story chapter or the Free Roaming entry (their own ene_gen files).
const MAPWHEN = {};
// what can be picked: '' = the map's own list, then the story, free roaming and lobby entries that have a list on this map
function mapWhen(code, kind) {
  const m = X.maps[code], has = q => kind === 'enemies' ? X.quests[q]?.enemies.some(r => r.p.map === code) : D.gather.some(g => g.q === q && g.map === code);
  const own = kind === 'enemies' ? m.enemies.length : Object.keys(m.gather).length;
  return [...(own ? [''] : []), ...[...m.quests].filter(q => !isQuest(q) && qkind(q) !== QKIND[3][1] && has(q)).sort((a, b) => a.localeCompare(b, 'en', {numeric: true}))];
}
function mapAt(code, kind) {
  const m = X.maps[code], all = mapWhen(code, kind), k = kind + '|' + code, roam = all.filter(q => qplace(q) === 'roam');
  // enemies open on the last Free Roaming entry, gathering on the map's own points
  if (!all.includes(MAPWHEN[k])) MAPWHEN[k] = kind === 'enemies' ? roam[roam.length - 1] ?? all[all.length - 1] : all[0];
  const cur = MAPWHEN[k], foes = q => foeList(q ? X.quests[q].enemies.filter(r => r.p.map === code) : m.enemies);
  const name = q => { if (!q) return kind === 'enemies' ? 'Target Monsters' : "The Map's Own Points"; if (kind !== 'enemies') return `${chapOf(q) ? chapTxt(chapOf(q)) + ' · ' : ''}${qname(q)} (${q})`;
    const f = foes(q), b = f.some(x => x.p.t === 'boss'), l = f.flatMap(x => x.lv);
    return `${chapOf(q) ? chapTxt(chapOf(q)) + ' · ' : ''}Lv. ${lv([Math.min(...l), Math.max(...l)])} · ${count(f.length, 'enemy', 'enemies')}${b ? ' + Boss' : ''} (${q})`; };
  const opt = q => `<option value="${q}"${q === cur ? ' selected' : ''}>${esc(name(q))}</option>`;
  const groups = [['roam', 'Free Roaming'], ['story', 'Story Chapters'], ['lobby', 'Online Lobbies']].map(([p, l]) => { const o = all.filter(q => q && qplace(q) === p); return o.length ? `<optgroup label="${l}">${o.map(opt).join('')}</optgroup>` : ''; }).join('');
  const pick = all.length > 1 ? `<div class="cbfs"><label class="cbf"><span>${kind === 'enemies' ? 'Which Enemies' : 'Which Points'}</span><select data-mapwhen="${k}">${all.includes('') ? opt('') : ''}${groups}</select></label></div>` : '';
  const sub = kind !== 'enemies' ? '' : cur ? `<p class="sub">The enemies of a map change along the story. This is ${qplace(cur) === 'roam' ? 'Free Roaming' : qplace(cur) === 'story' ? 'a story chapter' : 'a lobby'}: ${qlink(cur)}</p>`
    : '<p class="sub">Target Monsters: unique monsters, each with its own place on the map.</p>';
  return pick + sub + (kind === 'enemies' ? enemyPane(foes(cur), [code], cur || null) : gatherPane([code], cur || null));
}
document.addEventListener('change', e => {
  const k = e.target.dataset?.mapwhen; if (!k) return;
  MAPWHEN[k] = e.target.value;
  const [kind, code] = k.split('|'); e.target.closest('[data-mapv]').innerHTML = mapAt(code, kind);
});
P.map = code => {
  const m = X.maps[code];
  if (!m) return page('<h1>Map Not Found</h1>');
  crumbs([['World', '#/'], ['Maps', '#/maps'], [mname(code), '']]);
  let h = `${loadMapPics()}${loadMinimap(code)}<div class="hero">${mapPic(code, `<div class="ic">${icon('map')}</div>`)}<div><h1>${esc(mname(code))}</h1><div class="meta"><span>Code <code>${code}</code></span>${[...m.quests].some(isQuest) ? `<span>${count([...m.quests].filter(isQuest).length, 'quest', 'quests')}</span>` : ''}${!D.maps[code] && X.mapGuess[code] ? `<span>Name taken from quest descriptions ${PROV}</span>` : ''}</div></div></div>`;
  const shops = [code, ...(code === 't04c' ? GREEDE_PARTS : [])].flatMap(c => X.maps[c]?.shops || []).concat(code === 'g01' && D.trades?.it?.length ? [{sid: '', kind: 'Guild Concierge', it: D.trades.it}] : []);
  const realQ = [...m.quests].filter(isQuest), other = [...m.quests].filter(q => !isQuest(q));
  const tabs = [['map', 'Map', '', '<div id="minimap"></div>'],
    ...['enemies', 'gather'].filter(k => mapWhen(code, k).length).map(k => [k, k === 'enemies' ? 'Enemies' : 'Gathering', '', `<div data-mapv="${k}|${code}">${mapAt(code, k)}</div>`]),
    ...(shops.length ? [['shops', 'Shops', shops.length, table('mshop', [
      {l: 'Shop', v: r => r.kind || r.sid, h: r => `${esc(r.kind || 'Shop')}${r.sid ? ` <span class="pill">${esc(r.sid)}</span>` : ''}`},
      {l: 'Merchant', v: r => r.npc || '', h: r => `<a href="#/${r.sid ? 'shop/' + r.sid : 'concierge'}">${esc(r.npc || r.sid || 'Concierge')}</a>`},
      {l: 'Items', n: 1, v: r => r.it.length, h: r => fmtN(r.it.length)},
    ], shops, {search: false, sort: 0, rowlink: r => r.sid ? '#/shop/' + r.sid : '#/concierge'})]] : []),
    ...(realQ.length ? [['quests', 'Quests', realQ.length, table('mq', questCols(false), realQ.sort().map(q => ({q})), {ph: 'Filter quests…', sort: 2, rowlink: r => '#/quest/' + r.q})]] : []),
    ...(other.length ? [['story', 'Story & Lobbies', other.length, `<p class="sub">This map at each point of the story, and its online lobbies. Open one to see its enemies and gathering points.</p>` + internalQuests(other, entryCols(false))]] : [])];
  h += tabBox('m', tabs);
  return page(h);
};

// ---------- 3D maps (test, ui/map3d.js) ----------
// Every map with 3D files is built the same way. Only here by hand: parts of a map that are not shown together, as
// [label, blocks shown (test on the block's name), start view: place, turn, tilt]. g01: its blocks 01…10 are the building
// stages. f22: the boss map is block sub01 (light zone ボスマップ); no other block lists it (map_f22_block row 112)
const MAPS3D = {
  g01: {l: 'Buildings', areas: Array.from({length: 10}, (_, k) => ['Stage ' + (k + 1),
    n => /^sk|^g01bk_(00|03_pl)$/.test(n) || n === 'g01bk_' + String(k + 1).padStart(2, '0')]).reverse()},
  f22: {l: 'Area', areas: [['Laboratory', n => n !== 'f22_bk_sub01' && !/^sk06/.test(n)],
    ['Boss Map', n => /^f22_bk_sub01$|^sk06/.test(n), [[0, 40, -2900], 0, 0.05]]]},
};
let MAP3D = null;
// quest: the map as that quest finds it when it begins (core.mapmodel.quest_map)
P.map3d = (code, quest = '') => {
  crumbs([['Misc', '#/'], ['3D Maps (Test)', '']]);
  const cfg = MAPS3D[code];
  setTimeout(async () => {
    const box = document.getElementById('map3d'), pick = document.getElementById('m3pick');
    if (!box) return;
    MAP3D?.dispose(); MAP3D = null;
    const here = () => document.body.contains(box), say = t => { if (here()) box.innerHTML = `<span class="sub">${esc(t)}</span>`; };
    const label = c => (mname(c) === c ? c : `${mname(c)} (${c})`);
    const list = await API?.map3d_list?.() || [];
    if (!here()) return;
    pick.innerHTML = list.sort((a, b) => (mname(a) === a) - (mname(b) === b) || mname(a).localeCompare(mname(b)) || a.localeCompare(b))
      .map(c => `<option value="${esc(c)}"${c === code ? ' selected' : ''}>${esc(label(c))}</option>`).join('');
    pick.onchange = () => { location.hash = '#/tools/map3d/' + pick.value; };
    const qsel = document.getElementById('m3quest'), qs = (await API?.map3d_quests?.(code).catch(() => []) || []).filter(q => D.quests[q]);
    if (!here()) return;
    const kinds = {quest: 'Quests', story: 'Story', roam: 'Free Roaming', lobby: 'Lobbies'};
    qsel.innerHTML = '<option value="">None</option>' + Object.entries(kinds).map(([k, l]) => [l, qs.filter(q => qplace(q) === k).sort((a, b) => (k === 'story' ? 0 : qname(a).localeCompare(qname(b))) || a.localeCompare(b, 'en', {numeric: true}))])
      .filter(([, l]) => l.length).map(([l, g]) => `<optgroup label="${l}">${g.map(q => `<option value="${esc(q)}"${q === quest ? ' selected' : ''}>${esc(qname(q))}</option>`).join('')}</optgroup>`).join('');
    qsel.parentElement.hidden = !qs.length;
    qsel.onchange = () => { location.hash = '#/tools/map3d/' + code + (qsel.value ? '/' + qsel.value : ''); };
    let sc = null, qm = null;
    try {
      qm = await API?.map3d_quest?.(code, quest);
      sc = await API?.map3d(code);
      if (sc && !sc.error) {
        const total = sc.count.models + sc.count.textures; let done = 0;
        sc.models = []; sc.textures = {};
        for (const kind of ['models', 'textures']) for (let at = 0; at < sc.count[kind];) {
          const [next, rows] = await API.map3d_part(kind, at);
          if (!here()) return;
          if (next <= at) throw new Error('The map changed while loading');
          rows.forEach(([k, v]) => { sc[kind][k] = v; });
          done += next - at; at = next;
          say(`Loading 3D map… ${Math.round(done / total * 100)}%`);
        }
      }
    } catch (e) { sc = {error: String(e?.message || e)}; }
    if (!here()) return;
    if (!sc) return say('This map has no 3D files in your game folder.');
    if (sc.error) return say('This map could not be read: ' + sc.error);
    const names = sc.blocks.filter(b => b.uses.length).map(b => b.name), sky = n => /^sk\d/.test(n);
    const skies = names.filter(sky), mine = skies.filter(n => sc.skies.includes(n));
    // a map folder can hold several skies: the ones its block list names, else the first
    const all = n => !sky(n) || (mine.length ? mine.includes(n) : n === skies[0]);
    const areas = cfg?.areas || [['All', all]], times = sc.light?.times || [], off = new Set(qm?.off || []), people = [], foes = [];
    // several people for one place (the guild's concierge is one of 14): one label
    (qm?.npcs || []).forEach((p, k) => { const o = people.find(x => x.at.join() === p.at.join()); if (o) o.more++; else people.push({...p, k, more: 0}); });
    // the enemies of the quest (or of the map itself): at each spawn point one of those that can appear there
    const SP = D.spawns?.[quest ? quest + '|' + code : code] || {};
    ['EnemySpawnPoint', 'BossSpawnPoint'].forEach(g => (qm?.points[g] || []).forEach(([c, x, y, z, r], k) => {
      const l = SP[c], e = l && l[k % l.length], m = e && D.enemies[e[0]].mdl?.[0];
      if (!m) return;
      const o = foes.find(f => Math.hypot(f.at[0] - x, f.at[1] - y, f.at[2] - z) < 2);      // one of several bosses comes to the same place
      if (!o) foes.push({at: [x, y, z, r], n: D.enemies[e[0]].n, w: m, or: new Set()}); else if (o.n !== D.enemies[e[0]].n) o.or.add(D.enemies[e[0]].n);
    }));
    // the sky of the time of day chosen, when the map has it
    let time = times.findIndex(t => t.crc === qm?.time);
    if (time < 0) time = sc.light?.now || 0;
    const crcOf = Object.fromEntries(sc.blocks.map(b => [b.name, String(b.crc)]));
    const timed = () => (times[time]?.skies || []).filter(n => names.includes(n)), shown = n => { const t = timed(); return sky(n) && t.length ? t.includes(n) : !!area()[1](n) && !off.has(crcOf[n]); };
    const mini = await API.map3d_minimap?.(code).catch(() => null);
    if (!here()) return;
    box.innerHTML = '<canvas></canvas><div class="m3bar">' +
      (areas.length > 1 ? `<label>${cfg.l} <select>${areas.map((a, k) => `<option value="${k}">${a[0]}</option>`).join('')}</select></label>` : '') +
      (times.length > 1 ? `<label>Time <select class="m3time">${times.map((t, k) => `<option value="${k}"${k === time ? ' selected' : ''}>${esc(t.name)}</option>`).join('')}</select></label>` : '') +
      `<button class="btn sm">Reset View</button><label title="On: the camera stops at walls and floors. Off: it goes through everything"><input type="checkbox" class="m3col"> Collision</label><label title="Draw the collision surfaces: floors green, walls orange"><input type="checkbox" class="m3see"> Show Collision</label>${mini ? '<label><input type="checkbox" class="m3map" checked> Minimap</label>' : ''}${people.length ? '<label><input type="checkbox" class="m3who" checked> NPCs</label><label title="The NPCs near the camera move"><input type="checkbox" class="m3mov"> NPC Motion</label>' : ''}${foes.length ? '<label title="At every spawn point, one of the enemies that can appear there. In the game only some of them are out at a time"><input type="checkbox" class="m3foe" checked> Enemies</label>' : ''}<details><summary>Blocks</summary><div class="m3blk">${names.map(n => `<label><input type="checkbox" data-b="${esc(n)}"> ${esc(n)}</label>`).join('')}</div></details></div>` +
      (mini ? '<div class="m3mini"><canvas title="Click to Enlarge · Scroll to Zoom"></canvas><small></small></div>' : '') +
      '<div class="m3npcs"></div>' +
      `<div class="m3keys">Drag to Look · W A S D to Move · Q / E Down and Up · Shift Faster · Wheel Forward and Back</div>` +
      (sc.skipped.length ? `<div class="m3skip" title="${esc(sc.skipped.slice(0, 20).join('\n'))}">${count(sc.skipped.length, 'piece', 'pieces')} could not be read</div>` : '');
    // names over the nearest people and enemies, up to 1,000 away
    const tags = Array.from({length: 40}, () => box.querySelector('.m3npcs').appendChild(document.createElement('b'))), kindOn = {people: true, enemies: true};
    const named = [...people.filter(p => p.n).map(p => ({kind: 'people', at: p.at, h: 21, who: p, t: p.n + (p.more ? ` or ${count(p.more, 'Other', 'Others')}` : '')})),
      ...foes.map(p => ({kind: 'enemies', at: p.at, h: 30, t: p.n + (p.or.size ? ` or ${count(p.or.size, 'Other', 'Others')}` : ''), foe: p}))];
    const mm = mini ? miniMap(box.querySelector('.m3mini'), mini) : null;
    const v = MAP3D = viewMap(box.querySelector('canvas'), sc, st => {
      mm?.draw(st);
      const near = named.filter(p => kindOn[p.kind]).map(p => [p, Math.hypot(p.at[0] - st.eye[0], p.at[1] - st.eye[1], p.at[2] - st.eye[2])]).filter(x => x[1] < 1000).sort((a, b) => a[1] - b[1]);
      const seen = near.map(([p]) => [p, st.place([p.at[0], p.at[1] + ((p.foe || p.who).h || p.h), p.at[2]])]).filter(x => x[1]).slice(0, tags.length);
      tags.forEach((b, k) => {
        const [p, at] = seen[k] || [];
        b.style.display = p ? 'block' : 'none';
        if (!p) return;
        if (b.textContent !== p.t) b.textContent = p.t;
        b.className = p.foe ? 'foe' : '';
        b.style.transform = `translate(${at[0].toFixed(1)}px,${at[1].toFixed(1)}px) translate(-50%,-100%)`; b.style.opacity = Math.min(1, 2 - at[2] / 500).toFixed(2);
      });
    });
    if (!v) return say('This view needs WebGL 2.');
    const sel = areas.length > 1 ? box.querySelector('.m3bar select') : null, tsel = box.querySelector('.m3time'), who = box.querySelector('.m3who'), ck = [...box.querySelectorAll('[data-b]')], wk = box.querySelector('.m3col'), sc2 = box.querySelector('.m3see'), mc = box.querySelector('.m3map'), area = () => areas[sel ? +sel.value : 0];
    const show = () => v.show(ck.filter(c => c.checked).map(c => c.dataset.b));
    const set = () => { ck.forEach(c => { c.checked = shown(c.dataset.b); }); show(); };
    // the game's own entry point, at eye height; from above when the map has none
    const start = () => (qm?.start ? v.at([qm.start[0], qm.start[1] + 20, qm.start[2]], qm.start[3] + Math.PI, 0.05) : area()[2] ? v.at(...area()[2]) : sc.start && code !== 'g01' ? v.at([sc.start[0], sc.start[1] + 20, sc.start[2]], sc.start[3] + Math.PI, 0.05) : v.home());
    v.hide(qm?.off || []); if (time !== (sc.light?.now || 0)) v.time(time);
    set(); start();
    wk.onchange = () => { v.collide(wk.checked); wk.blur(); };
    sc2.onchange = () => { v.showCol(sc2.checked); sc2.blur(); };
    if (mc) mc.onchange = () => { box.querySelector('.m3mini').hidden = !mc.checked; mm.again(); mc.blur(); };
    ck.forEach(c => { c.onchange = () => { show(); c.blur(); }; });
    [[who, 'people'], [box.querySelector('.m3foe'), 'enemies']].forEach(([c, kind]) => { if (c) c.onchange = () => { kindOn[kind] = c.checked; v.folk(kind, c.checked); c.blur(); }; });
    if (tsel) tsel.onchange = () => { time = +tsel.value; ck.forEach(c => { if (sky(c.dataset.b)) c.checked = shown(c.dataset.b); }); v.time(time); show(); tsel.blur(); };
    if (sel) sel.onchange = () => { set(); start(); sel.blur(); };
    box.querySelector('button').onclick = e => { start(); e.target.blur(); };
    API.map3d_weather(code).then(l => { if (l.length && here() && MAP3D === v) v.weather(l); }).catch(() => {});
    // how the people move is only read when asked for, the nearest first
    const mov = box.querySelector('.m3mov'), stood = [], span = l => Math.min(...l.map(p => Math.hypot(p.at[0] - v.eye()[0], p.at[2] - v.eye()[2])));
    let busy = false;
    const move = async () => {
      if (busy) return; busy = true;
      while (mov?.checked && here() && MAP3D === v) {
        const x = stood.filter(x => !x.got && span(x.l) < 450).sort((a, b) => span(a.l) - span(b.l))[0];
        if (!x) { await new Promise(r => setTimeout(r, 700)); continue; }
        x.got = true;
        const d = await API.map3d_person(x.l[0].k, true).catch(() => null);
        if (d && here() && MAP3D === v) v.motion(x.id, d);
      }
      busy = false;
    };
    if (mov) mov.onchange = () => { v.moving(mov.checked); move(); mov.blur(); };
    // people and enemies come after the map, the nearest to the camera first; each model is read once for all its places
    const ways = new Map();
    [...people.map(p => ['people', p]), ...foes.map(p => ['enemies', p])].forEach(([kind, p]) => { if (!ways.has(p.w)) ways.set(p.w, {kind, l: []}); ways.get(p.w).l.push(p); });
    while (ways.size && here() && MAP3D === v) {
      const e = v.eye(), far = x => Math.min(...x.l.map(p => Math.hypot(p.at[0] - e[0], p.at[2] - e[2])));
      const [key, x, d] = [...ways].map(([key, x]) => [key, x, far(x)]).sort((a, b) => a[2] - b[2])[0];
      if (d > (x.kind === 'people' ? 1200 : 3000)) { await new Promise(r => setTimeout(r, 700)); continue; }
      ways.delete(key);
      const a = await (x.kind === 'people' ? API.map3d_person(x.l[0].k) : API.map3d_enemy(x.l[0].w)).catch(() => null);
      if (!here() || MAP3D !== v) return;
      if (a) { x.l.forEach(p => { p.h = a.high * a.size + (x.kind === 'enemies' ? 4 : 2); }); const id = v.add(a, x.l.map(p => p.at), x.kind); if (x.kind === 'people') stood.push({id, l: x.l}); }
    }
  });
  return page(`<h1>${esc(mname(code))}</h1><div class="m3head"><label>Map <select id="m3pick"><option>${esc(mname(code))}</option></select></label><label hidden title="The map as the quest finds it when it begins: time of day, open and closed parts, start, NPCs and enemies">Quest <select id="m3quest"></select></label></div>` +
    `<p class="sub">Test ${PROV}: models, textures, shaders, light and fog come from the game files. Not shown yet: smoke, falling leaves and other small effects.</p><div class="map3d" id="map3d"><span class="sub">Loading 3D map…</span></div>`);
};

// ---------- gathering ----------
P.gather = () => {
  crumbs([['World', '#/'], ['Gathering Points', '#/gather']]);
  const rows = Object.entries(X.gatherAt).map(([id, list]) => ({id, list, field: list.filter(x => !x.q), w: Math.max(...list.map(x => x.w))}));
  return page(`<h1>Gathering Points</h1><p class="lead">Items that can be gathered and the maps where they appear. Maps under "In quests only" have the item only in the quest version of the map; open the item to see which quests and where.</p>` + table('ga', [
    {l: 'Item', v: r => iname(r.id), h: r => ilink(r.id)},
    {l: 'Type', v: r => gcats(r.id).map(statName).join(' ') || '~', h: r => gtype(r.id)},
    {l: 'Maps', s: r => r.list.map(x => mname(x.map)).join(' '), h: r => {
      const fm = new Set(r.field.map(x => x.map)), qm = [...new Set(r.list.filter(x => x.q && !fm.has(x.map)).map(x => x.map))];
      return [r.field.map(x => mlink(x.map)).join(', '), qm.length ? `<span class="sub">In quests only:</span> ${qm.map(mlink).join(', ')}` : ''].filter(Boolean).join('<br>'); }},
    {l: 'Quests', n: 1, v: r => r.list.length - r.field.length, h: r => r.list.length - r.field.length || ''},
    {l: 'Highest Weight', n: 1, v: r => r.w, h: r => fmtW(r.w)},
  ], rows, {sort: 0, ph: 'Filter by item or map…', rowlink: r => '#/item/' + r.id, filter: gfilter(r => r.id)}));
};

// ---------- quests ----------
// The game files call everything a quest. quest_summary 300 [code, ?, kind] tells them apart: 2, 3 and 8 are the
// quests players take; 0 = story chapters, 1 = free roaming of a map, 4 = online lobbies, 5 = debug. Entries of
// kind 1 that are not qf maps (SinKnight placeholders, Japanese-only names) are left-over test content.
// 3 = the quests the players call DLC quests (free, released later): every one needs an online data (TSS) flag to appear
const QTYPE = {2: 'Quest', 3: 'DLC Quest', 8: 'Special Quest'};
const QKIND = [[0, 'Story Chapters'], [1, 'Free Roaming'], [4, 'Online Lobbies'], [5, 'HomeTowns'], [-1, 'Unreleased & Test Content']];
const isQuest = q => D.quests[q]?.k in QTYPE;
// columns for quest tables (rows {q}); withMaps: also the maps (left out on a map's own page)
const questCols = (withMaps = true) => [
  {l: 'Quest', v: r => qname(r.q), h: r => qlink(r.q)},
  {l: 'Type', v: r => QTYPE[D.quests[r.q]?.k] || '', h: r => `<span class="sub">${esc(QTYPE[D.quests[r.q]?.k] || '')}</span>`},
  {l: 'GR', n: 1, v: r => D.quests[r.q]?.gr ?? -1, h: r => D.quests[r.q]?.gr ? D.quests[r.q].gr + '+' : ''},
  {l: 'Level', n: 1, v: r => D.quests[r.q]?.lv ?? -1, h: r => D.quests[r.q]?.lv ? D.quests[r.q].lv + '+' : ''},
  ...(withMaps ? [{l: 'Maps', s: r => [...(X.quests[r.q]?.maps || [])].map(mname).join(' '), h: r => [...(X.quests[r.q]?.maps || [])].map(mlink).join(', ')}] : []),
  {l: 'Description', s: r => D.quests[r.q]?.d || '', h: r => `<span class="sub clamp">${nl(D.quests[r.q]?.d || '')}</span>`},
];
const qkind = q => { const k = D.quests[q]?.k; return (k === 1 && !q.startsWith('qf')) || !QKIND.some(([n]) => n === k) ? UNREL : QKIND.find(([n]) => n === k)[1]; };
// columns for the entries that are not quests: what can be found there
const entryCols = (withMaps = true) => [
  {l: 'Code', v: r => r.q, h: r => `<code>${r.q}</code>`},
  {l: 'Chapter', v: r => chapOf(r.q)?.[0] || 99, s: r => chapOf(r.q) ? chapTxt(chapOf(r.q)) : '', h: r => chapTag(r.q)},
  {l: 'Title', v: r => qname(r.q), h: r => `<a href="#/quest/${r.q}">${esc(qname(r.q))}</a>`},
  ...(withMaps ? [{l: 'Maps', s: r => [...(X.quests[r.q]?.maps || D.quests[r.q]?.maps || [])].map(mname).join(' '), h: r => [...(X.quests[r.q]?.maps || (D.quests[r.q]?.maps || []).filter(m => X.maps[m]))].map(mlink).join(', ')}] : []),
  {l: 'Enemies', n: 1, v: r => foeList(X.quests[r.q]?.enemies || []).length, h: r => foeList(X.quests[r.q]?.enemies || []).length || ''},
  {l: 'Enemy Level', n: 1, v: r => Math.max(-1, ...(X.quests[r.q]?.enemies || []).map(e => e.p.lv[1])), h: r => { const l = (X.quests[r.q]?.enemies || []).flatMap(e => e.p.lv); return l.length ? lv([Math.min(...l), Math.max(...l)]) : ''; }},
  {l: 'Boss', v: r => +!!X.quests[r.q]?.enemies.some(e => e.p.t === 'boss'), h: r => X.quests[r.q]?.enemies.some(e => e.p.t === 'boss') ? 'Yes' : ''},      // no name: spoilers
  {l: 'Gathering', v: r => Object.keys(X.quests[r.q]?.gather || {}).length ? 1 : 0, h: r => Object.keys(X.quests[r.q]?.gather || {}).length ? 'Yes' : ''},
];
// folded sections for the entries that are not real quests
function internalQuests(list, cols) {
  const by = {};
  list.filter(q => !isQuest(q)).forEach(q => (by[qkind(q)] ||= []).push(q));
  return QKIND.filter(([, k]) => by[k]).map(([, k]) => `<details class="fold"><summary>${k} <span class="sub">${by[k].length}</span></summary>` +
    table('qi' + k.replace(/\W/g, ''), cols, by[k].sort((a, b) => a.localeCompare(b, 'en', {numeric: true})).map(q => ({q, x: D.quests[q] || {}})), {search: by[k].length > 12, rowlink: r => '#/quest/' + r.q}) + `</details>`).join('');
}
// ---------- tabs shared by the quest and map pages ----------
// the open tab of each kind of page, kept when moving to another page of the same kind
const TABS = {q: 'rewards', m: 'map', e: 'drops'};
// tabs: [key, label, count or '', html]
function tabBox(kind, tabs) {
  const cur = tabs.some(t => t[0] === TABS[kind]) ? TABS[kind] : tabs[0][0];
  return `<div class="gtabs qtabs" role="tablist">${tabs.map(([k, l, n]) => `<button role="tab" aria-selected="${k === cur}" class="${k === cur ? 'on' : ''}" data-qtab="${k}" data-tabof="${kind}">${l}${n !== '' ? ` <span>${n}</span>` : ''}</button>`).join('')}</div>` +
    tabs.map(([k, , , html]) => `<div class="qpane" data-qpane="${k}"${k === cur ? '' : ' hidden'}>${html}</div>`).join('');
}
// one line per enemy with its level range: bosses first, then by level
function foeList(rows) {
  const by = {};
  rows.forEach(r => { const k = r.ei + ':' + (r.p.t === 'boss'); const o = (by[k] ||= {...r, lv: [...r.p.lv]}); o.lv = [Math.min(o.lv[0], r.p.lv[0]), Math.max(o.lv[1], r.p.lv[1])]; });
  return Object.values(by).sort((a, b) => (b.p.t === 'boss') - (a.p.t === 'boss') || b.lv[1] - a.lv[1] || D.enemies[a.ei].n.localeCompare(D.enemies[b.ei].n));
}
// the map(s) first; pointing at an enemy lights up the points where it can spawn. q: null for the map's own (field) enemies
function enemyPane(foes, maps, q) {
  return '<div class="qemap">' + maps.map(m => `<div id="qem-${m}"></div>` + loadMinimap(m, q, 'qem-' + m, maps.length > 1 ? mname(m) : 'Map', null, {only: g => g === 'EnemySpawnPoint' || g === 'BossSpawnPoint', spawns: true})).join('') +
    `<h3>Enemies</h3><div class="foes">${foes.map(r => `<a class="foe${r.p.t === 'boss' ? ' boss' : ''}" href="#/enemy/${r.ei}" data-ei="${r.ei}"><span class="fn">${esc(D.enemies[r.ei].n)}</span>` +
      `<span class="fl">Lv. <b>${lv(r.lv)}</b></span>${r.p.t === 'boss' ? tpill('boss') : ''}</a>`).join('')}</div></div>`;
}
const gatherPane = (maps, q) => maps.map(m => `<div class="qgmap" data-map="${m}"><div id="qgm-${m}"></div><div id="qgs-${m}"><span class="sub">…</span></div></div>` +
  loadMinimap(m, q, 'qgm-' + m, maps.length > 1 ? mname(m) : 'Map', null, {only: g => /^G\d+$/.test(g)}) + gatherSpots(m, q, 'qgs-' + m, '', true)).join('');
P.quests = () => {
  crumbs([['World', '#/'], ['Quests', '#/quests']]);
  const rows = Object.entries(D.quests).filter(([q]) => isQuest(q)).map(([q, x]) => ({q, x, maps: [...(X.quests[q]?.maps || [])], type: QTYPE[x.k]}));
  const out = [...new Set([...Object.keys(D.quests), ...Object.keys(X.quests)])].filter(q => q && !isQuest(q) && qkind(q) === UNREL).sort();
  return page(`<h1>Quests</h1><p class="lead">Quests registered in the game catalog (quest_summary), with the kind the game gives them.</p>` + table('qs', [
    ...questCols(true),
  ], rows, {ph: 'Filter quests…', rowlink: r => '#/quest/' + r.q, limit: 500,
    filter: {opts: [['', 'All Types'], ...[...new Set(Object.values(QTYPE))].map(v => [v, v])], fn: (r, f) => r.type === f}}) +
    `<h3>Other Entries</h3><p class="sub">The game files also register these as quests, but players never take them as quests: the maps at each point of the story, the online lobbies and the HomeTowns. Open one to see its enemies and gathering points.</p>` +
    internalQuests(Object.keys(D.quests).filter(q => qkind(q) !== UNREL), entryCols()) +
    (out.length ? sec(UNREL, count(out.length, 'entry', 'entries'), 'var(--mute)') + `<p class="sub">Left in the files. Not in the game's quest list, or in it as test entries.</p>` + table('qsun', entryCols(), out.map(q => ({q, x: D.quests[q] || {}})), {search: false, rowlink: r => '#/quest/' + r.q}) : ''));
};
P.quest = q => {
  const x = D.quests[q] || {}, qi = X.quests[q] || {maps: new Set(), enemies: [], gather: {}};
  crumbs([['World', '#/'], ['Quests', '#/quests'], [x.t || q, '']]);
  const qmap = (x.maps || []).find(m => m[0] === 'f') || (x.maps || [])[0] || [...qi.maps][0];
  const pic = x.img && qmap ? questPic(qmap, x.img) : '';
  const maps = [...new Set([...(x.maps || []).filter(m => D.maps[m] || X.maps[m]), ...qi.maps])];
  let h = `<div class="hero">${pic || `<div class="ic">${icon('scroll')}</div>`}<div><h1>${esc(x.t || q)}</h1><div class="meta"><span class="pill ${qplace(q)}">${esc(qshort(q))}</span>${!isQuest(q) && qkind(q) === UNREL ? unrelTag : ''}${chapTag(q)}<span>Code <code>${q}</code></span>${maps.map(mlink).join(' ')}</div>` +
    `<div class="qreq">${x.gr ? `<span>Required GR <b>${x.gr}+</b></span>` : ''}${x.lv ? `<span>Suggested Level <b>${x.lv}+</b></span>` : ''}` +
    `${x.time ? `<span>Time Limit <b>${String(Math.floor(x.time / 60)).padStart(2, '0')}:${String(x.time % 60).padStart(2, '0')}:00</b></span>` : ''}` +
    `${x.party ? `<span>Maximum Party Size <b>${x.party}</b></span>` : ''}` +
    `${x.party ? `<span>${x.knights ? `Up to <b>${x.knights}</b> member${x.knights > 1 ? 's' : ''} may use Incorruptus` : 'Incorruptus not allowed'}</span>` : ''}</div>` + `</div></div>`;
  // the quest's page as the game's quest book shows it: Description on the left, conditions on the right
  const qsec = (label, text) => text ? `<div class="qbar">${label}:</div><div class="qtext">${nl(text)}</div>` : '';
  if (x.d && !x.o && !x.f && !isQuest(q)) h += `<p class="lead">${nl(x.d)}</p>`;
  else if (x.d || x.o || x.f)
    h += `<div class="qbook"><div class="qpage">${qsec('Description', x.d) || '<div class="qtext sub">—</div>'}</div>` +
      `<div class="qpage">${qsec('Clear Conditions', x.o)}${qsec('Grounds for Failure', x.f)}</div></div>`;
  if (x.req) h += `<h3>Requirements</h3><div class="box">${nl(x.req)}</div>`;
  // ---- tabs: Rewards (default), Enemies, Gathering. Story, Free Roaming and lobby entries give no rewards ----
  const real = isQuest(q) || !!x.rw, foes = foeList(qi.enemies), gmaps = [...qi.maps].filter(m => D.gather.some(g => g.q === q && g.map === m));
  const tabs = [...(real ? [['rewards', 'Rewards', '', questRewards(q, x.rw)]] : []),
    ...(foes.length ? [['enemies', 'Enemies', foes.length, enemyPane(foes, [...qi.maps].filter(m => qi.enemies.some(r => r.p.map === m)), q)]] : []),
    ...(gmaps.length ? [['gather', 'Gathering', '', gatherPane(gmaps, q)]] : [])];
  h += tabs.length ? tabBox('q', tabs) : '<p class="sub">The game files have no enemies or gathering points for this entry.</p>';
  return page(h) + (pic ? loadQuestPics() : '');
};
// quest picture (quest-menu texture named in quest_summary 306), fetched after the page is drawn
const QPIC = {};
const questPic = (map, tex) => `<div class="qpic" data-qpic="${map}|${esc(tex)}">${QPIC[map + '|' + tex] ? `<img src="${QPIC[map + '|' + tex]}" alt="">` : `<div class="ic">${icon('scroll')}</div>`}</div>`;
function loadQuestPics() {
  setTimeout(async () => {
    for (const el of document.querySelectorAll('[data-qpic]')) {
      const k = el.dataset.qpic, [m, t] = k.split('|');
      if (!(k in QPIC)) { try { QPIC[k] = await API.quest_image(m, t); } catch (e) { QPIC[k] = null; } }
      if (QPIC[k]) el.innerHTML = `<img src="${QPIC[k]}" alt="">`;
    }
  });
  return '';
}
// rewards by grade (S best … D), with each item's weight and its share of the grade's list
let QGRADE = 'S';
// reward tiles: icon, name, chance (and a bar the size of the chance); tip: the numbers behind it
const rwGrid = list => `<div class="rwgrid">${list.map(r => `<div class="rwt" title="${esc(r.tip || '')}">${iimg(String(r.id), 'rwi')}<div class="rwb">` +
  `<div class="rwn">${ilink(String(r.id))}</div>${r.note ? `<div class="rwnote">${r.note}</div>` : ''}<div class="rwbar"><i style="width:${Math.max(2, Math.min(100, r.ch))}%"></i></div></div>` +
  `<b class="rwc">${r.txt || (r.ch >= 10 ? r.ch.toFixed(1) : r.ch.toFixed(2)).replace(/\.?0+$/, '') + '%'}</b></div>`).join('')}</div>`;
function questRewards(q, rw) {
  if (!rw) return `<h3>Rewards</h3><p class="sub">No reward table found for this quest.</p>`;
  let h = '';
  const gs = rw.grades || [];
  if (gs.length) {
    const cur = gs.find(g => g.g === QGRADE) || gs[0];
    const tot = cur.it.reduce((a, [, w]) => a + w, 0) || 1;
    h += `<h3>Rewards by Grade</h3>` +
      `<div class="gradebar"><div class="seg grade">${gs.map(g => `<a class="${g === cur ? 'on' : ''}" data-grade="${g.g}" title="Grade ${g.g}: ${fmtN(g.need)} quest points needed">${g.g}</a>`).join('')}</div>` +
      `<span class="sub">Grade <b>${cur.g}</b> needs <b>${fmtN(cur.need)}</b> quest points</span></div>` +
      `<div class="rwsum"><div><small>Guilder</small><b>${fmtN(cur.gold)} G</b></div>` +
      (cur.n ? `<div><small>Items Received</small><b>${cur.n[0] === cur.n[1] ? cur.n[0] : cur.n[0] + ' to ' + cur.n[1]}</b><span class="sub">+1 with the Results Ticket. Each one is drawn from the list below by weight, so an item can come more than once</span></div>` : '') + `</div>` +
      rwGrid([...cur.it].sort((a, b) => b[1] - a[1]).map(([id, w]) => ({id, ch: 100 * w / tot, tip: `Weight ${fmtN(w)} of ${fmtN(tot)}`})));
  }
  if (rw.extra?.length) {
    // rows tied to a grade (condition on the quest grade) follow the grade selector above
    const g = gs.length ? (gs.find(x => x.g === QGRADE) || gs[0]).g : null;
    const all = rw.extra.filter(r => !g || !r[3] || r[3].includes(g));
    const hidden = new Set(rw.extra.filter(r => !all.includes(r)).map(r => r[0] + '|' + r[2])).size;
    // each extra is rolled on its own (EBOOT 0x49c788): rand(0…100000) < weight; 100000 or more = always.
    // The same item listed more than once is rolled once per entry: shown as one row, chance of at least one
    const m = new Map();
    all.forEach(r => { const k = r[0] + '|' + r[2], o = m.get(k), miss = Math.max(0, 1 - r[1] / 100001);
      if (o) { o.miss *= miss; o.n++; o.w.push(r[1]); } else m.set(k, {id: r[0], w: [r[1]], cond: r[2], miss, n: 1}); });
    const rows = [...m.values()].map(o => ({...o, ch: 100 * (1 - o.miss)}));
    const pc = x => x >= 100 ? '100%' : (x >= 10 ? x.toFixed(1) : x.toFixed(2)).replace(/\.?0+$/, '') + '%';
    // at most 32 different extra items per quest (0x49c788 is called with 32 at 0x41be44 / 0x41bec0), in list order
    const many = new Set(rw.extra.map(r => r[0])).size > 32;
    h += `<h3>Extra Rewards</h3>` +
      `<p class="sub">Each extra reward is rolled on its own, so you can get several or none.${g && rw.extra.some(r => r[3]) ? ` Showing grade <b>${g}</b>: pick another grade above to see its list.` : ''}` +
      `${many ? ' You get at most 32 different extra items: they are rolled in the game\'s list order, and once 32 different ones are won the rest are skipped.' : ''}</p>` +
      (hidden ? `<p class="sub">${hidden} more extra reward${hidden > 1 ? 's' : ''} only at other grades.</p>` : '') +
      rwGrid(rows.sort((a, b) => b.ch - a.ch).map(r => ({id: r.id, ch: r.ch, txt: pc(r.ch), tip: `Weight ${r.w.map(fmtN).join(' + ')} of 100,000`,
        note: (r.cond ? esc(r.cond) : '<span class="nocond">No Condition</span>') +
          (r.n > 1 ? ` · In the list ${r.n}×: each one is rolled, so you can get up to ${r.n}. The % is the chance of at least one` : '')})));
  }
  return h;
}

// ---------- crafting ----------
P.craft = () => {
  crumbs([['Items', '#/'], ['Crafting Recipes', '#/craft']]);
  const rows = D.recipes.map((r, i) => ({...r, i}));
  // categories in the same order as the item groups; each chip shows the most common icon of its results
  const used = new Set(rows.map(r => I(r.out)?.c).filter(Boolean));
  const cats = X.groups.flatMap(g => g.cats.map(c => c.name)).filter(c => used.has(c));
  const catIc = Object.fromEntries(cats.map(c => [c, groupIcon(rows.filter(r => I(r.out)?.c === c).map(r => String(r.out)))]));
  return page(`<h1>Crafting Recipes</h1><p class="lead">Combinations from the crafting shop (combined_item): result, materials and cost. <b class="plus">+N</b> is the upgrade level the material must have. Binding Rank: the rank the recipe needs to appear at the Binding Post.</p>` + table('cr', [
    {l: 'Result', v: r => iname(r.out), h: r => `<a href="#/recipe/${r.i}">${esc(iname(r.out))}</a>${r.qty > 1 ? ' ×' + r.qty : ''}`},
    {l: 'Category', v: r => I(r.out)?.c || '', h: r => `<span class="sub">${esc(I(r.out)?.c || '')}</span>`},
    {l: 'Materials', s: r => r.mats.map(m => iname(m[0])).join(' '), h: r => r.mats.map(matlink).join(MSEP)},
    {l: 'Binding Rank', n: 1, v: r => r.rank || 0, h: r => r.rank ? String(r.rank) : '<span class="sub">—</span>'},
    {l: 'Cost', n: 1, v: r => r.cost, h: r => fmtN(r.cost) + ' G'},
  ], rows, {ph: 'Filter by result or material…', rowlink: r => '#/recipe/' + r.i, limit: 400,
    filter: {opts: [['', 'All'], ...cats.map(c => [c, c])], fn: (r, f) => I(r.out)?.c === f, icon: v => v ? catIc[v] || '' : ''}}));
};
P.recipe = i => {
  const r = D.recipes[i];
  if (!r) return page('<h1>Recipe Not Found</h1>');
  crumbs([['Items', '#/'], ['Crafting Recipes', '#/craft'], [iname(r.out), '']]);
  return page(`<div class="hero"><div class="ic">${iicon(r.out)}</div><div><h1>${esc(iname(r.out))}${r.qty > 1 ? ' ×' + r.qty : ''}</h1><div class="meta"><span>Crafting Recipe</span>${r.cond ? `<span class="pill">${typeof r.cond === 'string' ? 'Unlocks: ' + esc(r.cond) : 'Has an unlock condition'}</span>` : ''}</div></div></div>
  <div class="stats"><div class="stat"><small>Cost</small><b>${fmtN(r.cost)} G</b></div>${r.rank ? `<div class="stat"><small>Binding Rank Needed</small><b>${r.rank}</b></div>` : ''}</div>
  <h3>Materials</h3>` + table('rm', [
    {l: 'Item', h: x => ilink(x[0])},
    {l: 'Required Upgrade', h: x => x[2] ? plus(x[2]) : '<span class="sub">—</span>'},
    {l: 'Qty', n: 1, h: x => x[1]},
    {l: 'How to Obtain', h: x => `<span class="sub">${itemSources(x[0]) || '—'}</span>`},
  ], r.mats, {search: false}) + `<h3>Result</h3><p>${ilink(r.out)}</p>`);
};

// ---------- tools ----------
// Game Formulas: rules read from the game code, with the constants taken from the game files (D.formulas). The same rules
// as the Damage Calculator (ui/damage.js): change both together
const fTb = (h, rows, w = 900) => `<div class="tbl" style="max-width:${w}px;margin:8px 0"><table><thead><tr>${h.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(x => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
const fFold = (t, h) => `<details class="fold" style="max-width:900px"><summary>${t}</summary>${h}</details>`;
P.formulas = () => {
  crumbs([['Misc', '#/'], ['Game Formulas', '#/tools/formulas']]);
  const F = D.formulas || {};
  if (!F.dmg) return page('<h1>Game Formulas</h1><p class="sub">The formula constants were not found in the game files.</p>');
  return page(`<h1>Game Formulas</h1><p class="lead">How the game works out damage, step by step. To see it with your own equipment, use the
    <a href="#/tools/damage">Damage Calculator</a>. For who the enemies attack, see <a href="#/tools/aggro">Aggro</a>.</p>
    ${sec('Weapon Damage', '', 'var(--violet)')}${fPhysical(F)}
    ${sec('Combos', '', 'var(--violet)')}<p>Each skill of a combo gets a bonus by its position, combos never miss, and a final hit can come at the end. The numbers, the rules and an optimizer are on the <a href="#/tools/combos">Combos</a> page.</p>
    ${sec('Magic Damage', '', 'var(--violet)')}${fMagic(F)}
    ${sec('Hit Chance', '', 'var(--violet)')}${fHit()}
    ${sec('Critical Hits', '', 'var(--violet)')}${fCrit()}
    ${sec('Blocking', '', 'var(--violet)')}${fGuard()}
    ${sec('Status Effects', '', 'var(--violet)')}${fStatus()}
    ${sec('More Details', '', 'var(--violet)')}
    ${fFold('Critical, Hit and Guard of Every Weapon and Shield', fClasses())}
    ${fFold('Durability', fDurability())}
    ${fFold('Where This Is in the Game Code', fCode())}`);
};
// ---------- Aggro: the hate of every skill ----------
// battle_cmd row 720 (r.ht = the two parts), the share of the damage and the fall with time from battle_base (D.formulas.hate)
P.aggro = () => {
  crumbs([['Misc', '#/'], ['Aggro', '#/tools/aggro']]);
  const H = D.formulas?.hate, S = D.skills || {}, cls = S.classes || [], pct = H ? +(H.dmg * 100).toFixed(1) : 0;
  const tot = r => r.ht[0] + r.ht[1], sg = n => (n > 0 ? '+' : n < 0 ? '−' : '') + fmtN(Math.abs(n)), nm = r => r.n;
  // the parts: r.ht[0] falls H.fall[0] a second, r.ht[1] (and the hate from damage) H.fall[1]; most a list keeps: 10,000 and 20,000 (0x570380)
  const gone = r => Math.max(Math.abs(r.ht[0]) / H.fall[0], Math.abs(r.ht[1]) / H.fall[1]), part = v => v ? sg(v) : '<span class="sub">—</span>';
  const l = (S.list || []).filter(r => r.ht && r.k !== 3 && skReal(r) && r.n !== 'reserve' && (tot(r) || r.dm || r.hs));
  if (!H || !l.some(tot)) return page('<h1>Aggro</h1><p class="sub">The hate values were not found in the game files.</p>');
  const up = l.filter(r => !r.dm && tot(r) >= 300), down = l.filter(r => tot(r) < 0), st = l.filter(r => r.hs);
  const df = (S.defend || [0, 0]).reduce((a, b) => a + b, 0);
  const skn = l => l.map(r => `<span class="cbsk" style="margin:2px 16px 2px 0">${skIco(r)}${esc(nm(r))}</span>`).join('');
  const acts = [
    ...(up.length ? [[skn(up), `<b class="hup">${sg(tot(up[0]))}</b>`, 'The fastest way to take the aggro']] : []),
    ...(st.length ? [[skn(st), `<b class="hup" style="white-space:nowrap">Steals ${st[0].hs}%</b>`, `Moves the hate of an ally to you, on every enemy. One use is enough in the game's code, but the attack the enemy is already preparing still goes to the old target. In a player's test it took 2 to 5 uses, and why is not known yet`]] : []),
    ...(df ? [['<b>Defend</b>', `<b>${sg(df)}</b>`, 'Every time it activates, 0.5 s after the button. No need to block a hit, but it empties your turn gauge']] : []),
    ...(down.length ? [[skn(down), `<b class="hdn">${sg(tot(down[0]))}</b>`, 'Lowers the hate you have (the text of Uncanny Cry says the opposite)']] : [])];
  const span = (c, f) => { const x = l.filter(r => r.c === c && tot(r) >= 0 && tot(r) < 300 && f(r)).sort((a, b) => tot(a) - tot(b)); if (!x.length) return '<span class="sub">—</span>';
    const a = x[0], b = x[x.length - 1]; return tot(a) === tot(b) ? `<b>${tot(a)}</b>` : `<b>${tot(a)}</b> <span class="sub">${esc(nm(a))}</span> to <b>${tot(b)}</b> <span class="sub">${esc(nm(b))}</span>`; };
  // the general picture: skills by kind, and how long some examples last
  const pos = l.filter(r => tot(r) >= 0 && tot(r) < 300), w = r => r.dm && r.c < 7;
  const kinds = [['Weapon Attacks', r => w(r) && !r.ht[1] && tot(r)], ['Weapon Attacks With an Extra Effect', r => w(r) && r.ht[1]],
    ['Attack Spells', r => r.dm && r.c > 6], ['Heals, Buffs and Other Support', r => !r.dm && tot(r) && !r.hs]]
    .map(([n, f]) => { const x = pos.filter(f).sort((a, b) => tot(a) - tot(b)); return x.length ? [n, x[0], x[x.length - 1]] : null; }).filter(Boolean);
  const by = n => l.find(r => r.n === n)?.ht, dur = t => t < 90 ? `${Math.max(1, Math.round(t))} s` : `${(t / 60).toFixed(1)} min`,
    last = (a, b) => dur(Math.max(a / H.fall[0], b / H.fall[1])),
    // time until half of the total is left: both parts fall together until one is empty
    half = (a, b) => { const [ta, tb] = [a / H.fall[0], b / H.fall[1]], h = (a + b) / 2, t = h / (H.fall[0] + H.fall[1]), m = Math.min(ta, tb);
      return dur(t <= m ? t : ta > tb ? (a - h) / H.fall[0] : (b - h) / H.fall[1]); };
  const pv = by('Provoke'), dd = by('Deathdriver'), he = by('Heal'), ex = [
    ...(pv ? [['One Provoke', pv[0], pv[1]], ['10 Provokes in a Row', pv[0] * 10, pv[1] * 10]] : []),
    ...(dd ? [['Deathdriver That Deals 5,000', dd[0], dd[1] + 5000 * H.dmg], ['Deathdriver That Deals 2,000', dd[0], dd[1] + 2000 * H.dmg]] : []),
    ...(he ? [['One Heal', he[0], he[1]]] : []), ...(df ? [['One Defend', S.defend[0], S.defend[1]]] : [])];
  const tb = (h, rows) => `<div class="tbl"><table><thead><tr>${h.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(x => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  return page(`<h1>Aggro</h1><p class="lead">Every enemy keeps a hate value for each of you and attacks whoever has the most.</p>
    <div class="fbox"><div>Hate per Use = Hate of the Skill + ${pct}% of the Damage</div></div>
    <ul class="hlist"><li><b>Damage counts the most.</b> A hit of 5,000 adds ${fmtN(5000 * H.dmg)} by itself, more than almost any skill.</li>
      <li><b>Uses add up in full</b>, up to 30,000 on each enemy. 10 Provokes give 3,000, less what falls meanwhile.</li>
      <li><b>To take the aggro</b> you need more hate than who has it: Provoke, Threaten, more damage, or Decoy to steal it.</li>
      <li><b>Heals, buffs and Defend</b> count on every enemy that already has hate for the one who receives them. The HP healed does not matter.</li>
      <li><b>Area skills</b> count on each enemy they hit.</li>
      <li><b>The change is not instant.</b> An enemy picks its target first, waits a moment, and only then attacks. If the hate changes after it picked, that attack still goes to the old target; the next one follows the new hate.</li></ul>
    ${sec('Take or Lose the Aggro', '', 'var(--violet)')}
    ${tb(['Action', 'Hate', 'What It Does'], acts)}
    <details class="fold"><summary>More About Defend</summary><ul class="hlist"><li>The hate comes 0.5 s after the button, together with the guard. The animation does not matter.</li>
      <li>It only counts on enemies that already have hate for you, so it cannot pull a new one.</li>
      <li>It does not need a full turn gauge, but it empties it, and the gauge does not fill while you defend.</li>
      <li>Turning it on and off adds hate each time it activates, but one Provoke is worth ${df ? Math.round(300 / df) : '–'} of them.</li>
      <li>Not found yet: whether a Defend cancelled before the 0.5 s still counts.</li></ul></details>
    ${sec('Hate by Kind of Skill', '', 'var(--violet)')}
    ${tb(['Kind', 'Lowest', 'Highest'], kinds.map(([n, a, b]) => [`<b>${n}</b>`, ...[a, b].map(r => `<b>${tot(r)}</b> <span class="sub">${esc(nm(r))}</span>`)]))}
    <details class="fold"><summary>By Class</summary>${tb(['Class', 'Attacks', 'Support'], cls.map(c => [`<b>${esc(c.n)}</b>`, span(c.id, r => r.dm), span(c.id, r => !r.dm && tot(r))]))}</details>
    ${sec('How Hate Falls', '', 'var(--violet)')}
    <p class="sub">Your hate is two numbers added together. Both go down little by little, every second, until 0.</p>
    <div class="fbox"><div>Your Hate = Slow + Fast</div></div>
    ${tb(['Number', 'Loses per Second', 'What Adds to It'], [['<b>Slow</b>', H.fall[0], 'Weapon attacks, Defend, half of Provoke, a small part of spells and buffs'], ['<b>Fast</b>', H.fall[1], `Damage dealt (the ${pct}%), half of Provoke, most of spells and buffs`]])}
    <p class="sub">The times below are without adding any more hate. The most an enemy keeps is 10,000 in Slow and 20,000 in Fast.</p>
    <div style="margin-top:12px">${tb(['Example', 'Starts At', 'Half Left After', 'Reaches 0 After'], ex.map(([n, a, b]) => [n, `<b>${fmtN(a + b)}</b>`, half(a, b), last(a, b)]))}</div>
    ${sec('Every Skill', '', 'var(--violet)')}
    ${table('aggro', [
      {l: 'Skill', cls: 'skn', v: nm, s: nm, h: r => `${skIco(r)}<b>${esc(nm(r))}</b>`},
      {l: 'Class', v: r => cls.find(c => c.id === r.c)?.n || '', h: r => `<a href="#/skills/${r.c}">${esc(cls.find(c => c.id === r.c)?.n || '')}</a>`},
      {l: 'Hate per Use', n: 1, v: tot, h: r => r.hs ? `Steals ${r.hs}%` : `<b class="${tot(r) < 0 ? 'hdn' : ''}">${sg(tot(r)) || 0}</b>`},
      {l: 'Slow', n: 1, v: r => r.ht[0], h: r => part(r.ht[0])}, {l: 'Fast', n: 1, v: r => r.ht[1], h: r => part(r.ht[1])},
      {l: 'Reaches 0 After', n: 1, v: r => tot(r) > 0 ? gone(r) : 0, h: r => tot(r) > 0 ? `${Math.round(gone(r))} s` : '<span class="sub">—</span>'},
      {l: 'From Damage', n: 1, h: r => r.dm ? `+${pct}%` : '<span class="sub">—</span>'}], l,
      {sort: 2, dir: -1, ph: 'Find a skill', limit: 40, filter: {fn: (r, v) => r.c === +v, opts: [['', 'All Classes'], ...cls.map(c => [String(c.id), c.n])]}})}
    <p class="note">Read from the game code: the hate of a skill is <code>battle_cmd</code> row <code>720</code> (two parts), given once per target that is not missed (<code>0x59090c</code>).
      The share of the damage and the fall per second are in <code>battle_base</code> (<code>0x590d40</code>, <code>0x570380</code>). The enemy picks its target in the script <code>btl_utility.nutb</code>: the highest hate,
      plus or minus 1 at random. A few enemies have scripts of their own. The same hate makes Crowd Control stronger. Not tested in game yet.</p>`);
};
// ---------- Stagger: how a hit makes the target flinch ----------
// level = battle_cmd row 690 + the sizes, + 2 on a critical, at most the cap of the pair of sizes (0x5a59d8, tables at 0x11b34c0 + 135 / + 144)
const STG_SIZE = [[0, -2, -3], [2, 0, 0], [3, 2, 0]], STG_CAP = [[4, 2, 2], [4, 4, 2], [4, 4, 4]], STG_WHO = ['Small', 'Large', 'Biggest'];
const stgLevel = (n, at, tg, crit) => Math.max(0, Math.min(STG_CAP[at][tg], n + STG_SIZE[at][tg] + (crit ? 2 : 0)));
// the reaction (0x267c30, 0x267f88): level 0 still gives the small one when the target is not larger than the attacker; the largest is for small targets only
const stgReact = (n, at, tg, crit) => { const l = stgLevel(n, at, tg, crit); return l === 4 && tg ? 3 : l || (at >= tg ? 1 : 0); };
const stgName = r => r ? `<b class="stg${r}">${SK_STAG[r]}</b>` : '<span class="sub">None</span>';
// chance to ignore a stagger: (armor weight + 0.2 × shield weight − 1.2) × 1.2 (0x5a69b0), weights in seconds of Burden
const stgResist = (armor, shield) => Math.max(0, Math.min(1, (armor + 0.2 * shield - 1.2) * 1.2));
P.stagger = () => {
  crumbs([['Misc', '#/'], ['Stagger', '#/tools/stagger']]);
  const S = D.skills || {}, cls = S.classes || [], F = D.stagger || {};
  const l = (S.list || []).filter(r => r.dm && r.k !== 3 && skReal(r) && r.n !== 'reserve');
  if (!l.length || !Object.keys(F).length) return page('<h1>Stagger</h1><p class="sub">The stagger values were not found in the game files.</p>');
  const tb = (h, rows) => `<div class="tbl"><table><thead><tr>${h.map(x => `<th>${x}</th>`).join('')}</tr></thead><tbody>${rows.map(r => `<tr>${r.map(x => `<td>${x}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
  const two = (n, at, tg) => { const a = stgReact(n, at, tg), b = stgReact(n, at, tg, true); return a === b ? stgName(a) : `${stgName(a)} <span class="sub">· Critical</span> ${stgName(b)}`; };
  const res = (h, o, sh) => { const v = stgResist(h * 0.45 + (4 - h) * o, sh); return v > 0 ? `<b>${Math.round(v * 100)}%</b>` : '<span class="sub">0%</span>'; };
  const ei = Object.fromEntries(D.enemies.map((e, i) => [e.n, i]));
  const atk = Object.entries(F).filter(([n]) => ei[n] == null || foeReal(D.enemies[ei[n]])).flatMap(([n, [z, a]]) => a.filter(x => x[3] >= 0).map(([t, lv, kn]) => ({n, z, t, lv, kn})));
  return page(`<h1>Stagger</h1><p class="lead">When a hit takes HP, the target can flinch. Heavy armor lets you ignore it, and the attack decides how strong it is.</p>
    <ul class="hlist"><li><b>To ignore staggers, wear heavy armor.</b> Four heavy pieces ignore 72% of them, and 96% with a heavy shield.</li>
      <li><b>You cannot stagger a large enemy out of its attack.</b> It only flinches while it is not attacking. Paralysis, Sleep, Shackle and KO do stop it, and so does breaking a part that cancels attacks.</li>
      <li><b>Small enemies can be interrupted.</b> A combo always does it.</li></ul>
    ${sec('How Strong a Stagger Is', '', 'var(--violet)')}
    <div class="fbox"><div>Stagger = Level of the Attack + Sizes + 2 if Critical − 2 if Blocked</div></div>
    ${tb(['Reaction', 'What It Is'], [[stgName(1), 'A small flinch'], [stgName(2), 'A longer one'], [stgName(3), 'A long one, and it adds Knockback'], [stgName(4), 'The strongest, and it adds Down. Only for small targets']])}
    <p class="sub">A weaker flinch does not replace a stronger one that is still playing.</p>
    ${sec('Ignoring a Stagger', '', 'var(--violet)')}
    <p class="sub">The chance comes only from the weight of your armor and shield. It is rolled on every hit, and it is the same for a weak or a strong attack.</p>
    ${tb(['Your Armor', 'Rest Is Medium', 'Rest Is Light', 'Medium + Heavy Shield', 'Light + Heavy Shield'], [4, 3, 2, 1, 0].map(h => [`<b>${h} Heavy ${h === 1 ? 'Piece' : 'Pieces'}</b>`, res(h, 0.3, 0), res(h, 0.15, 0), res(h, 0.3, 1), res(h, 0.15, 1)]))}
    ${sec('Your Attacks', '', 'var(--violet)')}
    <p class="sub">What a skill does on foot, by its level. Your Knight counts as large.</p>
    ${tb(['Skill Level', 'Small Enemy', 'Large Enemy', 'Biggest Enemies'], [0, 1, 2, 3, 4].filter(n => l.some(r => r.sg === n)).map(n => [`<b>${n}</b>`, two(n, 0, 0), two(n, 0, 1), two(n, 0, 2)]))}
    <div style="margin-top:12px">${table('stgsk', [
      {l: 'Skill', cls: 'skn', v: r => r.n, s: r => r.n, h: r => `${skIco(r)}<b>${esc(r.n)}</b>`},
      {l: 'Class', v: r => cls.find(c => c.id === r.c)?.n || '', h: r => `<a href="#/skills/${r.c}">${esc(cls.find(c => c.id === r.c)?.n || '')}</a>`},
      {l: 'Level', n: 1, v: r => r.sg, h: r => `<b>${r.sg}</b>`},
      {l: 'Small Enemy', v: r => stgReact(r.sg, 0, 0), h: r => stgName(stgReact(r.sg, 0, 0))}, {l: 'Large Enemy', v: r => stgReact(r.sg, 0, 1), h: r => two(r.sg, 0, 1)}], l,
      {sort: 2, dir: -1, ph: 'Find a skill', limit: 20, filter: {fn: (r, v) => r.c === +v, opts: [['', 'All Classes'], ...cls.map(c => [String(c.id), c.n])]}})}</div>
    ${sec('Enemy Attacks', '', 'var(--violet)')}
    <p class="sub">What each attack does to you when you do not ignore it.</p>
    ${table('stgfoe', [
      {l: 'Enemy', v: r => r.n, s: r => r.n, h: r => ei[r.n] != null ? `<a href="#/enemy/${ei[r.n]}">${esc(r.n)}</a>` : esc(r.n)},
      {l: 'Attack', v: r => r.t, s: r => r.t, h: r => `<b>${esc(r.t.replace(/^\+/, ''))}</b>${r.kn ? ' <span class="pill" title="The enemy only chooses it when its target is a Knight or as large as one">Only on Knights</span>' : ''}`},
      {l: 'Level', n: 1, v: r => r.lv, h: r => `<b>${r.lv}</b>`},
      {l: 'On You', v: r => r.kn ? -1 : stgReact(r.lv, r.z, 0), h: r => r.kn ? '<span class="sub">—</span>' : two(r.lv, r.z, 0)}, {l: 'On Your Knight', v: r => stgReact(r.lv, r.z, 1), h: r => two(r.lv, r.z, 1)},
      {l: 'Enemy Size', v: r => r.z, h: r => STG_WHO[r.z]}], atk,
      {sort: 0, ph: 'Find an enemy or an attack', limit: 40, filter: {fn: (r, v) => r.z === +v, opts: [['', 'Every Size'], ...STG_WHO.map((n, i) => [String(i), n])]}})}
    ${sec('What a Stagger Interrupts', '', 'var(--violet)')}
    ${tb(['Target', 'While Casting', 'While Attacking', 'Otherwise'], [['<b>You and Small Enemies</b>', 'Interrupted', 'Interrupted by a combo, never by a single attack', 'Flinches'],
      ['<b>Your Knight and Large Enemies</b>', 'Not interrupted', 'Not interrupted', 'Flinches']])}
    <p class="sub">Paralysis, Sleep, Shackle and KO interrupt every size. For about a second after a ${stgName(3)} or ${stgName(4)} reaction (Knockback or Down), an attack or spell about to begin is cancelled, whatever the size.</p>
    <p class="note">Read from the game code. Level of an attack: <code>battle_cmd</code> row <code>690</code> with the size tables (<code>0x5a59d8</code>; size = <code>chara_visual</code> row <code>330</code>). Chance to ignore it: <code>0x5a69b0</code>.
      Reaction: <code>0x26767c</code>. What is interrupted: <code>0x25afac</code>, <code>0x586550</code>. The attacks of each enemy are the ones its AI script can choose (<code>/data/rc/script/think_v5</code>). Not tested in game yet.</p>`);
};
const fPct = (x, d = 2) => (Math.round(x * 100 * 10 ** d) / 10 ** d) + '%';
// damage formula of a skill (its HPダメージ effect): stat weights (row 180, × battle_base 0x9fdcef7b) or, for a spell,
// the magic formula with its power (row 170)
const SK_STATS = ['STR', 'VIT', 'INT', 'SPR', 'AGI', 'DEX'], SK_V = ['Slash', 'Strike', 'Thrust', 'Magic', 'Fire', 'Water', 'Wind', 'Earth', 'Holy'];
// the skill's icon in the game's skill menu and battle palette (sheet btico01, core/icons.build_skill_icons)
const skIco = r => { const u = D.skill_icons?.[r.ic]; return u ? `<img class="skico" src="${u}" alt="">` : ''; };
function skillFormula(r) {
  const dm = r.dm;
  if (!dm || r.k === 3) return '<span class="sub">—</span>';
  // multiplier (row 710 ÷ 100, 0x425a14; applied to one-hit skills by runtime effect 29)
  const [a, b] = (dm.x || [0, 0]).map(v => v / 100), k = !a && !b ? null : !a ? [b] : !b ? [a] : [Math.min(a, b), Math.max(a, b)];
  const mul = dm.h > 1 ? ` · ${dm.h} Hits, each × ${(k || [1]).join(' to ')} when all land` : k && !(k.length === 1 && k[0] === 1) ? ` · × ${k.join(' to ')}` : '';
  const vals = dm.v.map((x, j) => x ? `${SK_V[j]} ${x > 0 ? '+' : ''}${x}` : '').filter(Boolean).join(' · ') + mul;
  if (dm.mg) {
    const holy = r.i === 0xfdd256c2 || r.i === 0x64db0778;
    return `(MAG − SPR) × ${D.formulas?.mg?.f ?? 1.275} + Power ${dm.p}${holy ? '<div class="sub">Not Undead: Power × (1 + m) only</div>' : ''}${vals ? `<div class="sub">${esc(vals)}</div>` : ''}`;
  }
  // Shield Splitter: the attack is your own defence (DEF + VIT) instead of ATK (0x4279d8, block +84 → +76)
  if (dm.df) return `DEF + VIT${vals ? `<div class="sub">${esc(vals)}</div>` : ''}`;
  const wt = D.formulas?.wt || [];
  const w = dm.w || [10, 0, 0, 0, 0, 0];
  // the skills with a rule of their own (dm.r, core/gamedata.py)
  const R = dm.r, hu = !R ? '' : `<div class="sub">${{hate: `× (1 + ${R[1] / 100} × Hate ÷ ${R[2]}), up to × ${1 + R[1] / 100} at ${R[2]} Hate`,
    press: `× ${dcNum(1 + R[1] / 100 * R[2], 2)} with ${R[1]} button presses, + ${dcNum(R[2] / 20, 2)} for every 5`,
    dist: `× ${R[1] / 100} up to ${R[4]} away, × ${R[2] / 100} up to ${R[5]}, × ${R[3] / 100} farther`,
    hp: `× (1 + ${R[1] / 100} × HP lost ÷ Max HP), up to × ${1 + R[1] / 100}`, hit: `Hit Chance ${R[1]}%`}[R[0]]}</div>`;
  const parts = w.map((n, j) => n ? `${SK_STATS[j]} ${+(wt[n] ?? n / 10).toFixed(2)}×` : '').filter(Boolean).join(' + ');
  return `ATK + ${parts}${dm.w ? '' : ' <span class="sub">(Default)</span>'}${vals ? `<div class="sub">${esc(vals)}</div>` : ''}${hu}`;
}
// stagger level of a hit (battle_cmd row 690) and the reaction it gives a target of the same size (0x267f88…0x267fd8)
const SK_STAG = ['', 'Small', 'Medium', 'Large', 'Largest'];
// AC gained per use of a skill of each class (D.formulas.ac, 0x591308); the Sword class has two values
function skillAc(c) {
  const a = D.formulas?.ac, w = t => a?.w?.[t];
  if (!a) return '';
  const v = c === 7 ? a.el : c === 8 ? a.dv : w({1: 2, 2: 18, 3: 19, 4: 5, 5: 23, 6: 4}[c]);
  const box = (n, x) => x ? `<div class="gcs" title="Given once per use, however many hits land (see the note below)"><span>${n}</span><b>${x}</b></div>` : '';
  return box('AC Gain per Use', v) + (c === 1 ? box('With a Shortsword', w(1)) : '');
}
// ---------------- Skills: the eight skill wheels ----------------
const UNREL = 'Unreleased & Test Content';
P.skills = c => {
  const S = D.skills || {}, cls = (S.classes || []).find(x => x.id === c) || {n: '?', d: ''};
  crumbs([['Skills', '#/skills/1'], [cls.n, '']]);
  const all = (S.list || []).filter(r => r.c === c), rows = all.filter(skReal), out = all.filter(r => !skReal(r));
  const chips = skillChips(c);
  const tb = l => { const body = l.map(r => {
    const [eff, ...rest] = String(r.d || '').split('\\n');
    return `<tr${r.n === 'reserve' ? ' class="sub"' : ''}><td class="num sub">${r.o + 1}</td><td class="skn">${skIco(r)}<b>${esc(r.n)}</b></td><td class="num">${r.sp}</td><td class="num">${r.mp || '<span class="sub">—</span>'}</td><td class="num">${r.ac || '<span class="sub">—</span>'}${r.cc && r.dm && !(r.k & 1) ? `<div class="sub" title="AC it takes from the total of a combo" style="white-space:nowrap">Combo: <b>${r.cc}</b></div>` : ''}</td>
      <td>${nl(eff)}</td><td class="sub">${nl(rest.join('\\n'))}</td><td>${skillFormula(r)}</td><td>${SK_STAG[r.sg] ? `<b>${r.sg}</b> <span class="sub">${SK_STAG[r.sg]}</span>` : '<span class="sub">—</span>'}</td><td>${skillBonus(r.b)}${skillBuffs(r.bf)}</td></tr>`;
  }).join('');
  return `<div class="tbl"><table><thead><tr><th>#</th><th>Name</th><th title="Skill points needed to learn it">SP to Learn</th><th title="MP the skill uses, before any MP-saving bonus">MP Cost</th><th title="AC the skill needs when it is used by itself. Combo: what it costs inside a combo">AC Cost</th><th>Effect</th><th>Description</th><th title="What the hit's attack is made of (see the note below)">Damage Formula</th><th title="How strong the hit's stagger is, from 1 to 4 (see the note below)">Stagger</th><th>Bonus</th></tr></thead><tbody>${body}</tbody></table></div>`; };
  const sp = rows.reduce((t, r) => t + r.sp, 0);
  return page(`<h1>${esc(cls.n)} Skills</h1><p class="lead">${esc(cls.d)}</p>${chips}
    <div class="gcstats dctiles"><div class="gcs"><span>Skills</span><b>${rows.length}</b></div><div class="gcs"><span>SP to Learn All</span><b>${fmtN(sp)}</b></div>${skillAc(c)}</div>
    ${tb(rows)}
    ${out.length ? sec(UNREL, count(out.length, 'skill', 'skills'), 'var(--mute)') + `<p class="sub">In the files, but the skill menu never lists them, so no character can learn them.</p>` + tb(out) : ''}
    ${skillHpTable(rows)}
    <p class="note">Skills in the order of the game's list (<code>player_skill.cfg.bin</code>: wheel <code>130[0]</code>, order <code>131</code>, SP cost
      <code>160</code>; names and descriptions from <code>battle_text_en</code>). The game's menu shows only the skills of its own
      list (<code>learning_skill.cfg.bin</code>, <code>0x46e820</code>): ${rows.length} of the ${all.length} in the file. See the <a href="#/tools/skilltree">Skill Tree</a>.</p>
    <p class="note">Damage Formula: weapon skills — the attack of the hit is your stored ATK (weapon and accessories) plus your stats
      × the skill's weights (<code>HPダメージ</code> row <code>180</code>, each step 0.1×; a skill without the row uses STR 1×, <code>0x5a6d88</code>);
      then Damage = (Attack − 0.5 × enemy VIT) × (1 + m), then × the skill's multiplier (“× 1.2”: <code>battle_cmd</code> row <code>710</code>,
      applied by runtime effect 29, <code>0x593898</code>; two numbers = a random value between them). Skills of 2–5 hits: when all land each hit is × the multiplier,
      with fewer it moves toward × 1 (one hit landed = × 1), and the damage line shows the sum. Spells — (MAG − enemy SPR) × 1.275 + the spell's power (row <code>170</code>), kept between
      1.2× and 1,000× the power, × (1 + m); stat weights do not count (<code>0x5aba94</code>). Kind and element values are the skill's row <code>150</code>.
      See <a href="#/tools/formulas">Game Formulas</a>.</p>
    ${rows.some(r => r.dm?.r?.[0] === 'hate') ? `<p class="note">Crowd Control: Damage = (ATK + STR − 0.5 × enemy VIT) × (1 + m) × (1 + 3 × Hate ÷ 300). DEX counts only for the chance to hit. Hate is what the enemy
      you hit feels toward you, not the number of enemies on you, and it counts up to 300 (<code>0x433b10</code>). Attacks that land add the skill's own hate (35 for Nightmare and Deathdriver) plus 5% of the damage,
      and hate falls with time. A critical multiplies the result as usual.</p>` : ''}
    <p class="note">Stagger: how strongly a hit makes the target flinch, 1 (Small) to 4 (Largest) (<code>battle_cmd</code> row <code>690</code>, <code>0x5a59d8</code>). A critical adds 2 and a guarded hit takes 2 away.
      On a large enemy the hit loses 2 levels and on the biggest bosses 3, with 2 as the highest, so only level 3 or 4 skills and criticals do anything there. See <a href="#/tools/stagger">Stagger</a>.</p>
    <p class="note">MP Cost: <code>battle_cmd</code> row <code>680</code> of the skill's entry (<code>0x550710</code> takes it, before MP-saving bonuses).
      AC Cost: row <code>660</code> value 1; to use the skill the game checks that the unit's <code>vt520</code> is at least this much (<code>0x3aee18</code>,
      a separate error from the MP check). Combo: value 2 of the same row, taken instead of the other inside a combo (<code>0x58ba2c</code>). That <code>vt520</code> is the AC gauge matches the game (Crowd Control 2 AC, Demon Wrath 1 AC); the getter itself was not read.</p>
    <p class="note">Bonus: what a passive skill adds, read from its effect in <code>battle_cmd</code> and followed in the game code
      (<code>0x55de24</code> picks the passives that work with the equipped weapon). Prowess ATK is added as is, critical and guard in %.
      “As HP drops”: the bonus × (100 − 100 × HP ÷ Max HP) ÷ 100 (kept between 1 and 100, <code>0x55d2d4</code>), so Final Stand at 10% HP left adds ATK × 50% × 90% = +45% ATK.
      When both Bolt skills trigger, the larger one counts. Marked “likely”: Adrenaline Rush shortens a countdown timer the game reloads after it runs out
      (the game calls it Speed).</p>
    ${D.formulas?.ac ? `<p class="note">AC Gain per Use: how much of the AC gauge one use fills (<code>0x591308</code>, values from <code>battle_base</code>). It is given once per use:
      the number of hits, targets and criticals does not count. A weapon attack must deal damage and depends on the weapon type; a spell gives ${D.formulas.ac.el} (Elemental)
      or ${D.formulas.ac.dv} (Divine) whatever the weapon. Each hit taken that deals damage gives ${D.formulas.ac.hit}. Focus raises the AC of weapon attacks only, Guardian the AC of hits taken.</p>` : ''}`);
};
// Final Stand / Adrenaline Rush by HP left: stage = 100 − whole part of (100 × HP ÷ Max HP), kept between 1 and 100 (0x55d2d4)
function skillHpTable(rows) {
  const hs = rows.filter(r => r.b && r.b.hp);
  if (!hs.length) return '';
  const st = p => Math.min(100, Math.max(1, 100 - Math.floor(p)));
  const steps = [100, 90, 80, 70, 60, 50, 40, 30, 20, 10, 5, 0.5];
  const cell = (h, p) => {
    const x = h.v * st(p) / 100;
    return h.k === 'atk' ? `+${fmtN(+x.toFixed(1))}% ATK` : `×${(1 - x / 100).toFixed(3).replace(/0+$/, '').replace(/\.$/, '')} Wait Time`;
  };
  return `<h2>${hs.map(r => esc(r.n)).join(' and ')} by HP Left</h2>
    <div class="tbl"><table><thead><tr><th>HP Left</th>${hs.map(r => `<th>${esc(r.n)}</th>`).join('')}</tr></thead><tbody>
    ${steps.map(p => `<tr><td class="num">${p === 0.5 ? 'Under 1%' : p + '%'}</td>${hs.map(r => `<td>${cell(r.b.hp, p)}</td>`).join('')}</tr>`).join('')}
    </tbody></table></div>
    <p class="note">The bonus goes up 1 step for each full 1% of Max HP lost: bonus × (100 − whole part of 100 × HP ÷ Max HP) ÷ 100,
      at least 1 step and at most 100 (<code>0x55d2d4</code>). Final Stand adds ATK × 50% × that ÷ 100 (<code>0x59f6d4</code>), so at 47% HP left it is +26.5%.
      ${hs.some(r => r.b.hp.k === 'wait') ? 'Adrenaline Rush multiplies the timer by 1 − 50% × that ÷ 100 (<code>0x55db84</code>, together with Haste-type statuses) ' + PROV + '.' : ''}</p>`;
}
function skillChips(c) {
  const S = D.skills || {};
  return `<div class="chips">${(S.classes || []).map(x => `<a class="chip${x.id === c ? ' on' : ''}" href="#/skills/${x.id}">${esc(x.n)} <small>${(S.list || []).filter(r => r.c === x.id && skReal(r)).length}</small></a>`).join('')}<a class="chip${c === 'buffs' ? ' on' : ''}" href="#/skills/buffs">Buffs <small>${buffRows(0).length}</small></a><a class="chip${c === 'debuffs' ? ' on' : ''}" href="#/skills/debuffs">Debuffs <small>${buffRows(1).length}</small></a></div>`;
}
// what a skill's statuses do (core.gamedata.status_text)
function skillBuffs(bf) {
  return (bf || []).map(b => `<div>${esc(b.a)}</div>`).join('');
}
// ---------------- Buffs and Debuffs: skills grouped by the status they apply ----------------
// The same status never stacks: a new one with a lower value 1 is refused (the old one keeps its time), an equal or
// higher one replaces it (0x565ce8, 0x5a4dd4, 0x5a4c60). Different statuses all stack.
const BUFF_ORDER = ['物理攻撃力UP', '物理攻撃力UP、物理防御力DOWN', '二刀流', '物理防御力UP', '物理防御力UP、物理攻撃力DOWN', '魔法力UP',
  '魔法力UP、魔法防御力DOWN', '魔法防御力UP', '魔法防御力UP、魔法力DOWN', '聖剣の加護', '強さUP(瀕死時)', '守りUP(瀕死時)', '賢さUP(瀕死時)',
  '精神UP(瀕死時)', '命中率UP', '命中率UP、回避率DOWN', '回避率UP', '回避率UP、命中率DOWN', 'クリティカル率UP', 'クリティカル率UP(瀕死時)',
  'ガード率UP', 'クロックUP', 'クロックUP(瀕死時)', '炎属性値UP', '水属性値UP', '風属性値UP', '土属性値UP', '炎属性耐性UP', '水属性耐性UP',
  '風属性耐性UP', '土属性耐性UP', '物理ダメージカット', '魔法ダメージカット', '物理、魔法ダメージカット', '物理攻撃キャンセル', '魔法攻撃キャンセル',
  '物理魔法範囲バリア', 'リジェネ', 'リフレッシュ', 'ヒーリング効果UP', 'HP回復魔法効果UP', '毒付加攻撃', '麻痺付加攻撃', '眠り付加攻撃', '沈黙付加攻撃',
  '物理攻撃力DOWN', '物理防御力DOWN', '魔法力DOWN', '魔法防御力DOWN', '命中率DOWN', '回避率DOWN', 'クロックDOWN', '炎属性耐性DOWN',
  '水属性耐性DOWN', '風属性耐性DOWN', '土属性耐性DOWN', 'アンデッド弱体'];
const KNIGHT_SRC = {weapon: 'Artifact Weapon Skill', sub: 'Artifact Sub Skill', boost: 'Artifact Party Boost', '': 'Incorruptus Skill'};
// [skill row, status] for every skill that applies a buff (d 0) or a debuff (d 1); wheel skills and Incorruptus skills
function buffRows(d, un) {
  const S = D.skills || {}, out = [];
  for (const r of S.list || []) for (const b of r.bf || []) if (b.d === d && r.n !== 'reserve' && skReal(r) !== !!un) out.push([r, b]);
  if (!un) for (const r of S.knight || []) for (const b of r.bf || []) if (b.d === d) out.push([{...r, kn: 1}, b]);
  return out;
}
function buffTime(t) { return t === -1 ? 'While Equipped' : t ? `${t} s` : 'No Limit'; }
function buffFrom(r, cls) {
  if (!r.kn) return `<a href="#/skills/${r.c}">${esc(cls[r.c] || '')}</a>`;
  const named = id => !/^Name_/.test(iname(id));
  const arts = (r.a ? [r.a] : r.w || []).slice().sort((x, y) => named(y) - named(x) || iname(x).localeCompare(iname(y)));
  const shown = arts.slice(0, 3).map(ilink).join(', ');
  const more = arts.length > 3 ? ` <span class="sub" title="${esc(arts.slice(3).map(iname).join(', '))}">+${arts.length - 3} More</span>` : '';
  return `${esc(KNIGHT_SRC[r.src] || 'Incorruptus Skill')}${arts.length ? '<br>' + shown + more : ''}`;
}
function buffPage(d) {
  const S = D.skills || {}, cls = Object.fromEntries((S.classes || []).map(x => [x.id, x.n]));
  const title = d ? 'Debuffs' : 'Buffs';
  crumbs([['Skills', '#/skills/1'], [title, '']]);
  const make = (un) => { const g = {};
  for (const [r, b] of buffRows(d, un)) (g[b.j] = g[b.j] || []).push([r, b]);
  const keys = Object.keys(g).sort((a, b) => ((BUFF_ORDER.indexOf(a) + 1) || 99) - ((BUFF_ORDER.indexOf(b) + 1) || 99));
  return keys.map(k => {
    const rows = g[k].sort((x, y) => y[1].v[0] - x[1].v[0] || y[1].v[1] - x[1].v[1] || y[1].v[2] - x[1].v[2]);
    const top = rows[0][1].v[0];
    return `<h2>${esc(k)}</h2><div class="tbl"><table><thead><tr><th>Skill</th><th>From</th><th>Effect</th><th>Time</th>
      <th title="Value 1 of the status: a new cast of the same status replaces the active one only when this is equal or higher">Strength</th></tr></thead><tbody>
      ${rows.map(([r, b]) => `<tr><td>${r.kn ? `<b title="${esc(r.d)}">${esc(r.n)}</b>` : `<a href="#/skills/${r.c}" class="skn">${skIco(r)}<b>${esc(r.n)}</b></a>`}</td><td>${buffFrom(r, cls)}</td>
        <td>${esc(b.a)}</td><td class="num">${buffTime(b.t)}</td><td class="num">${b.v[0] === top ? `<b>${b.v[0]}</b>` : b.v[0]}</td></tr>`).join('')}
      </tbody></table></div>`;
  }).join(''); };
  const tables = make(), outs = make(1);
  const lead = d ? 'Skills that lower a target’s values, grouped by the status they apply (the game’s internal name). Strongest first.'
    : 'Skills that raise values, grouped by the status they apply (the game’s internal name). Strongest first. Includes Incorruptus skills and Artifacts.';
  return page(`<h1>${title}</h1><p class="lead">${lead}</p>${skillChips(d ? 'debuffs' : 'buffs')}
    <div class="fbox"><div>Same status: a new cast with a higher or equal Strength replaces the active one (and starts its time again); a lower one does nothing — the active one keeps its time.</div>
      <div>Different statuses always stack, even when the game shows the same icon. Each one is computed from the value without statuses, and the results add up (+20% and +20% = +40%).</div>
      <div>A plain Up and its plain Down cancel: the new one removes the old one. The mixed statuses (Up、Down) are not opposites of the plain ones.</div>
      <div>Time: value 4 of the skill’s status in seconds; when it is 0, the status’s own time (<code>battle_status_effect</code> row 160).</div>${d ? `
      <div>On a monster, DEF is its defence in the damage formula (DEF + VIT; monsters have DEF 0, so VIT), and each point of element defence takes 1% off the damage of hits of that element, on top of the body part’s own value — so −25 means +25% damage.</div>` : ''}</div>
    ${tables}${outs ? sec(UNREL, '', 'var(--mute)') + '<p class="sub">In the files, but the skill menu never lists them, so no character can learn them.</p>' + outs : ''}
    <p class="note">From <code>battle_cmd</code>: every effect of a skill (row <code>250</code> can list several) — its status (row <code>110</code>) and values (row <code>160</code>),
      applied by runtime effect 31 (<code>0x58ca7c</code>; time <code>0x434f1c</code>). ATK/DEF/MAG/MAG DEF: the stat × value 1 % + a flat value (<code>0x59f620</code>, <code>0x59f4bc</code>,
      <code>0x59f1e8</code>, <code>0x59f06c</code>, <code>0x59ef08</code>, <code>0x59ed8c</code>, <code>0x59ec80</code>, <code>0x59eb1c</code>); “ATK” is the attack of the hit
      (with the skill’s stat weights). Hit Chance, Evasion, Critical Chance and Guard Chance: points added to the chance in %
      (<code>0x59ea94</code>, <code>0x59e8b0</code>, <code>0x59e810</code>, <code>0x59e760</code>, <code>0x59dba0</code>). Element attack and defence: added to the value of that element
      (<code>0x59fe74</code>, <code>0x5a0a08</code>); each point is 1% of the damage of a hit of that element, inside the −50%…+100% limit (see <a href="#/tools/formulas">Game Formulas</a>).
      Action Wait Time: the time to fill the action gauge × (1 − ups + downs), never below 0 (<code>0x55db84</code>). “at 30% HP or Less”: HP ÷ Max HP ≤ 0.3 (<code>0x55a610</code>).
      Incorruptus: an Artifact weapon gives the skills listed for it in <code>player_skill</code> (rows <code>210</code>/<code>230</code>); an Artifact accessory gives the skill with its own item id.
      Sub Skills are kept while equipped (checked every 0.5 s, <code>0x5837c0</code> → <code>0x55f160</code>); Party Boosts (list <code>0x49a107c7</code>) are left out of that check and are used when transforming (item text).
      Strength = value 1, the only value the game compares (table <code>0x1417cdc</code>, <code>0x5a4dd4</code>).</p>`);
}
P.buffs = () => buffPage(0);
P.debuffs = () => buffPage(1);
function skillBonus(b) {
  if (!b) return '';
  return `${esc(b.a)}${b.l ? ' ' + PROV : ''}${b.c ? `<div class="sub">${esc(b.c)}</div>` : ''}`;
}

function fPhysical(F) {
  const f = F.dmg, S = D.skills?.list || [], by = n => S.find(r => r.n === n && r.dm);
  const mult = r => `${r.dm.h > 1 ? r.dm.h + ' hits of ' : ''}× ${Math.max(...r.dm.x) / 100}`;
  const ms = ['Shatter', 'Armor Shatter', 'Nightmare', 'Deathdriver'].map(by).filter(r => r?.dm.x).map(r => `${esc(r.n)} ${mult(r)}`).join(', ');
  return `<div class="fbox"><div>Damage = (Attack − Half of the Enemy's VIT) × Weakness × Critical × Skill Multiplier</div></div>
    ${fTb(['Step', 'What It Is', 'How to Get It'], [
      ['<b>1. Attack</b>', 'How strong your hit is', 'Weapon ATK + accessories\' ATK + your stats × the skill\'s weights, then ATK buffs and passives'],
      ['<b>2. Enemy\'s VIT</b>', 'What the enemy takes off', '− half of its VIT. Monsters have no DEF'],
      ['<b>3. Weakness</b>', 'The body part you hit', `1% per point, from × ${1 + f.lo} to × ${1 + f.hi}`],
      ['<b>4. Critical</b>', 'Only when it happens', '× 1.5'],
      ['<b>5. Skill Multiplier</b>', 'The strength of the skill', ms || 'Each skill has its own'],
      ['<b>Result</b>', '', `Whole number, sometimes 1 less at random. At most ${fmtN(f.cap)} per hit`]])}
    <h3>Example: Three Skills on a Fire Giant</h3>
    <p class="sub">Checked in the game: Gigas Slayer (weapon ATK 486), STR 175, DEX 141, against a Lv. 41 Fire Giant with 133 VIT. All three skills have × 1.</p>
    ${fTb(['Step', 'Shatter', 'Full Swing', 'Smash'], [
      ['<b>Attack</b>: 486 + 0.8 × 175 + 0.3 × 141 + 33 from passives', '701.3', '701.3', '701.3'],
      ['<b>Enemy\'s VIT</b>: − 133 ÷ 2', '634.8', '634.8', '634.8'],
      ['<b>Weakness</b> of the part that was hit', '+7% (weapon 6 + skill 1)', '−49% (resists Slash)', '+26% (weak to Thrust)'],
      ['<b>Damage</b> by the formula', '678 or 679', '322 or 323', '798 or 799'],
      ['<b>Damage in the game</b>', '<b>678</b>', '<b>322</b>', '<b>798</b>']])}
    ${fFold('Step 1: Which Stats Count', `<p class="sub">Each skill uses your stats in its own way. The <a href="#/skills/1">Skills</a> pages show the formula of each one.</p>
      ${fTb(['Skills', 'Stats Added to ATK'], [['Most weapon skills', '0.8 × STR + 0.3 × DEX'], ['Weapon skills with an element', '0.7 × STR + 0.4 × INT'],
        ['Staff skills with an element', '0.5 × STR + 0.6 × INT'], ['Skills with no weights of their own (Blind Swing, Crowd Control…)', '1 × STR, the same as the ATK of the Status screen'],
        ['Shield Splitter', 'Uses your DEF + VIT instead of ATK']], 700)}
      <p>Buffs and passives are added after that:</p><ul class="flist">
      <li><b>ATK buffs</b>: a % of the attack without buffs, plus a flat value. The same buff does not stack; different ones add up.</li>
      <li><b>Prowess</b>: its ATK is added as is. Levels 1, 2 and 3 add up.</li>
      <li><b>Final Stand</b>: adds more the less HP you have.</li></ul>`)}
    ${fFold('Step 2: Lowering the Enemy\'s Defense', `<ul class="flist"><li><b>DEF Down</b> takes a % of the enemy's VIT plus a flat value. You gain half of what it takes, because only half of the VIT counts.</li></ul>`)}
    ${fFold('Step 3: How Weakness Works', `<div class="fbox"><div>Points = Weapon's Values + Skill's Values − Resistances of the Part</div></div><ul class="flist">
      <li>Two things are compared: the <b>kind</b> of the skill (Slash, Strike or Thrust) and its <b>element</b>.</li>
      <li>A skill with no element uses your weapon's strongest element, if it has one.</li>
      <li>Each point is 1%. A part with −30 gives +30% damage, and a part with +50 takes 50% off.</li>
      <li>The values of each part are on the page of each enemy. Positive resists, negative is weak.</li>
      <li><b>Element defense debuffs</b> add 1% per point to hits of that element.</li></ul>`)}
    ${fFold('Step 5: Skills With Several Hits', `<ul class="flist"><li>Each hit does its own damage and can be a critical by itself. The game shows the sum.</li>
      <li>The full multiplier needs <b>every hit to land</b>. With fewer hits it gets closer to × 1, and with only one hit it is × 1.</li>
      <li>The limit of ${fmtN(f.cap)} is for each hit, not for the sum.</li></ul>`)}
    ${fFold('Extra Bonuses: Twin Blades, Slayer, Crowd Control', `<p class="sub">Each one adds a % of the hit, before the skill multiplier. Together, and with the combo bonus, they add up; they do not multiply each other.</p>
      ${fTb(['Bonus', 'Adds'], [['Twin Blades', '30%'], ['Slayer weapon against its enemy family', '10%'], ['Curse Mark', '20% each'], ['Crowd Control', 'Up to 300%, by the hate the target has for you (full at 300 hate)']], 700)}
`)}`;
}
function fCombo(F) {
  const CB = [['Shortsword, Sword, Cleaver, Spear', 2], ['Longsword, Katana, Bow, Staff', 18], ['Axe, Cudgel', 19]].filter(x => F.cb?.[x[1]]);
  const ax = F.cb?.[19], sp = ax?.map((k, n) => n ? k - 0.2 : k);      // the first skill has no presses before it
  return `<p>The damage <b>goes up</b> along the combo. Each skill gets a bonus by its position:</p>
    ${CB.length ? fTb(['Weapon', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th'], [...CB.map(([n, t]) => [n, F.cb[t]]), ...(F.cbm ? [['Spells, Any Weapon', F.cbm]] : [])].map(([n, t]) => [`<b>${n}</b>`, ...t.map(k => k > 1 ? `+${Math.round((k - 1) * 100)}%` : '—')])) : ''}
    <p>No skill gets stronger just for being in a combo: only the position counts. The strongest ones (Nightmare, Deathdriver) can only be the last.</p>
    <ul class="flist"><li><b>Hits in a combo never miss and are never blocked.</b> They can still be critical.</li>
      <li><b>The bonus multiplies with the skill</b>, so the strongest skill is worth more at the end.</li></ul>
    <h3>Final Hit (Combo Complete)</h3>
    <div class="fbox"><div>Final Hit = Total Damage of the Combo ÷ Number of Skills</div></div>
    <ul class="flist"><li>It needs <b>at least 4 skills</b> and <b>10 points of one kind or element</b>, adding your weapon's value and the value of every skill (Strike +3, Fire +4…).</li>
      <li>It also comes, with any number of skills, when Icewyrm Claw, Waterfall or Storm Diver is followed by Crosswind or Windlash.</li>
      <li>It is worth one more average hit: +25% of the whole combo with 4 skills, +14% with 7.</li></ul>
    <h3>Do Not Spam the Button</h3>
    <p>The game counts how many times you press the button between one skill and the next. With 2 presses or more, the next skill loses 20 points of its bonus.</p>
    ${ax ? fTb(['Axe, Hits of 1,000', '1st', '2nd', '3rd', '4th', '5th', '6th', '7th'], [['<b>One Press per Skill</b>', ...ax.map(k => fmtN(Math.round(1000 * k)))], ['<b>Spamming the Button</b>', ...sp.map(k => fmtN(Math.round(1000 * k)))]]) : ''}
    <ul class="flist"><li>Spamming does not break the combo. Not pressing in time does.</li>
      <li>The loss is the same for 2 presses or 10, and the count starts again at each skill.</li>
      <li>A press only works from a point in the animation, usually just before the last hit. Earlier presses only count as extra ones.</li>
      <li>Allies controlled by the game never lose these points.</li></ul>`;
}
function fMagic(F) {
  const m = F.mg || {}, sp = ['Fireball', 'Flame Lance', 'Dragonfire', 'Conflagration', 'Eclipse Gate'].map(n => (D.skills?.list || []).find(r => r.n === n && r.dm?.mg)).filter(Boolean);
  return `<div class="fbox"><div>Damage = ((MAG − Enemy's SPR) × ${m.f} + Spell Power) × Weakness × Skill Multiplier</div></div>
    ${fTb(['Step', 'How to Get It'], [
      ['<b>MAG</b>', 'The MAG of the Status screen (equipment + INT), with MAG buffs'],
      ['<b>Enemy\'s SPR</b>', 'All of it is taken off. Monsters have no MAG DEF'],
      ['<b>Spell Power</b>', sp.map(r => `${esc(r.n)} ${r.dm.p}`).join(', ')],
      ['<b>Weakness</b>', `1% per point of Magic and element, from × ${1 + m.mlo} to × ${1 + m.mhi}`],
      ['<b>Result</b>', `Up to ${Math.round(m.sp * 100)}% less at random. At most ${fmtN(F.dmg.cap)}`]])}
    <ul class="flist"><li>Before weakness, a spell never does less than ${m.lo} × its Spell Power.</li>
      <li>Spells cannot be critical and cannot be blocked, but they can miss.</li>
      <li><b>Holy Light</b> only uses your MAG against Undead. Against others it is Spell Power × Weakness.</li></ul>`;
}
function fHit() {
  return `<div class="fbox"><div>Hit Chance = 90% + 0.1% × (Your Hit − Enemy's Evasion) + Weapon Hit</div></div>
    ${fTb(['Value', 'How to Get It'], [['<b>Your Hit</b>', '0.8 × DEX + 0.2 × AGI'], ['<b>Enemy\'s Evasion</b>', '0.8 × AGI + 0.2 × DEX (its own)'],
      ['<b>Weapon Hit</b>', 'From −5% to +5%, by weapon (see More Details)']], 700)}
    <ul class="flist"><li><b>DEX is what counts</b>: 12.5 DEX give 1%. At 100% more DEX no longer helps to hit.</li>
      <li>Hit and evasion buffs and debuffs are added straight to the chance.</li>
      <li><b>Fallen enemies</b>: about a third of the enemies lose all their evasion while they are down (10 or 15 seconds), so every attack hits.</li>
      <li><b>Combos</b> never miss.</li>
      <li>The first hit on a sleeping, stunned or paralysed enemy always lands.</li></ul>`;
}
// chance of an ailment on a player: the attack's chance − resistance (0x5ab6c0, 0x5ab1e8), the resistance = row 1208 of the worn
// armor, shield and accessories (0x3b2e94…0x3b33e4); the status window stops at 99 (0x6003b4)
function fStatus() {
  const top = {}, slot = it => it.c === 'Accessories' ? 'Accessory' : it.c === 'Shields' ? 'Shield' : it.s;
  for (const it of Object.values(D.items)) if (it.n && ['Armor', 'Shields', 'Accessories'].includes(it.c)) for (const [n, v] of it.st?.ares || []) { const t = top[slot(it)] ||= {}; t[n] = Math.max(t[n] || 0, v); }
  const th = AIL_KIND.map(([n, ic]) => `<th><span>${gameIcon(ic, n)}${n}</span></th>`).join(''), K = D.knight_res || [];
  const row = (n, f) => `<tr><td class="lv">${n}</td>${AIL_KIND.map(([k], i) => { const v = f(k, i); return v >= 100 ? '<td class="weak">Immune</td>' : `<td>${v ? '+' + v : '—'}</td>`; }).join('')}</tr>`;
  const res = [0, 10, 30, 50, 70, 100];
  return `<div class="fbox"><div>Chance = Attack's Chance − Your Resistance</div></div>
    <div><div class="restbl"><table><tr><th>Attack's Chance</th>${res.map(r => `<th>${r ? '+' + r : 'No Resistance'}</th>`).join('')}</tr>
      ${[100, 60, 30].map(c => `<tr><td class="lv">${c}%</td>${res.map(r => c > r ? `<td>${c - r}%</td>` : '<td class="weak">Immune</td>').join('')}</tr>`).join('')}</table></div></div>
    <ul class="flist"><li><b>100 makes you immune.</b> Each point takes 1% off the chance.</li>
      <li>Armor, shield and both accessories add up. No stat changes it.</li>
      <li>Each effect has its own resistance.</li>
      <li>The status menu shows 99 at most, even with 100.</li></ul>
    <h3>Highest Resistance per Item</h3>
    <div class="restbl ailtbl"><table><tr><th></th>${th}</tr>${['Body', 'Arms', 'Legs', 'Feet', 'Shield', 'Accessory'].filter(s => top[s]).map(s => row(s, k => top[s][k] || 0)).join('')}
      ${K.length ? row('Incorruptus', (k, i) => K[i]) : ''}</table></div>`;
}
function fCrit() {
  return `<div class="fbox"><div>Critical Chance = 0.78% + Weapon + Accessories + Buffs and Passives</div></div>
    <ul class="flist"><li><b>No stat changes it</b>, not even DEX.</li>
      <li>Cleavers, Katanas and Cudgels have +7.06%. Most other weapons have nothing.</li>
      <li>Some accessories give +0.78% each.</li>
      <li>In skills with several hits, each hit has its own chance.</li></ul>`;
}
function fGuard() {
  // the usual values of light and heavy shields: rows 1311[2] and 1311[3], weight from the description
  const g = {};
  for (const [id, e] of Object.entries(D.calc?.eq || {})) {
    if (e.s !== 'sh' || !I(id)?.t || (I(id)?.n || '').startsWith('? ? ?')) continue;
    const k = I(id).t + '|' + e.d[2] + '|' + e.d[3];
    g[k] = (g[k] || 0) + 1;
  }
  const seen = new Set(), rows = Object.entries(g).sort((a, b) => b[1] - a[1]).map(x => x[0].split('|')).filter(([w]) => !seen.has(w) && seen.add(w))
    .map(([w, c, r]) => [`<b>${esc(w)}</b>`, `+${c}%`, `${40 + +r}% less damage`]);
  const base = d => { const v = 100 * 0.05 ** (1 - d / 200); return `${v < 10 ? v.toFixed(1) : Math.round(v)}%`; };
  return `<div class="fbox"><div>Block Chance = Base Chance + Shield + Armor + Accessories</div><div>Blocked Damage = Damage × (1 − 40% − Shield's Reduction)</div></div>
    ${fTb(['Most Shields', 'Block Chance', 'When It Blocks'], rows, 560)}
    <ul class="flist"><li>Armor adds 0 to 3% per piece, and some accessories 3%.</li>
      <li><b>You can block without a shield</b>, with the base chance and 40% less damage.</li>
      <li><b>Enemies can block too</b>, only with the base chance. Your hit then does 40% less.</li>
      <li><b>Never blocked</b>: critical hits, hits in a combo, spells, and the first hit on a target that is asleep, stunned or paralysed.</li>
      <li><b>Defend</b> blocks every hit that can be blocked. While a counter is ready (Counter Sword, Faultless Defense…), you do not block.</li></ul>
    ${fFold('Base Chance', `<div class="fbox"><div>Base Chance = 0.05 ^ (1 − (Evasion − Hit) ÷ 200)</div></div>
      <p>Evasion is of who is attacked, and Hit is of who attacks, as in Hit Chance.</p>
      ${fTb(['Evasion − Hit', ...[-100, -50, 0, 50, 100].map(d => String(d).replace('-', '−'))], [['<b>Base Chance</b>', ...[-100, -50, 0, 50, 100].map(base)]], 620)}`)}`;
}
function fCode() {
  return fTb(['Rule', 'Routines and Data'], [
    ['Attack of a hit', '<code>0x5aaab8</code>, weights <code>0x426abc</code> and <code>battle_base</code> 0x9fdcef7b; ATK from equipment <code>0x3b0fe0</code>; Shield Splitter <code>0x4279d8</code>'],
    ['Weapon damage', '<code>0x5abb74</code>, <code>0x567e1c</code>, <code>0x5630f8</code>; attack values and resistances <code>0x5aac48</code>, <code>0x5a7944</code>; enemy stats <code>0x3a932c</code>'],
    ['Skill multiplier', '<code>battle_cmd</code> row 710; <code>0x425a14</code>, <code>0x593898</code>, several hits <code>0x593a1c</code>'],
    ['Extra bonuses', '<code>0x58f760</code>; Twin Blades <code>0x5a2048</code>; Slayer <code>0x5aa4fc</code>; Crowd Control <code>0x433b10</code>'],
    ['Combos', 'Bonus <code>0x58f9f4</code> and <code>battle_base</code> 0x9f07f95d; never miss <code>0x58aed8</code>; extra presses <code>0x698e30</code>, <code>0x58fa28</code>; window: motion event KEY <code>0x24bd24</code>; spells <code>0x58f61c</code>; final hit <code>0x55e430</code>, <code>0x5883f0</code>, <code>0x58a408</code>'],
    ['Buffs and debuffs', '<code>0x59f808</code> (yours), <code>0x59f2f4</code> (the target\'s), stacking <code>0x565ce8</code>'],
    ['Magic damage', '<code>0x58f254</code>, <code>0x5aadd0</code>, <code>0x5aaea8</code>, <code>0x5aba94</code>, Holy Light <code>0x5ab9f8</code>, spread <code>0x5631b0</code>'],
    ['Hit chance', '<code>0x58ae14</code>, <code>0x563020</code>, <code>0x5ab034</code>'],
    ['Critical', '<code>0x58a63c</code>, <code>0x562f48</code>, <code>0x5ab134</code>; weapon value <code>0x3ef0ec</code>'],
    ['Block', '<code>0x59032c</code>, <code>0x562e70</code>, <code>0x5abe1c</code>; power function <code>0xa75590</code>; hits of a combo skip it (<code>0x5887f8</code>, <code>0x58d8bc</code>)'],
  ]) + '<p class="note">The constants come from <code>battle_base.cfg.bin</code>.</p>';
}
function fClasses() {
  // families as the game groups weapon types (0x3ae474): Sword, Longsword, Axe, Spear, Bow, Staff
  const FAM = [['Swords', ['Shortsword', 'Sword', 'Cleaver']], ['Longswords', ['Longsword', 'Katana']], ['Axes', ['Axe', 'Cudgel']],
    ['Spears', ['Spear']], ['Bows', ['Bow']], ['Staves', ['Staff']], ['Shields', ['Light', 'Heavy']]];
  const PL = {Shortsword: 'Shortswords', Sword: 'Swords', Cleaver: 'Cleavers', Longsword: 'Longswords', Katana: 'Katanas', Axe: 'Axes',
    Cudgel: 'Cudgels', Spear: 'Spears', Bow: 'Bows', Staff: 'Staves', Light: 'Light Shields', Heavy: 'Heavy Shields'};
  const pct = v => (Math.round(v * 100) / 100).toFixed(2) + '%';
  const sg = v => v > 0 ? '+' + v + '%' : v < 0 ? '−' + (-v) + '%' : '0%';
  const by = {};
  for (const [id, e] of Object.entries(D.calc?.eq || {})) {
    const n = I(id)?.n || '', t = I(id)?.t;
    if (!t || n.startsWith('? ? ?') || !/[A-Za-z]/.test(n) || (e.s !== 'w' && e.s !== 'sh')) continue;
    const v = e.s === 'w' ? [pct((0.0078125 + e.a[3] / 255) * 100), sg(e.a[2])] : [e.d[2] + '%', e.d[3] + '%'];
    const g = (by[t] = by[t] || {});
    (g[v.join('|')] = g[v.join('|')] || []).push(n);
  }
  return `<p>Critical and hit of every weapon, and guard of every shield, from the item files (<code>item_weapon</code> row <code>1301</code>,
      <code>item_armor_shield</code> row <code>1311</code>). Critical already includes the base 0.78125%. Weapons are grouped as the game groups them.</p>` +
    FAM.map(([fam, types]) => {
      const rows = [];
      for (const t of types) {
        const g = by[t]; if (!g) continue;
        const ks = Object.keys(g).sort((x, y) => g[y].length - g[x].length);
        const main = ks[0];
        ks.slice(1).sort().forEach(k => rows.push([g[k].sort().join(', '), t, ...k.split('|')]));
        rows.push([ks.length > 1 ? `All other ${PL[t]}` : `All ${PL[t]}`, t, ...main.split('|'), 1]);
      }
      const sh = fam === 'Shields';
      return `<h3 class="ftitle">${fam}</h3><div class="tbl" style="max-width:900px"><table><thead><tr><th>Names</th><th>Type</th>
        <th>${sh ? 'Guard Chance' : 'Critical'}</th><th>${sh ? 'Guard Reduction' : 'Hit'}</th></tr></thead><tbody>${rows.map(r =>
        `<tr${r[4] ? ' class="sub"' : ''}><td>${r[4] ? '<i>' + esc(r[0]) + '</i>' : esc(r[0])}</td><td>${esc(r[1])}</td><td class="num">${r[2]}</td><td class="num">${r[3]}</td></tr>`).join('')}</tbody></table></div>`;
    }).join('');
}
function fDurability() {
  return `<ul class="flist">
      <li>Every weapon has a durability (row <code>1209[1]</code>: 3,000 to 9,000; armor and shields 1,000). Weapon Repair raises it again:
        its effect 武器耐久値回復 adds a part of the maximum to the current value, never above the maximum.</li>
      <li><b>At 0</b>, the weapon's ATK and MAG ATK (with enhancement), its critical value and its enhancement stat bonuses are halved
        (rounded down). Its own stat bonuses (row <code>1202</code>), hit value and element are not.</li>
    </ul>
    <p class="note">Routines: durability is the weapon's value <code>+12</code> (read by <code>0x3e4d60</code>, set by <code>0x3e4d6c</code> between 0 and the
      maximum <code>0x3ef4bc</code>); Weapon Repair <code>0x552738</code> → <code>0x433e18</code>; halving in <code>0x3ef310</code>, <code>0x3ef1ec</code>,
      <code>0x3ef0ec</code>, <code>0x3e4f18</code>. What lowers it during play was not read.</p>`;
}
P.files = () => {
  crumbs([['Misc', '#/'], ['Loaded Files', '#/tools/files']]);
  const g = D.game, ov = g.packages.some(p => p.override);
  let h = `<h1>Loaded Files</h1><p class="lead">Packages read from the game folder, in layers: a file in a higher package replaces the same file in a lower one.</p>
  <div class="stats"><div class="stat"><small>Game</small><b>${esc(g.id || '?')}</b></div><div class="stat"><small>Version (PARAM.SFO)</small><b>${esc(g.ver || '?')}</b></div><div class="stat"><small>Packages</small><b>${g.packages.length}</b></div></div>
  <div class="path">${esc(g.usrdir)}</div>
  <div class="tools"><button class="btn" data-act="folder">${icon('folder', 'currentColor')} Change Game Folder</button>${ov ? `<button class="btn" data-act="reset">Use the Folder's Own Packages</button>` : ''}</div>`;
  h += `<h3>Packages (Bottom to Top)</h3>` + table('pk', [
    {l: 'Layer', h: p => `<code>${esc(p.slot)}</code>`},
    {l: 'File', h: p => `${esc(p.file)}${p.override ? ' <span class="pill prov">swapped</span>' : ''}<div class="sub">${esc(p.path)}</div>`},
    {l: 'Encrypted', h: p => p.encrypted ? 'Yes (SDAT)' : 'No'},
    {l: 'Files', n: 1, h: p => p.error ? `<span style="color:var(--red)">${esc(p.error)}</span>` : fmtN(p.count ?? 0)},
    {l: 'Size', n: 1, h: p => fmtSize(p.size)},
    {l: '', h: p => `<a data-act="swap" data-slot="${esc(p.slot)}">Swap…</a>`},
  ], g.packages, {search: false});
  if (g.alternatives.length) h += `<h3>Alternatives Found in the Backup Folder</h3>` + table('alt', [
    {l: 'Layer', h: a => `<code>${esc(a.slot)}</code>`}, {l: 'File', h: a => `<span class="sub">${esc(a.path)}</span>`},
    {l: '', h: a => `<a data-act="usealt" data-slot="${esc(a.slot)}" data-path="${esc(a.path)}">Use This</a>`},
  ], g.alternatives, {search: false});
  h += `<h3>Source of Each Table Used by the App</h3>` + table('srcs', [
    {l: 'Table', v: r => r[0], h: r => `<code>${esc(r[0])}</code>`}, {l: 'Package', v: r => r[1], h: r => `<code>${esc(r[1])}</code>`},
  ], Object.entries(g.sources), {search: false, sort: 0});
  return page(h);
};
let INSP = null;
P.inspector = (hpk, name) => {
  crumbs([['Misc', '#/'], ['Table Inspector', '#/tools/inspector']]);
  if (!INSP) {
    API.list_tables().then(t => { INSP = t; route(); });
    return page('<h1>Table Inspector</h1><p><span class="spin"></span>Listing tables…</p>');
  }
  if (name) {
    hpk = decodeURIComponent(hpk); name = decodeURIComponent(name);
    crumbs([['Misc', '#/'], ['Table Inspector', '#/tools/inspector'], [name, '']]);
    API.dump_table(hpk, name).then(t => {
      const el = $('#rawt'); if (!el) return;
      const rows = t.rows.map((r, i) => ({i, id: r[0], p: r[1], t: r[2]}));
      el.innerHTML = `<div class="meta" style="margin-bottom:12px"><span>${count(t.rows.length, 'row', 'rows')}</span><span>${fmtN(t.size)} bytes</span><span>Green = Text · Orange = Decimal</span></div>` + table('raw', [
        {l: '#', n: 1, h: r => r.i},
        {l: 'ID', v: r => r.id, h: r => `<b>${r.id}</b>`},
        {l: 'Values', s: r => r.p.join(' '), h: r => `<table class="raw"><tr>${r.p.map((v, k) => `<td class="t${r.t[k]}">${esc(v)}</td>`).join('')}</tr></table>`},
      ], rows, {ph: 'Filter rows (ID or value)…', limit: 1000});
    });
    return page(`<h1>${esc(name)}</h1><div class="meta" style="margin-bottom:14px"><span>Inside <code>${esc(hpk || '(loose file)')}</code></span></div><div id="rawt"><span class="spin"></span>Reading…</div>`);
  }
  return page(`<h1>Table Inspector</h1><p class="lead">Every .cfg.bin table in the game, exactly as stored. Useful for decoding new columns.</p>` + table('insp', [
    {l: 'Table', v: r => r.name, h: r => `<a href="#/tools/inspector/${encodeURIComponent(r.hpk)}/${encodeURIComponent(r.name)}">${esc(r.name)}</a>`},
    {l: 'HPK Package', v: r => r.hpk, h: r => `<span class="sub">${esc(r.hpk)}</span>`},
    {l: 'Source', v: r => r.pkg, h: r => `<code>${esc(r.pkg)}</code>`},
  ], INSP, {ph: 'Filter by name (e.g. ene_drop, item_weapon, f01)…', limit: 300}));
};

// actions on the Loaded Files page
document.addEventListener('click', async ev => {
  const a = ev.target.closest('[data-act]');
  if (!a) return;
  const conf = await API.get_config();
  const ov = {...(conf.overrides || {})};
  if (a.dataset.act === 'folder') return chooseFolder();
  if (a.dataset.act === 'reset') return startLoad(conf.folder, {});
  if (a.dataset.act === 'usealt') { ov[a.dataset.slot] = a.dataset.path; return startLoad(conf.folder, ov); }
  if (a.dataset.act === 'swap') {
    const p = await API.choose_package();
    if (p) { ov[a.dataset.slot] = p; startLoad(conf.folder, ov); }
  }
});

// ======================================================================
// router
// ======================================================================
function route() {
  renderNav();
  if (!D) return;
  const [a, b, c, d] = (location.hash || '#/').slice(2).split('/');
  let html;
  try {
    html = WEB ? (window.WKC2_WEB_PAGE === 'damage' ? P.damage() : P.gCalc())
      : !a ? P.home()
      : a === 'items' ? (b === 'group' && c ? P.items(decodeURIComponent(c)) : b ? P.cat(b, c, d) : P.items())
      : a === 'item' ? P.item(b)
      : a === 'enemies' ? P.enemies()
      : a === 'enemy' ? P.enemy(+b)
      : a === 'maps' ? P.maps()
      : a === 'map' ? P.map(b)
      : a === 'shop' ? P.shop(b)
      : a === 'concierge' ? P.concierge()
      : a === 'gather' ? P.gather()
      : a === 'quests' ? P.quests()
      : a === 'quest' ? P.quest(b)
      : a === 'craft' ? P.craft()
      : a === 'recipe' ? P.recipe(+b)
      : a === 'resident' ? P.resident(+b)
      : a === 'georama' ? P.georama(b)
      : a === 'tools' && b === 'live' ? P.live()
      : a === 'wishlist' ? P.wishlist()
      : a === 'tools' && b === 'georama' ? P.gCalc()
      : a === 'tools' && b === 'damage' ? P.damage()
      : a === 'tools' && b === 'optimizer' ? P.optimizer()
      : a === 'tools' && b === 'map3d' ? P.map3d(c || 'g01', d)
      : a === 'tools' && (b === 'print' || b === 'export') ? P.export3d(b, c, d)
      : a === 'skills' && b === 'buffs' ? P.buffs()
      : a === 'skills' && b === 'debuffs' ? P.debuffs()
      : a === 'skills' ? P.skills(+b || 1)
      : a === 'tools' && b === 'combos' ? P.combos()
      : a === 'tools' && b === 'skilltree' ? P.skillTree()
      : a === 'tools' && b === 'meter' ? P.meter()
      : a === 'tools' && b === 'enemy' ? P.enemyWindow()
      : a === 'tools' && b === 'aggrowin' ? P.aggroWindow()
      : a === 'tools' && b === 'aggro' ? P.aggro()
      : a === 'tools' && b === 'stagger' ? P.stagger()
      : a === 'tools' && b === 'formulas' ? P.formulas()
      : a === 'tools' && b === 'files' ? P.files()
      : a === 'tools' && b === 'inspector' ? P.inspector(c, d)
      : P.home();
  } catch (e) {
    console.error(e);
    html = page(`<h1>Error Building This Page</h1><div class="err">${esc(e.stack || e)}</div>`);
  }
  $('#view').innerHTML = html;
  $('#view').scrollTop = 0;
  if (typeof tabsDraw === 'function') tabsDraw();
}
// ======================================================================
// back / forward (own history stack, so the buttons know when to be enabled)
// ======================================================================
// each step is {h: address, s: how the page was left}: scroll, tables (filter, order, rows shown), open folds and tabs
const NAVH = {back: [], fwd: [], cur: location.hash || '#/', moving: null};
function navState() {
  const v = $('#view'), tb = {};
  v.querySelectorAll('[id^="tb-"]').forEach(e => { const id = e.id.slice(3); if (TB[id]) tb[id] = {...TB[id].st}; });
  return {y: v.scrollTop, tb, folds: [...v.querySelectorAll('details')].map(d => d.open), tabs: {...TABS}, drop: EDROP ? {i: EDROP.i, id: EDROP.id} : null};
}
function navRestore(s) {
  const v = $('#view'), d = [...v.querySelectorAll('details')];
  if (d.length === s.folds.length) d.forEach((x, k) => { x.open = s.folds[k]; });
  v.scrollTop = s.y;
  // pictures and models that arrive later can move the page: put it back until the user scrolls
  let mine = true;
  const stop = () => { mine = false; };
  ['wheel', 'pointerdown', 'keydown', 'touchstart'].forEach(e => addEventListener(e, stop, {once: true, passive: true}));
  const h = NAVH.cur;
  [0, 60, 200, 500].forEach(t => setTimeout(() => { if (mine && NAVH.cur === h && Math.abs(v.scrollTop - s.y) > 1) v.scrollTop = s.y; }, t));
}
function navButtons() {
  $('#back').disabled = !NAVH.back.length;
  $('#fwd').disabled = !NAVH.fwd.length;
}
function goTo(from, to) {
  if (!from.length || NAVH.moving) return;
  const x = from.pop();
  if (x.h === NAVH.cur) return navButtons();
  to.push({h: NAVH.cur, s: navState()});
  NAVH.moving = x;
  location.hash = x.h;
}
const goBack = () => goTo(NAVH.back, NAVH.fwd), goForward = () => goTo(NAVH.fwd, NAVH.back);
window.addEventListener('hashchange', () => {
  const h = location.hash || '#/', m = NAVH.moving;
  if (!m && h !== NAVH.cur) { NAVH.back.push({h: NAVH.cur, s: navState()}); NAVH.fwd = []; }
  NAVH.moving = null; NAVH.cur = h;
  navButtons();
  if (m?.s) { NAVR = m.s; Object.assign(TABS, m.s.tabs); EDROP = m.s.drop ? {...m.s.drop} : null; }
  try { route(); } finally { NAVR = null; }
  if (m?.s) navRestore(m.s);
});
$('#back').innerHTML = icon('left', 'currentColor');
$('#fwd').innerHTML = icon('right', 'currentColor');
$('#back').onclick = goBack;
$('#fwd').onclick = goForward;
// mouse side buttons (3 = back, 4 = forward) and Alt+Left / Alt+Right
window.addEventListener('mouseup', ev => {
  if (ev.button === 3) { ev.preventDefault(); goBack(); }
  if (ev.button === 4) { ev.preventDefault(); goForward(); }
});
window.addEventListener('keydown', ev => {
  if (ev.altKey && ev.key === 'ArrowLeft') { ev.preventDefault(); goBack(); }
  if (ev.altKey && ev.key === 'ArrowRight') { ev.preventDefault(); goForward(); }
});

// ======================================================================
// quick search (Ctrl+K)
// ======================================================================
let PAL = [], palSel = 0, palHits = [];
function buildPalette() {
  PAL = [];
  for (const [id, it] of Object.entries(D.items)) if (it.n && !/^[?(]/.test(it.n)) PAL.push({t: it.n, s: it.c, kind: `${it.c} ${it.s || ''} ${it.t || ''}${it.s === 'Pearls' ? ' Gems' : ''}`, h: '#/item/' + id, i: CAT_ICON[it.c] || 'box', img: it.ic && D.item_icons?.[it.ic], k: (it.n + ' ' + it.k).toLowerCase()});
  D.enemies.forEach((e, i) => PAL.push({t: e.n, s: 'Enemy · Lv ' + lv(eLv(e)), h: '#/enemy/' + i, i: 'skull', k: (e.n + ' ' + e.bases.join(' ')).toLowerCase()}));
  Object.keys(X.maps).forEach(m => PAL.push({t: mname(m), s: 'Map · ' + m, h: '#/map/' + m, i: 'map', k: (mname(m) + ' ' + m).toLowerCase()}));
  Object.entries(D.quests).forEach(([q, x]) => PAL.push({t: x.t || q, s: 'Quest · ' + q, h: '#/quest/' + q, i: 'scroll', k: ((x.t || '') + ' ' + q).toLowerCase()}));
  for (const x of PAL) { x.w = palWords(x.t); x.g = palWords(x.kind || x.s.split(' ·')[0]); x.c = x.k.slice(x.t.length + 1); }
}
// The words of a name or of what is typed, written one way: no accents, ' or marks; Ⅱ and ii = 2; lvl, level = lv; letters and numbers apart (lv8 = lv 8)
const PAL_NUM = {ii: '2', iii: '3', iv: '4', vi: '6', level: 'lv', lvl: 'lv'};
const palWords = s => (s.normalize('NFKD').toLowerCase().replace(/[\u0300-\u036f'’]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim().match(/\p{N}+|\p{L}+/gu) || []).map(w => PAL_NUM[w] || w);
// one letter wrong, missing, extra or swapped (two in long words), against the start of the word too, so it works while typing
function palClose1(a, b) {
  const max = a.length > 7 ? 2 : 1;
  if (a[0] !== b[0] || b.length < a.length - max) return false;
  let p2 = null, p = [...Array(b.length + 1).keys()];
  for (let i = 1; i <= a.length; i++) {
    const c = [i];
    for (let j = 1; j <= b.length; j++) {
      c[j] = Math.min(p[j] + 1, c[j - 1] + 1, p[j - 1] + (a[i - 1] !== b[j - 1]));
      if (p2 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) c[j] = Math.min(c[j], p2[j - 2] + 1);
    }
    p2 = p; p = c;
  }
  return Math.min(...p.slice(Math.max(0, a.length - max))) <= max;
}
// how far a result is from the words typed (0 = all as written), in any order; null when one of them is not there
function palFar(x, q, loose) {
  let far = 0;
  for (const w of q) {
    const num = /^\d/.test(w);
    let best = 99;
    for (const n of x.w) {
      const d = n === w ? 0 : n.startsWith(w) ? 1 : num ? 99 : w.length > 2 && n.includes(w) ? 3 : loose && w.length > 3 && palClose1(w, n) ? 6 : 99;
      if (d < best) best = d;
    }
    if (best > 2 && x.g.some(n => n.startsWith(w))) best = 2;             // its kind: gem, sword, enemy, map, quest
    if (best > 4 && w.length > 1 && x.c.includes(w)) best = 4;            // its code in the files
    if (best === 99) return null;
    far += best;
  }
  return far;
}
function palFind(text) {
  let q = palWords(text);
  const main = q.filter(w => !['lv', 'the', 'of', 'a'].includes(w)), raw = text.toLowerCase(), all = q.join(' ');
  const small = q.filter(w => !main.includes(w));                         // not needed, but who has them comes first
  if (main.length) q = main;
  if (!q.length) return PAL.filter(x => x.k.includes(raw)).slice(0, 60);
  const look = loose => PAL.map(x => [x, x.k.includes(raw) && raw.length > 1 ? 0 : palFar(x, q, loose)]).filter(r => r[1] != null);
  let l = look(false);
  if (l.length < 3) l = look(true);
  return l.map(([x, f]) => [x, f - (x.w.join(' ').startsWith(all) ? 1 : 0) + (small.every(w => x.w.includes(w)) ? 0 : 1)]).sort((a, b) => a[1] - b[1] || a[0].t.length - b[0].t.length || a[0].t.localeCompare(b[0].t, 'en', {numeric: true})).slice(0, 60).map(r => r[0]);
}
function palRender() {
  const q = $('#palq').value.trim().toLowerCase();
  palHits = q ? palFind(q) : [];
  palSel = Math.min(palSel, Math.max(0, palHits.length - 1));
  $('#palres').innerHTML = !q ? '<div class="empty">Type to search items, enemies, maps and quests.</div>'
    : palHits.length ? palHits.map((x, i) => `<div class="it${i === palSel ? ' on' : ''}" data-pi="${i}">${x.img ? `<img class="ii" src="${x.img}" alt="">` : icon(x.i)}<span>${esc(x.t)}</span><small>${esc(x.s)}</small></div>`).join('')
    : '<div class="empty">No results.</div>';
  $('#palres .it.on')?.scrollIntoView({block: 'nearest'});
}
function palOpen() { if (!D) return; $('#pal').classList.add('on'); $('#palq').value = ''; palSel = 0; palRender(); $('#palq').focus(); }
function palClose() { $('#pal').classList.remove('on'); }
function palGo(i) { const x = palHits[i]; if (x) { palClose(); location.hash = x.h; } }
document.addEventListener('keydown', ev => {
  if ((ev.ctrlKey || ev.metaKey) && ev.key.toLowerCase() === 'k') { ev.preventDefault(); palOpen(); return; }
  if (!$('#pal').classList.contains('on')) return;
  if (ev.key === 'Escape') palClose();
  else if (ev.key === 'ArrowDown') { palSel = Math.min(palSel + 1, palHits.length - 1); palRender(); ev.preventDefault(); }
  else if (ev.key === 'ArrowUp') { palSel = Math.max(palSel - 1, 0); palRender(); ev.preventDefault(); }
  else if (ev.key === 'Enter') palGo(palSel);
});
$('#palq').addEventListener('input', () => { palSel = 0; palRender(); });
$('#pal').addEventListener('click', ev => { const it = ev.target.closest('[data-pi]'); if (it) palGo(+it.dataset.pi); else if (ev.target.id === 'pal') palClose(); });
$('#searchbtn').innerHTML = `${icon('search', 'currentColor')}<span>Search…</span><kbd>Ctrl + K</kbd>`;
$('#searchbtn').onclick = palOpen;
$('#openbtn').title = 'Change Version';
$('#openbtn').hidden = true;
if ($('#wlbtn')) {
  $('#wlbtn').innerHTML = `${icon('star', 'currentColor')} Wishlist`;
  $('#wlbtn').onclick = () => { location.hash = '#/wishlist'; };
}
$('#openbtn').onclick = () => { location.hash = '#/'; location.reload(); };      // everything starts again from the opening screen

// ======================================================================
// loading a folder
// ======================================================================
// the opening screen: which version of the game to use. Each one has its own folder, wishlist, towns and plans
const GAME_VER = {US: 'US Version', EU: 'European Version', JP: 'Japanese Version'};
async function showSetup(err, ver) {
  D = null; renderFoot(); crumbs([]);
  if (typeof tabsDraw === 'function') tabsDraw();
  $('#openbtn').hidden = true;
  const vs = await API.get_versions();
  $('#view').innerHTML = `<div class="setup vers"><h1>Choose the Game Version</h1>
    <div class="vercards">${vs.map(([v, id, folder, ok]) => `<div class="vercard"><button class="verpick" data-ver="${v}"><span class="flag">${v}</span><b>${GAME_VER[v]}</b><small>${id}</small></button>
      ${ver === v && err ? `<div class="err">${esc(err)}</div>` : ''}
      ${folder ? `<div class="path${ok ? '' : ' gone'}" title="${esc(folder)}">${esc(folder)}</div><button class="btn" data-verdir="${v}">${icon('folder', 'currentColor')} Change Folder…</button>`
        : `<button class="btn primary" data-verdir="${v}">${icon('folder', 'currentColor')} Choose Folder…</button>`}</div>`).join('')}</div>
    <p>The folder is the game installed in RPCS3 (for example <code>dev_hdd0\\game\\BLUS30784</code>) or the <code>USRDIR</code> inside it. The app only reads the files: nothing in the game is changed.</p></div>`;
}
document.addEventListener('click', async ev => {
  const p = ev.target.closest('[data-ver]'), d = ev.target.closest('[data-verdir]');
  if (d) return chooseFolder(d.dataset.verdir);
  if (!p) return;
  const v = p.dataset.ver, [, , folder, ok] = (await API.get_versions()).find(x => x[0] === v);
  if (!ok) return chooseFolder(v);
  startLoad(folder, null, v);
});
let VER = '';      // version in use
async function chooseFolder(ver = VER) {
  const f = await API.choose_folder(ver);
  if (!f) return;
  if (!(await API.check_folder(f))) return showSetup('No game packages (.psarc / .psarc.sdat) were found in this folder.', ver);
  startLoad(f, {}, ver);
}
async function startLoad(folder, overrides, ver = VER) {      // overrides null: the ones kept for this version
  D = null; INSP = null; renderFoot();
  crumbs([['Loading', '']]);
  await API.load(folder, overrides, ver);
  const tick = async () => {
    const s = await API.status();
    if (s.busy) {
      $('#view').innerHTML = `<div class="setup"><div class="panel"><h1>Reading the Game</h1><p><span class="spin"></span>${esc(s.msg)}</p><div class="path">${esc(folder)}</div></div></div>`;
      return setTimeout(tick, 250);
    }
    if (s.error) return showSetup(s.error, ver);
    VER = ver; window.WKVER = ver === 'US' ? '' : '.' + ver.toLowerCase();
    $('#openbtn').innerHTML = `${icon('swap', 'currentColor')} ${GAME_VER[ver]}`; $('#openbtn').hidden = WEB;
    D = JSON.parse(await API.get_data());
    buildIndex(); buildPalette(); renderFoot();
    route();
  };
  tick();
}
async function init() {
  API = window.pywebview.api;
  renderNav();
  if (typeof liveInit === 'function') liveInit();
  const ver = await API.app_version();
  document.querySelector('.brand span').textContent = 'Data Explorer v' + ver;
  if (WEB) startLoad('web', null, 'US'); else showSetup();      // the website has the data of one version, with no folder to choose
}
if (window.pywebview?.api) init(); else window.addEventListener('pywebviewready', init);

// ---------- hover map: a small map of the town with the spot, shown while the mouse is on a resident's name ----------
// links carry data-pin="<map code>|<layer>|<px>|<py>[;<layer>|<px>|<py>…]"
const HOVMAP = {el: null, t: 0, cur: null};
function hovMapShow(a, ev) {
  const [code, ...spots] = a.dataset.pin.split(/[|;]/).reduce((o, v, i) => (i === 0 ? o.push(v) : o.push(+v), o), []);
  const pins = []; for (let i = 0; i + 2 < spots.length; i += 3) pins.push({k: spots[i], px: spots[i + 1], py: spots[i + 2]});
  HOVMAP.cur = a;
  mmGet(code, null).then(ls => {
    if (HOVMAP.cur !== a) return;
    const ks = [...new Set(pins.map(p => p.k))].filter(k => ls[k]?.url);
    if (!ks.length) return;
    const el = HOVMAP.el ||= Object.assign(document.createElement('div'), {className: 'hovmap'});
    el.innerHTML = ks.map(k => { const l = ls[k];
      return `<div class="hovwrap"><img src="${l.url}" alt="">${pins.filter(p => p.k === k).map(p => `<i class="mmpin" style="left:${(p.px - l.x0) / l.W * 100}%;top:${(p.py - l.y0) / l.H * 100}%"></i>`).join('')}</div>`; }).join('') +
      `<div class="hovcap">${esc(a.dataset.pincap || mname(code))}</div>`;
    document.body.appendChild(el);
    const r = a.getBoundingClientRect(), w = 300, h = el.offsetHeight;
    el.style.left = Math.max(8, Math.min(innerWidth - w - 8, r.left)) + 'px';
    el.style.top = (r.bottom + 6 + h > innerHeight ? Math.max(8, r.top - h - 6) : r.bottom + 6) + 'px';
  });
}
document.addEventListener('mouseover', e => {
  const a = e.target.closest?.('[data-pin]');
  if (!a || a === HOVMAP.cur) return;
  clearTimeout(HOVMAP.t); HOVMAP.t = setTimeout(() => hovMapShow(a, e), 250);
});
document.addEventListener('mouseout', e => {
  const a = e.target.closest?.('[data-pin]');
  if (!a || (e.relatedTarget && a.contains(e.relatedTarget))) return;
  clearTimeout(HOVMAP.t); HOVMAP.cur = null; HOVMAP.el?.remove();
});
window.addEventListener('hashchange', () => { HOVMAP.cur = null; HOVMAP.el?.remove(); });
// hover boxes (.hv > .tp) are placed on the screen itself, so a table or panel never cuts them or draws over them
document.addEventListener('mouseover', e => {
  const h = e.target.closest?.('.hv'); if (!h) return;
  const tp = h.querySelector(':scope > .tp'); if (!tp) return;
  const r = h.getBoundingClientRect();
  tp.style.position = 'fixed'; tp.style.left = Math.max(8, Math.min(r.left, innerWidth - 290)) + 'px'; tp.style.top = (r.bottom + 6) + 'px';
  requestAnimationFrame(() => { const b = tp.getBoundingClientRect(); if (b.bottom > innerHeight - 8) tp.style.top = Math.max(8, r.top - 6 - b.height) + 'px'; });
});

// make a map part the large one (parts shown in focus mode)
function mmFocus(f) {
  if (!f || f.classList.contains('act')) return;
  f.parentElement.querySelectorAll('.mmap').forEach(x => x.classList.toggle('act', x === f));
}
// the large part changes only by a click on another part (never from the lists beside the map)

// Gathering tab: a card and its points on the map light up together (hover either one)
document.addEventListener('mouseover', ev => {
  const eb = ev.target.closest('.qemap');
  if (eb) {
    const foe = ev.target.closest('.foe'), pt = ev.target.closest('.mmpt');
    eb.querySelectorAll('.mmpt.hl, .foe.hl').forEach(x => x.classList.remove('hl'));
    const ids = foe ? [foe.dataset.ei] : pt?.dataset.e ? pt.dataset.e.split(',').filter(Boolean) : null;
    eb.querySelectorAll('.mmaps').forEach(m => m.classList.toggle('dimmed', !!ids));
    if (!ids) return;
    eb.querySelectorAll('.mmpt[data-e]').forEach(p => { if (ids.some(i => p.dataset.e.includes(',' + i + ','))) p.classList.add('hl'); });
    if (pt) eb.querySelectorAll('.foe').forEach(c => { if (ids.includes(c.dataset.ei)) c.classList.add('hl'); });
    return;
  }
  const box = ev.target.closest('.qgmap');
  if (!box) return;
  const card = ev.target.closest('.gspot'), pt = ev.target.closest('.mmpt');
  const names = card && card.dataset.pn ? new Set(card.dataset.pn.split('|')) : pt ? new Set([pt.dataset.n]) : null;
  box.querySelectorAll('.mmpt.hl, .gspot.hl').forEach(x => x.classList.remove('hl'));
  box.querySelectorAll('.mmaps').forEach(m => m.classList.toggle('dimmed', !!names));
  if (!names) return;
  box.querySelectorAll('.mmpt').forEach(p => { if (names.has(p.dataset.n)) p.classList.add('hl'); });
  box.querySelectorAll('.gspot[data-pn]').forEach(c => { if (c.dataset.pn.split('|').some(n => names.has(n))) c.classList.add('hl'); });
});
document.addEventListener('mouseout', ev => {
  const eb = ev.target.closest('.qemap');
  if (eb && !eb.contains(ev.relatedTarget)) {
    eb.querySelectorAll('.mmpt.hl, .foe.hl').forEach(x => x.classList.remove('hl'));
    eb.querySelectorAll('.mmaps').forEach(m => m.classList.remove('dimmed'));
  }
  const box = ev.target.closest('.qgmap');
  if (box && !box.contains(ev.relatedTarget)) {
    box.querySelectorAll('.mmpt.hl, .gspot.hl').forEach(x => x.classList.remove('hl'));
    box.querySelectorAll('.mmaps').forEach(m => m.classList.remove('dimmed'));
  }
});
