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
const housing = () => Object.entries(D.items).filter(([, x]) => x.cap).map(([id, x]) => ({id, ...x}));
const jobParts = () => Object.entries(D.items).filter(([, x]) => x.dsk?.length).map(([id, x]) => ({id, ...x}));
const gcrumbs = (l, h) => crumbs([['Georama', '#/georama'], ...(l ? [[l, h || '']] : [])]);

P.georama = sub => {
  if (sub === 'residents') return P.gResidents();
  if (sub === 'houses') return P.gHouses();
  if (sub === 'jobs') return P.gJobParts();
  if (sub === 'statues') return P.gStatues();
  if (sub === 'stats') return P.gStats();
  gcrumbs();
  return page(`<h1>Georama</h1><p class="lead">Your own town: residents, the parts you place and the stats they give.</p><div class="cards">
    ${card('#/georama/stats', icon('table'), 'Town Stats', 'how the 18 stats are counted')}
    ${card('#/georama/residents', icon('crown'), 'Residents', count(residentsReal().length, 'resident', 'residents'))}
    ${card('#/georama/houses', icon('house'), 'Houses', count(housing().length, 'house', 'houses'))}
    ${card('#/georama/jobs', icon('hammer'), 'Job Parts', count(jobParts().length, 'part', 'parts'))}
    ${card('#/georama/statues', icon('gem'), 'Statue Bonuses', count((D.sbonus || []).length, 'bonus', 'bonuses'))}
    ${card('#/tools/georama', icon('tool'), 'Town Calculator', 'reach the stats you want')}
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
  return page(`<h1>Residents</h1><p class="lead">People you can bring to live in your Georama, with their job and skills (from the game's scout list).</p>` +
    table('gres', [
      {l: 'Name', v: r => r.n, h: r => `<b>${esc(r.n)}</b>`},
      {l: 'Job', v: r => r.job, h: r => esc(GJOB(r.job))},
      {l: 'Skills', s: r => r.sk.map(s => statName(s[0])).join(' '), v: r => r.sk.reduce((a, s) => a + s[1], 0), h: r => skillTxt(r.sk)},
      {l: 'Total', n: 1, v: r => r.sk.reduce((a, s) => a + s[1], 0), h: r => r.sk.reduce((a, s) => a + s[1], 0)},
    ], rs, {ph: 'Filter by name or skill…', sort: 1, filter: {opts: [['', 'All Jobs'], ...GJOBS.map(j => [String(j), GJOB(j)])], fn: (r, f) => r.job === +f}}));
};

P.gHouses = () => {
  gcrumbs('Houses', '#/georama/houses');
  return page(`<h1>Houses</h1><p class="lead">Housing parts and how many residents each can take. The first one to move in is the house's foreman.</p>` +
    table('ghouse', [
      {l: 'House', v: r => r.n, h: r => ilink(r.id)},
      {l: 'Residents', n: 1, v: r => r.cap, h: r => r.cap},
    ], housing(), {ph: 'Filter houses…', sort: 0}));
};

P.gJobParts = () => {
  gcrumbs('Job Parts', '#/georama/jobs');
  return page(`<h1>Job Parts</h1><p class="lead">Parts that raise your town's stats. The first copy adds the values shown; each extra copy of the same part adds 1 to each stat (up to 5 copies).</p>` +
    table('gjob', [
      {l: 'Part', v: r => r.n, h: r => ilink(r.id)},
      {l: 'Job', v: r => GJOB(r.djob), h: r => esc(r.djob ? GJOB(r.djob) : '')},
      {l: 'Stats', s: r => r.dsk.map(s => statName(s[0])).join(' '), v: r => r.dsk.reduce((a, s) => a + s[1], 0), h: r => skillTxt(r.dsk)},
      {l: 'Gathering Point', v: r => r.dgp ? statName(r.dgp[0]) : '', h: r => r.dgp ? `<span class="gt">${statImg(r.dgp[0])}${esc(statName(r.dgp[0]))}</span>` : ''},
    ], jobParts(), {ph: 'Filter parts or stats…', sort: 0, filter: {opts: [['', 'All Jobs'], ...GJOBS.map(j => [String(j), GJOB(j)])], fn: (r, f) => r.djob === +f}}));
};

const statueCat = c => Object.entries(D.items).filter(([, x]) => x.s === 'Statues' && x.o === c);
P.gStatues = () => {
  gcrumbs('Statue Bonuses', '#/georama/statues');
  const need = b => b.st?.length ? `Any of: ${b.st.map(ilink).join(', ')}`
    : b.grp?.[1] ? `${b.grp[1]} statue${b.grp[1] > 1 ? 's' : ''} from the set of ${statueCat(b.grp[0]).slice(0, 4).map(([i]) => ilink(i)).join(', ')}… <span class="sub">(${statueCat(b.grp[0]).length} statues)</span>` : '';
  return page(`<h1>Statue Bonuses</h1><p class="lead">Statues placed in your town give these bonuses ${PROV}.</p>` +
    table('gsb', [
      {l: 'Bonus', v: r => r.t, h: r => esc((r.t || '').replace('{PARAM_VALUE}', r.v))},
      {l: 'Needs', s: r => (r.st || []).map(iname).join(' '), h: need},
    ], D.sbonus || [], {ph: 'Filter bonuses…'}));
};

// ----------------------------------------------------------------------
// Town calculator: pick the stats you want (in order of priority) and it suggests houses and job parts.
// ----------------------------------------------------------------------
const GC = {goals: [[1, 30]], limit: 50, maxRes: 20, maxParts: 10, bonus: [0, 0, 0, 0, 0, 0], result: null};

// stats of a plan: houses [{f: resident, w: [residents]}], parts [{id, n}], bonus per job
function townStats(plan, limit) {
  const st = Array(19).fill(0), add = (k, v) => { st[k] = Math.min(limit, st[k] + v); };
  plan.bonus.forEach((v, j) => { if (v) jobStats(j + 1).forEach(k => add(k, v)); });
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
  return st;
}
// how good a set of stats is for the goals: earlier goals weigh much more
function goalScore(st, goals) {
  let s = 0;
  goals.forEach(([k, t], i) => { s += Math.min(st[k], t) * Math.pow(64, goals.length - i); });
  return s;
}
// small tie-break: a bit more on the goal stats is better than nothing
const extraScore = (st, goals) => goals.reduce((a, [k]) => a + st[k], 0);
function solveTown() {
  const goals = GC.goals.filter(g => g[0] && g[1] > 0), limit = GC.limit;
  const plan = {houses: [], parts: [], bonus: GC.bonus.slice()};
  if (!goals.length) return plan;
  const used = new Set(), caps = [...new Set(housing().map(h => h.cap))].sort((a, b) => b - a);
  let res = 0;
  const score = () => { const st = townStats(plan, limit); return goalScore(st, goals) + extraScore(st, goals) / 1000; };
  const main = () => goalScore(townStats(plan, limit), goals);
  // houses: one at a time, the best same-job group (foreman + workers) for what is still missing
  for (;;) {
    const base = score(), base0 = main();
    let best = null;
    for (const j of GJOBS) {
      const pool = residentsReal().filter(r => r.job === j && !used.has(r.i));
      if (!pool.length) continue;
      const val = r => goalScore(townStats({houses: [{f: r, w: []}], parts: [], bonus: [0, 0, 0, 0, 0, 0]}, 99).map((v, k) => v), goals);
      pool.sort((a, b) => val(b) - val(a));
      for (const cap of caps) {
        if (res + cap > GC.maxRes && res + 1 > GC.maxRes) continue;
        const size = Math.min(cap, GC.maxRes - res, pool.length);
        if (size < 1) continue;
        for (const f of pool.slice(0, 6)) {
          const w = pool.filter(r => r !== f).slice(0, size - 1);
          plan.houses.push({f, w, cap});
          const g = (score() - base) / (1 + w.length), g0 = main() - base0;
          plan.houses.pop();
          if (g0 > 0 && (!best || g > best.g)) best = {g, h: {f, w, cap}};
        }
      }
    }
    if (!best) break;
    plan.houses.push(best.h);
    [best.h.f, ...best.h.w].forEach(r => used.add(r.i));
    res += 1 + best.h.w.length;
    if (res >= GC.maxRes) break;
  }
  // job parts: add the copy that helps most until the limit
  let copies = 0;
  const parts = jobParts();
  while (copies < GC.maxParts) {
    const base = score(), base0 = main();
    let best = null;
    for (const p of parts) {
      const cur = plan.parts.find(x => x.id === p.id);
      if (cur && cur.n >= 5) continue;
      if (cur) cur.n++; else plan.parts.push({id: p.id, n: 1});
      const g = score() - base, g0 = main() - base0;
      if (cur) cur.n--; else plan.parts.pop();
      if (g0 > 0 && (!best || g > best.g)) best = {g, id: p.id};
    }
    if (!best) break;
    const cur = plan.parts.find(x => x.id === best.id);
    if (cur) cur.n++; else plan.parts.push({id: best.id, n: 1});
    copies++;
  }
  // trim: drop houses, workers and part copies that the goals do not need
  const all = () => main();
  const full = all();
  for (let i = plan.houses.length - 1; i >= 0; i--) {
    const h = plan.houses.splice(i, 1)[0];
    if (all() < full) plan.houses.splice(i, 0, h);
  }
  for (const h of plan.houses) for (let i = h.w.length - 1; i >= 0; i--) {
    const w = h.w.splice(i, 1)[0];
    if (all() < full) h.w.splice(i, 0, w);
  }
  for (const p of plan.parts) while (p.n > 0) { p.n--; if (all() < full) { p.n++; break; } }
  plan.parts = plan.parts.filter(p => p.n);
  plan.houses.forEach(h => { h.cap = Math.max(1 + h.w.length, 2); });
  return plan;
}

P.gCalc = () => {
  crumbs([['Tools', '#/'], ['Town Calculator', '#/tools/georama']]);
  setTimeout(gcRender);
  return page(`<h1>Georama Town Calculator</h1><p class="lead">List the stats you want, most important first. The calculator picks residents, houses and job parts to reach them, using the game's own rules (see <a href="#/georama/stats">Town Stats</a>).</p><div id="gcalc"></div>`);
};
const statOpts = sel => Array.from({length: 18}, (_, i) => `<option value="${i + 1}"${sel === i + 1 ? ' selected' : ''}>${esc(statName(i + 1))}</option>`).join('');
function gcRender() {
  const el = document.getElementById('gcalc');
  if (!el) return;
  const r = GC.result, st = r && townStats(r, GC.limit);
  const goals = GC.goals.map(([k, t], i) => `<div class="gcrow">${statImg(k)}<select data-gk="${i}">${statOpts(k)}</select>
      <input type="number" min="1" max="60" value="${t}" data-gt="${i}"><span class="sub">#${i + 1}</span>
      <button class="mini" data-gup="${i}" title="Move up"${i ? '' : ' disabled'}>▲</button><button class="mini" data-gdel="${i}" title="Remove">✕</button></div>`).join('');
  let out = '';
  if (r) {
    const met = GC.goals.filter(([k, t]) => st[k] >= t).length;
    out = `<h3>Result</h3><p>${met} of ${GC.goals.length} goals reached · ${r.houses.reduce((a, h) => a + 1 + h.w.length, 0)} residents in ${r.houses.length} houses · ${r.parts.reduce((a, p) => a + p.n, 0)} job parts</p>` +
      `<div class="gcstats">${Array.from({length: 18}, (_, i) => i + 1).map(k => { const g = GC.goals.find(x => x[0] === k);
        return `<div class="gcs${g ? (st[k] >= g[1] ? ' ok' : ' miss') : ''}">${statImg(k)}<span>${esc(statName(k))}</span><b>${st[k]}${st[k] >= GC.limit ? ' ★' : ''}</b>${g ? `<small>goal ${g[1]}</small>` : ''}</div>`; }).join('')}</div>` +
      `<h3>Houses</h3>` + (r.houses.length ? table('gch', [
        {l: 'House', h: h => `${1 + h.w.length} of ${h.cap} residents`},
        {l: 'Foreman', h: h => `<b>${esc(h.f.n)}</b> <span class="sub">${esc(GJOB(h.f.job))}</span><br>${skillTxt(h.f.sk)}`},
        {l: 'Workers', h: h => h.w.map(w => `<b>${esc(w.n)}</b> <span class="sub">${esc(GJOB(w.job))}</span><br>${skillTxt(w.sk)}`).join('<br>') || '<span class="sub">—</span>'},
      ], r.houses, {search: false}) : '<p class="sub">No houses needed.</p>') +
      `<p class="sub">Any house with room for that many residents works (${housing().filter(h => h.cap === 3).slice(0, 3).map(h => ilink(h.id)).join(', ')}… for 3). Move the foreman in first.</p>` +
      `<h3>Job Parts</h3>` + (r.parts.length ? table('gcp', [
        {l: 'Part', h: p => ilink(p.id)},
        {l: 'Copies', n: 1, v: p => p.n, h: p => p.n},
        {l: 'Stats', h: p => skillTxt(D.items[p.id].dsk)},
      ], r.parts, {search: false}) : '<p class="sub">No job parts needed.</p>');
  }
  el.innerHTML = `<h3>Goals</h3><div class="gcgoals">${goals}</div><button class="btn" id="gcadd">Add Stat</button>
    <h3>Options</h3><div class="gcopt">
      <label>Stat limit <select id="gclim"><option value="50"${GC.limit === 50 ? ' selected' : ''}>50</option><option value="60"${GC.limit === 60 ? ' selected' : ''}>60 (statue bonus)</option></select></label>
      <label>Residents <input type="number" id="gcres" min="1" max="20" value="${GC.maxRes}"></label>
      <label>Job part copies <input type="number" id="gcpar" min="0" max="60" value="${GC.maxParts}"></label>
    </div><div class="gcopt"><span class="sub">Statue job bonuses:</span>${GJOBS.map(j => `<label>${esc(GJOB(j))} +<input type="number" min="0" max="9" value="${GC.bonus[j - 1]}" data-gb="${j - 1}"></label>`).join('')}</div>
    <button class="btn primary" id="gcgo">Calculate</button>${out}`;
  const re = () => { GC.result = null; gcRender(); };
  el.querySelectorAll('[data-gk]').forEach(s => s.onchange = () => { GC.goals[+s.dataset.gk][0] = +s.value; re(); });
  el.querySelectorAll('[data-gt]').forEach(s => s.onchange = () => { GC.goals[+s.dataset.gt][1] = Math.max(1, Math.min(60, +s.value || 1)); });
  el.querySelectorAll('[data-gup]').forEach(b => b.onclick = () => { const i = +b.dataset.gup; [GC.goals[i - 1], GC.goals[i]] = [GC.goals[i], GC.goals[i - 1]]; re(); });
  el.querySelectorAll('[data-gdel]').forEach(b => b.onclick = () => { GC.goals.splice(+b.dataset.gdel, 1); re(); });
  el.querySelectorAll('[data-gb]').forEach(s => s.onchange = () => { GC.bonus[+s.dataset.gb] = Math.max(0, Math.min(9, +s.value || 0)); });
  document.getElementById('gcadd').onclick = () => { const free = Array.from({length: 18}, (_, i) => i + 1).find(k => !GC.goals.some(g => g[0] === k)) || 1; GC.goals.push([free, 30]); re(); };
  document.getElementById('gclim').onchange = e => { GC.limit = +e.target.value; };
  document.getElementById('gcres').onchange = e => { GC.maxRes = Math.max(1, Math.min(20, +e.target.value || 20)); };
  document.getElementById('gcpar').onchange = e => { GC.maxParts = Math.max(0, Math.min(60, +e.target.value || 0)); };
  document.getElementById('gcgo').onclick = () => { GC.result = solveTown(); gcRender(); };
}
