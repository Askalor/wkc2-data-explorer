'use strict';
// ======================================================================
// Georama town calculator: the game's town rules and the search for the cheapest town.
// No page code here: the same function runs on the page (georama.js uses these names) and in a background worker
// (georama.js gcWorker), so Calculate never freezes the page. Rules: docs/FORMATS.md, "Georama town stats".
// It reads the loaded game data from the global D.
// ======================================================================
function georamaCalc() {
  const GJOBS = [1, 2, 3, 4, 5, 6];
  const jobStats = j => [3 * j - 2, 3 * j - 1, 3 * j];          // Farmer → Flowers, Cotton, Mushrooms …
  const residentsReal = () => (D.residents || []).map((r, i) => ({...r, i})).filter(r => r.job >= 1 && r.job <= 6);
  const glv = lv => (D.glv || [])[lv - 1] || {poly: 1200 + 200 * (lv - 1)};
  let POLY = null, POLYD = null;
  const polyOf = id => { if (POLYD !== D) { POLY = new Map(); POLYD = D; } let v = POLY.get(id); if (!v) { v = D.items[id]?.poly || [0, 0]; POLY.set(id, v); } return v; };
  const isDlc = id => !!D.packs?.[id];
  // lists made once per loaded data (the calculator asks for them many thousands of times)
  const onceD = f => { let d, v; return () => d === D ? v : (v = f(), d = D, v); };
  const housing = onceD(() => Object.entries(D.items).filter(([, x]) => x.cap).map(([id, x]) => ({id, ...x})));
  const jobParts = onceD(() => Object.entries(D.items).filter(([, x]) => x.dsk?.length).map(([id, x]) => ({id, ...x})));
  const isCoinNeed = r => !!(r.need && /Coin$/.test(D.items[r.need]?.n || '') && D.gprod?.[r.need]?.length);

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
  const PP = {}, pointParts = k => (PP.d === D ? PP : (Object.keys(PP).forEach(x => delete PP[x]), PP.d = D, PP))[k] || (PP[k] = jobParts().filter(pt => pt.dgp?.[0] === k).sort((a, b) => polyOf(a.id)[0] - polyOf(b.id)[0] || a.n.localeCompare(b.n)));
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
  const statues = onceD(() => Object.keys(D.items).filter(isStatue));
  // a statue bonus holds when: N different placed statues of its group, or every statue of its list (EBOOT 0x3ce674)
  const sbOk = (b, st) => { if (!b.grp?.[0]) return (b.st || []).every(id => st.has(String(id))); let n = 0; for (const id of st) if (D.items[id].o === b.grp[0]) n++; return n >= b.grp[1]; };
  // for each bonus type the game keeps the value of the last bonus you qualify for, in table order (EBOOT 0x3ce894);
  // the table lists them from lowest to highest. eff[type] = the bonus that counts.
  const SFX = new Map();
  let SFXD = null;
  function statueEffects(st) {
    if (SFXD !== D) { SFX.clear(); SFXD = D; }
    const key = [...st].sort().join(',');
    let r = SFX.get(key);
    if (!r) { r = statueEffects0(st); if (SFX.size > 5000) SFX.clear(); SFX.set(key, r); }
    return r;
  }
  function statueEffects0(st) {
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
    // statues of each group, cheapest first (a normal one before a DLC one of the same Polyn)
    const SG = new Map(), stsOf = g => SG.get(g) || (SG.set(g, sts.filter(id => D.items[id].o === g).sort((a, c) => polyOf(a)[0] - polyOf(c)[0] || isDlc(a) - isDlc(c))), SG.get(g));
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
          stsOf(b.grp[0]).filter(id => !p.statues.has(id)).slice(0, Math.max(0, b.grp[1] - have)).forEach(id => p.statues.add(id));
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
  const SWAP_TRIES = 400;
  let PROGRESS = null;   // set by the background worker: called with 0…1 while solveTown runs
  const setProgress = f => { PROGRESS = f; };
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
    // progress for the page (0…1): first runs up to 50%, runs for missed goals up to 65%, swaps up to 100%
    let runs = 0;
    const tell = f => { if (PROGRESS) PROGRESS(Math.min(1, f)); };
    for (const seed of seeds) for (const K of [1, 8, 30, 90, 250]) { consider(solveRun(goals, K, seed)); tell(0.5 * ++runs / (seeds.length * 5)); }
    if (deep) {
      const missed = plan => { const st = townStats(plan); return goals.filter(g => st[g.k] < g.t); };
      for (const boost of [4, 30, 1000]) {
        const miss = new Set(missed(best.plan).map(g => g.k));
        if (!miss.size) break;
        const g2 = goals.map(g => miss.has(g.k) ? {...g, w: g.w * boost} : g);
        for (const seed of seeds) for (const K of [8, 30, 90]) consider(solveRun(g2, K, seed));
        tell(0.55 + 0.05 * [4, 30, 1000].indexOf(boost));
      }
      // swaps, within a fixed number of tries (not a time limit, so every device gets the same result)
      let tries = 0;
      for (let pass = 0, again = true; again && pass < 6 && tries < SWAP_TRIES; pass++) {
        again = false;
        for (const cut of planPieces(best.plan)) {
          if (++tries > SWAP_TRIES) break;
          tell(0.65 + 0.35 * tries / SWAP_TRIES);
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

  return {GJOBS, jobStats, residentsReal, glv, polyOf, isDlc, onceD, housing, jobParts, isCoinNeed, PRIO, PW, GC, gcFixed, typeMax, pointParts, gcFill, typePts, housesFor, ownMax, houseStats, isStatue, statues, sbOk, statueEffects, ptsAt, isPointPart, lotCol, lotChances, harvestCopies, gatherCap, reqOk, townStats, houseKinds, sizesOk, planPolyn, polyLimit, resCount, clone, gcGoals, goalScore, goalsMet, solveRun, planScore, scoreBetter, planPieces, SWAP_TRIES, solveTown, setProgress};
}
// eslint-disable-next-line no-var
var {GJOBS, jobStats, residentsReal, glv, polyOf, isDlc, onceD, housing, jobParts, isCoinNeed, PRIO, PW, GC, gcFixed, typeMax, pointParts, gcFill, typePts, housesFor, ownMax, houseStats, isStatue, statues, sbOk, statueEffects, ptsAt, isPointPart, lotCol, lotChances, harvestCopies, gatherCap, reqOk, townStats, houseKinds, sizesOk, planPolyn, polyLimit, resCount, clone, gcGoals, goalScore, goalsMet, solveRun, planScore, scoreBetter, planPieces, SWAP_TRIES, solveTown, setProgress} = georamaCalc();
