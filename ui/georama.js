'use strict';
// ======================================================================
// Georama: stats, residents, houses, job parts, statues, and the town calculator.
// Town stat rules come from the game code (docs/FORMATS.md, "Georama town stats").
// ======================================================================
const GJOB = j => D.gjobs?.[j - 1] || (j >= 7 && j <= 9 ? 'Shopkeeper' : j ? `Job ${j}` : '—');
const GJOBS = [1, 2, 3, 4, 5, 6];
const jobStats = j => [3 * j - 2, 3 * j - 1, 3 * j];          // Farmer → Flowers, Cotton, Mushrooms …
const skillTxt = sk => sk.filter(s => s[0]).map(([k, v]) => `<span class="gt${v ? '' : ' zero'}">${statImg(k)}${esc(statName(k))} ${v}</span>`).join(' ');
const residentsReal = () => (D.residents || []).map((r, i) => ({...r, i})).filter(r => r.job >= 1 && r.job <= 6);
const glv = lv => (D.glv || [])[lv - 1] || {poly: 1200 + 200 * (lv - 1)};
const polyOf = id => D.items[id]?.poly || [0, 0];
const polyTxt = id => { const [a, b] = polyOf(id); return a ? `${a} <span class="sub">/ ${b} per copy</span>` : ''; };
// the map and grid square where the resident stands (start point of its action path)
const rsq = r => [r.sq, ...(r.alt || []).map(x => x[0])].filter(Boolean);
const foundIn = r => r.map ? `${mlink(r.map)}${r.sq ? ' ' + rsq(r).map(q => `<span class="pill" title="Grid square on the map screen${r.mv ? ' where they start' : ''}">${esc(q)}</span>`).join(' or ') + (r.alt ? ' <small class="sub">(depends on story progress)</small>' : '') : ''}${r.mv ? '<br><small class="sub" style="font-weight:400">Moves around the town (square where they start)</small>' : ''}` : '';
// a resident's spots for the hover map (app.js hovMapShow): map|layer|px|py;layer|px|py…
const rpin = r => r?.map && r.pt ? ` data-pin="${r.map}|${[r.pt, ...(r.alt || []).map(a => a.slice(1))].map(p => p.join('|')).join(';')}" data-pincap="${esc(mname(r.map) + (r.sq ? ' · ' + [r.sq, ...(r.alt || []).map(a => a[0])].join(' or ') : ''))}"` : '';
const rlink = i => `<a href="#/resident/${i}"${rpin(D.residents[i])}>${esc(D.residents[i]?.n || '?')}</a>`;
// parts sold only in the Online Store packs (downloadable content)
const isDlc = id => !!D.packs?.[id];
const dlcTag = id => isDlc(id) ? ' <span class="pill" title="Comes from Online Store packs (downloadable content)">DLC</span>' : '';
const housing = () => Object.entries(D.items).filter(([, x]) => x.cap).map(([id, x]) => ({id, ...x}));
const jobParts = () => Object.entries(D.items).filter(([, x]) => x.dsk?.length).map(([id, x]) => ({id, ...x}));
const gcrumbs = (l, h) => crumbs([['Georama', '#/georama'], ...(l ? [[l, h || '']] : [])]);

P.georama = sub => {
  if (sub === 'residents') return P.gResidents();
  if (sub === 'houses') return P.gHouses();
  if (sub === 'jobs') return P.gJobParts();
  if (sub === 'statues') return P.gStatues();
  if (sub === 'stats') return P.gStats();
  if (sub === 'levels') return P.gLevels();
  if (sub === 'packs') return P.gStatues();
  if (sub === 'scenery') return P.gParts('Scenery Parts', 'scenery', 'Parts that decorate your town. They give no stats, but they use Polyn like any other part.');
  if (sub === 'foundation') return P.gParts('Foundation Parts', 'foundation', 'The ground other parts stand on. They give no stats, but they use Polyn like any other part.');
  gcrumbs();
  return page(`<h1>Georama</h1><p class="lead">Your own town: residents, the parts you place and the stats they give.</p><div class="cards">
    ${card('#/georama/stats', icon('table'), 'Town Stats', 'How the 18 Stats Are Counted')}
    ${card('#/georama/levels', icon('scroll'), 'Georama Levels', 'Polyn limit and what each level asks')}
    ${card('#/georama/residents', icon('crown'), 'Residents', count(residentsReal().length, 'resident', 'residents'))}
    ${card('#/georama/houses', icon('house'), 'Houses', count(housing().length, 'house', 'houses'))}
    ${card('#/georama/jobs', icon('hammer'), 'Job Parts', count(partsOf('Job Parts').length, 'part', 'parts'))}
    ${card('#/georama/scenery', icon('leaf'), 'Scenery Parts', count(partsOf('Scenery Parts').length, 'part', 'parts'))}
    ${card('#/georama/foundation', icon('map'), 'Foundation Parts', count(partsOf('Foundation Parts').length, 'part', 'parts'))}
    ${card('#/georama/statues', icon('gem'), 'Statues', count((D.sbonus || []).length, 'bonus', 'bonuses'))}
    ${card('#/tools/georama', icon('tool'), 'Town Calculator', 'Reach the Stats You Want')}
  </div>`);
};

P.gStats = () => {
  gcrumbs('Town Stats', '#/georama/stats');
  const rows = Array.from({length: 18}, (_, i) => ({k: i + 1}));
  return page(`<h1>Town Stats</h1><p class="lead">The 18 stats of your town, as in a resident's Stats window. They decide what your Georama's gathering points give and what the general store sells.</p>
  <h3>How the Game Counts Them</h3><ol class="rules">
    <li><b>Statue job bonuses</b> — "Farmer stat bonus +N" and the like add N to that job's three stats.</li>
    <li><b>Houses</b> — the first resident to move into a house is its <b>foreman</b>. The foreman's skills count in full.
      For each other resident of the house: if they have the <b>same job</b> as the foreman, their skills count in full too;
      in any case they add <b>+1</b> to each of the foreman's skills that is not 0. A resident with a different job adds nothing of their own.</li>
    <li><b>Job parts</b> — the first copy of a part adds its values; each extra copy of the same part adds 1 to each of its stats (up to 5 copies).</li>
    <li>Every stat stops at <b>50</b>, or <b>60</b> with the statue bonus "Max Georama stat raised (to 60)". A ★ marks a stat that has reached its limit.</li>
  </ol>` + table('gstats', [
    {l: 'Stat', v: r => r.k, h: r => `<span class="gt">${statImg(r.k)}${esc(statName(r.k))}</span>`},
    {l: 'Job', v: r => GJOB(Math.ceil(r.k / 3)), h: r => esc(GJOB(Math.ceil(r.k / 3)))},
    {l: 'Kind', v: r => r.k <= 9 ? 'Gathering' : 'Monster', h: r => `<span class="sub">${r.k <= 9 ? 'Gathering materials' : 'Monster materials'}</span>`},
  ], rows, {search: false, sort: 0}));
};

P.gResidents = () => {
  gcrumbs('Residents', '#/georama/residents');
  const rs = residentsReal();
  const cols = [
    {l: 'Name', v: r => r.n, h: r => `<b>${rlink(r.i)}</b>`},
    {l: 'Skills', s: r => r.sk.map(s => statName(s[0])).join(' '), v: r => r.sk.reduce((a, s) => a + s[1], 0), h: r => skillTxt(r.sk)},
    {l: 'Georama Lv.', n: 1, v: r => r.lv || 0, h: r => r.lv || ''},
    {l: 'Found In', v: r => r.map ? mname(r.map) + ' ' + rsq(r).join(' ') : '', h: foundIn},
    {l: 'Item Needed', s: r => r.need ? iname(r.need) : '', v: r => r.need ? iname(r.need) : '', h: r => r.need ? ilink(r.need) : ''},
  ];
  return page(`<h1>Residents</h1><p class="lead">People you can bring to live in your Georama, by job, with their skills (from the game's scout list).
    A resident only agrees to move in once one of your Georamas has reached the level shown, and some also need you to have an item. At most 20 residents can live in your Georama.</p>
    <div class="chips">${GJOBS.map(j => `<a class="chip" href="javascript:void(0)" onclick="document.getElementById('job${j}')?.scrollIntoView({block: 'start'})">${statImg(jobStats(j)[0])}${esc(GJOB(j))} <small>${rs.filter(r => r.job === j).length}</small></a>`).join('')}</div>` +
    GJOBS.map(j => `<h3 id="job${j}">${esc(GJOB(j))}</h3>` + table('gres' + j, cols, rs.filter(r => r.job === j), {search: false, sort: 2})).join(''));
};

P.resident = i => {
  const r = (D.residents || [])[i];
  if (!r) return page('<h1>Resident not found</h1>');
  crumbs([['Georama', '#/georama'], ['Residents', '#/georama/residents'], [r.n, '']]);
  const facts = [
    ['Job', esc(GJOB(r.job))],
    ['Georama Level Needed', r.lv ? `Lv. ${r.lv}` : '—'],
    ['Item Needed', r.need ? ilink(r.need) : '<span class="sub">None</span>'],
    ['Found In', r.map ? foundIn(r) : '—'],
  ];
  if (r.map && r.pt) loadMinimap(r.map, null, 'rmap', 'Where to Find ' + r.n, {k: r.pt[0], px: r.pt[1], py: r.pt[2], alt: (r.alt || []).map(x => x.slice(1)),
    label: r.n + (r.sq ? ' · ' + r.sq : '') + (r.mv ? ' · start, moves around the town' : ''), label2: r.n + ' · another point of the story'});
  return page(`<h1>${esc(r.n)}</h1><p class="lead">${esc(GJOB(r.job))} you can bring to live in your Georama.</p>
    <div class="stats">${facts.map(([k, v]) => `<div class="stat"><small>${k}</small><b>${v}</b></div>`).join('')}</div>
    <h3>Skills</h3><p>${skillTxt(r.sk)}</p><div id="rmap"></div>`);
};

P.gHouses = () => {
  gcrumbs('Houses', '#/georama/houses');
  return page(`<h1>Houses</h1><p class="lead">Housing parts and how many residents each can take. The first one to move in is the house's foreman.</p>` +
    table('ghouse', [
      {l: 'House', v: r => r.n, h: r => ilink(r.id) + dlcTag(r.id)},
      {l: 'Residents', n: 1, v: r => r.cap, h: r => r.cap},
      {l: 'Polyn', n: 1, v: r => polyOf(r.id)[0], h: r => polyTxt(r.id)},
    ], housing(), {ph: 'Filter houses…', sort: 0}));
};

P.gJobParts = () => {
  gcrumbs('Job Parts', '#/georama/jobs');
  return page(`<h1>Job Parts</h1><p class="lead">Parts that raise your town's stats. The first copy adds the values shown; each extra copy of the same part adds 1 to each stat (up to 5 copies).</p>` +
    table('gjob', [
      {l: 'Part', v: r => r.n, h: r => ilink(r.id) + dlcTag(r.id)},
      {l: 'Job', v: r => GJOB(r.djob), h: r => esc(r.djob ? GJOB(r.djob) : '')},
      {l: 'Stats', s: r => (r.dsk || []).map(s => statName(s[0])).join(' '), v: r => (r.dsk || []).reduce((a, s) => a + s[1], 0), h: r => r.dsk ? skillTxt(r.dsk) : '<span class="sub">No stats (facility)</span>'},
      {l: 'Polyn', n: 1, v: r => polyOf(r.id)[0], h: r => polyTxt(r.id)},
      {l: 'Gathering Point', v: r => r.dgp ? statName(r.dgp[0]) : '', h: r => r.dgp ? `<span class="gt">${statImg(r.dgp[0])}${esc(statName(r.dgp[0]))}</span>` : ''},
    ], partsOf('Job Parts'), {ph: 'Filter parts or stats…', sort: 0, filter: {opts: [['', 'All Jobs'], ...GJOBS.map(j => [String(j), GJOB(j)]), ['s', 'Shopkeeper']], fn: (r, f) => f === 's' ? r.djob >= 7 : r.djob === +f, icon: v => +v ? statImg(jobStats(+v)[0], 'ii') : ''}}));
};

P.gLevels = () => {
  gcrumbs('Georama Levels', '#/georama/levels');
  const rows = D.glv || [];
  return page(`<h1>Georama Levels</h1><p class="lead">Every part you place uses <b>Polyn</b>. The first copy of a part uses its full Polyn; each extra copy of the same part uses less.
    You can't place parts past your Polyn limit, which starts at 1200 and grows with your Georama's level.</p>` +
    table('glv', [
      {l: 'Level', n: 1, v: r => r.lv, h: r => `<b>${r.lv}</b>`},
      {l: 'Polyn Limit', n: 1, v: r => r.poly, h: r => r.poly},
      {l: 'To Reach This Level', v: r => r.gold || 0, h: r => r.t ? esc(r.t).replace(/\\n/g, ' · ') : '<span class="sub">Start</span>'},
    ], rows, {search: false, sort: 0}));
};

// statue groups: item_dioramaparts 1101 [96, 3, group]; names describe what is in them (the game shows none)
const SGROUP = {15: 'Insects & Giants', 16: 'Scorpions, Lizards & Golems', 17: 'Plants, Birds & Wyverns', 18: 'Spiders & Dragons',
  19: 'Elementals & Demons', 20: 'Beasts & Greavers', 21: 'Gigas', 22: 'Knights & Incorruptus'};
const packsHtml = () => {
  const packs = {};
  Object.entries(D.statues || {}).forEach(([id, v]) => { if (Array.isArray(v)) (packs[v[0]] ||= []).push({id, w: v[1]}); });
  const nums = Object.keys(packs).map(Number).sort((a, b) => a - b);
  return `<h2 id="packs">Statue Packs</h2><p>The statue maker in your Georama makes statues from these packs. Each commission gives one statue of the pack;
    the chance is the statue's weight out of 10,000 (every pack adds up to exactly 10,000). The Group column is the statue group the bonuses ask for.</p>
    <div class="chips">${nums.map(n => `<a class="chip" href="javascript:void(0)" onclick="document.getElementById('pack${n}')?.scrollIntoView({block: 'start'})">Pack ${n} <small>${packs[n].length}</small></a>`).join('')}</div>` +
    nums.map(n => {
      const tot = packs[n].reduce((a, r) => a + r.w, 0);
      return `<h3 id="pack${n}">Statue Pack ${n}</h3>` + table('spk' + n, [
        {l: 'Statue', v: r => iname(r.id), h: r => ilink(r.id)},
        {l: 'Group', v: r => sgName(D.items[r.id]?.o), h: r => esc(sgName(D.items[r.id]?.o))},
        {l: 'Weight', n: 1, v: r => r.w, h: r => fmtN(r.w)},
        {l: 'Chance', n: 1, v: r => r.w, h: r => (r.w / tot * 100).toFixed(1) + '%'},
      ], packs[n], {search: false, sort: 3, dir: -1});
    }).join('');
};

const partsOf = sub => Object.entries(D.items).filter(([, x]) => x.c === 'Georama Parts' && x.s === sub).map(([id, x]) => ({id, ...x}));
P.gParts = (sub, path, lead) => {
  gcrumbs(sub, '#/georama/' + path);
  const desc = r => (r.d || '').replace(/^[^\\]*\\n/, '');
  return page(`<h1>${esc(sub)}</h1><p class="lead">${esc(lead)}</p>` + table('gp' + path, [
    {l: 'Part', v: r => r.n, h: r => ilink(r.id) + dlcTag(r.id)},
    {l: 'Polyn', n: 1, v: r => polyOf(r.id)[0], h: r => polyTxt(r.id)},
    {l: 'Description', v: r => desc(r), h: r => `<span class="sub">${esc(desc(r))}</span>`},
  ], partsOf(sub), {ph: 'Filter parts…', sort: 0}));
};

const statueCat = c => Object.entries(D.items).filter(([, x]) => x.s === 'Statues' && x.o === c).sort((a, b) => a[1].n.localeCompare(b[1].n));
const sgName = c => SGROUP[c] || `Group ${c}`;
const sgLink = c => `<b title="${esc(statueCat(c).map(([, x]) => x.n).join(', '))}">${esc(sgName(c))}</b>`;
P.gStatues = () => {
  const all = [...new Set(Object.values(D.items).filter(x => x.s === 'Statues').map(x => x.o))].sort((a, b) => a - b);
  // same bonus from every group with the same count = any statues at all
  const rows = [];
  for (const b of D.sbonus || []) {
    const t = (b.t || '').replace('{PARAM_VALUE}', b.v);
    if (b.grp?.[0]) {
      const same = rows.find(r => r.t === t && r.n === b.grp[1] && r.g);
      if (same) { same.g.push(b.grp[0]); continue; }
      rows.push({t, k: b.k, v: b.v, n: b.grp[1], g: [b.grp[0]]});
    } else rows.push({t, k: b.k, v: b.v, st: b.st || []});
  }
  const need = r => r.g ? (all.every(c => r.g.includes(c)) ? `Any ${r.n} statue${r.n > 1 ? 's' : ''}`
      : `${r.n} different statue${r.n > 1 ? 's' : ''} from ${r.g.map(sgLink).join(' or ')}`)
    : r.st.map(ilink).join(' <b class="sub">+</b> ');
  gcrumbs('Statues', '#/georama/statues');
  return page(`<h1>Statues</h1><h2>Statue Bonuses</h2><p class="lead">Statues placed in your town give these bonuses. A bonus needs either a number of different statues from one statue group, or every statue listed together (A + B + C).
    Bonuses of the same kind don't add up: the best one you have counts (with Farmer +3 and Farmer +7, your Farmers get +7).</p>` +
    table('gsb', [
      {l: 'Bonus', v: r => r.t, h: r => esc(r.t)},
      {l: 'What You Need', s: r => (r.st || []).map(iname).join(' ') + (r.g || []).map(sgName).join(' '), h: need},
    ], rows, {ph: 'Filter bonuses or statues…'}) +
    packsHtml());
};

// ----------------------------------------------------------------------
// Town calculator (optimizer): reach the stats you want using as little Polyn as possible.
// Rules from the game code (docs/FORMATS.md): town stats, Polyn, statue bonuses.
// ----------------------------------------------------------------------
const PRIO = [['3', 'High'], ['2', 'Normal'], ['1', 'Low']], PW = {3: 1e6, 2: 1e3, 1: 1};
const GC = {t: Array(19).fill(0), p: Array(19).fill(2), use: {2: true, 3: true}, maxH: {2: '', 3: ''}, level: 10, maxRes: 20, copies: 5, other: 0, statues: true, prefer: true, dlc: false, hp: 0, hf: 0, gather: [], lock: false, coins: true, result: null, open: true, tab: 'stats'};
// gathering points you want: [{k: stat, n: points, parts: [{id, n, man}]}] (man = copies typed by you, not filled in)
const gcFixed = () => {
  const m = new Map();
  GC.gather.forEach(g => g.parts.forEach(p => { if (p.n > 0) m.set(p.id, (m.get(p.id) || 0) + p.n); }));
  return [...m].map(([id, n]) => ({id, n}));
};
const typeMax = k => pointParts(k).reduce((a, pt) => a + Math.min(30, ownMax(pt.id)), 0);
const pointParts = k => jobParts().filter(pt => pt.dgp?.[0] === k).sort((a, b) => polyOf(a.id)[0] - polyOf(b.id)[0] || a.n.localeCompare(b.n));
// the copies you did not type take what is left of the points you want, in list order, each up to what you can own
function gcFill(g) {
  let left = g.n - g.parts.filter(p => p.man).reduce((a, p) => a + p.n, 0);
  g.parts.filter(p => !p.man).forEach(p => { p.n = Math.max(0, Math.min(left, ownMax(p.id))); left -= p.n; });
}
// points of a type the plan has: copies of that type's parts with a gathering point
const typePts = (plan, k) => plan.parts.filter(x => D.items[x.id]?.dgp?.[0] === k).reduce((a, x) => a + x.n, 0);
// cheapest house part for each size
// houses of one size, cheapest first
const HF = {}, housesFor = cap => HF[cap + '' + GC.dlc] || (HF[cap + '' + GC.dlc] = housing().filter(h => h.cap === cap && (GC.dlc || !isDlc(h.id))).sort((a, b) => polyOf(a.id)[0] - polyOf(b.id)[0] || polyOf(a.id)[1] - polyOf(b.id)[1] || isDlc(a.id) - isDlc(b.id) || /House/.test(b.n) - /House/.test(a.n)));
// (same Polyn: a normal house before a DLC one — DLC parts are only allowed, never preferred)
// most copies of a part you can own: every part has its own limit (item_dioramaparts 1103, e.g. 5 for each house;
// EBOOT storage add 0x3e9ba0). A DLC part comes only from its Online Store packs, and the game gives the largest
// pack's count, not the sum of the packs (item_commerce 1402; EBOOT 0x406e44 / 0x3fd834), never above that limit
const ownMax = id => Math.min(D.items[id]?.mx || Infinity, isDlc(id) && D.pack_max?.[id] ? D.pack_max[id] : Infinity);
// what one house adds to the town (foreman, workers and their +1s), before the stat limit
function houseStats(h) {
  const st = Array(19).fill(0);
  h.f.sk.forEach(([k, v]) => { st[k] += v; });
  for (const w of h.w) {
    if (w.job === h.f.job) w.sk.forEach(([k, v]) => { st[k] += v; });
    h.f.sk.forEach(([k, v]) => { if (v) st[k] += 1; });
  }
  return st;
}
const isStatue = id => D.items[id]?.s === 'Statues';
const statues = () => Object.keys(D.items).filter(isStatue);
// a statue bonus holds when: N different placed statues of its group, or every statue of its list (EBOOT 0x3ce674)
const sbOk = (b, st) => b.grp?.[0] ? [...st].filter(id => D.items[id].o === b.grp[0]).length >= b.grp[1] : (b.st || []).every(id => st.has(String(id)));
// for each bonus type the game keeps the value of the last bonus you qualify for, in table order (EBOOT 0x3ce894);
// the table lists them from lowest to highest. eff[type] = the bonus that counts.
function statueEffects(st) {
  const job = [0, 0, 0, 0, 0, 0, 0], eff = {};
  let limit = 50;
  for (const b of D.sbonus || []) {
    if (!st.size || !sbOk(b, st)) continue;
    eff[b.k] = b;
    if (b.k === 3) limit = 60;
  }
  for (let k = 4; k <= 9; k++) if (eff[k]) job[k - 3] = eff[k].v;
  return {limit, job, eff, pts: eff[1]?.v || 0, freq: eff[2]?.v || 0};
}
// Georama gathering points (EBOOT 0x2ff958…0x2ffc14): the town shows (points of the Georama level + statue bonus 1)
// points, picked at random among the placed parts that have a gathering point; each gives
// random(min + bonus 2 … max + bonus 2) times. Item chance at a point: its weight in the column of the town stat
// (steps 7, 17, 29, 39, 50, 60, 0x444a0c) ÷ the column's total.
const ptsAt = lv => glv(lv).pts || 0;
const isPointPart = id => !!D.items[id]?.dgp;
// items a gathering point can give at a town stat value, with the chance of each item drawn (EBOOT: 0x2ff5a4 reads the
// town stat, 0x444a0c turns it into a column with steps 7, 17, 29, 39, 50, 60; 0x2ffc80…0x2ffcf0 adds each lot item with
// its weight in that column, skipping weight 0; 0x346b6c…0x346bc4 draws with random(0..total−1) over the weights)
const lotCol = v => Math.min(5, [7, 17, 29, 39, 50, 60].filter(x => x < v).length);
function lotChances(id, v) {
  const g = D.items[id]?.dgp, c = lotCol(v), w = new Map();
  if (!g) return [];
  for (const [i, ws] of g[3]) if (ws[c]) w.set(String(i), (w.get(String(i)) || 0) + ws[c]);
  const tot = [...w.values()].reduce((a, b) => a + b, 0);
  return [...w].map(([i, x]) => [i, x / tot * 100]).sort((a, b) => b[1] - a[1]);
}
const harvestCopies = plan => plan.parts.filter(x => isPointPart(x.id)).reduce((a, x) => a + x.n, 0);
// what the plan must have: the harvest statue bonuses asked for, and the job parts you chose (at least that many copies)
// with "Make sure my gathering points above are always available": parts with a gathering point never go past the
// larger of the points the town shows (Georama level + the "Extra Harvest Points" you chose) and the points you asked
// for (all types, or the copies you chose if more), so the town only picks among your parts (EBOOT 0x2ff958…0x2ffa24)
const gatherCap = () => Math.max(ptsAt(GC.level) + GC.hp, GC.gather.reduce((a, g) => a + Math.max(g.n, g.parts.reduce((b, p) => b + p.n, 0)), 0));
function reqOk(plan) {
  const fixed = gcFixed();
  if (!GC.hp && !GC.hf && !GC.gather.length) return true;
  const fx = statueEffects(plan.statues);
  if (fx.pts < GC.hp || fx.freq < GC.hf) return false;
  if (GC.lock && harvestCopies(plan) > gatherCap()) return false;
  return fixed.every(f => (plan.parts.find(x => x.id === f.id)?.n || 0) >= f.n) && (GC.gather.every(g => typePts(plan, g.k) >= Math.min(g.n, typeMax(g.k))) || (GC.lock && harvestCopies(plan) >= gatherCap()));
}
// stats of a plan: houses [{f, w: [residents]}], parts [{id, n}], statues Set(id)
function townStats(plan) {
  const fx = statueEffects(plan.statues), limit = fx.limit;
  const st = Array(19).fill(0), add = (k, v) => { st[k] = Math.min(limit, st[k] + v); };
  fx.job.forEach((v, j) => { if (v) jobStats(j).forEach(k => add(k, v)); });
  for (const h of plan.houses) {
    h.f.sk.forEach(([k, v]) => add(k, v));
    for (const w of h.w) {
      if (w.job === h.f.job) w.sk.forEach(([k, v]) => add(k, v));
      h.f.sk.forEach(([k, v]) => { if (v) add(k, 1); });
    }
  }
  for (const p of plan.parts) {
    const ds = D.items[p.id].dsk;
    for (let c = 0; c < Math.min(p.n, 5); c++) ds.forEach(([k, v]) => add(k, c ? 1 : v));
  }
  st.limit = limit;
  return st;
}
// houses: each house has a size (h.cap 2 or 3) and uses the cheapest part of that size; extra copies of the same part
// cost less, so houses of one size use the same part, up to the copies you can own (DLC), then the next cheapest
function houseKinds(plan) {
  let cost = 0;
  const pick = new Map();
  for (const cap of [3, 2]) {
    const hs = plan.houses.filter(h => h.cap === cap);
    let i = 0;
    for (const H of housesFor(cap)) {
      if (i >= hs.length) break;
      const k = Math.min(hs.length - i, ownMax(H.id));
      cost += polyOf(H.id)[0] + polyOf(H.id)[1] * (k - 1);
      hs.slice(i, i + k).forEach(h => pick.set(h, H));
      i += k;
    }
    if (i < hs.length) cost = Infinity;
  }
  return {cost, kind: h => pick.get(h) || null};
}
const sizesOk = plan => [3, 2].every(c => GC.use[c] ? (GC.maxH[c] === '' || plan.houses.filter(h => h.cap === c).length <= GC.maxH[c]) : !plan.houses.some(h => h.cap === c));
function planPolyn(plan) {
  let c = houseKinds(plan).cost;
  plan.parts.forEach(p => { const [a, b] = polyOf(p.id); c += a + b * (p.n - 1); });
  plan.statues.forEach(id => { c += polyOf(id)[0]; });
  return c;
}
const polyLimit = () => glv(GC.level).poly - GC.other;
const resCount = plan => plan.houses.reduce((a, h) => a + 1 + h.w.length, 0);
const clone = plan => ({houses: plan.houses.map(h => ({f: h.f, w: h.w.slice(), cap: h.cap})), parts: plan.parts.map(p => ({...p})), statues: new Set(plan.statues)});
const gcGoals = () => {
  const g = Array.from({length: 18}, (_, i) => i + 1).filter(k => GC.t[k] > 0).map(k => ({k, t: GC.t[k], w: PW[GC.p[k]] || 1}));
  return g;
};
const goalScore = (st, goals) => goals.reduce((a, g) => a + Math.min(st[g.k], g.t) * g.w, 0);
const goalsMet = (st, goals) => goals.every(g => st[g.k] >= g.t);

// one greedy run: always take the step with the best gain per Polyn (K evens out free and cheap steps)
function solveRun(goals, K, seed = null) {
  let plan = seed ? clone(seed) : {houses: [], parts: [], statues: new Set()};
  const lim = polyLimit(), maxCopies = Math.max(1, Math.min(5, GC.copies));
  const pool = residentsReal().filter(r => (r.lv || 1) <= GC.level && (GC.coins || !isCoinNeed(r)));
  const used = new Set(plan.houses.flatMap(h => [h.f.i, ...h.w.map(w => w.i)])), parts = jobParts().filter(pt => (GC.dlc || !isDlc(pt.id)) ), sts = GC.statues ? statues().filter(id => GC.dlc || !isDlc(id)) : [];
  const val = r => goalScore(townStats({houses: [{f: r, w: []}], parts: [], statues: new Set()}), goals);
  pool.forEach(r => { r._v = val(r); });
  for (let step = 0; step < 200; step++) {
    const st0 = townStats(plan), base = goalScore(st0, goals), poly0 = planPolyn(plan), res0 = resCount(plan);
    if (goalsMet(st0, goals)) break;
    let best = null;
    const tryPlan = (p, what) => {
      if (resCount(p) > GC.maxRes || !sizesOk(p)) return;
      const cost = planPolyn(p) - poly0;
      if (planPolyn(p) > lim) return;
      const g = goalScore(townStats(p), goals) - base;
      if (g <= 0) return;
      // residents first (easier to get), then job parts, then statues
      const pref = !GC.prefer ? 1 : what[0] === 'h' || what[0] === 'w' ? 4 : what[0] === 's' ? 0.5 : 1;
      const r = pref * g / (Math.max(0, cost) + K) * (what[0] === 'p' && isDlc(what[1]) ? 1 - 1e-6 : 1);   // a DLC part only when it is strictly better
      if (!best || r > best.r) best = {r, p, what};
    };
    // a worker in a house that has room (no Polyn)
    plan.houses.forEach((h, hi) => {
      if (1 + h.w.length >= h.cap) return;
      pool.filter(r => r.job === h.f.job && !used.has(r.i)).sort((a, b) => b._v - a._v).slice(0, 8).forEach(r => {
        const p = clone(plan); p.houses[hi].w.push(r); tryPlan(p, ['w', r]);
      });
    });
    // a new house: foreman and up to two workers of the same job
    if (res0 < GC.maxRes) for (const j of GJOBS) {
      const free = pool.filter(r => r.job === j && !used.has(r.i)).sort((a, b) => b._v - a._v);
      for (const f of free.slice(0, 8)) {
        const ws = free.filter(r => r !== f).slice(0, 2);
        for (const cap of [3, 2]) for (let n = 0; n <= Math.min(ws.length, cap - 1); n++) {
          const p = clone(plan); p.houses.push({f, w: ws.slice(0, n), cap}); tryPlan(p, ['h', f, ws.slice(0, n)]);
        }
      }
    }
    // a job part copy
    for (const pt of parts) {
      const cur = plan.parts.find(x => x.id === pt.id);
      if (cur && cur.n >= Math.min(maxCopies, ownMax(pt.id))) continue;
      if (GC.lock && isPointPart(pt.id) && harvestCopies(plan) >= gatherCap()) continue;
      const p = clone(plan), c = p.parts.find(x => x.id === pt.id);
      if (c) c.n++; else p.parts.push({id: pt.id, n: 1});
      tryPlan(p, ['p', pt.id]);
    }
    // statues for a bonus (the cheapest ones that complete it)
    if (sts.length) for (const b of D.sbonus || []) {
      if (b.k < 3 || b.k > 9 || sbOk(b, plan.statues)) continue;
      const p = clone(plan);
      if (b.grp?.[0]) {
        const have = [...p.statues].filter(id => D.items[id].o === b.grp[0]).length;
        sts.filter(id => D.items[id].o === b.grp[0] && !p.statues.has(id)).sort((a, c) => polyOf(a)[0] - polyOf(c)[0] || isDlc(a) - isDlc(c))
          .slice(0, Math.max(0, b.grp[1] - have)).forEach(id => p.statues.add(id));
      } else (b.st || []).forEach(id => { if (D.items[id]) p.statues.add(String(id)); });
      if (sbOk(b, p.statues)) tryPlan(p, ['s']);
    }
    if (!best) break;
    plan = best.p;
    plan.houses.forEach(h => { used.add(h.f.i); h.w.forEach(w => used.add(w.i)); });
  }
  // trim: drop whatever the goals do not need, most Polyn first
  const full = goalScore(townStats(plan), goals);
  const keep = p => reqOk(p) && goalScore(townStats(p), goals) >= full;
  for (const id of [...plan.statues].sort((a, b) => polyOf(b)[0] - polyOf(a)[0])) {
    const p = clone(plan); p.statues.delete(id); if (keep(p)) plan = p;
  }
  for (const pt of [...plan.parts]) {
    while (true) { const p = clone(plan), c = p.parts.find(x => x.id === pt.id); c.n--; p.parts = p.parts.filter(x => x.n);
      if (!keep(p)) break; plan = p; if (!plan.parts.some(x => x.id === pt.id)) break; }
  }
  for (let i = plan.houses.length - 1; i >= 0; i--) { const p = clone(plan); p.houses.splice(i, 1); if (keep(p)) plan = p; }
  for (let i = 0; i < plan.houses.length; i++) for (let k = plan.houses[i].w.length - 1; k >= 0; k--) {
    const p = clone(plan); p.houses[i].w.splice(k, 1); if (keep(p)) plan = p;
  }
  // house sizes: switch a house to the other size when that saves Polyn (it must still fit its residents)
  for (let again = true; again;) {
    again = false;
    for (let i = 0; i < plan.houses.length; i++) {
      const p = clone(plan), h = p.houses[i], cap = h.cap === 3 ? 2 : 3;
      if (1 + h.w.length > cap) continue;
      h.cap = cap;
      if (sizesOk(p) && planPolyn(p) < planPolyn(plan) && planPolyn(p) <= lim) { plan = p; again = true; }
    }
  }
  return plan;
}
// how good a plan is, compared in order: the harvest options are met; the most goals met (each counted by its
// priority); the most progress toward the goals; the least Polyn (with "Prefer Residents", parts and statues count a
// little extra); the fewest residents
function planScore(plan, goals) {
  const st = townStats(plan);
  const extra = GC.prefer ? plan.statues.size * 60 + plan.parts.reduce((a, p) => a + p.n, 0) * 15 : 0;
  return [+reqOk(plan), goals.reduce((a, g) => a + (st[g.k] >= g.t ? g.w : 0), 0), goalScore(st, goals), -(planPolyn(plan) + extra), -resCount(plan)];
}
const scoreBetter = (a, b) => { for (let i = 0; i < a.length; i++) if (a[i] !== b[i]) return a[i] > b[i]; return false; };
// every single thing in a plan that can be taken out: a house, a worker, one copy of a part, a statue
function planPieces(plan) {
  const out = [];
  plan.houses.forEach((h, i) => { out.push(p => p.houses.splice(i, 1)); h.w.forEach((_, k) => out.push(p => p.houses[i].w.splice(k, 1))); });
  plan.parts.forEach(x => out.push(p => { const c = p.parts.find(y => y.id === x.id); c.n--; p.parts = p.parts.filter(y => y.n); }));
  plan.statues.forEach(id => out.push(p => p.statues.delete(id)));
  return out;
}
// 1. reach the goals: several step-by-step runs (different starting points and ways to weigh Polyn); when a goal is
//    still missed, run again with the missed goals counted as more important, so a goal that is costly to raise is
//    not left for last when the Polyn is gone
// 2. improve by swaps: take one thing out and fill the town again; keep the swap if more goals are met, or the same
//    goals for less Polyn; repeat until no swap helps (every check recounts all stats of the whole town)
// 3. each run ends by dropping what the goals do not need (in solveRun)
function solveTown(deep = true) {
  const goals = gcGoals();
  if (!goals.length && !GC.hp && !GC.hf && !GC.gather.length) return null;
  let best = null;
  // starting points: nothing, or statues already placed for a job bonus of every job the goals ask for (big job
  // bonuses cost more Polyn per step than a part, so a step-by-step search alone rarely reaches them)
  const seeds = [null], sts = GC.statues ? new Set(statues().filter(id => GC.dlc || !isDlc(id))) : new Set();
  const jobs = [...new Set(goals.map(g => GJOBS.find(j => jobStats(j).includes(g.k))).filter(j => j !== undefined))];
  const bonusSet = b => {
    const out = new Set();
    if (b.grp?.[0]) [...sts].filter(id => D.items[id].o === b.grp[0]).sort((a, c) => polyOf(a)[0] - polyOf(c)[0]).slice(0, b.grp[1]).forEach(id => out.add(id));
    else (b.st || []).forEach(id => out.add(String(id)));
    return [...out].every(id => sts.has(id)) && sbOk(b, out) ? out : null;
  };
  const cost = set => [...set].reduce((a, id) => a + polyOf(id)[0], 0);
  for (const pick of ['big', 'cheap']) {
    const st = new Set();
    for (const j of jobs) {
      const opts = (D.sbonus || []).filter(b => b.k === j + 3).map(b => ({b, set: bonusSet(b)})).filter(o => o.set);
      opts.sort((x, y) => pick === 'big' ? y.b.v - x.b.v || cost(x.set) - cost(y.set) : cost(x.set) / x.b.v - cost(y.set) / y.b.v);
      if (opts[0]) opts[0].set.forEach(id => st.add(id));
    }
    if (st.size) seeds.push({houses: [], parts: [], statues: st});
  }
  // harvest bonuses: the cheapest statues that give them; job parts you chose: always placed. Every starting point gets both
  if (GC.hp || GC.hf || GC.gather.length) {
    let hs = new Set();
    if (GC.hp || GC.hf) {
      const sets = (k, v) => v ? (D.sbonus || []).filter(b => b.k === k && b.v >= v).map(bonusSet).filter(Boolean) : [new Set()];
      let bc = Infinity;
      for (const a of sets(1, GC.hp)) for (const b of sets(2, GC.hf)) {
        const u = new Set([...a, ...b]), fx = statueEffects(u);
        if (fx.pts >= GC.hp && fx.freq >= GC.hf && cost(u) < bc) { bc = cost(u); hs = u; }
      }
    }
    const hp = gcFixed();
    // points you asked for beyond the copies you chose: one copy at a time, the part of that type that helps your stat
    // goals most per Polyn (with no goals left to help, the cheapest copy)
    for (const g of GC.gather) {
      for (let have = hp.filter(x => D.items[x.id].dgp?.[0] === g.k).reduce((a, x) => a + x.n, 0); have < g.n; have++) {
        if (GC.lock && harvestCopies({parts: hp}) >= gatherCap()) break;
        let pick = null, pc = -Infinity;
        const base = goalScore(townStats({houses: [], parts: hp, statues: hs}), goals);
        for (const pt of pointParts(g.k)) {
          const cur = hp.find(x => x.id === pt.id), [a, b] = polyOf(pt.id);
          if ((cur?.n || 0) >= Math.min(30, ownMax(pt.id)) || (!GC.dlc && isDlc(pt.id) && !g.parts.some(p => p.id === pt.id))) continue;
          const try_ = hp.map(x => ({...x}));
          const c = try_.find(x => x.id === pt.id); if (c) c.n++; else try_.push({id: pt.id, n: 1});
          const cost = cur ? b : a, gain = goalScore(townStats({houses: [], parts: try_, statues: hs}), goals) - base;
          const sc = gain / (cost + 1) * 1e6 - cost - (isDlc(pt.id) ? 1e-3 : 0);
          if (sc > pc) { pc = sc; pick = pt.id; }
        }
        if (!pick) break;
        const cur = hp.find(x => x.id === pick);
        if (cur) cur.n++; else hp.push({id: pick, n: 1});
      }
    }
    for (let i = 0; i < seeds.length; i++) {
      const s = seeds[i] || {houses: [], parts: [], statues: new Set()};
      seeds[i] = {houses: [], parts: hp.map(x => ({...x})), statues: new Set([...s.statues, ...hs])};
    }
  }
  const consider = plan => { const sc = deep ? planScore(plan, goals) : planScore(plan, goals).filter((_, i) => i !== 1); if (!best || scoreBetter(sc, best.sc)) { best = {plan, sc}; return true; } return false; };
  for (const seed of seeds) for (const K of [1, 8, 30, 90, 250]) consider(solveRun(goals, K, seed));
  if (deep) {
    const missed = plan => { const st = townStats(plan); return goals.filter(g => st[g.k] < g.t); };
    for (const boost of [4, 30, 1000]) {
      const miss = new Set(missed(best.plan).map(g => g.k));
      if (!miss.size) break;
      const g2 = goals.map(g => miss.has(g.k) ? {...g, w: g.w * boost} : g);
      for (const seed of seeds) for (const K of [8, 30, 90]) consider(solveRun(g2, K, seed));
    }
    // swaps, within a time budget so Calculate stays quick
    const t0 = Date.now();
    for (let pass = 0, again = true; again && pass < 6 && Date.now() - t0 < 6000; pass++) {
      again = false;
      for (const cut of planPieces(best.plan)) {
        if (Date.now() - t0 > 6000) break;
        const p = clone(best.plan); cut(p);
        for (const K of [8, 90]) if (consider(solveRun(goals, K, p))) { again = true; break; }
        if (again) break;
      }
    }
  }
  const plan = best.plan, kinds = houseKinds(plan);
  plan.houses.forEach(h => { h.id = kinds.kind(h)?.id; });
  return plan;
}

P.gCalc = () => {
  crumbs([['Tools', '#/'], ['Town Calculator', '#/tools/georama']]);
  setTimeout(gcRender);
  return page(`<h1>Georama Town Calculator</h1><p class="lead">Plan your Georama before you build it. Tell it which stats you want and how high, and it finds the residents,
    houses, job parts and statues that get you there for the least Polyn.</p><div id="gcalc"></div>`);
};
const resTxt = r => `<b>${rlink(r.i)}</b> <span class="sub">${esc(GJOB(r.job))}${r.map ? ' · ' + esc(mname(r.map)) + (r.sq ? ' ' + esc(rsq(r).join(' or ')) : '') + (r.mv ? ' (moves around)' : '') : ''}${r.lv > 1 ? ' · Lv. ' + r.lv : ''}</span>${r.need ? `<br><span class="sub">Needs ${hov(ilink(r.need), needTip(r.need))} to move in</span>` : ''}<br>${skillTxt(r.sk)}`;
// a name with more on hover: html of the name, html of the box
const hov = (name, box) => `<span class="hv">${name}<span class="tp">${box}</span></span>`;
// how to get the item a resident asks for: the Georama general store rule (D.gprod: [[stat, value], [stat, value], condition])
function needTip(id) {
  const g = D.gprod?.[id];
  if (!g?.length) return `<b>${esc(iname(id))}</b><br>Needed to move in. Not sold at the Georama general store.`;
  const one = r => [r[0], r[1]].filter(x => x && x[0]).map(([k, v]) => `<b>${esc(statName(k))} ≥ ${v}</b>`).join(' and ') + (r[2] ? `, ${esc(r[2].replace(/^Georama/, 'at Georama').replace(' and in your own Georama', ', in your own Georama'))}` : '');
  return `<b>${esc(iname(id))}</b><br>Needed to move in. Sold at your Georama's general store when ${g.map(one).join('; or ')}.`;
}
const isCoinNeed = r => !!(r.need && /Coin$/.test(iname(r.need)) && D.gprod?.[r.need]?.length);
// small controls of the calculator: "?" with a hover text, a row of buttons (one on), a − value + stepper, an on/off pill
const gTip = t => `<span class="gtip" tabindex="0" aria-label="${esc(t)}">?<span>${esc(t)}</span></span>`;
const gSeg = (attr, vals, cur, lab = v => v) => `<div class="gseg">${vals.map(v => `<button class="${v === cur ? 'on' : ''}" data-${attr}="${v}">${lab(v)}</button>`).join('')}</div>`;
const gStep = (attr, val, off = false) => `<div class="gstep${off ? ' off' : ''}"><button data-${attr}="-1" aria-label="Less">−</button><span>${val}</span><button data-${attr}="1" aria-label="More">+</button></div>`;
const gPill = (attr, v, on, label) => `<button class="gpill${on ? ' on' : ''}" data-${attr}="${v}" aria-pressed="${on}">${label}</button>`;
// the gathering points you want: pick a type by its icon, how many points, then which of its parts and how many of each
function gatherHtml() {
  const types = [...new Set(jobParts().filter(pt => pt.dgp).map(pt => pt.dgp[0]))].sort((a, b) => a - b);
  const shown = ptsAt(GC.level) + GC.hp, want = GC.gather.reduce((a, g) => a + g.n, 0);
  const card = (g, gi) => {
    const all = pointParts(g.k);
    const free = all.filter(pt => !g.parts.some(p => p.id === pt.id));
    return `<div class="gcg"><div class="gcg-h">${statImg(g.k)}<b>${esc(statName(g.k))}</b><span class="sub">Points</span>${gStep('gn', g.n).replace(/data-gn="/g, `data-gn="${gi}|`)}
        <button class="gx" data-gx="${gi}" aria-label="Remove ${esc(statName(g.k))}" title="Remove">✕</button></div>` +
      g.parts.map((p, pi) => { const [a, b] = polyOf(p.id), d = D.items[p.id].dgp; return `<div class="gcg-r"><div class="gcg-n"><span>${ilink(p.id)}${dlcTag(p.id)}</span>
        <span class="sub">Gives ${d[1]}–${d[2]} items · ${a} Polyn, +${b} per extra copy${ownMax(p.id) < Infinity ? ` · At most ${ownMax(p.id)} copies` : ''}</span></div>
        ${gStep('gc', p.n).replace(/data-gc="/g, `data-gc="${gi}|${pi}|`)}
        <button class="gx" data-gd="${gi}|${pi}" aria-label="Remove part" title="Remove">✕</button></div>`; }).join('') +
      (free.length ? `<div class="gcg-r"><select data-ga="${gi}"><option value="">+ Add a Part…</option>${free.map(pt => `<option value="${pt.id}">${esc(pt.n)}${isDlc(pt.id) ? ' (DLC)' : ''}</option>`).join('')}</select></div>` : '') +
      `</div>`;
  };
  return `<div class="gchead"><h3>Gathering Points</h3>
</div>
    <p class="sub gcintro">Based on your Georama level and your statues, your town has <b>${shown}</b> gathering point${shown === 1 ? '' : 's'} to harvest after each quest you complete (not after one you abort or fail), picked at random among your parts that have one.
      The settings below help you make them the ones you want: pick a type and how many of its points you want.
      Optionally, choose which parts of that type you want as your gathering points; if you don't, the calculator picks the ones that help your goals most for the least Polyn.</p>
    <div class="gcpills">${types.map(k => `<button class="gpill gtype${GC.gather.some(g => g.k === k) ? ' on' : ''}" data-gk="${k}" title="${GC.gather.some(g => g.k === k) ? 'Remove' : 'Add'} ${esc(statName(k))} points">${statImg(k)} ${esc(statName(k))}</button>`).join('')}</div>
    ${GC.gather.length ? `<div class="gcgrid">${GC.gather.map(card).join('')}</div>
    <p class="sub gcount">${want > shown ? `You chose <b>${want}</b> gathering points, more than the <b>${shown}</b> your town shows at a time (Georama Lv. ${GC.level}${GC.hp ? ` + ${GC.hp} from statues` : ''}): each time, the game picks ${shown} of them at random.`
      : `You chose <b>${want}</b> of the <b>${shown}</b> gathering points your town shows at a time (Georama Lv. ${GC.level}${GC.hp ? ` + ${GC.hp} from statues` : ''}).`}</p>
    <div class="gcopt"><span class="gpt">${gPill('glock', 1, GC.lock, 'Always Show My Points')}${gTip('On: no other Georama parts with a gathering point are added, so only the parts you picked here can become your gathering points.\nOff: more parts with a gathering point may be added to reach the stats you asked for, which lowers the chance that the points land on the parts you want.')}</span></div>` : ''}`;
}
// a statue's name with its pack on hover (D.statues: [pack, weight])
const statueLink = id => D.statues?.[id] ? hov(ilink(id), `<b>${esc(iname(id))}</b> · Statue Pack ${D.statues[id][0]}<br>Commission Statue Pack ${D.statues[id][0]} to get it.`) : ilink(id);
// houses: one row per house. Each group (letter) must be one same house, any one of that size: the first copy of a
// house costs its full Polyn, every extra copy of the same house less (houseKinds: copies up to what you own)
function housesHtml(r) {
  const hk = houseKinds(r), ids = [], grp = h => { const H = hk.kind(h); if (!H) return ''; if (!ids.includes(H.id)) ids.push(H.id); return String.fromCharCode(65 + ids.indexOf(H.id)); };
  const g = new Map(r.houses.map(h => [h, grp(h)]));
  const size = {}; r.houses.forEach(h => { const k = g.get(h); size[k] = (size[k] || 0) + 1; });
  const res = (x, role) => `<div class="ghr"><div class="ghn"><span class="gfore${role === 'Worker' ? ' wk' : ''}">${role}</span><b>${rlink(x.i)}</b></div>${x.need ? `<div>${hov(`<span class="gcoin">${esc(iname(x.need))}</span>`, needTip(x.need))}</div>` : ''}
      <div class="sub">${esc(GJOB(x.job))} · ${x.sk.filter(s => s[0] && s[1]).map(([k, v]) => esc(statName(k)) + ' ' + v).join(' · ')}</div></div>`;
  const grpTip = (h, k) => { const H = hk.kind(h), [a, b] = polyOf(H.id), n = size[k];
    return `<b>Group ${k}: ${n} × the same ${h.cap}-resident house</b><br>Pick any ${h.cap}-resident house and place it ${n === 1 ? 'once' : n + ' times'}: ${a} Polyn for the first copy${n > 1 ? `, ${b} for each extra copy` : ''}. Different houses would cost ${a} each.<br>The calculator used ${esc(iname(H.id))}${ownMax(H.id) < Infinity ? ` (the game lets you own at most ${ownMax(H.id)} of one house)` : ''}.`; };
  return `<p class="sub">Each house can be any house of its size, but houses in the same group must be <b>the same house</b>: extra copies of one house cost less Polyn (3-resident: 150 for the first copy, then 100; 2-resident: 130, then 80).</p>
    <div class="ghouses"><div class="ghrow ghcap"><span>House</span><span>Residents</span><span>House Total</span></div>` +
    r.houses.map(h => { const k = g.get(h); return `<div class="ghrow"><div>Any ${h.cap}-Resident House<div class="sub">${k ? hov(`<span class="ggrp">Group ${k}</span>`, grpTip(h, k)) + ' · ' : ''}${1 + h.w.length} of ${h.cap} residents</div></div>
      <div class="ghres">${res(h.f, 'Foreman')}${h.w.map(w => res(w, 'Worker')).join('')}</div>
      <div>${houseStats(h).map((v, k) => v ? `<span class="gt">${statImg(k)}${esc(statName(k))} ${v}</span>` : '').filter(Boolean).join('<br>')}</div></div>`; }).join('') +
    `</div><p class="sub">Hover a name for more: where a resident stands, how to get the coin they ask for, or what a house group means.</p>`;
}
function gcRender() {
  const el = document.getElementById('gcalc');
  if (!el) return;
  const r = GC.result, st = r && townStats(r), goals = gcGoals();
  const tile = k => {
    const t = GC.t[k], cls = st && t ? (st[k] >= t ? ' ok' : ' miss') : '';
    return `<div class="gcs gct${cls}">${statImg(k)}<span>${esc(statName(k))}</span>
      ${st ? `<b title="Result">${st[k]}${st[k] >= st.limit ? ' ★' : ''}</b>` : ''}
      <input type="number" min="0" max="60" placeholder="—" value="${t || ''}" data-gt="${k}" title="Value you want">
      <div class="gprio${t ? '' : ' off'}">${[['1', 'L', 'Low'], ['2', 'N', 'Normal'], ['3', 'H', 'High']].map(([v, l, n]) => `<button class="${String(GC.p[k]) === v ? 'on' : ''}" data-gp="${k}|${v}" title="${n} priority" aria-label="${esc(statName(k))}: ${n} priority">${l}</button>`).join('')}</div></div>`;
  };
  let out = '';
  if (r) {
    const met = goals.filter(g => st[g.k] >= g.t).length, fx = statueEffects(r.statues);
    // statues: one row per bonus that counts, with the statues that give it
    const sRows = Object.values(fx.eff).sort((a, b) => a.k - b.k).map(b => ({b, ids: b.grp?.[0] ? [...r.statues].filter(id => D.items[id].o === b.grp[0]).slice(0, b.grp[1]) : (b.st || []).map(String)}));
    // a bonus every statue group gives with the same count (the stat limit 60: 1 statue of any group) = any statue
    const nGroups = new Set(statues().map(id => D.items[id].o)).size;
    const anyStatue = b => b.grp?.[0] && (D.sbonus || []).filter(o => o.k === b.k && o.v === b.v && o.grp?.[0] && o.grp[1] === b.grp[1]).length >= nGroups;
    sRows.forEach(x => { if (anyStatue(x.b)) { const used = sRows.filter(y => !anyStatue(y.b)).flatMap(y => y.ids).filter(id => r.statues.has(id)); x.ids = (used.length ? used : [...r.statues]).slice(0, x.b.grp[1]); } });
    const sOther = (x, id) => sRows.some(y => y !== x && !anyStatue(y.b) && y.ids.includes(id));
    const sUsed = new Set(sRows.flatMap(x => x.ids)), sLeft = [...r.statues].filter(id => !sUsed.has(id));
    const sNeed = x => !x.b.grp?.[0] ? '' : anyStatue(x.b) ? `<span class="sub">Any ${x.b.grp[1]} statue${x.b.grp[1] > 1 ? 's' : ''}:</span><br>`
      : `<span class="sub">${x.b.grp[1]} different ${esc(sgName(x.b.grp[0]))} statue${x.b.grp[1] > 1 ? 's' : ''}:</span><br>`;
    // harvest: points shown, gatherings per point, and the item's chance at each point part
    const hPts = Math.min(ptsAt(GC.level) + fx.pts, harvestCopies(r)), hParts = r.parts.filter(x => isPointPart(x.id));
    const hRange = id => { const g = D.items[id].dgp; return `${g[1] + fx.freq}–${g[2] + fx.freq}`; };
    const hHtml = hParts.length ? `<p><b>${hPts}</b> gathering point${hPts === 1 ? '' : 's'} appear in your town (Georama Lv. ${GC.level}: ${ptsAt(GC.level)}${fx.pts ? ` + ${fx.pts} from statues` : ''}),
      picked at random among your ${harvestCopies(r)} part${harvestCopies(r) === 1 ? '' : 's'} with a gathering point.${fx.freq ? ` Statues add ${fx.freq} item${fx.freq > 1 ? 's' : ''} to each point.` : ''}</p>` +
      table('gch2', [
        {l: 'Part', h: x => ilink(x.id) + dlcTag(x.id)},
        {l: 'Copies', n: 1, h: x => x.n},
        {l: 'Items per Point', h: x => hRange(x.id)},
        {l: 'Items and Chance per Item', h: x => lotChances(x.id, st[D.items[x.id].dgp[0]]).map(([i, c]) => `${ilink(i)} <span class="sub">${c < 0.1 ? '<0.1' : Math.round(c * 10) / 10}%</span>`).join('<br>') || '<span class="sub">None</span>'},
      ], hParts, {search: false}) : `<p class="sub">No parts with a gathering point${fx.pts || fx.freq ? ': the harvest bonuses of the statues only help with gathering points in your town' : ''}.</p>`;
    const req = [GC.hp && [`Harvest points +${GC.hp}`, fx.pts >= GC.hp], GC.hf && [`Items per point +${GC.hf}`, fx.freq >= GC.hf],
      ...gcFixed().map(f => [`${iname(f.id)} ×${f.n}`, (r.parts.find(x => x.id === f.id)?.n || 0) >= f.n]),
      ...GC.gather.map(g => [`${g.n} ${statName(g.k)} points`, typePts(r, g.k) >= g.n])].filter(Boolean);
    // what was asked and not reached: goals below their value, and the gathering / statue requests
    const missG = goals.filter(g => st[g.k] < g.t), missR = req.filter(([, ok]) => !ok);
    const head = !missG.length && !missR.length
      ? `<div class="gres ok"><b>✓ Everything you asked for fits in your town.</b></div>`
      : `<div class="gres miss"><b>✗ Not everything fits.</b> <span>Missing: ${[...missG.map(g => `${esc(statName(g.k))} ${st[g.k]} of ${g.t}`), ...missR.map(([t]) => esc(t))].join(' · ')}</span></div>`;
    const used = planPolyn(r) + (GC.other || 0), cap = glv(GC.level).poly;
    const sec = {
      // same order as the goals (the game's two columns), with a bar up to the stat limit and a line at the goal
      stats: `<div class="gcres-st">${Array.from({length: 18}, (_, i) => i % 2 ? 10 + (i - 1) / 2 : 1 + i / 2).map(k => { const t = GC.t[k], v = st[k];
        return `<div class="gcs${t ? (v >= t ? ' ok' : ' miss') : ''}"><div class="gcs-l">${statImg(k)}<span>${esc(statName(k))}</span><b>${v}${v >= st.limit ? ' ★' : ''}</b><span class="sub">${t ? '/ ' + t : ''}</span></div>
          <div class="gbar"><i style="width:${Math.min(100, v / st.limit * 100)}%"></i>${t ? `<em style="left:${Math.min(100, t / st.limit * 100)}%" title="Goal ${t}"></em>` : ''}</div></div>`; }).join('')}</div>
        <p class="sub">Bar = the town's value, up to the stat limit ${st.limit}${st.limit > 50 ? ' (raised by statues)' : ''}. White line = your goal. ★ = at the limit.</p>`,
      houses: '', parts: '', statues: '', gather: hHtml};
    const tabs = [['stats', 'Town Stats', ''], ['houses', 'Houses', r.houses.length], ['parts', 'Job Parts', r.parts.reduce((a, p) => a + p.n, 0)],
      ['statues', 'Statues', r.statues.size], ['gather', 'Gathering Points', hParts.length ? hPts : '']];
    out = `<div class="gchead"><h3>Result</h3></div>${head}
      <p class="sub gcpoly">${resCount(r)} residents in ${r.houses.length} houses · <b>${fmtN(used)}</b> of ${fmtN(cap)} Polyn used (Georama Lv. ${GC.level}${GC.other ? `, ${GC.other} by other parts` : ''})</p>
      <div class="gtabs" role="tablist">${tabs.map(([k, l, n]) => `<button role="tab" aria-selected="${GC.tab === k}" class="${GC.tab === k ? 'on' : ''}" data-gtab="${k}">${l}${n !== '' ? ` <span>${n}</span>` : ''}</button>`).join('')}</div>
      <div class="gtabbody">` + (GC.tab === 'stats' ? sec.stats : GC.tab === 'gather' ? sec.gather : '') +
      (GC.tab !== 'houses' ? '' : (r.houses.length ? housesHtml(r) : '<p class="sub">No houses needed.</p>')) +
      (GC.tab !== 'parts' ? '' : (r.parts.length ? table('gcp', [
        {l: 'Part', h: p => { const [a, b] = polyOf(p.id); return hov(ilink(p.id), `<b>${esc(iname(p.id))}</b><br>${a} Polyn for the first copy, ${b} for each extra copy. The first copy adds the stats shown first; each extra copy adds 1 to each of them, up to 5 copies.`) + dlcTag(p.id); }},
        {l: 'Copies', n: 1, v: p => p.n, h: p => `<b>×${p.n}</b>`},
        {l: 'Polyn', n: 1, v: p => { const [a, b] = polyOf(p.id); return a + b * (p.n - 1); }, h: p => { const [a, b] = polyOf(p.id); return a + b * (p.n - 1); }},
        {l: 'Stats (+1 per Copy)', h: p => { const x = Math.min(p.n, 5) - 1;
          return D.items[p.id].dsk.map(([k, v]) => `<span class="gt gtot">${statImg(k)}${esc(statName(k))} ${v}${x ? `<small>(+${x})</small>` : ''}</span>`).join(' '); }},
        {l: 'Stats Total', h: p => { const x = Math.min(p.n, 5) - 1;
          return D.items[p.id].dsk.map(([k, v]) => `<span class="gt">${statImg(k)}${esc(statName(k))} <b>${v + x}</b></span>`).join(' '); }},
      ], r.parts, {search: false}) + '<p class="sub">Each extra copy adds +1 to each stat of the part (up to 4 extra copies).</p>' : '<p class="sub">No job parts needed.</p>')) +
      (GC.tab !== 'statues' ? '' : (r.statues.size ? table('gcs', [
        {l: 'Statues', h: x => sNeed(x) + x.ids.map(id => `${statueLink(id)} <span class="sub">${anyStatue(x.b) && sOther(x, id) ? 'Already placed for the bonus above' : polyOf(id)[0] + ' Polyn'}</span>`).join('<br>')},
        {l: 'Bonus', h: x => esc((x.b.t || '').replace('{PARAM_VALUE}', x.b.v))},
      ], sRows, {search: false}) + (sLeft.length ? `<p class="sub">Also placed (no bonus of their own here): ${sLeft.map(statueLink).join(' · ')}</p>` : '') : '<p class="sub">No statues needed.</p>')) + `</div>`;
  }
  const lvl = (lab, t, right = '') => `<div class="gol">${lab} ${gTip(t)}${right}</div>`;
  const nGoals = goals.length;
  const bar = `<div class="gcbar"><b>Setup</b><span class="sub">${nGoals} goal${nGoals === 1 ? '' : 's'} · Georama Lv. ${GC.level} · Up to ${GC.maxRes} residents${GC.gather.length ? ` · ${GC.gather.reduce((a, g) => a + g.n, 0)} gathering points` : ''}</span>
    <button class="btn" id="gcopen" aria-expanded="${GC.open}">${GC.open ? 'Hide Setup ▴' : 'Edit Setup ▾'}</button></div>`;
  const setupOpen = !r || GC.open;
  el.innerHTML = (r ? bar : '') + (!setupOpen ? '' : `<div class="gclay"><div class="gclay-g"><div class="gchead"><h3>Goals</h3><span class="sub">Priority: L Low · N Normal · H High</span></div>
      <div class="gcstats gc6">${Array.from({length: 18}, (_, i) => tile(i + 1)).join('')}</div></div>
    <div class="gclay-o"><h3>Options</h3>
      <div class="gog">${lvl('Georama Level', 'Your Georama\'s level. It sets how much Polyn you can spend and how many gathering points your town shows.', `<span class="gpoly">${fmtN(glv(GC.level).poly)} Polyn</span>`)}
        ${gSeg('glv', [1, 2, 3, 4, 5, 6, 7, 8, 9, 10], GC.level)}</div>
      <div class="gog2"><div class="gog">${lvl('Residents', 'The most residents the town may have (up to 20).')}${gStep('gres', GC.maxRes)}</div>
        <div class="gog">${lvl('Polyn of Other Parts', 'Polyn your other parts already use: foundations, shops, scenery…')}<input type="number" id="gcoth" min="0" max="3000" step="10" value="${GC.other}"></div></div>
      <div class="gog">${lvl('Most Copies the Calculator Adds', 'When the calculator picks job parts by itself to reach your goals, it places at most this many copies of each one. The first copy gives the part\'s full stats and each extra copy adds 1, so 5 copies give the full stats + 4; a 6th copy adds nothing. The copies you ask for under Gathering Points are not limited by this.')}
        ${gSeg('gcp', [1, 2, 3, 4, 5], GC.copies)}</div>
      <div class="gog"><div class="gol">Use</div><div class="gpills">
        <span class="gpt">${gPill('gtg', 'statues', GC.statues, 'Statues')}${gTip('Let the calculator place statues when their bonus helps a goal.')}</span>
        <span class="gpt">${gPill('gtg', 'dlc', GC.dlc, 'DLC Parts')}${gTip('Parts that only come from Online Store packs (downloadable content).')}</span>
        <span class="gpt">${gPill('gtg', 'prefer', GC.prefer, 'Prefer Residents')}${gTip('Residents are easier to get than job parts and statues: the calculator tries residents first.')}</span>
        <span class="gpt">${gPill('gtg', 'coins', GC.coins, 'Residents Who Need Coins')}${gTip('Some residents only move in if you give them a coin (War-Hero, Arcane, Emperor…). A coin is sold at your Georama\'s general store only when one stat of the town is 50 or more, at Georama Lv. 10.\nOff: these residents are not used, so you do not have to build another town first just to buy the coins.')}</span></div></div>
      <div class="gog">${lvl('Houses', 'Which house sizes the calculator may use, and the most of each. “Any” = no limit.')}
        ${[3, 2].map(c => `<div class="ghouse">${gPill('gu', c, GC.use[c], c + '-Resident Houses')}<span class="sub">At Most</span>${gStep('gm', GC.maxH[c] === '' ? 'Any' : GC.maxH[c], !GC.use[c]).replace(/data-gm="/g, `data-gm="${c}|`)}</div>`).join('')}</div>
      <div class="gog2"><div class="gog">${lvl('Extra Harvest Points', 'Statue bonus: more gathering points appear in your town.')}${gSeg('ghp', [0, 1, 2, 3], GC.hp, v => v ? '+' + v : 'None')}</div>
        <div class="gog">${lvl('Extra Items per Point', 'Statue bonus: each gathering point gives more items.')}${gSeg('ghf', [0, 1, 2, 3], GC.hf, v => v ? '+' + v : 'None')}</div></div>
      <div class="gogo"><button class="btn primary" id="gcgo">Calculate</button><button class="btn" id="gcclr">Clear</button></div>
    </div></div>
    ${gatherHtml()}`) + (r ? out : '') + townsHtml();
  const re = () => { GC.result = null; };
  if (document.getElementById('gcopen')) document.getElementById('gcopen').onclick = () => { GC.open = !GC.open; gcRender(); };
  el.querySelectorAll('[data-gtab]').forEach(b => b.onclick = () => { GC.tab = b.dataset.gtab; gcRender(); });
  if (!setupOpen) { townsBind(el); return; }
  el.querySelectorAll('[data-gt]').forEach(s => s.onchange = () => { const k = +s.dataset.gt; GC.t[k] = Math.max(0, Math.min(60, +s.value || 0)); re(); gcRender(); });
  const gq = (sel, f) => el.querySelectorAll(sel).forEach(f);
  const go = f => b => b.onclick = () => { f(b); re(); gcRender(); };
  gq('[data-gp]', go(b => { const [k, v] = b.dataset.gp.split('|').map(Number); if (GC.t[k]) GC.p[k] = v; }));
  gq('[data-glv]', go(b => { GC.level = +b.dataset.glv; }));
  gq('[data-gres]', go(b => { GC.maxRes = Math.max(1, Math.min(20, GC.maxRes + +b.dataset.gres)); }));
  gq('[data-gcp]', go(b => { GC.copies = +b.dataset.gcp; }));
  gq('[data-ghp]', go(b => { GC.hp = +b.dataset.ghp; }));
  gq('[data-ghf]', go(b => { GC.hf = +b.dataset.ghf; }));
  gq('[data-gtg]', go(b => { const k = b.dataset.gtg; GC[k] = !GC[k]; }));
  gq('[data-gu]', go(b => { const c = +b.dataset.gu; GC.use[c] = !GC.use[c]; }));
  gq('[data-gm]', go(b => { const [c, s] = b.dataset.gm.split('|').map(Number); if (!GC.use[c]) return; const v = GC.maxH[c] === '' ? 0 : GC.maxH[c];
    const n = Math.min(20, v + s); GC.maxH[c] = n < 1 ? '' : n; }));
  document.getElementById('gcoth').onchange = e => { GC.other = Math.max(0, Math.min(3000, +e.target.value || 0)); re(); };
  gq('[data-glock]', go(() => { GC.lock = !GC.lock; }));
  gq('[data-gk]', go(b => { const k = +b.dataset.gk, i = GC.gather.findIndex(g => g.k === k); if (i >= 0) GC.gather.splice(i, 1); else GC.gather.push({k, n: 1, parts: []}); }));
  gq('[data-gx]', go(b => { GC.gather.splice(+b.dataset.gx, 1); }));
  // Points never go below the copies you set by hand (the other copies fill what is left)
  const manSum = g => g.parts.filter(p => p.man).reduce((a, p) => a + p.n, 0);
  gq('[data-gn]', go(b => { const [gi, s] = b.dataset.gn.split('|').map(Number), g = GC.gather[gi]; g.n = Math.max(1, manSum(g), Math.min(30, g.n + s)); gcFill(g); }));
  gq('[data-ga]', b => b.onchange = () => { if (!b.value) return; const g = GC.gather[+b.dataset.ga]; g.parts.push({id: b.value, n: 0, man: false}); gcFill(g); re(); gcRender(); });
  gq('[data-gc]', go(b => { const [gi, pi, s] = b.dataset.gc.split('|').map(Number), g = GC.gather[gi], p = g.parts[pi];
    p.n = Math.max(0, Math.min(30, ownMax(p.id), p.n + s)); p.man = true; g.n = Math.max(1, Math.min(30, Math.max(g.n, manSum(g)))); gcFill(g); }));
  gq('[data-gd]', go(b => { const [gi, pi] = b.dataset.gd.split('|').map(Number), g = GC.gather[gi]; g.parts.splice(pi, 1); gcFill(g); }));
  document.getElementById('gcclr').onclick = () => { GC.t.fill(0); GC.p.fill(2); GC.result = null; gcRender(); };
  townsBind(el);
  document.getElementById('gcgo').onclick = e => {
    e.target.disabled = true; e.target.innerHTML = '<span class="spin"></span>Calculating…';
    setTimeout(() => { GC.result = solveTown(); GC.open = false; gcRender(); document.getElementById('gcalc')?.scrollIntoView({block: 'start'}); }, 30);
  };
}

// ---------- saved towns: goals, options and the result, kept in the app's settings folder (or a file you pick) ----------
const TOWN_VER = 1, TOWN_LS = 'wkc2.towns';
const hasTownApi = () => !!(API && API.list_towns);
let TOWNS = null, TOWN_MSG = '', TOWN_NAME = '', TOWN_OPEN = false;
function townData() {
  const r = GC.result;
  return {v: TOWN_VER, game: 'BLUS30784', saved: new Date().toISOString(),
    goals: {t: GC.t.slice(), p: GC.p.slice()},
    opts: {use: {...GC.use}, maxH: {...GC.maxH}, level: GC.level, maxRes: GC.maxRes, copies: GC.copies, other: GC.other, statues: GC.statues,
      prefer: GC.prefer, dlc: GC.dlc, hp: GC.hp, hf: GC.hf, lock: GC.lock, coins: GC.coins},
    gather: GC.gather.map(g => ({k: g.k, n: g.n, parts: g.parts.map(p => ({id: p.id, n: p.n, man: !!p.man}))})),
    result: r ? {houses: r.houses.map(h => ({id: h.id || null, cap: h.cap, f: h.f.i, w: h.w.map(x => x.i)})),
      parts: r.parts.map(p => ({id: p.id, n: p.n})), statues: [...r.statues]} : null};
}
// put a saved town back; residents, parts or statues this game data does not have are left out (and counted)
function townApply(d) {
  if (!d || !d.goals) return 'This file is not a saved town.';
  let lost = 0;
  const num = (v, a, b, def) => Number.isFinite(+v) ? Math.max(a, Math.min(b, +v)) : def;
  GC.t = Array.from({length: 19}, (_, k) => num(d.goals.t?.[k], 0, 60, 0));
  GC.p = Array.from({length: 19}, (_, k) => [1, 2, 3].includes(+d.goals.p?.[k]) ? +d.goals.p[k] : 2);
  const o = d.opts || {};
  GC.use = {2: o.use?.[2] !== false, 3: o.use?.[3] !== false};
  GC.maxH = {2: o.maxH?.[2] === '' || o.maxH?.[2] == null ? '' : num(o.maxH[2], 0, 20, ''), 3: o.maxH?.[3] === '' || o.maxH?.[3] == null ? '' : num(o.maxH[3], 0, 20, '')};
  GC.level = num(o.level, 1, 10, 10); GC.maxRes = num(o.maxRes, 1, 20, 20); GC.copies = num(o.copies, 1, 5, 5); GC.other = num(o.other, 0, 3000, 0);
  GC.statues = o.statues !== false; GC.prefer = o.prefer !== false; GC.dlc = !!o.dlc; GC.hp = num(o.hp, 0, 3, 0); GC.hf = num(o.hf, 0, 3, 0); GC.lock = !!o.lock; GC.coins = o.coins !== false;
  GC.gather = (d.gather || []).map(g => ({k: +g.k, n: num(g.n, 1, 30, 1), parts: (g.parts || []).filter(p => D.items[p.id]?.dgp || (lost++, false)).map(p => ({id: String(p.id), n: num(p.n, 0, 30, 0), man: !!p.man}))}));
  GC.result = null;
  if (d.result) {
    const res = new Map(residentsReal().map(r => [r.i, r]));
    const rs = i => res.get(i) || (lost++, null);
    const houses = (d.result.houses || []).map(h => ({id: h.id && D.items[h.id] ? String(h.id) : undefined, cap: +h.cap, f: rs(h.f), w: (h.w || []).map(rs).filter(Boolean)})).filter(h => h.f || (lost++, false));
    const parts = (d.result.parts || []).filter(p => D.items[p.id]?.dsk || (lost++, false)).map(p => ({id: String(p.id), n: num(p.n, 1, 30, 1)}));
    const sts = (d.result.statues || []).map(String).filter(id => isStatue(id) || (lost++, false));
    GC.result = {houses, parts, statues: new Set(sts)};
  }
  return lost ? `Loaded, but ${lost} resident${lost > 1 ? 's' : ''}, part${lost > 1 ? 's' : ''} or statue${lost > 1 ? 's' : ''} not found in this game data ${lost > 1 ? 'were' : 'was'} left out.` : '';
}
async function townList() {
  if (hasTownApi()) { try { TOWNS = await API.list_towns(); } catch (e) { TOWNS = []; } }
  else { let m = {}; try { m = JSON.parse(localStorage.getItem(TOWN_LS) || '{}'); } catch (e) { /* none */ } TOWNS = Object.keys(m).map(name => ({name, time: m[name].t || 0})).sort((a, b) => b.time - a.time); }
}
async function townSave(name, data) {
  if (hasTownApi()) return API.save_town(name, data);
  try { const m = JSON.parse(localStorage.getItem(TOWN_LS) || '{}'); m[name] = {t: Date.now() / 1000, d: data}; localStorage.setItem(TOWN_LS, JSON.stringify(m)); return true; } catch (e) { return false; }
}
async function townLoad(name) {
  if (hasTownApi()) return API.load_town(name);
  try { return JSON.parse(localStorage.getItem(TOWN_LS) || '{}')[name]?.d || null; } catch (e) { return null; }
}
async function townDelete(name) {
  if (hasTownApi()) return API.delete_town(name);
  try { const m = JSON.parse(localStorage.getItem(TOWN_LS) || '{}'); delete m[name]; localStorage.setItem(TOWN_LS, JSON.stringify(m)); return true; } catch (e) { return false; }
}
function townsHtml() {
  if (TOWNS === null) { townList().then(() => gcRender()); return ''; }
  const when = t => t ? new Date(t * 1000).toLocaleString() : '';
  return `<h3>Saved Towns</h3><div class="gcopt">
      <label>Name <input type="text" id="gtname" maxlength="60" placeholder="My Town" value="${esc(TOWN_NAME)}" style="width:200px"></label>
      <button class="btn" id="gtsave" title="Saves the goals, the options and the result (if you calculated one)">Save</button>
      <div class="gtdd"><button class="btn" id="gtopen" aria-expanded="${TOWN_OPEN}">Load (${TOWNS.length}) <span class="gtcar">▾</span></button>
        ${TOWN_OPEN ? `<div class="gtlist">${TOWNS.length ? TOWNS.map((t, i) => `<div class="gtrow${t.name === TOWN_NAME ? ' on' : ''}">
          <button class="gtpick" data-gtl="${i}" title="Load this town"><b>${esc(t.name)}</b><span class="sub">${esc(when(t.time))}</span></button>
          <button class="gx" data-gtd="${i}" aria-label="Delete ${esc(t.name)}" title="Delete"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"></path></svg></button></div>`).join('')
          : '<div class="sub gtnone">No saved towns yet. Type a name and press Save.</div>'}</div>` : ''}</div>
      ${hasTownApi() ? `<button class="btn" id="gtexp" title="Save this town to a file of your choice, to keep it elsewhere or send it to someone">Export to File</button> <button class="btn" id="gtimp" title="Open a town file someone sent you">Import from File</button>` : ''}
    </div>${TOWN_MSG ? `<p class="sub">${esc(TOWN_MSG)}</p>` : ''}`;
}
function townsBind(el) {
  const $ = id => document.getElementById(id), msg = m => { TOWN_MSG = m; gcRender(); };
  if (!$('gtsave')) return;
  $('gtname').oninput = e => { TOWN_NAME = e.target.value; };
  $('gtsave').onclick = async () => {
    const name = ($('gtname').value || '').trim();
    if (!name) return msg('Type a name first.');
    if (TOWNS.some(t => t.name === name) && !confirm(`Replace the saved town "${name}"?`)) return;
    TOWN_NAME = name;
    const ok = await townSave(name, townData());
    await townList(); msg(ok ? `Saved "${name}".` : 'Could not save.');
  };
  $('gtopen').onclick = async () => { TOWN_OPEN = !TOWN_OPEN; if (TOWN_OPEN) await townList(); gcRender(); };
  el.querySelectorAll('[data-gtl]').forEach(b => b.onclick = async () => {
    const name = TOWNS[+b.dataset.gtl].name, d = await townLoad(name);
    if (!d) return msg('Could not read that town.');
    const w = townApply(d); TOWN_NAME = name; TOWN_OPEN = false; msg(w || `Loaded "${name}".`);
  });
  el.querySelectorAll('[data-gtd]').forEach(b => b.onclick = async () => {
    const name = TOWNS[+b.dataset.gtd].name;
    if (!confirm(`Delete the saved town "${name}"?`)) return;
    await townDelete(name); await townList(); msg(`Deleted "${name}".`);
  });
  if ($('gtexp')) $('gtexp').onclick = async () => { const ok = await API.export_town(($('gtname').value || '').trim() || 'Town', townData()); if (ok) msg('Exported.'); };
  if ($('gtimp')) $('gtimp').onclick = async () => { const d = await API.import_town(); if (!d) return; const w = townApply(d); msg(w || 'Imported. Type a name and press Save to keep it in the list.'); };
}
