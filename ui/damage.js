'use strict';
// ======================================================================
// Damage Calculator (Tools): one hit of a weapon skill or a spell, no buffs, against an enemy of a quest.
// Every rule comes from the game code — docs/FORMATS.md, section 6b.
// ======================================================================
const DC_KEY = 'wkc2.damage';
const DC_SLOTS = [
  ['w', 'Weapon'], ['sh', 'Shield'], ['ar2', 'Body'], ['ar3', 'Arms'], ['ar4', 'Legs'], ['ar5', 'Feet'],
  ['ac1', 'Accessory 1'], ['ac2', 'Accessory 2'],
];
const DC_STATS = ['STR', 'VIT', 'INT', 'SPR', 'AGI', 'DEX'];
// Enhancement elements: the weapon's four element values (row 1203 and the status array) are kept in the order
// Fire, Earth, Wind, Water (weapon getters vt180…vt192, record +62…+65)
const DC_ELEM = ['Fire', 'Earth', 'Wind', 'Water'];
const DC_ELEM_IC = {Fire: 'ico_attr_f', Water: 'ico_attr_i', Wind: 'ico_attr_w', Earth: 'ico_attr_e'};
const DC_KINDS = [['Slash', 'ico_attr_s'], ['Strike', 'ico_attr_a'], ['Thrust', 'ico_attr_t']];
const DC_QUEST_KINDS = new Set([2, 3, 8]);     // quest_summary 300[2]: quests (2, 3) and the Sinca Pilgrimage (8)
let DC = null;

function dcLoad() {
  let s = null;
  try { s = JSON.parse(localStorage.getItem(DC_KEY) || 'null'); } catch (e) { s = null; }
  DC = Object.assign({slots: {}, base: {STR: 100, VIT: 100, INT: 100, SPR: 100, AGI: 100, DEX: 100}, mode: 'level', plv: 80, sup: {},
    foe: 'Fire Giant', q: '', lv: 0, slayer: false, undead: false, pas: {}, hpl: 100}, s || {});
  for (const [k] of DC_SLOTS) DC.slots[k] = Object.assign({id: '', lv: 0, el: '', elv: 0, broken: false}, DC.slots[k] || {});
  // an older save may hold a shield with a weapon that cannot take one
  if (DC.slots.w.id && DC.slots.sh.id && !DC_SHIELD_TYPES.has(EQ(DC.slots.w.id)?.t)) DC.slots.sh = {id: '', lv: 0, el: '', elv: 0, broken: false};
}
function dcSave() { try { localStorage.setItem(DC_KEY, JSON.stringify(DC)); } catch (e) { /* storage not available */ } }

const f32 = Math.fround;
const EQ = id => D.calc?.eq?.[id];
// equipment that fits a slot, by name (the first item of a name wins, as in the item lists). Unnamed test items
// ("? ? ? Armor…", names that start with "?") are left out: they cannot be equipped.
// Shield: only with a Shortsword, Sword, Cleaver or Spear (weapon types 1, 2, 3, 5) — the rule as it works in the game
// (reported by a player); the check itself was not found in the game code (the equip routine 0x3b6030 has none).
const DC_SHIELD_TYPES = new Set([1, 2, 3, 5]);
function dcAll(slot) {
  const out = [], seen = new Set();
  for (const [id, e] of Object.entries(D.calc?.eq || {})) {
    const ok = slot === 'w' ? e.s === 'w' : slot === 'sh' ? e.s === 'sh' : slot.startsWith('ac') ? e.s === 'ac'
      : e.s === 'ar' && e.p === +slot.slice(2);
    const n = iname(id);
    if (ok && n && !n.startsWith('?') && !seen.has(n)) { seen.add(n); out.push([n, id]); }
  }
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}
function dcChoices(slot) {
  const all = dcAll(slot);
  if (slot === 'w' && DC?.slots?.sh?.id) return all.filter(([, id]) => DC_SHIELD_TYPES.has(EQ(id)?.t));
  if (slot === 'sh' && DC?.slots?.w?.id && !DC_SHIELD_TYPES.has(EQ(DC.slots.w.id)?.t)) return [];
  return all;
}
const dcByName = {};
function dcIdOf(slot, name) {
  dcByName[slot] = dcByName[slot] || new Map(dcAll(slot));
  return dcByName[slot].get(name) || '';
}

// one piece of equipment: what it adds, as the recalculation 0x3b0fe0 sums it
function dcItem(sl) {
  const e = EQ(sl.id);
  if (!e) return null;
  const ups = D.enhance?.[sl.id] || [];
  const n = Math.min(sl.lv || 0, ups.length), elv = sl.el ? Math.min(sl.elv || 0, n) : 0, a = n - elv;
  const half = sl.broken && 'du' in e;      // durability 0: weapon vt96 (+12) ≤ 0
  let atk = 0, mag = 0, el = 0;
  const add = [0, 0, 0, 0, 0, 0, 0, 0];
  // a normal level adds the stat table's value for the n-th normal level (vt84 0x3f3874, instance +40/+42);
  // an element level adds that element's value and leaves ATK alone (+48…+54); the stat bonus table goes by the
  // total level (instance +24…+38)
  for (let i = 0; i < a; i++) { atk += ups[i][2] || 0; mag += ups[i][3] || 0; }
  for (let i = 0; i < elv; i++) el += ups[i][7] || 0;
  for (let i = 0; i < n; i++) BONUS_KEYS.forEach((k, j) => { add[j] += ups[i][4]?.[k] || 0; });
  const r = {e, n, stats: e.b.slice(0, 8)};
  // stat bonuses: the item's own (1202, never halved) + its enhancement adds (halved, truncated, when broken)
  add.forEach((v, j) => { r.stats[j] += half ? Math.trunc(f32(v * 0.5)) : v; });
  if (e.s === 'w') {
    // ATK / MAG ATK: vt168 / vt172 — (1301 value + enhancement) × 0.5 when broken, truncated
    r.atk = Math.trunc(f32((e.a[0] + atk) * (half ? 0.5 : 1)));
    r.mag = Math.trunc(f32((e.a[1] + mag) * (half ? 0.5 : 1)));
    r.hit = e.a[2];
    r.crit = half ? f32(e.a[3] * 0.5) : e.a[3];      // vt176 0x3ef0ec
    // elements (vt180…vt192): an enhanced element = its levels + the weapon's own value; once any element is
    // enhanced, the weapon's other elements count 0
    const enh = [0, 0, 0, 0];
    if (sl.el && elv) enh[DC_ELEM.indexOf(sl.el)] = el;
    const any = enh.some(v => v);
    r.el = e.e.map((v, j) => enh[j] ? enh[j] + v : any ? 0 : v);
    r.kinds = e.k;
    r.slay = e.a[4];
  } else if (e.s === 'ac') {
    r.atk = e.a[0]; r.mag = e.a[1]; r.hit = e.a[2]; r.crit = e.a[3];
  }
  return r;
}
const BONUS_KEYS = ['HP', 'MP', 'STR', 'VIT', 'INT', 'SPR', 'AGI', 'DEX'];

// the player's stats without equipment from the level (D.calc.lv, see core.gamedata.player_levels): start values
// (chara_btl_param 420) + the level-up rows 1…level (chara_levelup 520), + the Stat Up passives checked (+5 each)
const DC_STAT_UP = /^\+(\d+) (STR|VIT|INT|SPR|AGI|DEX)$/;
function dcStatUps() {
  return (D.skills?.list || []).filter(r => r.k === 3 && DC_STAT_UP.test(r.b?.a || ''))
    .map(r => { const m = r.b.a.match(DC_STAT_UP); return {...r, key: r.c + '|' + r.o, st: m[2], v: +m[1]}; });
}
function dcLevelBase() {
  const L = D.calc?.lv;
  if (!L) return null;
  const lv = Math.max(1, Math.min(L.n, +DC.plv || 1)), out = {}, up = {};
  for (const r of dcStatUps()) if (DC.sup[r.key]) up[r.st] = (up[r.st] || 0) + r.v;
  DC_STATS.forEach((k, j) => {
    let v = L.b[j + 2];
    for (let i = 0; i < lv; i++) v += L.g[i][j + 2];
    out['lv' + k] = v; out[k] = v + (up[k] || 0);
  });
  return out;
}

// the character with this equipment (copy 1 of the status object, read by the battle through 0x54c088)
function dcChar() {
  const its = {};
  for (const [k] of DC_SLOTS) its[k] = dcItem(DC.slots[k]);
  const gear = [0, 0, 0, 0, 0, 0];
  for (const it of Object.values(its)) if (it) for (let j = 0; j < 6; j++) gear[j] += it.stats[j + 2];
  const st = {}, lvb = dcLevelBase();
  DC_STATS.forEach((k, j) => {
    const typed = +DC.base[k] || 0;
    const base = DC.mode === 'level' && lvb ? lvb[k] : DC.mode === 'screen' ? typed - gear[j] : typed;
    st[k] = Math.max(0, Math.min(65535, base + gear[j]));
    st['base' + k] = base;
  });
  const w = its.w, acc = [its.ac1, its.ac2].filter(Boolean);
  const atk = Math.max(0, (w?.atk || 0) + acc.reduce((s, a) => s + a.atk, 0));
  const mag = Math.max(0, (w?.mag || 0) + acc.reduce((s, a) => s + a.mag, 0));     // stored MAG ATK (vt832)
  const hitB = ((w?.hit || 0) + acc.reduce((s, a) => s + a.hit, 0)) / 100;
  const critP = f32(0.0078125 + f32(((w?.crit || 0) + acc.reduce((s, a) => s + a.crit, 0)) / 255));
  // attack values: kinds [Slash, Thrust, Strike, Magic] from 1205 → battle order Slash, Strike, Thrust;
  // elements [Fire, Earth, Wind, Water] → Fire, Water, Wind, Earth (0x54c088 byte order); each kept in 0…255
  const cl = v => Math.max(0, Math.min(255, v));
  const k = w?.kinds || [0, 0, 0, 0], el = w?.el || [0, 0, 0, 0];
  const A = {Slash: cl(k[0]), Strike: cl(k[2]), Thrust: cl(k[1]), Magic: cl(k[3]), Fire: cl(el[0]), Water: cl(el[3]), Wind: cl(el[2]), Earth: cl(el[1])};
  // passive skills that work with this weapon (0x55de24) and change the hit: 武器修練 adds its ATK as is to the
  // attack (0x59f620 → damage block +76) and value 2 / 100 to the critical chance (0x59e768 → block +24); 底力 adds
  // attack × value / 100 × stage / 100, truncated, stage = 100 − whole part of 100 × HP ÷ Max HP, kept 1…100 (0x55d2d4).
  // Learned passives of the same status add up (0x5a451c), so Prowess 1, 2 and 3 add up. None of this shows on the Status screen.
  const menuAtk = atk + st.STR, pas = dcPassives(w?.e.t).filter(r => DC.pas[r.key]);
  let pAtk = 0, pCrit = 0;
  const fs = [];
  for (const r of pas) {
    if (r.b.pw) { pAtk += r.b.pw.atk; pCrit += r.b.pw.crit; }
    if (r.b.hp?.k === 'atk') fs.push(r.b.hp.v);
  }
  return {its, st, gear, lvb, atk, mag, menuMag: mag + st.INT, menuAtk, pAtk, fs, hitB, critP: f32(critP + f32(pCrit / 100)), pCrit, A,
    hit: f32(f32(0.2 * st.AGI) + f32(0.8 * st.DEX)), wt: w?.e.t, slay: w?.slay || 0};
}

// the attack of one hit of a skill (damage block B76, 0x5aaab8): stored ATK + the six stats × the skill's weights
// (0x5aa820, in the game's order of operations). Weights: the skill's HPダメージ row 180, each 0…15 → battle_base
// 0x9fdcef7b (×0.1); without row 180 the default STR × 1 (0x5a6d88). Then the passives: Prowess ATK as is, Final Stand
// from the attack before any status (0x59f87c reads the source block)
const DC_W0 = [10, 0, 0, 0, 0, 0];
function dcAtk(c, sk) {
  const wt = D.formulas?.wt || [];
  const w = (sk?.dm?.w || DC_W0).map(n => f32(wt[n] ?? n / 10));
  const s = ['STR', 'VIT', 'INT', 'SPR', 'AGI', 'DEX'].map(k => c.st[k]);
  let f = f32(s[2] * w[2]);
  f = f32(s[0] * w[0] + f); f = f32(s[4] * w[4] + f); f = f32(s[5] * w[5] + f); f = f32(s[1] * w[1] + f); f = f32(s[3] * w[3] + f);
  const b = f32(c.atk + f);
  const fsAdd = c.fs.reduce((t, v) => t + Math.trunc(f32(f32(Math.trunc(b) * f32(v / 100)) * f32(dcStage() / 100))), 0);
  return {b, w, fsAdd, atk: f32(b + c.pAtk + fsAdd)};
}
// skills of the equipped weapon's class with a damage value (player_skill wheels 1–6; the class of a weapon type:
// 0x5a46e0, the skill check 0x3ae474)
const DC_WCLASS = {1: 1, 2: 1, 3: 1, 6: 2, 18: 2, 22: 2, 19: 3, 26: 3, 5: 4, 21: 4, 7: 5, 23: 5, 4: 6, 20: 6};
// Magic (wheels 7 and 8): the skill check 0x3ae474 has no weapon test for them, so every damage spell is listed
function dcSkills(wt) {
  const cl = DC_WCLASS[wt];
  return (D.skills?.list || []).filter(r => r.dm && r.k !== 3 && r.n !== 'reserve' && (r.dm.mg ? r.c === 7 || r.c === 8 : r.c === cl))
    .map(r => ({...r, key: r.c + '|' + r.o}));
}
const DC_V = ['Slash', 'Strike', 'Thrust', 'Magic', 'Fire', 'Water', 'Wind', 'Earth', 'Holy'];

const dcStage = () => Math.min(100, Math.max(1, 100 - Math.floor(+DC.hpl || 0)));
// passive skills of D.skills that work with this weapon type and change physical damage or critical
function dcPassives(wt) {
  if (!wt) return [];
  return (D.skills?.list || []).filter(r => r.b?.wt?.includes(wt) && (r.b.pw || r.b.hp?.k === 'atk'))
    .map(r => ({...r, key: r.c + '|' + r.o}))
    .filter((r, i, a) => a.findIndex(x => x.n === r.n) === i);
}

// the enemy at a level (0x3a932c): the bracket that holds the level, each value on the line between the
// bracket's two levels
const hpDec = e => e & 0x8000 ? (e & 0x7fff) * 100 + 32767 : e;
const hpEnc = v => v <= 32767 ? v : 0x8000 | Math.trunc((v - 32767) / 100);
function dcLine(lo, hi, lv, l0, l1) {
  if (l1 <= l0) return lo;
  return lo + Math.trunc(f32(f32(f32(hi - lo) / (l1 - l0)) * (lv - l0) + 0.5));
}
function dcFoe(skey, lv) {
  const br = (D.calc?.st?.[skey] || []).find(b => b[0][0] <= lv && lv <= b[0][1]);
  if (!br) return null;
  const [[l0, l1], s, parts] = br;
  const v = i => dcLine(s[2 * i], s[2 * i + 1], lv, l0, l1);
  const hlo = hpDec(hpEnc(s[0])), hhi = hpDec(hpEnc(s[1]));
  const st = {HP: hpDec(hpEnc(dcLine(hlo, hhi, lv, l0, l1))), STR: v(3), VIT: v(4), INT: v(5), SPR: v(6), AGI: v(7), DEX: v(8)};
  st.eva = f32(f32(0.8 * st.AGI) + f32(0.2 * st.DEX));
  // part values (161): [Slash, Thrust, Strike, Fire, Water, Wind, Earth] → resistances by name
  st.parts = parts.map(p => ({Slash: p[0], Thrust: p[1], Strike: p[2], Fire: p[3], Water: p[4], Wind: p[5], Earth: p[6]}));
  return st;
}

// one physical hit of a skill (0x5aac48 → 0x5abb74 → 0x567e1c). kind = the first of Slash / Strike / Thrust / Magic the
// skill has a value for, else Slash; element = the first of Fire … Holy it has, else the attacker's highest element
function dcHit(c, foe, part, sk, atkB) {
  const v = sk.dm.v;
  const ki = v.slice(0, 4).findIndex(x => x), kind = DC_V[ki < 0 ? 0 : ki];
  let ei = v.slice(4).findIndex(x => x), elem = ei < 0 ? null : DC_V[4 + ei];
  if (!elem) { let best = 0; for (const n of ['Fire', 'Water', 'Wind', 'Earth']) if (c.A[n] > best) { best = c.A[n]; elem = n; } }
  const atkV = (c.A[kind] || 0) + v[DC_V.indexOf(kind)] + (elem ? (c.A[elem] || 0) + v[DC_V.indexOf(elem)] : 0);
  const res = (part[kind] || 0) + (elem ? part[elem] || 0 : 0);
  let m = f32(0.01 * (atkV - res));                // enemies have no defence values (0x3a932c sets them to 0)
  m = Math.max(-0.5, Math.min(1, m));
  const base = f32(atkB - f32(0.5 * foe.VIT));     // attack − 0.5 × (DEF + VIT); enemy DEF = 0
  const d = Math.min(9999, f32(base * f32(1 + m)));
  const cr = f32(d * 1.5);                         // critical: after the 9,999 cap
  // 0x567e1c: below 0 → 0, truncated; spread for physical hits: n or n − 1 when n ≥ 3 (0x5630f8 with x = 0);
  // then the bonuses of the chosen result (0x58f760): Slayer adds 0.1 × D, truncated
  const fix = x => Math.max(0, Math.trunc(x));
  const slay = x => DC.slayer ? Math.trunc(f32(x + f32(0.1 * x))) : x;
  const n = fix(d), nc = fix(cr);
  return {m, kind, elem, base, n: slay(n), lo: slay(n >= 3 ? n - 1 : n), nc: slay(nc), loc: slay(nc >= 3 ? nc - 1 : nc)};
}

// one magic hit (runtime effect 20, 0x58f254): block 0x563700 → 0x5aadd0 / 0x5aaea8, damage 0x5aba94, spread 0x5631b0.
// M36 = MAG ATK + INT (the MAG of the Status screen), M40 = enemy MAG DEF (0 for enemies) + SPR, M32 = power (row 170).
// m = 0.01 × (your Magic + the spell's Magic + your element + the spell's element − the part's Magic and element),
// element = the first of Fire … Holy the spell has, else Fire (0x5aaea8). No hit roll, no critical, no guard.
// Holy Light (skill ids 0xfdd256c2, 0x64db0778) on a target that is not of type 9 uses power × (1 + m) (0x5ab9f8).
function dcMagic(c, foe, part, sk) {
  const G = D.formulas?.mg;
  if (!G) return null;
  const v = sk.dm.v, ei = v.slice(4).findIndex(x => x > 0), elem = DC_V[4 + (ei < 0 ? 0 : ei)];
  const atkV = (c.A.Magic || 0) + v[3] + (c.A[elem] || 0) + v[DC_V.indexOf(elem)];
  const res = (part.Magic || 0) + (part[elem] || 0);
  let m = f32(f32(atkV - res) * G.k);
  m = Math.max(G.mlo, Math.min(G.mhi, m));
  const p = sk.dm.p, M36 = c.menuMag, M40 = foe.SPR;
  const holy = sk.i === 0xfdd256c2 || sk.i === 0x64db0778;
  let base;
  if (holy && !DC.undead) base = p;
  else {
    base = f32(f32(M36 - M40) * G.f + p);
    const hi = f32(p * G.hi), lo = f32(p * G.lo);
    base = base > hi ? hi : base < lo ? lo : base;
  }
  const d = Math.min(9999, f32(f32(base * m) + base));
  const n = Math.max(0, Math.trunc(d));
  // spread (0x5630f8): n − whole part of a random number in [0, n × 0.05); [0, 2) when n ≥ 3 and n × 0.05 < 1
  const nx = f32(n * G.sp), top = n >= 3 && nx < 1 ? 2 : nx;
  const lo = n - Math.max(0, Math.ceil(top) - 1);
  return {m, elem, base, n, lo, holy};
}

function dcQuests(name) {
  const qs = D.calc?.foes?.[name] || {}, out = [];
  for (const [q, byStats] of Object.entries(qs)) {
    const Q = D.quests?.[q];
    if (!Q || !DC_QUEST_KINDS.has(Q.k)) continue;
    for (const [sk, lvs] of Object.entries(byStats)) out.push({q, sk, lvs, Q});
  }
  return out.sort((a, b) => (a.lvs[0] - b.lvs[0]) || (a.Q.t || '').localeCompare(b.Q.t || ''));
}
const dcFoeNames = () => Object.keys(D.calc?.foes || {}).filter(n => dcQuests(n).length).sort((a, b) => a.localeCompare(b));

P.damage = () => {
  crumbs([['Tools', '#/'], ['Damage Calculator', '#/tools/damage']]);
  if (!DC) dcLoad();
  setTimeout(dcRender);
  return page(`<h1>Damage Calculator</h1><p class="lead">Pick your equipment, type your stats and choose an enemy of a quest: the
    calculator shows your hit and critical chance and the damage of one weapon skill or spell, with no buffs. Every rule is read from
    the game code (see <a href="#/tools/formulas">Game Formulas</a>).</p><div id="dcalc"></div>`);
};

function dcRender() {
  const el = document.getElementById('dcalc');
  if (!el) return;
  const c = dcChar();
  const qs = dcQuests(DC.foe);
  let pick = qs.find(x => x.q + '|' + x.sk === DC.q) || qs[0];
  if (pick && !pick.lvs.includes(+DC.lv)) DC.lv = pick.lvs[0];
  const foe = pick ? dcFoe(pick.sk, +DC.lv) : null;
  const num = (x, d = 1) => (Math.round(x * 10 ** d) / 10 ** d).toLocaleString('en-US');
  const pct = x => num(x * 100, 2) + '%';

  // ---- equipment ----
  const slotRow = ([k, label]) => {
    const sl = DC.slots[k], e = EQ(sl.id), ups = D.enhance?.[sl.id] || [];
    const it = c.its[k];
    let extra = '';
    if (e && ups.length) {
      extra += `<label>Enhancement <select data-dlv="${k}">${Array.from({length: ups.length + 1}, (_, i) => `<option value="${i}"${i === it.n ? ' selected' : ''}>+${i}</option>`).join('')}</select></label>`;
      if (e.s === 'w') extra += `<label>Element <select data-del="${k}"><option value="">None</option>${['Fire', 'Water', 'Wind', 'Earth'].map(n => `<option${sl.el === n ? ' selected' : ''}>${n}</option>`).join('')}</select></label>` +
        (sl.el ? `<label>Element Levels <select data-delv="${k}">${Array.from({length: it.n + 1}, (_, i) => `<option value="${i}"${i === Math.min(sl.elv, it.n) ? ' selected' : ''}>${i}</option>`).join('')}</select></label>` : '');
    }
    if (e && 'du' in e && e.s === 'w') extra += `<label title="Durability 0: the weapon's ATK, MAG ATK, critical bonus and enhancement stat bonuses are halved (game code: weapon vt96 / vt168 / vt176)"><input type="checkbox" data-dbr="${k}"${sl.broken ? ' checked' : ''}> Broken (Durability 0)</label>`;
    const sum = it ? [
      it.atk ? `ATK ${it.atk}` : '', it.mag ? `MAG ATK ${it.mag}` : '',
      ...BONUS_KEYS.slice(2).map((n, j) => it.stats[j + 2] ? `${n}${it.stats[j + 2] > 0 ? '+' : ''}${it.stats[j + 2]}` : ''),
      it.hit ? `Hit ${it.hit > 0 ? '+' : ''}${it.hit}` : '', it.crit ? `Critical +${num(it.crit / 255 * 100, 2)}%` : '',
      e.s === 'w' ? Object.entries({Slash: it.kinds[0], Strike: it.kinds[2], Thrust: it.kinds[1]}).filter(([, v]) => v).map(([n, v]) => `${n} ${v}`).join(' ') : '',
      e.s === 'w' ? it.el.map((v, j) => v ? `${DC_ELEM[j]} +${v}` : '').filter(Boolean).join(' ') : '',
      e.d ? `DEF ${e.d[0]}` : '',
    ].filter(Boolean).join(' · ') : '';
    return `<div class="dcrow"><span class="dcl">${esc(label)}</span>
      ${k === 'sh' && !sl.id && DC.slots.w.id && !DC_SHIELD_TYPES.has(EQ(DC.slots.w.id)?.t)
        ? `<span class="sub">Not with ${esc(D.items[DC.slots.w.id]?.t || 'this weapon')}: only a Sword, Cleaver, Shortsword or Spear takes a shield.</span>`
        : `<input class="dcin" list="dl-${k}" data-dsl="${k}" value="${esc(sl.id ? iname(sl.id) : '')}" placeholder="Type or pick…">`}
      ${sl.id ? `<a href="javascript:void 0" data-dclr="${k}" title="Remove">✕</a>` : ''}${extra}
      ${sum ? `<div class="dcsum sub">${esc(sum)}${sl.id ? ` · <a href="#/item/${sl.id}">Item Page</a>` : ''}</div>` : ''}</div>`;
  };
  const lists = DC_SLOTS.map(([k]) => `<datalist id="dl-${k}">${dcChoices(k).map(([n, id]) => {
    const e = EQ(id); const t = e.s === 'w' ? (D.items[id]?.t || '') + ' · ATK ' + e.a[0] : e.d ? 'DEF ' + e.d[0] : '';
    return `<option value="${esc(n)}" label="${esc(t)}">`; }).join('')}</datalist>`).join('');

  // ---- stats ----
  const lvMode = DC.mode === 'level' && c.lvb;
  const statIn = lvMode
    ? DC_STATS.map((k, j) => `<div class="dcst"><span>${k}</span><b>${c.st[k]}</b>
      <small class="sub">Level ${c.lvb['lv' + k]}${c.lvb[k] !== c.lvb['lv' + k] ? ` · Passives +${c.lvb[k] - c.lvb['lv' + k]}` : ''}${c.gear[j] ? ` · Gear ${c.gear[j] > 0 ? '+' : ''}${c.gear[j]}` : ''}</small></div>`).join('')
    : DC_STATS.map((k, j) => `<label class="dcst"><span>${k}</span><input type="number" min="0" max="9999" value="${+DC.base[k] || 0}" data-dst="${k}">
    <small class="sub">${DC.mode === 'screen' ? `Base ${c.st['base' + k]}` : `With Gear <b>${c.st[k]}</b>`}${c.gear[j] ? ` (${c.gear[j] > 0 ? '+' : ''}${c.gear[j]})` : ''}</small></label>`).join('');
  let lvBox = '';
  if (lvMode) {
    const L = D.calc.lv, ups = dcStatUps(), cls = Object.fromEntries((D.skills?.classes || []).map(x => [x.id, x.n]));
    const byStat = DC_STATS.map(k => [k, ups.filter(r => r.st === k)]).filter(([, l]) => l.length);
    lvBox = `<div class="gcopt"><label>Level <select data-dplv>${Array.from({length: L.n}, (_, i) => `<option${i + 1 === +DC.plv ? ' selected' : ''}>${i + 1}</option>`).join('')}</select></label></div>
      <p class="sub">Stat Up passives you learned (each adds its value to the stat; learned ones add up):</p>
      <div class="dcsup">${byStat.map(([k, l]) => `<div><b>${k}</b> ${l.map(r => `<label><input type="checkbox" data-dsup="${esc(r.key)}"${DC.sup[r.key] ? ' checked' : ''}> ${esc(cls[r.c] || '')} ${esc(r.n.replace(/^\w+ Up/, '').replace(/[()]/g, '').trim() || 'Lv. 1')} <span class="sub">+${r.v}</span></label>`).join(' ')}</div>`).join('')}</div>`;
  }

  // ---- target ----
  const foeOpts = `<datalist id="dl-foe">${dcFoeNames().map(n => `<option value="${esc(n)}">`).join('')}</datalist>`;
  const qOpts = qs.map(x => `<option value="${esc(x.q + '|' + x.sk)}"${x === pick ? ' selected' : ''}>${esc(x.Q.t || x.q)}${x.Q.gr ? ` · GR ${x.Q.gr}+` : ''} · Lv. ${x.lvs.join(', ')}</option>`).join('');
  const lvOpts = pick ? pick.lvs.map(l => `<option${l === +DC.lv ? ' selected' : ''}>${l}</option>`).join('') : '';

  let res = '';
  if (!foe) {
    res = `<p class="sub">${qs.length ? 'No stats for this level.' : 'This enemy is in no quest. Pick another enemy.'}</p>`;
  } else {
    const sks = dcSkills(c.wt);
    const sk = sks.find(x => x.key === DC.sk) || sks[0];
    if (!sk) {
      res = `<p class="sub">Pick a weapon to choose one of its skills.</p>`;
    } else {
      DC.sk = sk.key;
      res = sk.dm.mg ? dcMagicHtml(c, foe, pick, sk, sks) : dcPhysHtml(c, foe, pick, sk, sks);
    }
  }
  const foeBox = foe ? `<div class="dcfoe sub">Lv. ${DC.lv} · HP ${fmtN(foe.HP)} · STR ${foe.STR} · VIT ${foe.VIT} · INT ${foe.INT} · SPR ${foe.SPR} · AGI ${foe.AGI} · DEX ${foe.DEX}</div>` : '';
  const slayN = KILLER_NAMES[c.slay];

  el.innerHTML = lists + foeOpts + `
    ${sec('Equipment', '', 'var(--violet)')}
    <div class="dcslots">${DC_SLOTS.map(slotRow).join('')}</div>
    <p class="note">A shield goes only with a Sword, Cleaver, Shortsword or Spear: with a shield on, the weapon list shows only those, and other
      weapons leave the shield slot closed (the game's rule as players see it; the check was not found in the game code). A shield only changes your stats here, not the damage.
      Unnamed test items (“? ? ?”) are not listed.</p>
    ${sec('Your Stats', '', 'var(--violet)')}
    <div class="gcopt">${D.calc?.lv ? `<label><input type="radio" name="dcm" value="level"${DC.mode === 'level' ? ' checked' : ''}> From my level and passives</label>` : ''}
      <label><input type="radio" name="dcm" value="base"${DC.mode === 'base' ? ' checked' : ''}> I type them, without equipment</label>
      <label><input type="radio" name="dcm" value="screen"${DC.mode === 'screen' ? ' checked' : ''}> I type them from the Status screen, with the equipment above</label></div>
    ${lvBox}
    <div class="dcstats">${statIn}</div>
    <p class="note">${lvMode ? `Stats by level are read from the game: start values (<code>chara_btl_param</code> row 420) plus the gain of every level up to yours
      (<code>chara_levelup</code> row 520, the same for every race and gender). Game code: level-up <code>0x3c5b4c</code>, start values <code>0x38e780</code>.
      Levels go to ${D.calc.lv.n}: the table has no gains above that.` : 'Passive skills that raise a stat (STR Up…) are already in the Status screen: use those numbers with the last option.'}</p>
    ${dcPassHtml(c)}
    ${sec('Target', '', 'var(--violet)')}
    <div class="gcopt"><label>Enemy <input class="dcin" list="dl-foe" data-dfoe value="${esc(DC.foe)}" placeholder="Type or pick…"></label>
      ${qs.length ? `<label>Quest <select data-dq>${qOpts}</select></label><label>Level <select data-dlvl>${lvOpts}</select></label>` : ''}
      ${slayN ? `<label title="Slayer weapons deal 10% more to their family (game code: 0x5aa4fc). Which family each enemy belongs to is not mapped yet."><input type="checkbox" data-dslay${DC.slayer ? ' checked' : ''}> Enemy is a ${esc(slayN)} (Slayer +10%)</label>` : ''}</div>
    ${foeBox}
    ${sec('Result', '', 'var(--violet)')}${res}
    <p class="note">Not included: combo bonus, buffs and statuses, passive skills other than the ones above, Slayer (unless checked), extra effects of skills, Magic Damage Up statuses (no player skill gives them). The enemy's level in each quest is read from the quest's enemy table (<code>ene_grp</code> row 521) — Likely.</p>`;

  const q = (s, f) => el.querySelectorAll(s).forEach(f);
  const re = () => { dcSave(); dcRender(); };
  q('[data-dsl]', i => i.onchange = () => {
    const k = i.dataset.dsl, s = DC.slots[k];
    const id = dcIdOf(k, i.value.trim());
    // only what the slot's list offers (a shield only with a weapon that can take one, and the other way round)
    s.id = id && dcChoices(k).some(([, x]) => x === id) ? id : ''; s.lv = 0; s.elv = 0; s.el = ''; s.broken = false;
    re();
  });
  q('[data-dclr]', a => a.onclick = () => { DC.slots[a.dataset.dclr] = {id: '', lv: 0, el: '', elv: 0, broken: false}; re(); });
  q('[data-dlv]', s => s.onchange = () => { const x = DC.slots[s.dataset.dlv]; x.lv = +s.value; x.elv = Math.min(x.elv, x.lv); re(); });
  q('[data-del]', s => s.onchange = () => { const x = DC.slots[s.dataset.del]; x.el = s.value; x.elv = s.value ? x.lv : 0; re(); });
  q('[data-delv]', s => s.onchange = () => { DC.slots[s.dataset.delv].elv = +s.value; re(); });
  q('[data-dbr]', s => s.onchange = () => { DC.slots[s.dataset.dbr].broken = s.checked; re(); });
  q('[data-dst]', s => s.onchange = () => { DC.base[s.dataset.dst] = Math.max(0, Math.min(9999, +s.value || 0)); re(); });
  q('input[name=dcm]', r => r.onchange = () => {
    // keep the same character: turn the numbers into the other kind
    const cc = dcChar();
    DC.mode = r.value;
    if (r.value !== 'level') DC_STATS.forEach(k => { DC.base[k] = r.value === 'screen' ? cc.st[k] : cc.st['base' + k]; });
    re();
  });
  q('[data-dplv]', s => s.onchange = () => { DC.plv = +s.value; re(); });
  q('[data-dsup]', s => s.onchange = () => { DC.sup[s.dataset.dsup] = s.checked; re(); });
  q('[data-dfoe]', i => i.onchange = () => { if (D.calc?.foes?.[i.value.trim()]) { DC.foe = i.value.trim(); DC.q = ''; DC.lv = 0; } re(); });
  q('[data-dq]', s => s.onchange = () => { DC.q = s.value; DC.lv = 0; re(); });
  q('[data-dlvl]', s => s.onchange = () => { DC.lv = +s.value; re(); });
  q('[data-dslay]', s => s.onchange = () => { DC.slayer = s.checked; re(); });
  q('[data-dsk]', s => s.onchange = () => { DC.sk = s.value; re(); });
  q('[data-dund]', s => s.onchange = () => { DC.undead = s.checked; re(); });
  q('[data-dpas]', s => s.onchange = () => { DC.pas[s.dataset.dpas] = s.checked; re(); });
  q('[data-dhpl]', s => s.onchange = () => { DC.hpl = Math.max(0, Math.min(100, +s.value || 0)); re(); });
}
const dcNum = (x, d = 1) => (Math.round(x * 10 ** d) / 10 ** d).toLocaleString('en-US');
// the skill picker: the weapon's skills, then the spells
function dcSkillSel(sks, sk) {
  const opt = x => `<option value="${esc(x.key)}"${x === sk ? ' selected' : ''}>${esc(x.n)} (${esc(x.dm.v.map((y, j) => y ? DC_V[j] + ' ' + y : '').filter(Boolean).join(', '))}${x.dm.mg ? ', Power ' + x.dm.p : ''})</option>`;
  const grp = (t, l) => l.length ? `<optgroup label="${esc(t)}">${l.map(opt).join('')}</optgroup>` : '';
  return `<div class="gcopt"><label>Skill <select data-dsk>${grp('Weapon Skills', sks.filter(x => !x.dm.mg))}${grp('Elemental Magic', sks.filter(x => x.dm.mg && x.c === 7))}${grp('Divine Magic', sks.filter(x => x.dm.mg && x.c === 8))}</select></label></div>`;
}
// ---- result: one physical skill ----
function dcPhysHtml(c, foe, pick, sk, sks) {
  const num = dcNum;
  const pct = x => num(x * 100, 2) + '%';
  const A = dcAtk(c, sk);
  const ws = ['STR', 'VIT', 'INT', 'SPR', 'AGI', 'DEX'].map((k, j) => A.w[j] ? `${num(A.w[j], 1)} × ${k} ${c.st[k]}` : '').filter(Boolean).join(' + ');
  const vtxt = sk.dm.v.map((x, j) => x ? `${DC_V[j]} ${x > 0 ? '+' : ''}${x}` : '').filter(Boolean).join(' · ');
  const hitC = Math.max(0, Math.min(1, f32(0.9 + f32(0.001 * f32(c.hit - foe.eva)) + c.hitB)));
  const head = `${dcSkillSel(sks, sk)}
    <p class="sub">${esc(sk.n)}: ${esc(vtxt)} · Stat Weights ${sk.dm.w ? esc(ws) : esc(ws) + ' (Default)'}</p>
    <div class="gcstats dctiles">
    <div class="gcs"><span>Hit Chance</span><b>${pct(hitC)}</b></div>
    <div class="gcs"><span>Critical Chance</span><b>${pct(c.critP)}</b></div>
    <div class="gcs"><span>ATK (Status Screen)</span><b>${fmtN(c.menuAtk)}</b></div>
    <div class="gcs"><span>ATK of This Skill</span><b>${num(A.atk)}</b></div>
    <div class="gcs"><span>Your Hit Value</span><b>${num(c.hit)}</b></div>
    <div class="gcs"><span>Enemy Evasion</span><b>${num(foe.eva)}</b></div></div>`;
  let e0 = null;
  const rows = foe.parts.map((p, i) => {
    const h = dcHit(c, foe, p, sk, A.atk);
    if (!e0) e0 = h;
    const rtxt = ['Slash', 'Strike', 'Thrust', 'Fire', 'Water', 'Wind', 'Earth'].filter(k => p[k]).map(k => `${k} ${p[k] > 0 ? '+' : ''}${p[k]}`).join(' · ');
    const pn = D.calc?.pn?.[pick.sk]?.[i];
    return `<tr><td>${pn ? esc(pn) : i === 0 ? 'Whole Body' : 'Part ' + (i + 1)}<div class="sub">${esc(rtxt || 'No resistances')}</div></td>
      <td class="num">${num(h.m * 100, 0)}%</td>
      <td class="num">${h.lo === h.n ? fmtN(h.n) : fmtN(h.lo) + '–' + fmtN(h.n)}</td>
      <td class="num sub">${h.loc === h.nc ? fmtN(h.nc) : fmtN(h.loc) + '–' + fmtN(h.nc)}</td></tr>`;
  }).join('');
  return head + `<h3>Damage per Hit</h3>
    <p class="sub">One hit of ${esc(sk.n)}, outside a combo, with no buffs or statuses. Each hit lands on one body part; its values change the damage.
    Part names: the game's lock-on targets that hold each part (<code>.cfp</code> TARGET_FP); a target with two parts shows (1) and (2) —
    the first is used while its condition holds (for example before the head is broken, or while the enemy charges an attack).
    Kind: <b>${e0.kind}</b>${e0.elem ? ` · Element: <b>${e0.elem}</b>${sk.dm.v[DC_V.indexOf(e0.elem)] ? '' : ' (your weapon\'s, because the skill has none)'}` : ''}.</p>
    <div class="tbl dctbl"><table><thead><tr><th>Body Part</th><th title="m: kept between −50% and +100%">Bonus (m)</th><th>Normal</th><th>Critical</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="fbox"><div>ATK of this skill = stored ATK ${fmtN(c.atk)} + ${esc(ws)} = ${num(A.b)}${c.pAtk ? ` + ${fmtN(c.pAtk)} (Prowess)` : ''}${A.fsAdd ? ` + ${fmtN(A.fsAdd)} (Final Stand)` : ''} = ${num(A.atk)}</div>
      <div>Base = ${num(A.atk)} − 0.5 × VIT ${foe.VIT} = ${num(e0.base)}</div>
      <div>m = 0.01 × (your ${e0.kind} + the skill's ${e0.kind}${e0.elem ? ` + your ${e0.elem} + the skill's ${e0.elem}` : ''} − the part's values for both), kept between −0.5 and +1</div>
      <div>Damage = Base × (1 + m), at most 9,999 · Critical × 1.5 · Then n or n − 1</div></div>`;
}
// ---- result: one spell ----
function dcMagicHtml(c, foe, pick, sk, sks) {
  const num = dcNum;
  if (!D.formulas?.mg) return dcSkillSel(sks, sk) + '<p class="sub">The magic constants were not found in battle_base.</p>';
  const vtxt = sk.dm.v.map((x, j) => x ? `${DC_V[j]} ${x > 0 ? '+' : ''}${x}` : '').filter(Boolean).join(' · ');
  const G = D.formulas.mg;
  let e0 = null;
  const rows = foe.parts.map((p, i) => {
    const h = dcMagic(c, foe, p, sk);
    if (!e0) e0 = h;
    const rtxt = ['Fire', 'Water', 'Wind', 'Earth'].filter(k => p[k]).map(k => `${k} ${p[k] > 0 ? '+' : ''}${p[k]}`).join(' · ');
    const pn = D.calc?.pn?.[pick.sk]?.[i];
    return `<tr><td>${pn ? esc(pn) : i === 0 ? 'Whole Body' : 'Part ' + (i + 1)}<div class="sub">${esc(rtxt || 'No element resistances')}</div></td>
      <td class="num">${num(h.m * 100, 0)}%</td>
      <td class="num">${h.lo === h.n ? fmtN(h.n) : fmtN(h.lo) + '–' + fmtN(h.n)}</td></tr>`;
  }).join('');
  const holyBox = e0.holy ? `<div class="gcopt"><label title="Holy Light uses the full formula only on targets of type 9 (Undead, the same family number as Slayer weapons); on any other target it deals its power × (1 + m). Game code: 0x58f3e8 / 0x5ab9f8"><input type="checkbox" data-dund${DC.undead ? ' checked' : ''}> Enemy is Undead</label></div>` : '';
  const formula = e0.holy && !DC.undead
    ? `<div>Holy Light on a target that is not Undead: Damage = Power ${sk.dm.p} × (1 + m) = ${num(e0.base * (1 + e0.m))} (your MAG does not count)</div>`
    : `<div>Base = (MAG ${fmtN(c.menuMag)} − enemy SPR ${foe.SPR}) × ${G.f} + Power ${sk.dm.p}, kept between ${G.lo} × Power and ${fmtN(G.hi)} × Power = ${num(e0.base)}</div>
      <div>Damage = Base × (1 + m), at most 9,999</div>`;
  return dcSkillSel(sks, sk) + `<p class="sub">${esc(sk.n)}: ${esc(vtxt)} · Power ${sk.dm.p} · MP ${sk.mp}</p>
    <div class="gcstats dctiles">
    <div class="gcs"><span>MAG (Status Screen)</span><b>${fmtN(c.menuMag)}</b></div>
    <div class="gcs"><span>Power of This Spell</span><b>${sk.dm.p}</b></div>
    <div class="gcs"><span>Enemy SPR</span><b>${foe.SPR}</b></div>
    <div class="gcs"><span>Element</span><b>${e0.elem}</b></div></div>${holyBox}
    <h3>Damage per Hit</h3>
    <p class="sub">One hit of ${esc(sk.n)}, with no buffs or statuses. Spells have no hit roll, no critical and no guard
      (game code: runtime effects 12, 19 and 20 are queued, not 11, 13 or 14 — <code>0x58da64</code>). The body part's element value changes the damage.</p>
    <div class="tbl dctbl"><table><thead><tr><th>Body Part</th><th title="m: kept between ${G.mlo * 100}% and +${G.mhi * 100}%">Bonus (m)</th><th>Damage</th></tr></thead><tbody>${rows}</tbody></table></div>
    <div class="fbox"><div>MAG = MAG ATK ${fmtN(c.mag)} (weapon and accessories) + INT ${c.st.INT} = ${fmtN(c.menuMag)}</div>${formula}
      <div>m = ${G.k} × (your Magic + the spell's Magic + your ${e0.elem} + the spell's ${e0.elem} − the part's values for both), kept between ${G.mlo} and +${G.mhi}</div>
      <div>Then up to ${G.sp * 100}% less, at random (whole part of a random number below Damage × ${G.sp})</div></div>`;
}
function dcPassHtml(c) {
  const ps = dcPassives(c.wt);
  if (!c.wt) return '';
  const wt0 = D.items[DC.slots.w.id]?.t || 'weapon', wname = (/^[AEIOU]/.test(wt0) ? 'an ' : 'a ') + wt0;
  if (!ps.length) return `${sec('Passive Skills', '', 'var(--violet)')}<p class="sub">No passive skill changes the damage of ${esc(wname)}.</p>`;
  const row = r => {
    const extra = r.b.hp?.k === 'atk' && DC.pas[r.key] ? ` <label>HP Left <input type="number" min="0" max="100" value="${+DC.hpl}" data-dhpl style="width:64px">%</label>
      <span class="sub">Step ${dcStage()} of 100 · +${fmtN(Math.trunc(f32(f32(c.menuAtk * f32(r.b.hp.v / 100)) * f32(dcStage() / 100))))} ATK</span>` : '';
    return `<label><input type="checkbox" data-dpas="${esc(r.key)}"${DC.pas[r.key] ? ' checked' : ''}> ${esc(r.n)} <span class="sub">(${esc(r.b.a)})</span></label>${extra}`;
  };
  return `${sec('Passive Skills', '', 'var(--violet)')}
    <p class="sub">Check the ones you learned. Only the passives that work with ${esc(wname)} are listed. Their bonus is added in battle and
      does not show on the Status screen.</p>
    <div class="gcopt dcpas">${ps.map(row).join('<br>')}</div>
    ${c.pAtk || c.pCrit ? `<p class="sub">From passives: +${fmtN(c.pAtk)} ATK${c.pCrit ? ` · +${c.pCrit}% Critical` : ''}.</p>` : ''}
    <p class="note">Each learned Prowess level is its own passive, so Prowess 1, 2 and 3 add up (+5 +10 +15 = +30 ATK). Game code: <code>0x55de24</code>
      (passives that work with the weapon), <code>0x59f620</code> (ATK), <code>0x59e768</code> (critical), <code>0x55d2d4</code> (Final Stand step).</p>`;
}
const KILLER_NAMES = {1: 'Human', 2: 'Beast', 3: 'Insect', 4: 'Plant', 5: 'Troll', 6: 'Golem', 7: 'Dragon', 8: 'Elemental',
  9: 'Undead', 10: 'Daemos', 11: 'Lizard', 12: 'Gigas', 13: 'Incorruptus'};
