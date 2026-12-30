'use strict';
// ======================================================================
// Damage Optimizer (Tools): the equipment that deals the most damage, against the real enemies of the quests.
// Uses the rules of the Damage Calculator (damage.js; docs/FORMATS.md, section 6b) and never changes what is picked there,
// except through the button that opens a build in it.
// Measure: average damage of one use of a skill = every number of hits that can land × its chance, with criticals and the
// skill's multiplier, averaged over the enemies (every body part of an enemy counts the same).
// ======================================================================
const OP_KEY = 'wkc2.optimizer';
let OPF = '', OP = null, OPR = null, OPJ = 0;      // settings, last result, number of the running search
const OP_CLASSES = [1, 2, 3, 4, 5, 6];
const OP_RES = ['Slash', 'Strike', 'Thrust', 'Fire', 'Water', 'Wind', 'Earth'];
const OP_ATK_EL = ['Fire', 'Water', 'Wind', 'Earth'];

function opLoad() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(OP_KEY + (window.WKVER || '')) || 'null'); } catch (e) { s = null; }
  OP = Object.assign({who: '', bal: 'bal', minDef: 0, minRes: 0, minHp: 0, minMp: 0, apr: 'off', sex: 0, lv: 80, gr: 0, pas: '', src: 'all', cls: [], sk: {}, tm: 'gr', glo: 26, ghi: 26, lo: 70, hi: 90, foe: 'Fire Giant', flv: 0, time: true, el: 'Normal', ws: [], up: 'max', goal: 'items', open: {}, tg: 'any', size: 'large', wk: '', we: '', lose: 5, gap: 0.5, buf: {}}, s || {});
  if (!(OP.v >= 3)) Object.assign(OP, {time: true, src: 'all', ws: []});      // choices saved before: every item of the game is the default
  if (!(OP.v >= 6)) { if (OP.bm !== 'pick') OP.buf = {}; delete OP.bm; }      // no more None / Strongest / Choose: only the table
  if (!(OP.v >= 5)) Object.assign(OP, {tg: 'any', goal: 'items'});      // items first, skills only when asked for
  if (!(OP.v >= 7)) OP.lose = 5;      // Balanced: at most 5% of the damage
  if (!(OP.v >= 8)) Object.assign(OP, {tm: 'gr', gap: 0.5});      // enemies by the GR of the quests, and a pause of 0.5 s
  OP.v = 8;
  if (!OP.ws.length) OP.cls = [];      // no weapon class is picked beforehand (user, 2026-12-26)
}
function opSave() { try { localStorage.setItem(OP_KEY + (window.WKVER || ''), JSON.stringify(OP)); } catch (e) { /* storage not available */ } }

// the calculator's own state is put aside while its functions work on another character
function opWith(state, fn) { const keep = DC; DC = state; try { return fn(); } finally { DC = keep; } }
const opPerson = () => DCI?.people?.[OP.who] || null;
function opState(slots) {
  const g = opPerson(), learned = {};
  const has = OP.pas === 'none' ? new Set() : OP.pas === 'all' || !g?.sk ? null : new Set(g.sk);
  for (const r of D.skills?.list || []) if (r.k === 3 && (has ? has.has(r.x) : skReal(r))) learned[r.c + '|' + r.o] = true;
  const s = {slots: {}, plv: OP.lv, sup: learned, pas: learned, game: g ? {at: OP.who, ...g} : null, shot: null, hpc: null, buf: {}, dbf: {}, twin: false, any: true};
  for (const [k] of DC_SLOTS) s.slots[k] = slots?.[k] || dcEmpty();
  return s;
}

// what the search looks at: the items alone (a plain hit on a neutral enemy) or the items with the skills
const opItems = () => OP.goal !== 'skills', opTg = () => opItems() ? 'plain' : OP.tg;

// ---------- buffs and debuffs ----------
// the calculator's own lists (one skill per status, different statuses add up) and two more: Haste (クロックUP: the turn gauge × (1 − value ÷ 100),
// 0x55db84 → 0x2a2218; animations and casts keep their time) and Evasion Down on the enemy (added to the chance to hit). A buff that is used up
// by one hit (value 5 = 1: Terra Firma, Full Brace) is left out: it does not last through a fight. So are the skills that
// players cannot learn (Inspire, Dark Thrust, Bind Shot…: not in the skill menu, skReal)
const OP_BUFF = {
  ...Object.fromEntries(Object.entries(DC_BUFF).filter(([, d]) => d.el || (d.atk || d.mag || d.hit || d.crit)[0] > 0)),
  '二刀流': {l: 'Twin Blades', ic: '', twin: 1},
  'クロックUP': {l: 'Haste', ic: '', haste: 1},
  ...DC_DEBUFF, '回避率DOWN': {k: 'eva', l: 'Evasion Down', ic: 'eva_down'}};
function opBuffSkills() {
  const g = {};
  for (const x of [...(D.skills?.list || []), ...(D.skills?.knight || []).map(k => ({...k, kn: 1}))]) for (const b of x.bf || []) {
    if (!OP_BUFF[b.j] || x.n === 'reserve' || (!x.kn && !skReal(x)) || b.v[4] === 1 || (x.kn && !DC_DEBUFF[b.j])) continue;
    const l = g[b.j] = g[b.j] || [], n = x.n.replace(/^\+/, '');
    // ally: its text says that it reaches allies; the others work only on who uses them
    if (!l.some(y => y.n === n)) l.push({n, key: x.kn ? 'k|' + x.i : x.c + '|' + x.o, b, c: x.kn ? 0 : x.c, ally: /\b(ally|allies)\b/.test(x.d || '')});
  }
  for (const l of Object.values(g)) l.sort((x, y) => y.b.v[0] - x.b.v[0] || y.b.v[1] - x.b.v[1] || y.b.v[2] - x.b.v[2]);
  return g;
}
const opBufShown = (c, j) => c === 6 || !(OP_BUFF[j].mag || OP_BUFF[j].k === 'mdef');      // magic matters to the Staff only
const opBufOf = () => OP.buf || {};      // the ones picked in the table; nothing picked = no buffs
// what the buffs of a weapon class add up to. Those on the enemy are the same for every class
let OPBC = {};
function opBuffSum(c) {
  if (OPBC[c]) return OPBC[c];
  const g = opBuffSkills(), o = {atk: [], mag: [], own: [], hit: 0, crit: 0, haste: 1, def: [], mdef: [], el: OP_RES.map(() => 0), eva: 0, n: 0, l: [], ela: [0, 0, 0, 0], tw: 0};
  for (const [j, key] of Object.entries(opBufOf())) {
    const x = (g[j] || []).find(y => y.key === key), d = OP_BUFF[j]; if (!x || d.twin && c !== x.c) continue;      // Twin Blades: only with a weapon of its own class
    const v = x.b.v; o.n++; if (d.el) o.ela[['Fire', 'Water', 'Wind', 'Earth'].indexOf(d.el)] += v[0]; if (d.twin) o.tw = v[0]; if (opBufShown(c, j)) o.l.push(x.n);
    if (d.atk) o.atk.push([v[d.atk[1]], v[d.atk[2]] || 0]); if (d.mag) o.mag.push([v[d.mag[1]], v[d.mag[2]] || 0]);
    if (d.own) o.own.push([d.own[0] * v[d.own[1]], d.own[0] * (v[d.own[2]] || 0)]);
    if (d.hit) o.hit += v[d.hit[1]] / 100; if (d.crit) o.crit += v[d.crit[1]] / 100; if (d.haste) o.haste -= v[0] / 100;
    if (j === '命中率UP、回避率DOWN') o.eva -= v[1] / 100;      // the player's own evasion (0x59e810)
    if (d.k === 'eva') o.hit += v[0] / 100; if (d.k === 'def' || d.k === 'mdef') o[d.k].push([v[0], v[1] || 0]);
    if (d.k === 'el') o.el[OP_RES.indexOf(d.e)] += v[0];
  }
  o.haste = Math.max(0, o.haste);
  return OPBC[c] = o;
}
let OPB = null;      // the part on the enemy
const opPct = (l, v) => { const t = Math.trunc(v); return l.reduce((x, [p, f]) => x + Math.trunc(f32(t * f32(p / 100))) + f, 0); };

// ---------- the enemies ----------
// every enemy of a quest once per level and stats table (D.calc.foes), as the calculator's "By Quest"
// Required GR of a quest (quest_summary 307). GR 1 with a high Suggested Level is a quest with no GR of its own, as on the enemy pages
const opGr = Q => Q.gr === 1 && (Q.lv || 0) > 20 ? 0 : Q.gr || 0;
function opFoes() {
  const out = [], seen = new Set(), one = OP.tm === 'one', byGr = OP.tm === 'gr', big = new Map((D.enemies || []).map(e => [e.n, e.size]));
  for (const [n, qs] of Object.entries(D.calc?.foes || {})) {
    if (one && n !== OP.foe) continue;
    // size class of the game (chara_visual 330): 0 small, 1 and 2 large
    if (!one && OP.size !== 'all' && big.get(n) != null && (big.get(n) > 0) !== (OP.size === 'large')) continue;
    for (const [q, by] of Object.entries(qs)) {
      const Q = D.quests?.[q];
      if (!Q || !DC_QUEST_KINDS.has(Q.k)) continue;
      if (byGr && !(opGr(Q) >= OP.glo && opGr(Q) <= OP.ghi)) continue;
      for (const [sk, lvs] of Object.entries(by)) for (const lv of lvs) {
        const key = n + '|' + sk + '|' + lv;
        if (seen.has(key) || (one ? lv !== +OP.flv : !byGr && (lv < OP.lo || lv > OP.hi))) continue;
        seen.add(key);
        const f = dcFoe(sk, lv);
        if (f) f.fam = D.calc.fam?.[n] || 0;
        if (f && (one || opTg() !== 'real' || !DC_ELEM.includes(OP.el) || opWeak(f, OP.el))) out.push({n, lv, sk, ...f});
      }
    }
  }
  return out;
}
const opFoeLevels = n => [...new Set(dcQuests(n).flatMap(x => x.lvs))].sort((a, b) => a - b);
// rows of the averages: one per body part. The first part of an enemy with several is the whole body (its HP), not a place to hit
function opRows(foes) {
  const m = new Map();
  for (const f of foes) {
    const ps = f.parts.length > 1 ? f.parts.slice(1) : f.parts;
    for (const p of ps) {
      const v = [f.VIT - opPct(OPB.def, f.VIT), f.SPR - opPct(OPB.mdef, f.SPR), f.eva, ...OP_RES.map((k, j) => (p[k] || 0) - OPB.el[j]), f.fam], k = v.join();
      const r = m.get(k), w = 1 / ps.length / foes.length;
      if (r) r.w += w; else m.set(k, {v, w});
    }
  }
  return [...m.values()];
}
// ---------- the target ----------
// Neutral Enemy: the enemies keep their VIT, SPR and evasion, but every resistance is 0, so no kind of attack is favoured; the weakness picked
// is then put on. How much a weakness is worth: each enemy weak to it counts with its weakest body part, and the most common value is taken
// (large enemies: 75 for Slash, Strike and Thrust, 50 for the elements)
function opWeakVal(foes, k) {
  const h = new Map();
  for (const f of foes) { const v = Math.min(...(f.parts.length > 1 ? f.parts.slice(1) : f.parts).map(p => p[k] || 0)); if (v < 0) h.set(v, (h.get(v) || 0) + 1); }
  return h.size ? [...h].sort((a, b) => b[1] - a[1])[0][0] : -50;
}
function opNeutral(rows, weak, foes) {
  const add = weak.map(k => [3 + OP_RES.indexOf(k), opWeakVal(foes, k)]), m = new Map();
  for (const r of rows) {
    const v = r.v.map((x, j) => j < 3 || j === 10 ? x : -OPB.el[j - 3]); for (const [j, x] of add) v[j] += x;
    const k = v.join(), o = m.get(k); if (o) o.w += r.w; else m.set(k, {v, w: r.w});
  }
  return [...m.values()];
}
const opIsNeutral = () => OP.tm !== 'one' && opTg() !== 'real';
// Every Weakness: the score is the average over eight neutral enemies, one with no weakness and one weak to each thing, each hit with the
// skill that is best against it. So the armor does not hang on a single skill
const opIsAny = () => OP.tm !== 'one' && opTg() === 'any', opAsked = () => opIsAny() || opItems() ? [] : [OP.wk, OP.we].filter(Boolean);
let OPWV = {};      // how much each weakness is worth among the enemies of this run
function opReady(rows) {
  const R = opCols(rows);
  if (opIsAny()) R.cases = ['', ...OP_RES].map(k => k ? opCols(rows.map(r => { const v = r.v.slice(); v[3 + OP_RES.indexOf(k)] += OPWV[k]; return {v, w: r.w}; })) : opCols(rows));
  return R;
}
// a smaller set with the same spread, for the search: the final numbers use every row
function opSample(rows, n) {
  if (rows.length <= n) return rows;
  const s = [...rows].sort((a, b) => a.v[0] - b.v[0] || a.v[3] - b.v[3]), out = [], step = s.length / n;
  for (let i = 0; i < n; i++) out.push(s[Math.floor((i + 0.5) * step)]);
  const t = out.reduce((x, r) => x + r.w, 0);
  return out.map(r => ({v: r.v, w: r.w / t}));
}
const opCols = rows => ({n: rows.length, w: Float64Array.from(rows, r => r.w), c: Array.from({length: 11}, (_, j) => Float64Array.from(rows, r => r.v[j]))});

// ---------- one skill, made ready for many evaluations ----------
const OP_CH = [1, 1, 2, 6, 24, 120, 720, 5040];
function opSkill(sk) {
  const wt = D.formulas?.wt || [], v = sk.dm.v, ki = v.slice(0, 4).findIndex(x => x), kind = ki < 0 ? 0 : ki, ei = v.slice(4).findIndex(x => x > 0);
  const [k0, k1] = dcMult(sk), h = Math.max(1, sk.dm.h || 1);
  return {sk, mg: !!sk.dm.mg, w: (sk.dm.w || DC_W0).map(n => f32(wt[n] ?? n / 10)), kind, kv: v[kind], ei, ev: ei < 0 ? 0 : v[4 + ei], mv: v[3], p: sk.dm.p,
    r: sk.dm.r, df: !!sk.dm.df, k0, k1, h, holy: sk.i === 0xfdd256c2 || sk.i === 0x64db0778, an: sk.an ? Math.max(sk.an[0] || 0, sk.ov || 0) : 0, ct: sk.ct?.[0] || 0, gx: sk.ct?.[1] || 0, div: sk.c === 8 ? 1 : 0,
    ch: Array.from({length: h}, (_, i) => OP_CH[h] / (OP_CH[i + 1] * OP_CH[h - i - 1])), f0: opLand(k0, h), f1: opLand(k1, h)};
}
// the multiplier of each landed hit when 1, 2 … h of them land, in the game's single floats (as dcHit)
const opLand = (k, h) => h < 2 ? [k] : Array.from({length: h}, (_, i) => i < 1 ? 1 : f32(f32(f32(f32(k - 1) * i) / (h - 1)) + 1));
// Items Only: a plain hit, with no skill. Physical: two hits that count the same, because every weapon has both kinds of skills: one with
// the stat weights of its skills with no element (STR × 0.8 + DEX × 0.3) and one with those of its skills with an element (STR × 0.7 + INT × 0.4), the weapon's own best kind (Slash, Strike or Thrust) and nothing added. Staff: a spell of power 128 with no element
// of its own
const opPlains = c => c === 6 ? [opPlain(6)] : [opPlain(c, false), opPlain(c, true)].map(s => ({...s, n: 0.5}));
function opPlain(c, el = false) {
  const mg = c === 6, wt = D.formulas?.wt || [], n = {}; let w = DC_W0;
  if (!mg) for (const s of opSkillsOf(c)) { const x = s.dm.w; if (!x || s.dm.mg || s.dm.v.slice(4).some(v => v > 0) !== el) continue; const k = x.join(); n[k] = (n[k] || 0) + 1; if (n[k] > (n[w.join()] || 0)) w = x; }
  const m = new Map(), all = opSkillsOf(c).filter(x => x.dm.w || x.dm.mg).filter(x => !!x.dm.mg === mg && (mg || x.dm.v.slice(4).some(v => v > 0) === el)).map(opSkill).filter(q => q.an);
  for (const q of all) { const k = [q.an, q.ct, q.gx, q.div].join(); if (m.has(k)) m.get(k).n += 1 / all.length; else m.set(k, {mg, an: q.an, ct: q.ct, gx: q.gx, div: q.div, n: 1 / all.length}); }
  return {ts: [...m.values()], plain: true, mg, w: mg ? [0, 0, 0, 0, 0, 0] : w.map(v => f32(wt[v] ?? v / 10)), kind: -1, kv: 0, ei: -1, ev: 0, mv: 0, p: mg ? 128 : 0, k0: 1, k1: 1, h: 1, holy: false, an: 0, ct: 0, gx: 0, div: 0, ch: [1], f0: [1], f1: [1], n: 1};
}
// rows that are equal for a kind and an element (enemy VIT, evasion and the sum of the two resistances) are joined once;
// kind 4 = magic: SPR in place of VIT, and no resistance but the element's. fam: the family that makes a difference (Slayer,
// Holy Light), whose enemies are kept apart (is)
function opMerged(R, kind, e, fam = 0) {
  const k = fam * 64 + kind * 8 + e + 1, C = R.m || (R.m = []);
  if (C[k]) return C[k];
  const c = R.c, rk = kind < 3 ? c[3 + kind] : null, re = e >= 0 && e < 4 ? c[6 + e] : null, m = new Map(), st = c[kind === 4 ? 1 : 0];
  for (let i = 0; i < R.n; i++) {
    const z = (rk ? rk[i] : 0) + (re ? re[i] : 0), is = fam && c[10][i] === fam ? 1 : 0, key = st[i] + '|' + c[2][i] + '|' + z + '|' + is, o = m.get(key);
    if (o) o[3] += R.w[i]; else m.set(key, [st[i], c[2][i], z, R.w[i], is]);
  }
  const l = [...m.values()], f = j => Float64Array.from(l, x => x[j]);
  return C[k] = {n: l.length, vit: f(0), eva: f(1), res: f(2), w: f(3), is: f(4)};
}
// average damage of one use. b: {st, atk, mag, hitB, crit, A, pAtk, fs} as dcChar gives them; the same steps as dcHit / dcMagic,
// with the average of the random parts (spread n or n − 1, critical × 1.5, the multiplier between its two values)
// int: another INT to count with in a physical hit (opOne)
function opDmg(b, s, R, int = b.st[2]) {
  const my = 0.2 * b.st[4] + 0.8 * b.st[5];
  let t = 0;
  if (s.mg) {
    const G = D.formulas?.mg; if (!G) return 0;
    const e = s.ei < 0 ? 0 : s.ei, Q = opMerged(R, 4, e, s.holy ? 9 : 0), a = (b.A[3] || 0) + s.mv + (e < 4 ? b.A[4 + e] : 0) + s.ev, M0 = b.mag + b.st[2], M = M0 + opPct(b.bf.mag, M0);
    const one = s.h > 1;
    for (let i = 0; i < Q.n; i++) {
      const m = Math.max(G.mlo, Math.min(G.mhi, f32(f32(a - Q.res[i]) * G.k)));
      let base = s.p; if (!s.holy || Q.is[i]) { const hi = f32(s.p * G.hi), lo = f32(s.p * G.lo); base = f32(f32(M - Q.vit[i]) * G.f + s.p); base = base > hi ? hi : base < lo ? lo : base; }
      const n = Math.max(0, Math.trunc(Math.min(9999, f32(f32(base * m) + base)))), x = f32(n * G.sp), top = n >= 3 && x < 1 ? 2 : x, lo = n - Math.max(0, Math.ceil(top) - 1);
      const ph = Math.max(0, Math.min(1, 0.9 + 0.001 * (my - Q.eva[i]) + b.hitB));
      t += Q.w[i] * ph * (dcTimes(n, one ? 1 : s.k1) + dcTimes(lo, one ? 1 : s.k0)) / 2;
    }
    return t;
  }
  // the attack, in the order and the single floats of the game (dcAtk)
  const w = s.w, S = b.st; let f = f32(int * w[2]);
  f = f32(S[0] * w[0] + f); f = f32(S[4] * w[4] + f); f = f32(S[5] * w[5] + f); f = f32(S[1] * w[1] + f); f = f32(S[3] * w[3] + f);
  const b0 = f32(b.atk + f);
  let at = b0 + b.pAtk; for (const v of b.fs) at += Math.trunc(f32(f32(Math.trunc(b0) * f32(v / 100)) * f32(0.01)));      // Final Stand at full HP: stage 1 of 100
  at = f32(at + opPct(b.bf.atk, b0));
  if (s.df) { const d0 = b.def + S[1]; at = f32(d0 + opPct(b.bf.own, d0)); }      // Shield Splitter: DEF + VIT in place of everything
  const add = s.r && s.r[0] !== 'hit', tw = b.bf.tw, own = (x, y) => { if (!add && !y && !tw) return x; let t = x + (add ? dcOwnAdd(s.r, x, OP_OWN) : 0); if (tw) t += Math.trunc(f32(x * f32(tw / 100))); if (y) t = f32(t + dcSlay(x)); return Math.trunc(t); };
  const kind = s.kind >= 0 ? s.kind : b.A[1] > b.A[0] && b.A[1] >= b.A[2] ? 1 : b.A[2] > b.A[0] ? 2 : 0;
  let e = s.ei; if (e < 0) { let best = 0; for (let j = 0; j < 4; j++) if (b.A[4 + j] > best) { best = b.A[4 + j]; e = j; } }
  const Q = opMerged(R, kind, e, b.kill), n = Q.n, W2 = Q.w, V = Q.vit, E = Q.eva, Z = Q.res;
  const av = b.A[kind] + s.kv + (e >= 0 && e < 4 ? b.A[4 + e] : 0) + s.ev, pc = Math.max(0, Math.min(1, b.crit)), h = s.h;
  const p0 = 0.9 + 0.001 * my + b.hitB + (s.r?.[0] === 'hit' ? s.r[1] / 100 : 0);
  for (let i = 0; i < n; i++) {
    let m = f32(0.01 * (av - Z[i])); if (m > 1) m = 1; else if (m < -0.5) m = -0.5;
    const d = Math.min(9999, f32(f32(at - f32(0.5 * V[i])) * f32(1 + m))); if (d < 1) continue;
    const a1 = Math.trunc(d), c1 = Math.trunc(f32(d * 1.5)), y = Q.is[i], a = own(a1, y), c2 = own(c1, y), al = own(a1 >= 3 ? a1 - 1 : a1, y), cl = own(c1 >= 3 ? c1 - 1 : c1, y);      // each hit is n or n − 1, whole numbers
    let ph = p0 - 0.001 * E[i]; if (ph > 1) ph = 1; else if (ph < 0) ph = 0;
    // L of the h hits land: each is worth its own whole number after the multiplier for L hits
    let q = 0; for (let L = 1; L <= h; L++) {
      if (h > 1 && ph === 1 && L < h) continue;
      const g0 = s.f0[L - 1], g1 = s.f1[L - 1], x = (dcTimes(a, g1) + dcTimes(al, g0)) * (1 - pc) + (dcTimes(c2, g1) + dcTimes(cl, g0)) * pc;
      q += (h === 1 ? ph : s.ch[L - 1] * ph ** L * (1 - ph) ** (h - L)) * L * x / 2;
    }
    t += W2[i] * q;
  }
  return t;
}
// Seconds between two uses. The turn gauge needs the weight of everything worn ÷ 100 (0x3b0fe0: record byte +44; base value 0 for
// people) plus the seconds some spells add (battle_cmd 730) and fills while the skill is being performed (0x29727c lets it run once
// the motion has begun). The next command starts when the motion has ended (0x2605c0), so the longer counts; a spell
// whose effect outlasts the motion holds the next command until it is over (0x26a4d4, `ov` in gamedata.py). Before the motion comes
// the cast, with the gauge held at 0: spells take × 0.8 with a staff (0x5a5818) and less with the Prowess passives (0x55cc28)
const opTurn = (b, x = 0) => Math.max(0.1, (b.g / 100 + x) * b.bf.haste);
const opCast = (b, s) => s.ct * (s.mg ? b.ct[s.div] : 1);
// OP.gap: the player's own pause before each attack (moving, a stagger, choosing), added on top: nobody attacks on the exact frame
// A plain hit (Items Only) stands for every skill of the class: its pace is the mean pace of them (ts: the cast, motion and extra gauge of each, with
// how many skills have them). So a heavier piece costs time only in the skills whose gauge outlasts the motion
const opSecs1 = (b, s) => opCast(b, s) + Math.max(opTurn(b, s.gx), s.an) + (+OP.gap || 0);
function opSecs(b, s) {
  if (!s.ts?.length) return opSecs1(b, s);
  const k = b.g + '|' + b.bf.haste + '|' + OP.gap + '|' + b.ct, m = s.pace || (s.pace = new Map()); let v = m.get(k);
  if (v == null) { v = 1 / s.ts.reduce((t, x) => t + x.n / opSecs1(b, x), 0); m.set(k, v); }
  return v;
}
// The score of a build. Nobody but a mage dresses for INT (user, 2026-12-26), although the skills with an element do use it (INT × 0.4): in a
// physical hit the INT of the equipment counts OP_INT of what it is worth. exact: with all of it, for the numbers shown of one skill
const OP_INT = 0.1;
const opOne = (b, s, R, exact = false) => { const d = opDmg(b, s, R, exact ? b.st[2] : b.int); return OP.time ? d / opSecs(b, s) : d; };
// a score as shown: damage per second with one decimal, or the damage of one use
const opNum = v => OP.time ? dcNum(v, 1) : fmtN(Math.round(v));
// no skill picked: the score is the best skill's (S.best), the one to use again and again. Picked skills count as their average
const opScore1 = (b, S, R, x) => S.best ? S.reduce((t, s) => Math.max(t, opOne(b, s, R, x)), 0) : S.reduce((t, s) => t + s.n * opOne(b, s, R, x), 0);
const opScore = (b, S, R, x = false) => R.cases ? R.cases.reduce((t, c) => t + opScore1(b, S, c, x), 0) / R.cases.length : opScore1(b, S, R, x);
// the skills that can count with this build: the n best ones, or with every weakness the best ones against each
function opTops(b, S, R, n) {
  const top = (X, k) => [...S].map(q => [q, opOne(b, q, X)]).sort((x, y) => y[1] - x[1]).slice(0, k).map(x => x[0]);
  return Object.assign(R.cases ? [...new Set(R.cases.flatMap(c => top(c, n > 1 ? 2 : 1)))] : top(R, n), {best: true});
}
// equal skills (same numbers, another name) are worked out once
function opGroup(sks, best = false) {
  const m = new Map();
  for (const x of sks) {
    const s = opSkill(x), k = JSON.stringify([s.mg, s.w, s.kind, s.kv, s.ei, s.ev, s.mv, s.p, s.k0, s.k1, s.h, s.holy, s.r, s.df, OP.time ? [s.an, s.ct, s.gx, s.div] : 0]);
    if (m.has(k)) m.get(k).n += 1 / sks.length; else m.set(k, {...s, n: 1 / sks.length});
  }
  return Object.assign([...m.values()], {best});
}

// ---------- the pieces ----------
// can this character wear it? The game's check (0x3c4db4, 0x3b90dc): party or avatar mask, level, Guild Rank
function opCan(id) {
  const u = EQ(id)?.u, g = opPerson(), k = PARTY.indexOf(OP.who);
  if (!u) return true;
  if (u[3] > OP.lv || (OP.gr && u[4] > OP.gr)) return false;
  return k >= 0 ? !!(u[0] >> k & 1) : g?.bi != null ? !!(u[1] >> g.bi & 1) : !!(u[1] & (OP.sex ? 170 : 85));
}
// test items a player cannot get: names that start with "?" or "(" and the Debug Sword
const opTest = id => /^[?(]|^Debug /.test(iname(id)) || !iname(id);
const opMax = id => D.enhance?.[id]?.length || 0;
function opPiece(sl) {
  const it = dcItem(sl), e = it.e;
  return {id: sl.id, sl, it, kill: e.s === 'w' ? e.a[4] || 0 : 0, t: e.t, g: e.g || 0, y: e.y || 0, no: e.no || [], st: it.stats.slice(2, 8), atk: it.atk || 0, mag: it.mag || 0, hit: it.hit || 0, crit: it.crit || 0, d: (it.def || 0) + (it.res || 0), def: it.def || 0, res: it.res || 0, hp: it.stats[0] || 0, mp: it.stats[1] || 0,
    A: e.s === 'w' ? [it.kinds[0], it.kinds[2], it.kinds[1], it.kinds[3], it.el[0], it.el[3], it.el[2], it.el[1]].map(v => Math.max(0, Math.min(255, v || 0))) : null, key: sl.own || sl.from ? dcOwnKey(sl.own || sl.from) : ''};
}
// one of the player's copies. Fully Upgraded: the same copy with the levels it still lacks. The levels it has stay, and so does its element (a copy
// keeps one element kind, instance +18, 0x3f3874). Appraised copies stay as they are: whether they can go on was not read
const opGrow = () => OP.src === 'mine' && OP.up !== 'now';
function opOwnPiece(o) {
  const n = opMax(o.id), x = o.x, lv = o.up || 0;
  if (!opGrow() || x?.s || n <= lv) return opPiece(dcOwnSlot(o));
  return opPiece({...dcEmpty(), id: o.id, lv: n, el: x?.n ? DC_ELEM[x.k - 2] || '' : '', elv: x?.n || 0, from: o});
}
// the same weapon (or copy) with e of its levels of an element; null when the copy cannot get there
function opWith2(w, el, e) {
  const o = w.sl.from, n = w.sl.lv;
  if (o) { const x = o.x, has = x?.n || 0; if (e < has || e > has + n - (o.up || 0) || (has && e && el !== DC_ELEM[x.k - 2])) return null; }
  return opPiece({...dcEmpty(), id: w.id, lv: n, el: e ? el : '', elv: e, ...(o ? {from: o} : {})});
}
const opFixed = w => !!w.sl.own;      // a copy taken as it is
// clothes with no DEF, no RES and no stats (Traveler's Robe V, Field Pants…) weigh nothing, so by time alone they would win: left out
const opBare = (p, slot) => slot.startsWith('ar') && !p.d && !p.st.some(x => x > 0);
// every piece for a slot: your copies as they are, or every item of the game at its highest enhancement
function opPieces(slot, src = OP.src) {
  const fit = e => slot === 'w' ? e.s === 'w' : slot === 'sh' ? e.s === 'sh' : slot === 'ac' ? e.s === 'ac' : e.s === 'ar' && e.p === +slot.slice(2);
  if (src === 'mine') return DCI.items.filter(o => EQ(o.id) && fit(EQ(o.id)) && !opTest(o.id) && opCan(o.id)).map(opOwnPiece).filter(p => !opBare(p, slot));
  const seen = new Set(), out = [];
  for (const [id, e] of Object.entries(D.calc?.eq || {})) {
    if (!fit(e) || opTest(id) || !inGame(id) || !opCan(id)) continue;
    const p = opPiece({...dcEmpty(), id, lv: opMax(id)}), k = iname(id) + '|' + JSON.stringify([p.st, p.atk, p.mag, p.hit, p.crit, p.A, p.g, p.d, p.kill]);
    if (!opBare(p, slot) && !seen.has(k)) { seen.add(k); out.push(p); }
  }
  return OP.apr === 'on' && (slot === 'sh' || slot.startsWith('ar')) ? out.concat(opAppraised(fit)) : out;
}
// Balanced: armor with less than half the protection (DEF + RES ÷ 2) of the best piece of its place is not a choice (user, 2026-12-26: boots of DEF 48
// make no sense in the last quests, whatever they deal). The piece's VIT counts as DEF and its SPR as RES, as in opTough (user, 2026-12-29)
const opSolid = p => p.def + p.st[1] + 0.5 * (p.res + p.st[3]);
function opPool(slot) {
  const l = opPieces(slot); if (OP.bal === 'dmg' || !slot.startsWith('ar')) return l;
  const top = l.reduce((t, p) => Math.max(t, opSolid(p)), 0); return l.filter(p => opSolid(p) >= top / 2);
}
// appraised armor and shields of rank G (D.apr, 0x4249ec): DEF, RES and three of the eight stats, each at the middle of its range.
// Every choice of three among STR … DEX is tried; the copy does not have the item's own bonuses. Two pieces with the same ranges
// differ only in DEF, RES and Burden, so the ones that another beats in all three are left out first
function opAppraised(fit) {
  const g = new Map(), out = [];
  for (const [id, roll] of Object.entries(D.apr || {})) {
    const e = EQ(id); if (!e || !fit(e) || opTest(id) || !inGame(id) || !opCan(id)) continue;
    const k = JSON.stringify([roll, e.hit]); if (g.has(k)) g.get(k).push([id, e, roll]); else g.set(k, [[id, e, roll]]);
  }
  const beats = (a, b) => a.d[0] >= b.d[0] && a.d[1] >= b.d[1] && (a.g || 0) <= (b.g || 0);
  for (const l of g.values()) l.forEach(([id, e, [n, v]], i) => {
    if (l.some(([, f], j) => j !== i && beats(f, e) && (j < i || !beats(e, f)))) return;
    const mid = v.map(([a, b]) => Math.round((a + b) / 2)), pick = (from, got) => {
      if (got.length === n) {
        const b = [0, 0, 0, 0, 0, 0, 0, 0]; got.forEach(j => { b[j] = mid[j + 2]; });
        out.push(opPiece({...dcEmpty(), id, lv: 10, own: {id, up: 10, at: '', sn: 'G' + id + got.join(''), apr: got, x: {s: 3, a: mid.slice(0, 2), b, e: [0, 0, 0, 0], c: 0, k: 0, n: 0, d: 1}}}));
      } else for (let j = from; j < 8; j++) pick(j + 1, [...got, j]);
    };
    pick(2, []);
  });
  return out;
}
const opAprTxt = o => o.apr.map(j => BONUS_KEYS[j]).join(', ');
// what of a piece can change the score, for these skills
function opVec(p, S) {
  const v = [], phys = S.some(s => !s.mg), mg = S.some(s => s.mg);
  for (let j = 0; j < 6; j++) if (S.some(s => !s.mg && s.w[j]) || (mg && j === 2)) v.push(p.st[j]);
  v.push(0.2 * p.st[4] + 0.8 * p.st[5], p.hit);
  if (phys) v.push(p.atk, p.crit);
  if (S.some(s => s.df)) v.push(p.def, p.st[1]);
  if (mg) v.push(p.mag);
  if (OP.time) v.push(-p.g);
  return v;
}
// the best set for one weapon. The best skill can change with the armor, so a search from one start can stop at a set that suits the wrong
// skill: each of the best skills is also given its own set to start from, and the sets are compared on every enemy
function opArmorFor(job, pool, R, full, start) {
  const fit = s => opShield(job.w) ? s : {...s, sh: null}, val = s => opScore(opBuild(job.B, job.w, fit(s)), job.S, full);
  if (!job.S.best) return opArmor([job], pool, R, start);
  const b = opBuild(job.B, job.w, fit(start || {})), tops = opTops(b, job.S, R, 6);
  const few = l => ({...job, S: Object.assign(l, {best: true})}), sets = [...(start ? [start] : []), ...tops.map(k => opArmor([few([k])], pool, R, start).set)];
  const top = sets.map(x => ({x, v: val(x)})).sort((x, y) => y.v - x.v)[0], c = opArmor([few([...tops])], pool, R, top.x), v = val(c.set);
  return v > top.v ? {set: c.set, v} : {set: top.x, v: top.v};
}
// How much a build protects against the enemies picked, in points of DEF. A hit takes half of DEF + VIT off the enemy's STR (0x5aabf8), so DEF stops
// at 2 × STR; a spell takes 1.275 × (RES + SPR) off its INT, but never deals less than its power × 1.2 (0x5aba94), so RES stops counting at the
// enemy's INT less a few points (0.157 × the power: 3 for the common spells of power 20). Each enemy counts the same.
// How many of its hits are spells comes from its AI script (D.stagger[name][2], core/think.py `often`): 17.5% for the enemies of 5 battle logs, where
// 18.5% of 2,328 hits were spells (2026-12-30)
let OPT = null;
function opProtReady(foes) {
  // table of the mean of weight × min(x, cap) over the enemies, for every whole x
  const mean = (l, n) => { const t = new Float64Array(n + 1), at = new Float64Array(n + 2); let left = 0; for (const [c, w] of l) { at[Math.max(0, Math.min(n + 1, Math.ceil(c)))] += w; left += w; }
    for (let x = 1; x <= n; x++) { left -= at[x - 1]; t[x] = t[x - 1] + left / l.length; } return t; };
  const mg = foes.map(f => (D.stagger?.[f.n] || [])[2]), ok = mg.filter(x => x != null), av = ok.length ? ok.reduce((a, b) => a + b, 0) / ok.length : 0.175;
  const m = mg.map(x => x ?? av);
  OPT = {d: mean(foes.map((f, i) => [2 * f.STR, 1 - m[i]]), 3000), r: mean(foes.map((f, i) => [f.INT - 3, m[i]]), 3000)};
}
const opProt = (def, res) => { const k = v => Math.max(0, Math.min(3000, Math.round(v))); return OPT.d[k(def)] + 1.275 / 0.5 * OPT.r[k(res)]; };
// of a whole set, for the weapons that share it
const opTough = (jobs, s) => jobs.reduce((t, j) => { const b = opBuild(j.B, j.w, opShield(j.w) ? s : {...s, sh: null}); return t + opProt(b.def + b.st[1], b.res + b.st[3]); }, 0) / jobs.length;
// two accessories that cannot be worn together: the same type, a ring and earrings, a helm and glasses… (item table row 1211). The game only
// asks the one that is put on (0x3b74a0: it takes off the other when its type is in the list of the new one), so both have to shut the other out:
// a Troll Helm and glasses go together when the helm is put on last
const opClash = (a, b) => !!a && !!b && (a.id === b.id || (a.no.includes(b.y) && b.no.includes(a.y)));
// accessories are only compared with others of the same type and the same clashes
function opFrontAc(ps, S, tough = false) {
  const m = new Map();
  for (const p of ps) { const k = p.y + '|' + p.no.join(); if (m.has(k)) m.get(k).push(p); else m.set(k, [p]); }
  return [...m.values()].flatMap(l => opFront(l, S, 1, tough));
}
// leave out what another piece beats in everything. keep: how many pieces must beat it
// tough: a piece also stays when it has more DEF or RES
function opFront(ps, S, keep = 1, tough = false) {
  const L = ps.map(p => ({p, v: tough ? [...opVec(p, S), p.def + p.st[1], p.res + p.st[3], ...(OP.minHp ? [p.hp] : []), ...(OP.minMp ? [p.mp] : [])] : opVec(p, S)})).sort((a, b) => b.p.d - a.p.d), out = [];
  L.forEach((a, i) => {
    let n = 0;
    for (let j = 0; j < L.length && n < keep; j++) {
      if (i === j) continue;
      const b = L[j].v; let ge = true, gt = false;
      for (let x = 0; x < b.length; x++) { if (b[x] < a.v[x]) { ge = false; break; } if (b[x] > a.v[x]) gt = true; }
      if (ge && (gt || j < i)) n++;
    }
    if (n < keep) out.push(a.p);
  });
  return out;
}

// ---------- a character with a set of pieces ----------
function opBase(wt) {
  return opWith(opState(), () => {
    const lv = dcLevelBase(), pas = dcPassives(wt).filter(r => DC.pas[r.key]);
    const less = k => pas.reduce((t, r) => { const m = (r.b.a || '').match(/^−(\d+)% (Elemental|Divine) Magic Casting Time/); return t + (m && m[2] === k ? +m[1] / 100 : 0); }, 0);
    const ct = ['Elemental', 'Divine'].map(k => (wt === 4 || wt === 20 ? 0.8 : 1) * Math.max(0, 1 - less(k)));
    return {ct, bf: opBuffSum(DC_WCLASS[wt]), hp: lv.lvHP + lv.upHP, mp: lv.lvMP + lv.upMP, st: DC_STATS.map(k => lv[k]), pAtk: pas.reduce((t, r) => t + (r.b.pw?.atk || 0), 0), pCrit: pas.reduce((t, r) => t + (r.b.pw?.crit || 0), 0), fs: pas.filter(r => r.b.hp?.k === 'atk').map(r => r.b.hp.v)};
  });
}
function opBuild(B, w, set) {
  const st = B.st.slice(), l = Object.values(set).filter(Boolean); let atk = w.atk, mag = w.mag, hit = w.hit, crit = w.crit, g = w.g, def = 0, res = 0, hp = B.hp + w.hp, mp = B.mp + w.mp;
  for (let j = 0; j < 6; j++) st[j] += w.st[j];
  for (const p of l) { for (let j = 0; j < 6; j++) st[j] += p.st[j]; atk += p.atk; mag += p.mag; hit += p.hit; crit += p.crit; g += p.g; def += p.def; res += p.res; hp += p.hp; mp += p.mp; }
  for (let j = 0; j < 6; j++) st[j] = Math.max(0, st[j]);
  return {st, int: Math.max(0, B.st[2] + OP_INT * (st[2] - B.st[2])), def, res, hp, mp, atk: Math.max(0, atk), mag: Math.max(0, mag), hitB: hit / 100 + B.bf.hit, crit: 0.0078125 + crit / 255 + B.pCrit / 100 + B.bf.crit, A: B.bf.ela.some(v => v) ? w.A.map((v, j) => j > 3 ? v + B.bf.ela[j - 4] : v) : w.A, pAtk: B.pAtk, fs: B.fs, ct: B.ct, bf: B.bf, g, kill: w.kill};
}
const OP_ARMOR = ['sh', 'ar2', 'ar3', 'ar4', 'ar5'];
const opShield = w => DC_SHIELD_TYPES.has(w.t);
// the shared pieces that give the best sum over the weapons. jobs: [{w, B, S, m}] (m: weight of the weapon in the sum)
function opArmor(jobs, pool, R, start) {
  const set = {...(start || {})}, sh = jobs.some(j => opShield(j.w));
  if (!sh) set.sh = null;
  const of = s => jobs.reduce((t, j) => t + j.m * opScore(opBuild(j.B, j.w, opShield(j.w) ? s : {...s, sh: null}), j.S, R), 0);
  let best = of(set);
  for (let pass = 0; pass < 8; pass++) {
    let ch = false;
    for (const k of OP_ARMOR) {
      if (k === 'sh' && !sh) continue;
      let pick = set[k];
      const L = pool[k];
      // armor is never left out: without it the turn gauge is shorter, but nobody fights like that
      if (k.startsWith('ar') && L.length && !set[k]) { set[k] = pick = L[0]; best = of(set); ch = true; }
      for (const p of k.startsWith('ar') && L.length ? L : [null, ...L]) {
        set[k] = p; const v = of(set);
        if (v > best + 1e-9 || (Math.abs(v - best) <= 1e-9 && (p?.d || 0) > (pick?.d || 0))) { if (v > best + 1e-9) ch = true; best = Math.max(best, v); pick = p; }
      }
      set[k] = pick;
    }
    // the accessories are tried in pairs, because one type can shut out another
    let two = [set.ac1 || null, set.ac2 || null];
    const A = [null, ...pool.ac];
    for (let i = 0; i < A.length; i++) for (let j = i; j < A.length; j++) {
      if ((i === j && i) || opClash(A[i], A[j])) continue;
      set.ac1 = A[j]; set.ac2 = A[i]; const v = of(set), d = (A[i]?.d || 0) + (A[j]?.d || 0);
      if (v > best + 1e-9 || (Math.abs(v - best) <= 1e-9 && d > (two[0]?.d || 0) + (two[1]?.d || 0))) { if (v > best + 1e-9) ch = true; best = Math.max(best, v); two = [A[j], A[i]]; }
    }
    [set.ac1, set.ac2] = two;
    if (!ch) break;
  }
  return {set, v: best};
}
// elements the upgrades may use: none for the all-round weapon, one for the weapon against enemies weak to it. One enemy: any
const opEls = () => OP.tm === 'one' ? DC_ELEM : opIsNeutral() ? (OP.we && !opIsAny() && !opItems() ? [OP.we] : []) : OP.el === 'mix' ? DC_ELEM : DC_ELEM.includes(OP.el) ? [OP.el] : [];
// is the enemy weak to the element? The mean of its body parts' resistance is below 0 (the hit formula takes the resistance off the attack)
const opWeak = (f, el) => { const ps = f.parts.length > 1 ? f.parts.slice(1) : f.parts; return ps.reduce((t, p) => t + (p[el] || 0), 0) < 0; };
// other sets of armor and accessories for the same weapons that deal almost the same: every set met while looking for damage plus a growing
// weight on protection; kept are those that no other beats in both damage and protection. Damage is the share of the best set
// need: the DEF and RES of the Status screen (DEF + VIT, RES + SPR), the HP and the MP that the player asks for, which every weapon has to reach
const opNeed = () => [+OP.minDef || 0, +OP.minRes || 0, +OP.minHp || 0, +OP.minMp || 0];
const opWants = need => need.some(v => v), opOwned = b => [b.def + b.st[1], b.res + b.st[3], b.hp, b.mp];
function opShort(jobs, s, need) {
  return Math.max(...jobs.map(j => { const b = opBuild(j.B, j.w, opShield(j.w) ? s : {...s, sh: null}); return opOwned(b).reduce((t, v, i) => t + Math.max(0, need[i] - v), 0); }));
}
function opAlts(jobs, set0, full, rows, need = null) {
  const sh = jobs.some(j => opShield(j.w)), S = Object.assign(jobs.flatMap(j => [...j.S]), {best: false});
  // only the skills that count: with no skill picked, the best one of each weapon
  const J = jobs.map(j => { const b = opBuild(j.B, j.w, opShield(j.w) ? set0 : {...set0, sh: null}); return {...j, S: j.S.best ? opTops(b, j.S, full, 1) : j.S}; });
  const pool = {}; for (const k of [...OP_ARMOR, 'ac']) pool[k] = k === 'sh' && !sh ? [] : k === 'ac' ? opFrontAc(opPieces(k), S, true) : opFront(opPool(k), S, 1, true);
  const share = (l, R) => { const v0 = l.map(j => opScore(opBuild(j.B, j.w, opShield(j.w) ? set0 : {...set0, sh: null}), j.S, R)); return s => l.reduce((t, j, i) => t + opScore(opBuild(j.B, j.w, opShield(j.w) ? s : {...s, sh: null}), j.S, R) / v0[i], 0) / l.length; };
  const quick = share(J, opReady(opSample(rows, 60))), real = share(jobs, full), KS = [...(sh ? ['sh'] : []), 'ar2', 'ar3', 'ar4', 'ar5', 'ac1', 'ac2'];
  const T = s => opTough(jobs, s), met = new Map(), id = s => KS.map(k => s[k] ? s[k].id + '/' + s[k].key : '').join('|');
  let near0 = {m: Infinity, s: null};
  // with a minimum: first a growing price on what was asked, which leads to sets on both sides of it, then, from the best of
  // those that reach it, only sets that reach it (hard)
  const own = s => jobs.reduce((t, j) => { const b = opBuild(j.B, j.w, opShield(j.w) ? s : {...s, sh: null}); return t + opOwned(b).reduce((x, v, i) => x + (need[i] ? v : 0), 0); }, 0) / jobs.length;
  const W = [0, 0.02, 0.05, 0.08, 0.12, 0.18, 0.27, 0.4, 0.6, 1], ranked = () => [...met.values()].sort((a, b) => b.d - a.d);
  for (const [w, hard, from] of need ? [...[0.02, 0.05, 0.08, 0.12, 0.16, 0.2, 0.25, 0.3, 0.36, 0.43, 0.52, 0.65, 0.8, 1.2, 3].map(w => [w, false]), ...[0, 1, 2, 3, 4, 5, 6, 7].map(i => [0, true, i]), ...W.map(w => [w, true, 0])] : W.map(w => [w, true])) {
    const s = {...(from == null ? set0 : ranked()[from * 5]?.set || near0.s || set0)}; let best = -1e9;
    for (let pass = 0; pass < 5; pass++) {
      let ch = false;
      for (const k of KS) {
        const other = k === 'ac1' ? s.ac2 : k === 'ac2' ? s.ac1 : null; let pick = s[k];
        for (const p of pool[k.startsWith('ac') ? 'ac' : k]) {
          if (opClash(p, other)) continue;
          s[k] = p; const d = quick(s), t = T(s), m = need ? opShort(jobs, s, need) : 0, v = hard ? d + w * t / 1000 - m / 50 : d + w * own(s) / 1000;
          if (need ? m <= 0 : d >= 0.87) { const i = id(s); if (!met.has(i)) met.set(i, {set: {...s}, d, t}); } else if (m < near0.m) near0 = {m, s: {...s}};
          if (v > best + 1e-9) { if (best > -1e8) ch = true; best = v; pick = p; }
        }
        s[k] = pick;
      }
      if (!ch) break;
    }
  }
  // two pieces changed at once: one that protects less can be paid for by another that protects more. A pair is only worked out
  // when it reaches the minimum (or, while nothing does, comes closer to it)
  if (need) for (let i = 0; i < 4; i++) {
    let c = ranked()[0], s = {...(c?.set || near0.s || set0)}, bd = c ? c.d : -1, bm = c ? 0 : opShort(jobs, s, need), ch = false;
    for (let x = 0; x < KS.length; x++) for (let y = x + 1; y < KS.length; y++) {
      const a = KS[x], b = KS[y], A = pool[a.startsWith('ac') ? 'ac' : a], Z = pool[b.startsWith('ac') ? 'ac' : b]; let pa = s[a], pb = s[b];
      for (const p of A) for (const q of Z) {
        s[a] = p; s[b] = q; if (opClash(s.ac1, s.ac2)) continue;
        const m = opShort(jobs, s, need); if (m > bm) continue;
        const d = quick(s); if (m < bm || d > bd + 1e-9) { bm = m; bd = d; pa = p; pb = q; ch = true; if (m <= 0) met.set(id(s), {set: {...s}, d, t: T(s)}); else near0 = {m, s: {...s}}; }
      }
      s[a] = pa; s[b] = pb;
    }
    if (!ch) break;
  }
  const front = l => { let top = -1; return l.sort((a, b) => b.d - a.d || b.t - a.t).filter(x => x.t > top && (top = x.t, true)); };
  // the quick figure only sorts out: what is close to the edge is worked out again on every enemy
  const near = [...met.values()].sort((a, b) => b.d - a.d); let top = -1; const keep = [];
  for (const x of near) { if (x.t > top - 12) keep.push(x); top = Math.max(top, x.t); if (keep.length > 400) break; }
  // nothing reaches what was asked: the closest set, marked
  if (need && !met.size) return Object.assign([near0.s || set0].map(x => ({set: x, d: real(x), t: T(x)})), {short: true});
  const first = !need || opShort(jobs, set0, need) <= 0 ? [{set: set0, d: 1, t: T(set0)}] : [];
  return front([...first, ...keep.map(x => ({...x, d: real(x.set)}))]);
}
// the ones to show: within the damage the user accepts to lose, at most six, spread from the most damage to the most protection
function opAltShow(l) {
  const all = l.filter(x => x.d >= l[0].d * (1 - OP.lose / 100) - 1e-9), L = all.slice(0, 1), n = 6;
  // sets within 0.6% of damage of each other are the same in practice: only the one of them that protects the most is shown,
  // and only when it protects at least 2% more than the one before it
  for (let i = 1; i < all.length;) {
    let j = i, best = all[i]; while (j < all.length && all[j].d >= all[i].d - 0.006) { if (all[j].t > best.t) best = all[j]; j++; }
    if (best.t > L[L.length - 1].t * 1.02) L.push(best);
    i = j;
  }
  return L.length <= n ? L : Array.from({length: n}, (_, i) => L[Math.round(i * (L.length - 1) / (n - 1))]);
}
// Balanced: the set of that list that protects the most, so at most OP.lose % of the damage is given up. Most Damage: the first one
const opPick = l => OP.bal === 'dmg' ? 0 : l.length - 1;
// the weapons in the order of what the build shown deals
function opRank(r) {
  if (!r.res || r.shared) return;
  for (const y of r.res[0].list) { const a = opAltShow(y.all); y.b = y.v * a[opPick(a)].d; }
  r.res[0].list.sort((a, b) => !!a.all.short - !!b.all.short || b.b - a.b); r.pick = 0; r.alt = null;
}
// element levels of a weapon of the game: n in all, e of them of an element
function opSplits(w, step) {
  if (opFixed(w)) return [w];
  const n = w.sl.lv, out = [w];
  if (n) for (const el of opEls()) for (let e = step; e <= n; e += step) { const x = opWith2(w, el, e); if (x) out.push(x); }
  return out;
}
const opSkillsOf = c => {
  const wt = +Object.keys(DC_WCLASS).find(t => DC_WCLASS[t] === c);
  return dcSkills(wt).filter(s => c === 6 || !s.dm.mg).filter(s => s.n !== 'reserve');
};
// the marked skills of a class; none marked: the attack skills of the class (Staff: the spells) that need no AC, of which the best counts.
// With time: those whose motion length is known
const opWid = w => w.key || String(w.id);      // which weapon was picked: a copy of the player's or an item of the game
const opPicked = c => (OP.sk[c] || []).length > 0;
function opChosen(c) {
  const all = opSkillsOf(c), on = new Set(OP.sk[c] || []);
  const l = (on.size ? all.filter(s => on.has(s.key)) : all.filter(s => !s.ac && (c === 6 ? s.dm.mg : true)));
  return OP.time ? l.filter(s => s.an) : l;
}

// skills with a rule of their own (dm.r): how they are used here, and the words under their name
const OP_OWN = dcOwn0();
const opOwnTxt = r => !r ? '' : {press: `${OP_OWN.press} Presses`, dist: 'Next to the Enemy', hp: 'At Full HP', hate: `At ${OP_OWN.hate} Hate`, hit: `Hit Chance ${r[1]}%`}[r[0]];
const opTick = () => new Promise(r => setTimeout(r, 0));
// what a result keeps about the run: the enemies and the choices it was made with
const opInfo = (foes, rows, real, full, t0) => ({rowsAll: rows, alt: null, lost: OP.lose, foes: foes.length, names: new Set(foes.map(f => f.n)).size, rows: rows.length, full, ms: Date.now() - t0, el: OP.tm === 'one' || opIsNeutral() ? '' : OP.el, size: OP.tm === 'one' ? 'all' : OP.size, any: opIsAny(), items: opItems(), weak: opIsNeutral() ? opAsked().map(k => [k, -opWeakVal(foes, k)]) : null, real, foesOf: foes, who: OP.who, src: OP.src, up: OP.up, time: OP.time, pick: 0, cls: 0});
// saved: a build put back (opLoadBuild): its own weapons and pieces, with no search
async function opRun(saved = null) {
  const job = ++OPJ, t0 = Date.now(), say = t => { const e = document.getElementById('opmsg'); if (e) e.textContent = t; };
  const stop = () => job !== OPJ;
  OPR = {busy: true}; opRender(); await opTick();
  OPBC = {}; OPB = opBuffSum(OP.cls[0]);
  const foes = opFoes(), real = opRows(foes), rows = opIsNeutral() ? opNeutral(real, opAsked(), foes) : real;
  if (foes.length) opProtReady(foes);
  OPWV = Object.fromEntries(OP_RES.map(k => [k, opWeakVal(foes, k)]));
  const full = opReady(rows), R = opReady(opSample(rows, 120));
  const cls = OP.cls.filter(c => OP_CLASSES.includes(c));
  const fail = t => { OPR = {err: t}; opRender(); };
  if (!saved && !cls.length && !OP.ws.length) return fail('Pick at least one weapon class.');
  if (!foes.length) return fail(!opIsNeutral() && DC_ELEM.includes(OP.el) && OP.tm !== 'one' ? `No enemy weak to ${OP.el} in these quests.` : 'No quest has such an enemy.');
  const weapons = opPieces('w'), P = [], fixed = OP.ws.length ? opPieces('w', 'all') : [], chosen = OP.ws.map(id => fixed.find(w => opWid(w) === id)).filter(Boolean), picks = chosen.length > 0;
  // one entry per weapon class (its best weapon is searched), or per fixed weapon when the user picked some
  const list = saved ? saved.ws.map(x => ({c: DC_WCLASS[x.w.t], W: [x.w]})) : picks ? chosen.map(w => ({c: DC_WCLASS[w.t], W: [w]})) : cls.map(c => ({c, W: weapons.filter(w => DC_WCLASS[w.t] === c)}));
  if (!list.length) return fail('Pick at least one weapon class.');
  for (const {c, W} of list) {
    const S = opItems() ? Object.assign(opPlains(c), {best: false}) : opGroup(opChosen(c), !opPicked(c)), name = opClassName(c);
    if (!S.length) return fail(OP.time ? `No ${name} skill picked has a known animation time.` : `Pick a ${name} skill.`);
    if (!W.length) return fail(OP.src === 'mine' ? `No ${name} weapon that ${OP.who} can equip among your items.` : `No ${name} weapon that ${OP.who} can equip at this level.`);
    P.push({k: P.length, c, S, W});
  }
  const allS = P.flatMap(p => [...p.S]), pool = {};
  for (const k of ['sh', 'ar2', 'ar3', 'ar4', 'ar5', 'ac']) pool[k] = k === 'ac' ? opFrontAc(opPieces(k), allS) : opFront(opPool(k), allS);
  const bases = {}, base = t => bases[t] = bases[t] || opBase(t);
  const mk = (w, S, m = 1) => ({w, S, m, B: base(w.t)});
  if (saved) {
    const jobsOf = (k, w) => ({w, S: P[k].S, m: 1, B: base(w.t)}), set = saved.set, all = [{set, d: 1, t: 0}];
    const val = (p, w) => opScore(opBuild(base(w.t), w, opShield(w) ? set : {...set, sh: null}), p.S, full);
    const ws = saved.ws.map((x, k) => ({k, c: P[k].c, w: x.w, v: val(P[k], x.w), part: x.part || 1}));
    const res = P.map((p, k) => ({k, c: p.c, S: p.S, list: [{w: ws[k].w, set, v: ws[k].v, b: ws[k].v, all}]}));
    OPR = {...opInfo(foes, rows, real, full, t0), res, jobsOf, saved: saved.name, now: P.length > 1 ? null : opNow(P, full, base), shared: P.length > 1 ? {set, ws, all, t: ws.reduce((t, x) => t + x.part, 0) / ws.length} : null};
    return opRender();
  }
  // the best weapons of one class, each with the pieces that suit it
  const solo = async (p, top) => {
    let W = p.W.map(w => ({w, v: opScore(opBuild(base(w.t), w, {}), p.S, R)})).sort((a, b) => b.v - a.v);
    let set = opArmorFor(mk(W[0].w, p.S), pool, R, full).set;
    // the element is chosen on every enemy, not on the sample: which element pays depends on the whole mix of weaknesses
    const val = w => opScore(opBuild(base(w.t), w, opShield(w) ? set : {...set, sh: null}), p.S, full);
    W = W.map(({w}) => opSplits(w, 10).map(x => ({w: x, v: val(x)})).sort((a, b) => b.v - a.v)[0]).sort((a, b) => b.v - a.v).slice(0, top);
    const out = [];
    for (const {w: w0} of W) {
      await opTick(); if (stop()) return null;
      let w = w0, r = opArmorFor(mk(w, p.S), pool, R, full, set);
      for (let i = 0; i < 2; i++) {
        const f = opFine(w, x => opScore(opBuild(base(x.t), x, opShield(x) ? r.set : {...r.set, sh: null}), p.S, full));
        if (f === w) break;
        w = f; r = opArmorFor(mk(w, p.S), pool, R, full, r.set);
      }
      const s = opShield(w) ? r.set : {...r.set, sh: null};
      out.push({w, set: s, v: opScore(opBuild(base(w.t), w, s), p.S, full)});
      say(`${opClassName(p.c)}: ${out.length} of ${W.length} weapons`);
    }
    return out.sort((a, b) => b.v - a.v);
  };
  const res = [];
  for (const p of P) { const l = await solo(p, P.length > 1 ? 3 : 6); if (!l) return; res.push({k: p.k, c: p.c, S: p.S, list: l}); }
  let shared = null;
  if (P.length > 1) {
    // several weapons, the same armor and accessories: each weapon counts as a share of the best it can do alone
    say('Same armor for every weapon…'); await opTick(); if (stop()) return;
    for (const start of res.map(r => r.list[0].set)) {
      // for the search, only the skills that can be the best one of the weapon
      const cur = res.map(r => { const x = r.list[0], b = opBuild(base(x.w.t), x.w, x.set); return {...mk(x.w, r.S.best ? opTops(b, r.S, R, 6) : r.S, 1 / x.v), r}; });
      let a = opArmor(cur, pool, R, start);
      for (let i = 0; i < 3; i++) {
        let ch = false;
        for (const j of cur) {
          const val = w => opScore(opBuild(base(w.t), w, opShield(w) ? a.set : {...a.set, sh: null}), j.S, full);
          let b = [...P[j.r.k].W.map(w => ({w, v: val(w)})).sort((x, y) => y.v - x.v).slice(0, 6).flatMap(x => opSplits(x.w, 10)), j.w].map(w => ({w, v: val(w)})).sort((x, y) => y.v - x.v)[0].w;
          b = opFine(b, val);
          if (val(b) > val(j.w) + 1e-9) { j.w = b; j.B = base(b.t); ch = true; }
        }
        a = opArmor(cur, pool, R, a.set);
        await opTick(); if (stop()) return;
        if (!ch) break;
      }
      const ws = cur.map(j => { const s = opShield(j.w) ? a.set : {...a.set, sh: null}, v = opScore(opBuild(j.B, j.w, s), j.r.S, full); return {k: j.r.k, c: j.r.c, w: j.w, v, part: v / j.r.list[0].v}; });
      const t = ws.reduce((x, y) => x + y.part, 0) / ws.length;
      if (!shared || t > shared.t) shared = {set: a.set, ws, t};
    }
  }
  // the similar builds of what is shown first; a set met there that deals more takes its place
  const jobsOf = (k, w) => ({w, S: P[k].S, m: 1, B: base(w.t)});
  for (const o of shared ? [shared] : res[0].list) {
    say('Similar builds…'); await opTick(); if (stop()) return;
    const jobs = o.ws ? o.ws.map(x => ({...jobsOf(x.k, x.w), ref: x})) : [jobsOf(0, o.w)];
    for (let i = 0; i < 3; i++) {
      o.all = opAlts(jobs, o.set, full, rows); if (o.all[0].d <= 1 + 1e-6) break;
      o.set = o.all[0].set; const val = j => opScore(opBuild(j.B, j.w, opShield(j.w) ? o.set : {...o.set, sh: null}), j.S, full);
      if (o.ws) { for (const j of jobs) { const b = res[j.ref.k].list[0].v; j.ref.v = val(j); j.ref.part = j.ref.v / b; } o.t = o.ws.reduce((x, y) => x + y.part, 0) / o.ws.length; } else o.v = val(jobs[0]);
    }
  }
  const need = opNeed();
  if (opWants(need)) for (const o of shared ? [shared] : res[0].list) {
    await opTick(); if (stop()) return;
    const l = opAlts(o.ws ? o.ws.map(x => jobsOf(x.k, x.w)) : [jobsOf(0, o.w)], o.set, full, rows, need); o.all = l;
  }
  OPR = {...opInfo(foes, rows, real, full, t0), res, shared, jobsOf, now: OP.src === 'mine' ? opNow(P, full, base) : null};
  opRank(OPR);
  opRender();
}
// every element level around a weapon's choice
function opFine(w, val, els = opEls()) {
  if (opFixed(w)) return w;
  const n = w.sl.lv; if (!n) return w;
  let best = w, bv = val(w);
  const all = [...els, ...(w.sl.from?.x?.n ? [DC_ELEM[w.sl.from.x.k - 2]] : [])];
  for (const el of new Set(all)) for (let e = 1; e <= n; e++) { const x = opWith2(w, el, e); if (!x) continue; const v = val(x); if (v > bv + 1e-9) { bv = v; best = x; } }
  const plain = opWith2(w, '', 0); if (plain && val(plain) >= bv) best = plain;
  return best;
}
// what the character wears now, for the comparison
function opNow(P, full, base) {
  const on = DCI.items.filter(o => o.at === OP.who && o.on && EQ(o.id)); if (!on.length) return null;
  const set = {}; let w = null;
  for (const o of on) { const p = opPiece(dcOwnSlot(o)), e = EQ(o.id); if (e.s === 'w') w = p; else set[e.s === 'sh' ? 'sh' : e.s === 'ac' ? (set.ac1 ? 'ac2' : 'ac1') : 'ar' + e.p] = p; }
  const p = w && P.find(x => x.c === DC_WCLASS[w.t]);
  return p ? {c: p.c, w, set, v: opScore(opBuild(base(w.t), w, set), p.S, full)} : null;
}

// ---------- saved builds: the build on the screen and the choices it was made with, kept as the saved towns are ----------
const OPB_LS = 'wkc2.builds', opbApi = () => !!(API && API.list_builds);
const OP_KEEP = ['who', 'sex', 'lv', 'gr', 'pas', 'src', 'cls', 'sk', 'tm', 'glo', 'ghi', 'lo', 'hi', 'foe', 'flv', 'time', 'el', 'up', 'goal', 'tg', 'size', 'wk', 'we', 'lose', 'gap', 'buf', 'bal', 'minDef', 'minRes', 'minHp', 'minMp', 'apr'];
let OPBL = null, OPB_MSG = '', OPB_NAME = '', OPB_OPEN = false, OPB_ASK = false;
const opbAll = () => { try { return JSON.parse(localStorage.getItem(OPB_LS + (window.WKVER || '')) || '{}'); } catch (e) { return {}; } };
const opbPut = m => { try { localStorage.setItem(OPB_LS + (window.WKVER || ''), JSON.stringify(m)); return true; } catch (e) { return false; } };
async function opbList() {
  if (opbApi()) { try { OPBL = await API.list_builds(); } catch (e) { OPBL = []; } }
  else OPBL = Object.entries(opbAll()).map(([name, x]) => ({name, time: x.t || 0})).sort((a, b) => b.time - a.time);
}
const opbSave = (name, d) => opbApi() ? API.save_build(name, d) : opbPut({...opbAll(), [name]: {t: Date.now() / 1000, d}});
const opbLoad = name => opbApi() ? API.load_build(name) : opbAll()[name]?.d || null;
const opbDelete = name => { if (opbApi()) return API.delete_build(name); const m = opbAll(); delete m[name]; return opbPut(m); };
function opbData() {
  const V = opView(), set = {};
  for (const [k, p] of Object.entries(V.full)) if (p) set[k] = p.sl;
  return {v: 1, kind: 'build', game: D.game?.id || '', saved: new Date().toISOString(), opts: Object.fromEntries(OP_KEEP.map(k => [k, OP[k]])),
    ws: OPR.shared ? OPR.shared.ws.map(x => ({sl: x.w.sl, part: x.part * V.d})) : [{sl: V.cur.w.sl}], set};
}
async function opLoadBuild(name, d) {
  if (d?.kind !== 'build' || !Array.isArray(d.ws)) return 'This file is not a saved build.';
  let lost = 0;
  const piece = sl => { if (EQ(sl?.id)) return opPiece({...dcEmpty(), ...sl}); lost++; return null; };
  const ws = d.ws.map(x => ({w: piece(x.sl), part: +x.part || 1})).filter(x => x.w && DC_WCLASS[x.w.t]), set = {sh: null, ac1: null, ac2: null};
  if (!ws.length) return 'The weapon of this build is not in this version of the game.';
  for (const k of [...OP_ARMOR, 'ac1', 'ac2']) if (d.set?.[k]) set[k] = piece(d.set[k]);
  // only choices of the kind this page has
  for (const k of OP_KEEP) if (d.opts?.[k] != null && typeof d.opts[k] === typeof OP[k] && Array.isArray(d.opts[k]) === Array.isArray(OP[k])) OP[k] = d.opts[k];
  OP.ws = []; opDefaults(); opSave();
  await opRun({name, ws, set});
  return lost ? `Loaded, but ${lost} piece${lost > 1 ? 's' : ''} not found in this version of the game ${lost > 1 ? 'were' : 'was'} left out.` : '';
}
function opBuildsHtml() {
  if (OPBL === null) { if (!OPB_ASK) { OPB_ASK = true; opbList().then(() => opRender()); } return ''; }
  const when = t => t ? new Date(t * 1000).toLocaleString() : '', ready = !!OPR?.res;
  return `<div class="dcbox"><div class="dch"><h3>Saved Builds</h3></div><div class="gcopt">
      <label>Name <input type="text" data-opbn maxlength="60" placeholder="My Build" value="${esc(OPB_NAME)}" style="width:180px"></label>
      <button class="btn" data-opbs${ready ? '' : ' disabled title="Find a build first"'}>Save</button>
      <div class="gtdd"><button class="btn" data-opbo aria-expanded="${OPB_OPEN}">Load (${OPBL.length}) <span class="gtcar">▾</span></button>
        ${OPB_OPEN ? `<div class="gtlist">${OPBL.length ? OPBL.map((t, i) => `<div class="gtrow${t.name === OPB_NAME ? ' on' : ''}">
          <button class="gtpick" data-opbl="${i}" title="Load this build"><b>${esc(t.name)}</b><span class="sub">${esc(when(t.time))}</span></button>
          <button class="gx" data-opbd="${i}" aria-label="Delete ${esc(t.name)}" title="Delete"><svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M3 6h18M8 6V4h8v2M6 6l1 14h10l1-14"></path></svg></button></div>`).join('')
          : '<div class="sub gtnone">No saved builds yet. Type a name and press Save.</div>'}</div>` : ''}</div>
      ${opbApi() ? `<button class="btn" data-opbe${ready ? '' : ' disabled title="Find a build first"'}>Export to File</button> <button class="btn" data-opbi>Import from File</button>` : ''}
    </div>${OPB_MSG ? `<p class="sub">${esc(OPB_MSG)}</p>` : ''}</div>`;
}
function opBuildsBind(el) {
  const $ = k => el.querySelector(`[data-opb${k}]`), msg = m => { OPB_MSG = m; opRender(); }, typed = () => ($('n').value || '').trim();
  if (!$('n')) return;
  $('n').oninput = e => { OPB_NAME = e.target.value; };
  $('s').onclick = async () => {
    const name = typed(); if (!name) return msg('Type a name first.');
    if (OPBL.some(t => t.name === name) && !confirm(`Replace the saved build "${name}"?`)) return;
    OPB_NAME = name; const ok = await opbSave(name, opbData()); await opbList(); msg(ok ? `Saved "${name}".` : 'Could not save.');
  };
  $('o').onclick = async () => { OPB_OPEN = !OPB_OPEN; if (OPB_OPEN) await opbList(); opRender(); };
  el.querySelectorAll('[data-opbl]').forEach(b => b.onclick = async () => {
    const name = OPBL[+b.dataset.opbl].name, d = await opbLoad(name); OPB_OPEN = false;
    if (!d) return msg('Could not read that build.');
    OPB_NAME = name; msg(await opLoadBuild(name, d) || `Loaded "${name}".`);
  });
  el.querySelectorAll('[data-opbd]').forEach(b => b.onclick = async () => {
    const name = OPBL[+b.dataset.opbd].name; if (!confirm(`Delete the saved build "${name}"?`)) return;
    await opbDelete(name); await opbList(); msg(`Deleted "${name}".`);
  });
  if ($('e')) $('e').onclick = async () => { if (await API.export_build(typed() || 'Build', opbData())) msg('Exported.'); };
  if ($('i')) $('i').onclick = async () => { const d = await API.import_build(); if (d) msg(await opLoadBuild('', d) || 'Imported. Type a name and press Save to keep it in the list.'); };
}

// ---------- the page ----------
const opClassName = c => (D.skills?.classes?.find(x => x.id === c)?.n || '').replace(/ Skills?$/, '');
P.optimizer = () => {
  crumbs([['Tools', '#/'], ['Damage Optimizer', '#/tools/optimizer']]);
  if (!DC) dcLoad();
  dcInvLoad(); if (!OP) opLoad();
  setTimeout(async () => { if (OP.who) opRender(); await dcInvRead(); if (document.getElementById('dopt') && !OPR?.busy) opRender(); }, 0);
  return page(`<h1>Damage Optimizer</h1><p class="lead">Finds the weapon, upgrades, armor and accessories that deal the most damage to the real enemies of the quests. Every rule is the one of the <a href="#/tools/damage">Damage Calculator</a>.</p><div id="dopt"></div>`);
};
function opDefaults() {
  const ppl = Object.keys(DCI.people || {});
  if (!OP.who) { OP.who = ppl.includes('Avatar') || !ppl.length ? 'Avatar' : ppl[0]; const g = opPerson(); if (g) OP.lv = g.lv; }
  if (!DCI.items.length) OP.src = 'all';
  if (!(D.skills?.list || []).some(x => x.an)) OP.time = false;      // no animation lengths in the loaded files
  if (!OP.pas) OP.pas = opPerson()?.sk ? 'game' : 'all';
  if (OP.pas === 'game' && !opPerson()?.sk) OP.pas = 'all';
  if (OP.tm === 'one') { const l = opFoeLevels(OP.foe); if (l.length && !l.includes(+OP.flv)) OP.flv = l[l.length - 1]; }
}
const opBurden = g => g / 100 >= 3.3 ? 'Heavy' : g / 100 <= 1.6 ? 'Light' : 'Medium';      // 0x5f92b4: 3.3 and 1.6 seconds
const opName = p => esc(iname(p.id) + (p.sl.own ? dcMark(p.sl) : p.sl.lv ? `+${p.sl.lv}` : '')) + (p.sl.from && (p.sl.from.up || 0) < p.sl.lv ? ` <small class="opnowlv">now +${p.sl.from.up || 0}</small>` : '');
const opUp = p => p.sl.own || !p.sl.lv ? '' : p.sl.el ? `${p.sl.elv} ${p.sl.el}${p.sl.lv - p.sl.elv ? ` + ${p.sl.lv - p.sl.elv} Normal` : ''}` : `${p.sl.lv} Normal`;
function opPieceHtml(label, p, k, other) {
  const sw = k ? `<button class="opchg" data-opsw="${k}" aria-expanded="${OPR.open === k}">Change <span>▾</span></button>` : '';
  if (!p) return `<div class="dceq none"><div class="dceq-h"><span>${label}</span>${sw}</div><span class="sub">${OP.src === 'mine' ? 'None Among Your Items' : 'Nothing Adds Damage'}</span></div>`;
  const last = other && other.no.includes(p.y), F = OPR.foesOf || [], kills = p.kill && F.length ? F.filter(f => f.fam === p.kill).length / F.length : null;
  const u = EQ(p.id).u || [], up = opUp(p), of = p.sl.own || p.sl.from, where = of && !of.apr && of.at !== OP.who ? of.at : '';
  return `<div class="dceq${k && OPR.swap?.[k] ? ' opnew' : ''}"><div class="dceq-h"><span>${label}</span>${sw}</div><a class="dcpb" href="#/item/${p.id}">${iimg(p.id)}<b>${opName(p)}</b></a>
    ${p.A && up ? `<div class="opup">${p.sl.el && D.icons?.[DC_ELEM_IC[p.sl.el]] ? `<img src="${D.icons[DC_ELEM_IC[p.sl.el]]}" alt="">` : ''}Upgrades: <b>${esc(up)}</b></div>` : ''}
    ${of?.apr ? `<div class="opup" title="The appraiser draws three of the eight stats at random. The numbers are the middle of what each can be.">Appraised With: <b>${esc(opAprTxt(of))}</b></div>` : ''}<div class="dcsum sub">${esc(dcSum(p.it))}</div>
    ${where || u[2] || last || kills != null ? `<div class="dceq-x">${last ? `<span class="pill" title="The other one takes it off when it is put on after it">Put On Last</span>` : ''}${kills != null ? `<span class="pill">Slayer: ${dcNum(kills * 100, 0)}% of the Enemies Picked</span>` : ''}${where ? `<span class="pill">In: ${esc(where)}</span>` : ''}${u[2] ? `<span class="pill" title="Likely: this item asks for the skill class to be mastered">Needs ${esc(opClassName(u[2]))} Mastered</span>` : ''}</div>` : ''}</div>`;
}
const opSetHtml = (w, set) => `<div class="dceqs">${w ? opPieceHtml('Weapon', w) : ''}${DC_SLOTS.slice(1).filter(([k]) => k !== 'sh' || set.sh).map(([k, l]) => opPieceHtml(l, set[k], k, {ac1: set.ac2, ac2: set.ac1}[k]) + (OPR.open === k ? opSwapHtml(k, l) : '')).join('')}</div>`;
// what every weapon of the view does with a set, as a share of what it does with another one
function opShare(V, a, b) {
  const l = OPR.shared ? OPR.shared.ws : [{k: 0, w: V.cur.w}], v = (x, s) => { const j = OPR.jobsOf(x.k, x.w); return opScore(opBuild(j.B, x.w, opShield(x.w) ? s : {...s, sh: null}), j.S, OPR.full); };
  return l.reduce((t, x) => t + v(x, a) / v(x, b), 0) / l.length;
}
// other pieces for one place of the build, the rest as it is: the piece worn and eight more. Accessories: the ones that deal the most. Armor and
// shields: by damage and protection together (1% of the damage counts as 1% of the build's protection, opTough; Most Damage: a tenth of it),
// at most OP.lose % less damage, and one piece of each kind (the stats it raises, heavy or light on protection), so that five boots with the
// same INT do not hide the ones with STR or DEX. The one that deals the most is always there
function opSwaps(V, k) {
  const ac = k.startsWith('ac'), other = k === 'ac1' ? V.full.ac2 : k === 'ac2' ? V.full.ac1 : null, now = V.full[k], need = opNeed(), jobs = (OPR.shared ? OPR.shared.ws : [{k: 0, w: V.cur.w}]).map(x => OPR.jobsOf(x.k, x.w));
  const low = opWants(need) && !V.at.all.short, seen = new Set([now?.id]), out = [];
  const l = opPool(ac ? 'ac' : k).filter(p => !(ac && opClash(p, other))).map(p => ({p, d: opShare(V, {...V.full, [k]: p}, V.full), t: opTough(jobs, {...V.full, [k]: p})})).sort((a, b) => Math.abs(b.d - a.d) > 1e-6 ? b.d - a.d : b.t - a.t);
  if (ac) for (const x of l) { if (seen.has(x.p.id) || low && opShort(jobs, {...V.full, [k]: x.p}, need) > 0) continue; seen.add(x.p.id); out.push(x); if (out.length === 8) break; }
  else {
    const t0 = opTough(jobs, V.full) || 1, own = p => p ? opSolid(p) : 0, w = OP.bal === 'dmg' ? 0.1 : 1, mage = jobs.some(j => j.S.some(s => s.mg));
    const ok = l.filter(x => x.d >= 1 - OP.lose / 100 && !seen.has(x.p.id)).map(x => ({...x, u: x.d - 1 + w * (x.t - t0) / t0})), kinds = new Set();
    for (const x of [...ok.slice(0, 1), ...ok.slice(1).sort((a, b) => b.u - a.u)]) {
      if (!mage && x.p.st[2] > 0 && x.p.st[2] >= Math.max(...x.p.st)) continue;      // pieces made for INT: only for a mage
      const kind = x.p.st.map(v => v > 0 ? 1 : 0).join('') + (own(x.p) > 0.6 * own(now) ? 'h' : 'l');
      if (kinds.has(kind) || seen.has(x.p.id) || low && opShort(jobs, {...V.full, [k]: x.p}, need) > 0) continue;
      kinds.add(kind); seen.add(x.p.id); out.push(x); if (out.length === 8) break;
    }
    out.sort((a, b) => b.d - a.d);
  }
  return [...(now ? [{p: now, d: 1, on: true}] : []), ...out];
}
// what the player gains and loses with the piece q in the place of p
const opGuard = p => [p?.it.e.d?.[2] || 0, p?.it.e.s === 'sh' ? p.it.e.d[3] || 0 : 0];      // block chance and, shields only, damage blocked (row 1311)
function opDiff(p, q) {
  const v = x => x ? [x.hp, x.mp, ...x.st, x.def, x.res, ...(x.it.eld || [0, 0, 0, 0]), x.atk, x.mag, x.hit, x.crit / 255 * 100, ...opGuard(x)] : [], a = v(p), b = v(q);
  const n = ['HP', 'MP', ...OP_ST, 'DEF', 'RES', ...DC_ELEM, 'ATK', 'MAG ATK', '% Hit', '% Critical', '% Block', '% Damage Blocked'];
  const g = OP.time ? ((q?.g || 0) - (p?.g || 0)) / 100 : 0;      // the turn gauge: seconds of Burden (0x3b0fe0)
  return n.map((s, i) => { const d = (b[i] || 0) - (a[i] || 0); return Math.abs(d) < 0.005 ? '' : `<span class="${d > 0 ? 'up' : 'dn'}">${d > 0 ? '+' : '−'}${dcNum(Math.abs(d), 2)}${s[0] === '%' ? '' : ' '}${s}</span>`; }).join('') + (g ? `<span class="${g < 0 ? 'up' : 'dn'}">${g > 0 ? '+' : '−'}${dcNum(Math.abs(g), 2)} s Turn Gauge</span>` : '');
}
function opSwapHtml(k, label) {
  OPR.swaps = opSwaps(opView(), k);
  const pc = d => Math.abs(d - 1) < 5e-5 ? 'Same' : `${d > 1 ? '+' : '−'}${dcNum(Math.abs(d - 1) * 100, 2)}%`;
  return `<div class="opsw"><div class="opws">${OPR.swaps.map((x, i) => `<button data-opsp="${i}"${x.on ? ' class="on"' : ''}>${iimg(x.p.id)}<span><b>${opName(x.p)}</b><small>${esc(dcSum(x.p.it))}</small>${x.on ? '' : `<span class="opdf">${opDiff(OPR.swaps[0].on ? OPR.swaps[0].p : null, x.p)}</span>`}</span><em class="${x.on ? '' : x.d > 1 + 5e-5 ? 'up' : x.d < 1 - 5e-5 ? 'dn' : ''}">${x.on ? 'Worn' : pc(x.d)}</em></button>`).join('')}</div></div>`;
}
// the skills of a build, one by one
function opSkillRows(c, w, set) {
  const b = opBuild(opBase(w.t), w, set), T = OPR.time, turn = opTurn(b);
  const l = opSkillsOf(c).map(x => { const s = opSkill(x), d = opDmg(b, s, OPR.full); return {x, s, d, cast: opCast(b, s), wait: opTurn(b, s.gx), sec: s.an ? opSecs(b, s) : 0}; });
  l.sort((p, q) => T ? (q.sec ? q.d / q.sec : 0) - (p.sec ? p.d / p.sec : 0) || q.d - p.d : q.d - p.d);
  const ok = new Set(opChosen(c).map(s => s.key)), on = opPicked(c) ? ok : new Set(l.filter(r => ok.has(r.x.key)).slice(0, 1).map(r => r.x.key));
  const time = l.some(r => r.s.an), cast = l.some(r => r.cast);
  return {b, turn, top: l.find(r => on.has(r.x.key)), html: `<table class="t opsk"><thead><tr><th>Skill</th><th class="num">Average Damage</th>${time ? `${cast ? '<th class="num">Cast</th>' : ''}<th class="num" title="Until the skill is over. Some spells last longer than the character's own motion">Animation</th><th class="num" title="Fills during the animation, so only the longer of the two counts">Turn Gauge</th>${+OP.gap ? '<th class="num">Pause</th>' : ''}<th class="num">Time per Use</th><th class="num">DPS</th>` : ''}</tr></thead><tbody>
    ${l.map(r => `<tr class="${OPR.items || on.has(r.x.key) ? '' : 'off'}"><td>${skIco(r.x)} ${esc(r.x.n.replace(/^\+/, ''))} ${dcVals(r.x)}<small class="opw">${opScales(r.s)}${r.x.dm.r ? ' · ' + opOwnTxt(r.x.dm.r) : ''}</small></td><td class="num"><b>${fmtN(Math.round(r.d))}</b></td>${time ? (r.s.an ? `${cast ? `<td class="num">${r.cast ? r.cast.toFixed(2) + ' s' : '–'}</td>` : ''}<td class="num${r.s.an > r.wait ? '' : ' opno'}">${r.s.an.toFixed(2)} s</td><td class="num${r.s.an > r.wait ? ' opno' : ''}">${r.wait.toFixed(2)} s</td>${+OP.gap ? `<td class="num">${(+OP.gap).toFixed(2)} s</td>` : ''}<td class="num">${r.sec.toFixed(2)} s</td><td class="num"><b>${dcNum(r.d / r.sec, 1)}</b></td>` : `<td class="num sub" colspan="${3 + (cast ? 1 : 0) + 1 + (+OP.gap ? 1 : 0)}" title="A dash: its time depends on how far the enemy is">Not Worked Out</td>`) : ''}</tr>`).join('')}</tbody></table>`};
}
// what the build ends up with: the character's stats with everything worn, ATK, hit and critical chance, and what +10 of each stat would add
const OP_ST = ['STR', 'VIT', 'INT', 'SPR', 'AGI', 'DEX'];
const opHitC = (b, R) => { const e = 0.2 * b.st[4] + 0.8 * b.st[5]; let t = 0; for (let i = 0; i < R.n; i++) t += R.w[i] * Math.max(0, Math.min(1, 0.9 + 0.001 * (e - R.c[2][i]) + b.hitB)); return t; };
const opScales = s => s.df ? 'DEF ×1 · VIT ×1' : s.mg ? (s.holy ? '' : 'INT ×1 · MAG ATK') : s.w.map((v, j) => v > 0.001 ? `${OP_ST[j]} ×${dcNum(v, 1)}` : '').filter(Boolean).join(' · ');
// the player against the attacks of these enemies: dodge = 1 − the enemy's hit chance (0x5ab034; enemies have no hit bonus), then block when the
// hit lands (0x5abe1c): 0.05^(1 − (evasion − hit) ÷ 200) + the equipment and, with a shield, Shield Prowess (values add up, 0x42c5d8)
function opDodge(b, set) {
  const eva = 0.8 * b.st[4] + 0.2 * b.st[5], on = opState().pas, l = OPR.foesOf || [], cut = x => Math.max(0, Math.min(1, x)); let g = Object.values(set).reduce((t, p) => t + opGuard(p)[0], 0), d = 0, k = 0;
  if (set.sh) for (const n of new Set((D.skills?.list || []).filter(r => on[r.c + '|' + r.o]).map(r => r.b?.a))) g += +(/^\+(\d+)% Guard Chance/.exec(n || '')?.[1] || 0);
  for (const f of l) { const e = 0.2 * f.AGI + 0.8 * f.DEX; d += 1 - cut(0.9 + 0.001 * (e - eva) - b.bf.eva); k += cut(0.05 ** (1 - (eva - e) / 200) + g / 100); }
  return l.length ? [d / l.length, k / l.length] : [0, 0];
}
function opStatsHtml(t) {
  const {b, top} = t, plain = OPR.items; if (!top && !plain) return '';
  const S = plain ? opPlains(DC_WCLASS[OPR.wt]) : [{...top.s, n: 1}], s = S[0], who = plain ? 'a plain hit' : top.x.n.replace(/^\+/, ''), F = OPR.full, dm = x => S.reduce((t, q) => t + q.n * opDmg(x, q, F), 0), v0 = dm(b);
  const up = OP_ST.map((n, j) => { const st = b.st.slice(); st[j] += 10; return [n, v0 ? dm({...b, st}) / v0 - 1 : 0, j]; });
  const most = Math.max(...up.map(u => u[1]));
  const V = opView(), B = opBase(V.cur.w.t), all = k => fmtN(Math.max(1, Math.trunc(B[k] + V.cur.w[k] + Object.values(V.set).reduce((t, p) => t + (p?.[k] || 0), 0)))), [dodge, block] = opDodge(b, V.set);
  const tile = (n, v, x, c = '') => `<div class="${c}"><small>${n}</small><b>${v}</b>${x ? `<em>${x}</em>` : ''}</div>`;
  return opBox('stats', 'Stats With This Build', true, `<div class="opst">${tile('Hit Chance', dcNum(opHitC(b, F) * 100, 1) + '%', '', 'k')}${s.mg ? tile('MAG ATK', fmtN(Math.round(b.mag)), '', 'k') : tile('Critical Chance', dcNum(Math.min(1, b.crit) * 100, 1) + '%', '', 'k') + tile('ATK', fmtN(Math.round(b.atk)), b.bf.atk.length ? 'Buffed' : '', 'k')}
    ${tile('DEF', fmtN(b.def + b.st[1]), '', 'k')}${tile('RES', fmtN(b.res + b.st[3]), '', 'k')}${tile('Evasion', dcNum(dodge * 100, 1) + '%', '', 'k')}${tile('Block', dcNum(block * 100, 1) + '%', '', 'k')}
    ${tile('HP', all('hp'))}${tile('MP', all('mp'))}
    ${up.map(([n, g, j]) => tile(n, fmtN(b.st[j]), g > 0.00005 ? `+${dcNum(g * 100, 2)}%` : '', g === most && g > 0 ? 'm' : '')).join('')}</div>`, `For ${esc(who)}${opScales(s) ? `: ${S.map(opScales).join(' and ')}` : ''}`, `Your stats with everything worn. The green figure is how much more ${who} would deal with 10 more points of that stat: the points of its own formula plus, for AGI and DEX, the hit chance. Hit Chance: 90% + 0.1% × (0.2 AGI + 0.8 DEX − enemy evasion) + the hit rate of the equipment, averaged over these enemies. Evasion: 100% less the chance of these enemies to hit you. Block: how often a hit that lands is blocked (AGI and DEX against the enemy, plus the equipment; critical hits and spells cannot be blocked).`);
}
// passives not learned yet that would raise the score of this build
function opLearn(r, w, set) {
  if (OP.pas === 'all') return '';
  const B = opBase(w.t), S = r.S, v0 = opScore(opBuild(B, w, set), S, OPR.full), st = opState().sup, out = [];
  const pw = opWith(opState(), () => dcPassives(w.t)), seen = new Set();
  for (const x of D.skills?.list || []) {
    const key = x.c + '|' + x.o; if (x.k !== 3 || !skReal(x) || st[key] || !x.b || x.n === 'reserve' || seen.has(key)) continue; seen.add(key);
    const b = {...B, st: B.st.slice(), fs: B.fs.slice()}, m = (x.b.a || '').match(DC_STAT_UP), p = pw.find(y => y.key === key);
    if (m) b.st[DC_STATS.indexOf(m[2])] += +m[1]; else if (p?.b.pw) { b.pAtk += p.b.pw.atk; b.pCrit += p.b.pw.crit; } else if (p?.b.hp?.k === 'atk') b.fs.push(p.b.hp.v); else continue;
    const g = opScore(opBuild(b, w, set), S, OPR.full) / v0 - 1;
    if (g > 0.0005) out.push([x, g]);
  }
  out.sort((a, b) => b[1] - a[1]);
  return out.length ? opBox('learn', 'Passives Still to Learn', false, `<div class="oplearn">${out.slice(0, 12).map(([x, g]) => `<span class="pill">${esc(x.n.replace(/\(Lv\. (\d+)\)/, '$1'))} <small>${esc(opClassName(x.c))}</small> <b>+${dcNum(g * 100, 1)}%</b></span>`).join('')}</div>`, `${out.length}`, 'Passives this character has not learned that raise the damage of this build. They always add up, so every one of them helps.') : '';
}
// what is on the screen: the weapon, its other sets and the set picked among them
function opView() {
  const r = OPR, sh = r.shared, cur = sh ? sh.ws.find(x => x.k === r.cls) || sh.ws[0] : r.res[0].list[r.pick] || r.res[0].list[0], at = sh || cur;
  const alts = opAltShow(at.all); if (r.alt == null || r.alt >= alts.length) r.alt = opPick(alts);
  // full: the set shown, with the pieces the player changed; d: its share of the most damage
  const sw = r.swap && Object.keys(r.swap).length, full = sw ? {...alts[r.alt].set, ...r.swap} : alts[r.alt].set, V = {cur, alts, at, weak: at.weak, full, d: alts[r.alt].d, set: opShield(cur.w) ? full : {...full, sh: null}};
  if (sw) V.d *= opShare(V, full, alts[r.alt].set);
  return V;
}
// a section that closes to one line; the player's choice is kept. sum = what it holds, shown while closed
const opOpen = (k, d) => OP.open[k] ?? d;
const opBox = (k, title, d, body, sum = '', tip = '', cls = '') => `<details class="dcbox opfold ${cls}" data-opf="${k}"${opOpen(k, d) ? ' open' : ''} data-d="${+d}"><summary><h3>${title}</h3>${tip ? dcTip(tip) : ''}<span class="sub">${sum}</span></summary>${body}</details>`;
function opAltHtml(V) {
  if (OPR.saved != null) return '';      // a saved build is shown as it is
  const seg = [1, 2, 5, 10].map(n => `<button data-opl="${n}"${OP.lose === n ? ' class="on"' : ''}>${n}%</button>`).join('');
  const B = opBase(V.cur.w.t), KS = DC_SLOTS.slice(1).map(x => x[0]), same = (a, b) => a?.id === b?.id && a?.key === b?.key;
  const row = (x, i) => {
    const set = opShield(V.cur.w) ? x.set : {...x.set, sh: null}, b = opBuild(B, V.cur.w, set), l = Object.values(set).filter(Boolean), sum = k => l.reduce((t, p) => t + p[k], 0), all = k => fmtN(Math.max(1, Math.trunc(B[k] + V.cur.w[k] + sum(k))));
    const diff = KS.filter(k => set[k] && !(k.startsWith('ac') ? ['ac1', 'ac2'].some(q => same(set[k], V.full[q])) : same(set[k], V.full[k])));      // against the set shown above
    return `<tr data-opa="${i}"${i === OPR.alt && !Object.keys(OPR.swap || {}).length ? ' class="on"' : ''}><td><b>${x.d < 1 - 5e-4 ? '−' + dcNum((1 - x.d) * 100, 1) + '%' : 'Most Damage'}</b></td><td class="num">${fmtN(sum('def') + b.st[1])}</td><td class="num">${fmtN(sum('res') + b.st[3])}</td><td class="num">${all('hp')}</td><td class="num">${all('mp')}</td><td class="num">${b.st[0]}</td><td class="num">${b.st[5]}</td><td class="num">${dcNum(opHitC(b, OPR.full) * 100, 1)}%</td><td>${opBurden(b.g)}</td><td class="sub">${i === OPR.alt && !Object.keys(OPR.swap || {}).length ? '<b>Shown Above</b>' : diff.map(k => opName(set[k])).join(', ') || 'Same Pieces'}</td></tr>`;
  };
  return opBox('alt', 'Similar Builds', true, `<div class="opl"><span>Damage you accept to lose</span><div class="gseg">${seg}</div></div>
    <div class="opscroll"><table class="t"><thead><tr><th>Damage</th><th class="num" title="DEF + VIT, as on the Status screen">DEF</th><th class="num" title="RES + SPR, as on the Status screen">RES</th><th class="num" title="Highest HP: level, passives and everything worn">Max HP</th><th class="num" title="Highest MP: level, passives and everything worn">Max MP</th><th class="num">STR</th><th class="num">DEX</th><th class="num">Hit</th><th>Burden</th><th>What Changes</th></tr></thead><tbody>${V.alts.map(row).join('')}</tbody></table></div>${V.alts.length < 2 ? '<p class="sub">Nothing protects more within this limit.</p>' : ''}`,
    V.alts.length > 1 ? `${V.alts.length - 1} with more protection` : '', 'Other armor and accessories for the same weapon that deal almost as much and protect more. DEF is DEF + VIT and RES is RES + SPR, as on the Status screen. Click one to see it.', 'opalt');
}
// the best skill, weapon and upgrades for each weakness of a neutral enemy, with this armor
function opWeakHtml(V) {
  const r = OPR; if (!r.weak) return '';
  const wid = r.alt + '|' + Object.entries(r.swap || {}).map(([k, p]) => k + p.id + p.key).join();
  if (V.weak?.alt !== wid) {
    const ws = r.shared ? r.shared.ws : [{k: 0, c: r.res[0].c, w: V.cur.w}], set0 = V.full;
    const l = ['', ...OP_RES].map(k => {
      const R = opCols(opNeutral(r.real, k ? [k] : [], r.foesOf)); let best = null;
      for (const x of ws) {
        const set = opShield(x.w) ? set0 : {...set0, sh: null}, B = r.jobsOf(x.k, x.w).B, sk = opChosen(x.c).map(q => [q, opSkill(q)]);
        const plain = opFixed(x.w) ? x.w : opWith2(x.w, '', 0) || opWith2(x.w, DC_ELEM[x.w.sl.from?.x?.k - 2], x.w.sl.from?.x?.n || 0) || x.w;
        const top = w => { const b = opBuild(B, w, set); return sk.map(([q, s]) => ({q, w, v: opOne(b, s, R, true)})).sort((p, q) => q.v - p.v)[0]; };
        const w = opFine(plain, y => top(y).v, DC_ELEM.includes(k) ? [k] : []), t = top(w);
        if (!best || t.v > best.v) best = t;
      }
      return {k, ...best};
    });
    V.at.weak = V.weak = {alt: wid, l, many: ws.length > 1};
  }
  const {l, many} = V.weak, on = r.weak.map(x => x[0]), ic = k => gameIcon(DC_ELEM_IC[k] || DC_KINDS.find(x => x[0] === k)?.[1], k);
  return opBox('weak', 'Best Skill by Weakness', false, `<div class="opscroll"><table class="t opwk"><thead><tr><th>Weak To</th><th>Skill</th>${many ? '<th>Weapon</th>' : ''}<th>Upgrades</th><th class="num">Damage</th></tr></thead><tbody>${l.map(x => `<tr${r.items ? '' : ` data-opk1="${x.k}"`}${(!r.any && !r.items && (x.k ? on.length === 1 && on[0] === x.k : !on.length)) ? ' class="on"' : ''}><td>${x.k ? `${ic(x.k)}${x.k} <small>${-opWeakVal(r.foesOf, x.k)}%</small>` : 'Nothing'}</td><td>${skIco(x.q)} ${esc(x.q.n.replace(/^\+/, ''))} ${dcVals(x.q)}</td>${many ? `<td>${opName(x.w)}</td>` : ''}<td class="sub">${opUp(x.w) || (x.w.sl.own ? 'As It Is' : '–')}</td><td class="num"><b>${opNum(x.v)}</b></td></tr>`).join('')}</tbody></table></div>`, `${r.time ? 'DPS' : 'Average Damage per Use'}`, 'The skill to use against an enemy that is neutral but for one weakness, with this armor' + (many ? ', and which of your weapons to use' : '') + '. The upgrades are the best ones for that weakness; with no element weakness they are all Normal.' + (r.items ? ' It does not change the items above.' : ' Click a row to look for the whole build against that weakness.'));
}
function opResult() {
  const miss = V => V.at.all.short ? '<p class="opnow"><b>No set reaches these minimums with this weapon.</b> This is the closest one.</p>' : '';
  const r = OPR, unit = r.items ? (r.time ? 'Plain Hit DPS' : 'Average Plain Hit') : r.time ? 'DPS' : 'Average Damage per Use';
  const against = r.items && r.weak ? `Items only: a plain hit with no skill${DC_WCLASS[opView().cur.w.t] === 6 ? '' : `, half with the stats of the skills with no element (STR and DEX) and half with those of the element ones (STR and INT, with the INT of the equipment at a tenth)`}${r.time ? ', at the average pace of the skills of the class' : ''}, against a neutral enemy (no weakness, no resistance). ` : r.items ? `Items only: a plain hit with no skill${r.time ? ', at the average pace of the skills of the class' : ''}. ` : r.any ? 'The average against neutral enemies weak to nothing, to Slash, Strike, Thrust and to each element, each hit with the best skill for it. ' : r.weak ? `Against a ${r.weak.length ? `neutral enemy weak to ${r.weak.map(([k, v]) => `${k} (${v}%)`).join(' and ')}, hit on the weak spot` : 'neutral enemy, with no weakness and no resistance'}. ` : '';
  r.wt = opView().cur.w.t;
  const V0 = opBuffSum(DC_WCLASS[opView().cur.w.t]).l;
  const info = `<p class="sub">${against}Average over ${fmtN(r.foes)} real ${r.size === 'all' ? '' : r.size + ' '}enemies${DC_ELEM.includes(r.el) ? ` weak to ${r.el}` : ''} (${fmtN(r.names)} kinds, each level and stats table counted once)${r.weak ? '' : ' and all their body parts'}. ${V0.length ? `Always up: ${V0.map(esc).join(', ')}. ` : ''}Worked out in ${dcNum(r.ms / 1000, 1)} s.</p>`;
  if (r.shared) {
    const s = r.shared, V = opView(), cur = V.cur, set = V.set, t = opSkillRows(cur.c, cur.w, set);
    return `<div class="dcbox"><div class="dch"><h3>One Set of Armor for ${s.ws.length} Weapons</h3>${dcTip('Every weapon counts the same: the set is the one that keeps the highest share of what each weapon could do with armor of its own.')}<span class="sub">${dcNum(s.t * V.d * 100, 1)}% of the damage each would have with its own armor</span>${opOpenBtn()}</div>
      <div class="opws">${s.ws.map(y => { const j = r.jobsOf(y.k, y.w), b = opBuild(j.B, y.w, opShield(y.w) ? V.full : {...V.full, sh: null}), v = opScore(b, j.S, r.full); return {...y, v, sv: r.items ? v : opScore(b, j.S, r.full, true), part: y.part * v / y.v}; }).map(x => `<button data-opw="${x.k}"${x.k === cur.k ? ' class="on"' : ''}>${iimg(x.w.id)}<span><b>${opName(x.w)}</b><small>${esc(opUp(x.w) || opClassName(x.c))}</small></span><em>${opNum(x.sv)}<small>${dcNum(x.part * 100, 1)}%</small></em></button>`).join('')}</div>${miss(V)}${opSetHtml(cur.w, set)}${info}</div>${opAltHtml(V)}${opStatsHtml(t)}${opWeakHtml(V)}
      ${opBox('sk', `${esc(opClassName(cur.c))} Skills With This Build`, false, t.html, opBurdenHtml(t))}${opLearn(r.res[cur.k], cur.w, set)}`;
  }
  const R0 = r.res[0], l = R0.list, V = opView(), x = V.cur, set = V.set, t = opSkillRows(R0.c, x.w, set);
  // with skills the number shown is the real one, with all the INT
  const real = (w, s) => { const b = opBuild(opBase(w.t), w, opShield(w) ? s : {...s, sh: null}); return r.items ? 1 : opScore(b, R0.S, r.full, true) / (opScore(b, R0.S, r.full) || 1); };
  const now = r.now, xv = x.v * V.d, gain = now ? xv / now.v - 1 : 0;
  return `<div class="dcbox"><div class="dch"><h3>${r.saved != null ? 'Saved Build' : 'Best Weapons'}</h3><span class="sub">${unit}${r.any ? ', average over every weakness' : r.saved != null ? '' : ', each with its best armor'}</span>${opOpenBtn()}</div>
      <div class="opws">${l.slice(0, 5).map(y => y === x && (Object.keys(r.swap || {}).length || r.alt !== opPick(V.alts)) ? {...y, me: 1, b: xv} : y).map((y, i) => `<button data-opi="${i}"${y === x || y.me ? ' class="on"' : ''}>${r.saved != null ? '' : `<i>${i + 1}</i>`}${iimg(y.w.id)}<span><b>${opName(y.w)}</b><small>${esc(opUp(y.w) || D.items[y.w.id]?.t || '')}</small></span><em>${opNum(y.b * real(y.w, y === x || y.me ? V.full : opAltShow(y.all)[opPick(opAltShow(y.all))].set))}<small>${y.b > l[0].b * 1.0005 ? '+' + dcNum((y.b / l[0].b - 1) * 100, 1) + '%' : y.b < l[0].b * 0.9995 ? '−' + dcNum((1 - y.b / l[0].b) * 100, 1) + '%' : r.saved != null ? '' : 'Best'}</small></em></button>`).join('')}</div>
      ${now ? `<p class="opnow">${esc(r.who)} now: ${opName(now.w)}, ${opNum(now.v * real(now.w, now.set))}. ${gain > 0.0005 ? `This build: <b>+${dcNum(gain * 100, 1)}%</b>.` : (r.alt ? 'More protection, less damage than now.' : 'Already the best with these choices.')}</p>` : ''}
      ${miss(V)}${opSetHtml(x.w, set)}${info}</div>${opAltHtml(V)}${opStatsHtml(t)}${opWeakHtml(V)}
    ${opBox('sk', `${esc(opClassName(R0.c))} Skills With This Build`, false, t.html, opBurdenHtml(t))}${opLearn(R0, x.w, set)}`;
}
const opBurdenHtml = t => `Burden: <b>${opBurden(t.b.g)}</b> · Turn Gauge ${t.turn.toFixed(2)} s${t.b.bf.haste < 1 ? ' With Haste' : ''}${OPR.time && OP.gap ? ` · Pause ${dcNum(OP.gap, 1)} s` : ''}`;
const opOpenBtn = () => `${Object.keys(OPR.swap || {}).length || OPR.saved == null && OPR.alt !== opPick(opView().alts) ? '<button class="btn sm r" data-opback>Undo Changes</button>' : ''}<button class="btn sm r" data-opcalc>Open in Damage Calculator</button>`;
// the skill to open in the calculator: the first one of the list
function opCalcSkill(x) { const c = DC_WCLASS[x.w.t]; return opSkillRows(c, x.w, x.set).top?.x.key || DC.sk; }
function opCurrent() {
  const V = opView(); return {w: V.cur.w, set: V.set};
}
function opBufRows(g) {
  const row = j => dcStRow(j, OP_BUFF[j], g[j], OP.buf[j], 'data-opbuf'), ks = Object.keys(OP_BUFF).filter(j => g[j]);
  return `<div class="opl2">On You</div><div class="opbfs">${ks.filter(j => !OP_BUFF[j].k).map(row).join('')}</div><div class="opl2">On the Enemy</div><div class="opbfs">${ks.filter(j => OP_BUFF[j].k).map(row).join('')}</div>`;
}
// a piece changed back to the one that was found is no change
function opSame() { const s = opAltShow((OPR.shared || opView().at).all)[OPR.alt].set; for (const k in OPR.swap) if (OPR.swap[k].id === s[k]?.id && OPR.swap[k].key === s[k]?.key) delete OPR.swap[k]; }
function opRender() {
  const el = document.getElementById('dopt'); if (!el) return;
  opDefaults();
  const g = opPerson(), seg = (k, l, v) => `<div class="gseg">${l.map(([x, n, t, off]) => `<button data-ops="${k}" data-v="${x}"${String(v) === String(x) ? ' class="on"' : ''}${t ? ` title="${esc(t)}"` : ''}${off ? ' disabled' : ''}>${n}</button>`).join('')}</div>`;
  const names = [...new Set(['Avatar', ...PARTY])], L = D.calc?.lv?.n || 90, haveAn = (D.skills?.list || []).some(s => s.an);
  const lvs = opFoeLevels(OP.foe), cls = OP_CLASSES.filter(c => opSkillsOf(c).length);
  const bufG = opBuffSkills(), bufN = Object.entries(OP.buf || {}).filter(([j, k]) => bufG[j]?.some(x => x.key === k)).length;
  const allW = opPieces('w', 'all');
  const useW = OP.ws.map(id => allW.find(w => opWid(w) === id)).filter(Boolean), useC = useW.length ? [...new Set(useW.map(w => DC_WCLASS[w.t]))].sort() : OP.cls;
  const wLab = w => `${opName(w)}${(w.sl.own || w.sl.from)?.at ? ` <small>${esc((w.sl.own || w.sl.from).at)}</small>` : ''}`;
  const wList = () => { const l = allW.filter(w => OP.cls.includes(DC_WCLASS[w.t])).sort((a, b) => b.atk + b.mag - a.atk - a.mag || iname(a.id).localeCompare(iname(b.id)));
    return `<div class="oppk">${useW.length ? useW.map(w => `<button class="on" data-opwx="${esc(opWid(w))}" title="Take it off the list">${iimg(w.id)}${wLab(w)} ✕</button>`).join('') : '<p class="sub">Leave it empty to search every weapon. Click two or more to find one set of armor for all of them.</p>'}</div>
      <input class="opfind" data-opfind placeholder="Find a weapon" value="${esc(OPF)}"><div class="opwl">${l.map(w => `<button data-opwx="${esc(opWid(w))}" data-n="${esc(iname(w.id).toLowerCase())}"${OP.ws.includes(opWid(w)) ? ' class="on"' : ''}>${iimg(w.id)}<span>${wLab(w)}</span><em>ATK ${fmtN(w.atk)}</em></button>`).join('') || '<p class="sub">None that this character can equip.</p>'}</div>`; };
  const skPick = c => { const on = new Set(OP.sk[c] || []); return `<details class="dcmore opskp" data-opd="${c}"${DCM['op' + c] ? ' open' : ''}><summary>${esc(opClassName(c))} Skills: ${on.size ? `${on.size} Picked` : 'Best One'}</summary>
    <div class="opsks">${opSkillsOf(c).map(s => `<button data-opk="${c}" data-v="${esc(s.key)}"${on.has(s.key) ? ' class="on"' : ''}${s.dm.r ? ` title="${opOwnTxt(s.dm.r)}"` : ''}${OP.time && !s.an ? ' disabled title="A dash: its time depends on how far the enemy is"' : ''}>${skIco(s)}${esc(s.n.replace(/^\+/, ''))}</button>`).join('')}${on.size ? `<button class="x" data-opkc="${c}">Clear</button>` : ''}</div></details>`; };
  const out = !OPR ? '<div class="dcbox opempty"><p class="sub">Choose the character, the weapon and the enemies, then press <b>Find the Best Build</b>.</p></div>'
    : OPR.busy ? '<div class="dcbox opempty"><p id="opmsg" class="sub">Working it out…</p></div>' : OPR.err ? `<div class="dcbox opempty"><p class="sub">${esc(OPR.err)}</p></div>` : opResult();
  el.innerHTML = `<datalist id="dl-opf">${dcFoeNames().map(n => `<option value="${esc(n)}">`).join('')}</datalist><div class="oplay"><aside class="opset"><div class="dcbox"><div class="dch"><h3>Optimize</h3>${dcTip('Items Only: finds the weapon, armor and accessories by their own stats, with a plain hit and no skill, so no skill decides the result. How each skill does with the build is shown under it. Items + Skills: the skills decide too, each with its own stats, multiplier, animation and cast, and you can choose skills and weaknesses.')}</div>
      ${seg('goal', [['items', 'Items Only'], ['skills', 'Items + Skills']], opItems() ? 'items' : 'skills')}</div>
    ${opBox('bal', 'Build', true, `${seg('bal', [['bal', 'Balanced'], ['dmg', 'Most Damage']], OP.bal === 'dmg' ? 'dmg' : 'bal')}
      <div class="gcopt opmin">${[['minHp', 'HP'], ['minMp', 'MP'], ['minDef', 'DEF'], ['minRes', 'RES']].map(([k, l]) => `<label>Minimum ${l} <input type="number" min="0" max="9999" data-opv="${k}" value="${OP[k] || ''}" placeholder="Any"></label>`).join('')}</div>
      ${OP.src === 'mine' ? '' : `<div class="opl"><span>Appraised Armor</span>${seg('apr', [['off', 'Off'], ['on', 'On', 'Armor and shields of rank G with the best three stats']], OP.apr)}</div>`}`,
      OP.bal === 'dmg' ? 'Most Damage' : `Up to ${OP.lose}% Less Damage`, 'Balanced: the armor and accessories that protect the most while giving up only a little damage (5%, or what you choose in Similar Builds). RES stops counting where it no longer lowers the spells of the enemies picked. Minimum HP, MP, DEF and RES: the numbers of the Status screen (DEF with VIT, RES with SPR). Every build shown reaches them. Appraised Armor: also tries armor and shields that come from the appraiser with rank G and the three stats that help the most. The three stats are drawn at random, so such a set is a goal, not something you can craft.')}
    ${opBox('who', 'Character', true, `
      <div class="dcchars">${names.map(n => `<button class="btn sm${OP.who === n ? ' on' : ''}" data-opwho="${esc(n)}">${dcFace(n)}${esc(n)}</button>`).join('')}</div>
      <div class="gcopt"><label>Level <select data-opv="lv">${Array.from({length: L}, (_, i) => `<option${i + 1 === +OP.lv ? ' selected' : ''}>${i + 1}</option>`).join('')}</select></label>
        <label>Guild Rank <input type="number" min="0" max="99" data-opv="gr" value="${OP.gr || ''}" placeholder="Any"></label></div>
      ${OP.who === 'Avatar' && g?.bi == null ? seg('sex', [[0, 'Male'], [1, 'Female']], OP.sex) : ''}
      <div class="opl"><span>Passives</span>${seg('pas', [['game', 'Learned', g?.sk ? 'The ones learned in your game' : 'Open the game to read them', !g?.sk], ['all', 'All'], ['none', 'None']], OP.pas)}</div>
      ${g ? '' : '<p class="sub">Not read from your game yet: the level table is used for the stats.</p>'}`, `${esc(OP.who)}, Level ${OP.lv}`)}
    ${opBox('wp', 'Weapons', true, `
      <div class="dcpc opcl">${cls.map(c => `<button data-opc="${c}"${OP.cls.includes(c) ? ' class="on"' : ''}>${D.icons?.[DC_CLASS_IC[c]] ? `<img src="${D.icons[DC_CLASS_IC[c]]}" alt="">` : ''}${esc(opClassName(c))}${c === 6 ? ' (Magic)' : ''}</button>`).join('')}</div>
      <p class="sub">${useW.length ? `Only the ${useW.length} fixed weapon${useW.length > 1 ? 's' : ''} below ${useW.length > 1 ? 'are' : 'is'} used.` : 'Every weapon of the game of these types is searched.'}</p>
      <details class="dcmore opskp" data-opd="ws"${DCM.opws || useW.length ? ' open' : ''}><summary>Fixed Weapons (Optional)${useW.length ? `: ${useW.length}` : ''}</summary>${wList()}</details>${opItems() ? '' : useC.map(skPick).join('')}`, useW.length ? `${useW.length} Fixed` : OP.cls.map(c => esc(opClassName(c))).join(', ') || 'None Picked', 'Pick more than one to find one set of armor and accessories that suits all of them. With a fixed weapon, only that one is used. Two accessories of the same type are never worn together, nor a ring with earrings: the game takes the other one off.')}
    ${opBox('foe', 'Enemies', false, `${seg('tm', [['gr', 'Quest GR'], ['range', 'Enemy Level'], ['one', 'One Enemy']], OP.tm)}
      ${OP.tm !== 'one' ? `<div class="opl"><span>Size</span>${seg('size', [['large', 'Large', 'Bosses and the big enemies that take time to defeat'], ['small', 'Small'], ['all', 'All']], OP.size)}</div>` : ''}
      <div class="gcopt">${OP.tm === 'gr' ? `<label>GR <input type="number" min="1" max="26" data-opv="glo" value="${OP.glo}"></label><label>to <input type="number" min="1" max="26" data-opv="ghi" value="${OP.ghi}"></label>` : OP.tm === 'range' ? `<label>Level <input type="number" min="1" max="200" data-opv="lo" value="${OP.lo}"></label><label>to <input type="number" min="1" max="200" data-opv="hi" value="${OP.hi}"></label>`
        : `<label class="w"><input list="dl-opf" data-opfoe value="${esc(OP.foe)}"></label><label>Level <select data-opv="flv">${lvs.map(l => `<option${l === +OP.flv ? ' selected' : ''}>${l}</option>`).join('')}</select></label>`}</div>`, OP.tm === 'one' ? `${esc(OP.foe)}, Level ${OP.flv}` : `${{large: 'Large', small: 'Small', all: 'All Sizes'}[OP.size]}, ${OP.tm === 'gr' ? `GR ${OP.glo}${OP.ghi > OP.glo ? ` to ${OP.ghi}` : ''}` : `Level ${OP.lo} to ${OP.hi}`}`)}
    ${OP.tm !== 'one' && !opItems() ? `<div class="dcbox"><div class="dch"><h3>Weakness</h3>${dcTip('Every Weakness: finds one set that does well against all of them, so it does not hang on one skill. One Weakness: a neutral enemy with no weakness and no resistance, so no kind of attack is favoured; the VIT, SPR and evasion are those of the real enemies. Pick a weakness to find the best skill and upgrades against it. Its strength is the usual one of these enemies at their weakest body part, so it assumes that you hit the weak spot. Real Enemies: the real weaknesses and resistances of every enemy, averaged.')}</div>
      ${seg('tg', [['any', 'Every Weakness', 'One set of armor that suits every weakness'], ['neutral', 'One Weakness'], ['real', 'Real Enemies']], OP.tg)}
      ${OP.tg === 'any' ? '<p class="sub">The best set of armor for every weakness together, each with its best skill.</p>' : OP.tg === 'real' ? `<div class="dcpc opcl">${[['Normal', 'All Round', 'Every upgrade Normal, every enemy'], ...DC_ELEM.map(e => [e, `${gameIcon(DC_ELEM_IC[e], e)}${e}`, `Enemies weak to ${e}`]), ['mix', 'Any Element', 'Any split of normal and element levels, every enemy']].map(([v, l, t]) => `<button data-ops="el" data-v="${v}" title="${t}"${OP.el === v ? ' class="on"' : ''}>${l}</button>`).join('')}</div>` : `<div class="opl2">Weak To</div>
      ${[['wk', DC_KINDS], ['we', Object.entries(DC_ELEM_IC)]].map(([k, l]) => `<div class="dcpc">${[['', ''], ...l].map(([n, ic]) => `<button data-ops="${k}" data-v="${n}"${OP[k] === n ? ' class="on"' : ''}>${n ? gameIcon(ic, n) + n : 'None'}</button>`).join('')}</div>`).join('')}`}</div>` : ''}
    ${opBox('buf', 'Buffs', false, opBufRows(bufG), bufN ? `${bufN} Picked` : 'None', 'What your party keeps on you and on the enemy, from start to end. Nothing picked = no buffs. One skill per status, as in the game; different statuses add up. Your own buffs need the weapon of their class; allies can bring any. Haste shortens the turn gauge only, not the animation nor the cast. Buffs used up by one hit (Terra Firma, Full Brace) and skills that players cannot use (Inspire) are not listed.')}
    ${opBox('by', 'Compare By', false, `${seg('time', [['true', 'Damage per Second', haveAn ? '' : 'The animation lengths were not found in the loaded files', !haveAn], ['false', 'Damage per Use']], OP.time)}
      ${OP.time ? `<div class="opl opgap"><span>Pause Between Attacks</span>${seg('gap', [[0, '0 s', 'No pause at all'], [0.5, '0.5 s'], [1, '1 s'], [2, '2 s']], OP.gap)}</div>` : ''}`, OP.time ? `Per Second, ${OP.gap} s Pause` : 'Per Use', 'Damage per Second (DPS): what counts in a long fight. One use takes the cast (spells and charged skills) plus the turn gauge (the weight of everything worn, which the game shows as Burden) or the animation, whichever is longer, and then your own pause: moving, getting staggered, choosing what to do. Air skills count the jump from the ground. Damage per Use: what one use deals on average, misses and criticals counted. Every stat of the armor and accessories counts in both (STR, DEX, AGI and the others, hit rate, critical, ATK). Only DEF and RES are not weighed, because they do not change the damage you deal; clothes without any DEF are left out.')}
    ${opBox('src', 'Items', false, `${seg('src', [['all', 'Every Item', 'Every item of the game at its highest enhancement'], ['mine', 'My Items', DCI.items.length ? `${DCI.items.length} pieces` : 'Open the game in RPCS3 to read your items', !DCI.items.length]], OP.src)}
      ${OP.src === 'mine' ? `<div class="opl"><span>Upgrades</span>${seg('up', [['max', 'Fully Upgraded', 'Which of your items is worth upgrading'], ['now', 'As They Are', 'What to wear today']], OP.up)}</div>` : ''}<p class="sub">${OP.src === 'mine' ? (OP.up === 'now' ? 'Your copies exactly as they are today.' : 'Your copies at their highest level, whatever level they have today. The element they already have and appraised copies stay as they are.') : 'Fully upgraded. Appraisal is random, so it is not counted.'}</p>`, OP.src === 'mine' ? 'My Items' : 'Every Item')}
    <button class="btn opgo" data-opgo${OPR?.busy ? ' disabled' : ''}>Find the Best Build</button></aside><div class="opout">${opBuildsHtml()}${out}</div></div>`;
  const q = (s, f) => el.querySelectorAll(s).forEach(f), num = new Set(['lv', 'gr', 'lo', 'hi', 'glo', 'ghi', 'flv', 'minDef', 'minRes', 'minHp', 'minMp']);
  // a new choice makes the old result wrong, so it goes
  const re = () => { OPJ++; OPR = null; opSave(); opRender(); };
  q('[data-opwho]', b => b.onclick = async () => { await dcInvRead(); OP.who = b.dataset.opwho; const p = opPerson(); if (p) { OP.lv = p.lv; OP.pas = p.sk ? 'game' : 'all'; } re(); });
  q('[data-ops]', b => b.onclick = () => { const k = b.dataset.ops, v = b.dataset.v; if (k === 'bal') { OP.bal = v; opSave(); return OPR?.res && OPR.saved == null ? opRun() : opRender(); } OP[k] = k === 'time' ? v === 'true' : k === 'sex' || k === 'gap' ? +v : v; re(); });
  q('[data-opv]', i => i.onchange = () => { const k = i.dataset.opv; OP[k] = num.has(k) ? Math.max(0, Math.trunc(+i.value) || 0) : i.value; if (OP.hi < OP.lo) OP[k === 'lo' ? 'hi' : 'lo'] = OP[k]; if (OP.ghi < OP.glo) OP[k === 'glo' ? 'ghi' : 'glo'] = OP[k]; re(); });
  q('[data-opfoe]', i => i.onchange = () => { if (D.calc?.foes?.[i.value.trim()]) { OP.foe = i.value.trim(); OP.flv = 0; } re(); });
  q('[data-opc]', b => b.onclick = () => { const c = +b.dataset.opc; OP.cls = OP.cls.includes(c) ? OP.cls.filter(x => x !== c) : [...OP.cls, c].sort(); re(); });
  q('[data-opk]', b => b.onclick = () => { const c = b.dataset.opk, l = OP.sk[c] || [], v = b.dataset.v; OP.sk[c] = l.includes(v) ? l.filter(x => x !== v) : [...l, v]; re(); });
  q('[data-opkc]', b => b.onclick = () => { delete OP.sk[b.dataset.opkc]; re(); });
  q('[data-opd]', d => d.ontoggle = () => { DCM['op' + d.dataset.opd] = d.open; });
  q('[data-opf]', d => d.ontoggle = () => { const k = d.dataset.opf; if (opOpen(k, !!+d.dataset.d) !== d.open) { OP.open[k] = d.open; opSave(); } });
  q('[data-opgo]', b => b.onclick = () => { OPB_MSG = ''; opRun(); });
  opBuildsBind(el);
  q('[data-opi]', b => b.onclick = () => { OPR.pick = +b.dataset.opi; OPR.alt = null; OPR.swap = {}; opRender(); });
  q('[data-opbuf]', i => i.onchange = () => { if (i.value) OP.buf[i.dataset.opbuf] = i.value; else delete OP.buf[i.dataset.opbuf]; re(); });
  q('[data-opl]', b => b.onclick = () => { OP.lose = +b.dataset.opl; OPR.alt = null; OPR.swap = {}; opRank(OPR); opSave(); opRender(); });
  q('[data-opa]', b => b.onclick = () => { OPR.alt = +b.dataset.opa; OPR.swap = {}; opRender(); });
  q('[data-opsw]', b => b.onclick = () => { OPR.open = OPR.open === b.dataset.opsw ? null : b.dataset.opsw; opRender(); });
  q('[data-opsp]', b => b.onclick = () => { const k = OPR.open, x = OPR.swaps[+b.dataset.opsp]; if (x.on) return; OPR.swap = {...OPR.swap, [k]: x.p}; opSame(); opRender(); });
  q('[data-opback]', b => b.onclick = () => { OPR.swap = {}; OPR.alt = null; opRender(); });
  q('[data-opwx]', b => b.onclick = () => { const v = b.dataset.opwx, y = el.querySelector('.opwl')?.scrollTop; OP.ws = OP.ws.includes(v) ? OP.ws.filter(x => x !== v) : [...OP.ws, v].slice(-8); re(); const l = el.querySelector('.opwl'); if (l) l.scrollTop = y || 0; });
  const find = () => q('.opwl [data-n]', b => { b.hidden = !b.dataset.n.includes(OPF.trim().toLowerCase()); });
  q('[data-opfind]', i => { find(); i.oninput = () => { OPF = i.value; find(); }; });
  q('[data-opk1]', r => r.onclick = () => { const k = r.dataset.opk1; OP.we = DC_ELEM.includes(k) ? k : ''; OP.wk = k && !OP.we ? k : ''; OP.tg = 'neutral'; opSave(); opRun(); });
  q('[data-opw]', b => b.onclick = () => { OPR.cls = +b.dataset.opw; opRender(); });
  q('[data-opcalc]', b => b.onclick = () => {
    const x = opCurrent(), s = opState(); for (const [j, k] of Object.entries(opBufOf())) if (OP_BUFF[j]?.twin) s.twin = true; else if (DC_BUFF[j]) s.buf[j] = k; else if (DC_DEBUFF[j]) s.dbf[j] = k; s.slots.w = x.w.sl;
    for (const [k] of DC_SLOTS) if (x.set[k]) s.slots[k] = x.set[k].sl;
    Object.assign(DC, {slots: s.slots, plv: s.plv, sup: {...s.sup}, pas: {...s.pas}, game: s.game, shot: null, tab: 'eq', buf: s.buf, dbf: s.dbf, sk: opCalcSkill(x)}); dcSave(); location.hash = '#/tools/damage';
  });
}
