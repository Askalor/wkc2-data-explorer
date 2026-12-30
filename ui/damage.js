'use strict';
// ======================================================================
// Damage Calculator (Tools): one hit of a weapon skill or a spell, with the attack and hit buffs, against an enemy of a quest.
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
  try { s = JSON.parse(localStorage.getItem(DC_KEY + (window.WKVER || '')) || 'null'); } catch (e) { s = null; }
  DC = Object.assign({slots: {}, plv: 80, sup: {},
    foe: 'Fire Giant', q: '', lv: 0, tmode: 'q', mfoe: 'Fire Giant', mlv: 0, pas: {}, hpc: null, tab: 'eq', part: 0, buf: {}, dbf: {}, twin: false}, s || {});
  const [x, y] = ['ac1', 'ac2'].map(k => EQ(DC.slots[k]?.id)); if (x?.no?.includes(y?.y) && y.no.includes(x.y)) DC.slots.ac2 = dcEmpty();      // kept by an older version
  delete DC.hpl; delete DC.mode; delete DC.base;          // older saves: the stats were chosen among four ways
  for (const [k] of DC_SLOTS) DC.slots[k] = Object.assign({id: '', lv: 0, el: '', elv: 0, broken: false}, DC.slots[k] || {});
  // an older save may hold a shield with a weapon that cannot take one
  if (DC.slots.w.id && DC.slots.sh.id && !DC_SHIELD_TYPES.has(EQ(DC.slots.w.id)?.t)) DC.slots.sh = {id: '', lv: 0, el: '', elv: 0, broken: false};
}
function dcSave() { try { localStorage.setItem(DC_KEY + (window.WKVER || ''), JSON.stringify(DC)); } catch (e) { /* storage not available */ } }

const f32 = Math.fround;
const EQ = id => D.calc?.eq?.[id];
// equipment that fits a slot, by name (the first item of a name wins, as in the item lists). Unnamed test items
// ("? ? ? Armor…", names that start with "?") are left out: they cannot be equipped.
// Shield: only with a Shortsword, Sword, Cleaver or Spear (weapon types 1, 2, 3, 5) — the rule as it works in the game
// (reported by a player); the check itself was not found in the game code (the equip routine 0x3b6030 has none).
const DC_SHIELD_TYPES = new Set([1, 2, 3, 5]);
// own: also the items that nothing in the game gives (a copy the player has all the same)
function dcAll(slot, own) {
  const out = [], seen = new Set();
  for (const [id, e] of Object.entries(D.calc?.eq || {})) {
    const ok = slot === 'w' ? e.s === 'w' : slot === 'sh' ? e.s === 'sh' : slot.startsWith('ac') ? e.s === 'ac'
      : e.s === 'ar' && e.p === +slot.slice(2);
    const n = iname(id);
    if (ok && n && !/^[?(]/.test(n) && (own || inGame(id)) && !seen.has(n)) { seen.add(n); out.push([n, id]); }
  }
  return out.sort((a, b) => a[0].localeCompare(b[0]));
}
function dcChoices(slot, own) {
  const all = dcAll(slot, own);
  if (slot === 'w' && DC?.slots?.sh?.id) return all.filter(([, id]) => DC_SHIELD_TYPES.has(EQ(id)?.t));
  if (slot === 'sh' && DC?.slots?.w?.id && !DC_SHIELD_TYPES.has(EQ(DC.slots.w.id)?.t)) return [];
  return all;
}
// ---------- your own copies (core/live.py, read from RPCS3's memory) ----------
// The last reading is kept, so the calculator still has your items when the game is closed. Each copy comes with what
// it really adds (x: enhancement and appraisal, see _copy_stats), so appraised items are exact.
const DC_INV_KEY = 'wkc2.damage.inv';
let DCI = null, DCP = null;
function dcInvLoad() {
  if (DCI) return;
  try { DCI = JSON.parse(localStorage.getItem(DC_INV_KEY + (window.WKVER || '')) || 'null'); } catch (e) { DCI = null; }
  DCI = DCI || {items: [], t: 0}; DCI.state = '';
}
// after the name, as the game shows it: the letter of an appraised copy, else its level
const dcMark = sl => { const a = sl.own?.x?.s; return a ? ` ${{2: 'U', 3: 'G'}[a] || ''}`.trimEnd() : sl.lv ? `+${sl.lv}` : ''; };
const dcOwnKey = o => o.at + '|' + o.sn;
async function dcInvRead() {
  if (WEB || !API?.live_inventory) return;
  let v = null;
  try { v = await API.live_inventory(); } catch (e) { v = null; }
  DCI.state = v?.state || 'error';
  if (v?.state !== 'ok') return;
  DCI.items = v.items.filter(o => o.eq && EQ(o.id)).map(o => ({id: o.id, up: o.up, at: o.at, sn: o.sn, on: o.on || 0, x: o.x || null}));
  DCI.t = Date.now(); DCI.people = v.people || {};
  // the loaded character: its numbers of now; level and passives too when they changed in the game since
  const g = DC.game, now = g && DCI.people[g.at];
  if (now) {
    const same = g.lv === now.lv && String(g.sk) === String(now.sk);
    DC.game = {at: g.at, ...now};
    if (!same) dcFromGame();
  }
  try { localStorage.setItem(DC_INV_KEY + (window.WKVER || ''), JSON.stringify({items: DCI.items, people: DCI.people, t: DCI.t})); } catch (e) { /* storage not available */ }
  // copies already picked: take their numbers of now
  for (const [k] of DC_SLOTS) {
    const sl = DC.slots[k], o = sl.own && DCI.items.find(y => dcOwnKey(y) === dcOwnKey(sl.own) && y.id === sl.id);
    if (o) DC.slots[k] = dcOwnSlot(o);
  }
}
// the small ? with an explanation, and a closed block for the long ones
const dcTip = t => `<span class="gtip" tabindex="0" aria-label="${esc(t)}">?<span>${esc(t)}</span></span>`;
const dcMore = (h, t = 'Details') => `<details class="dcmore"${DCM[t] ? ' open' : ''} data-dmore="${t}"><summary>${t}</summary>${h}</details>`;
const DCM = {};
const dcEmpty = () => ({id: '', lv: 0, el: '', elv: 0, broken: false});
// a slot that holds one of your copies. lv, el, elv: the same as an item of the game would have (used by Edit)
function dcOwnSlot(o) {
  const x = o.x;
  return {id: o.id, lv: o.up || 0, el: x && x.n ? DC_ELEM[x.k - 2] || '' : '', elv: x?.n || 0, broken: !!x && 'du' in (EQ(o.id) || {}) && x.d <= 0, own: o};
}
const dcOwn = slot => { const ids = new Set(dcFit(slot)); return (DCI?.items || []).filter(o => ids.has(o.id) && !/^[?(]/.test(iname(o.id))); };
// ids that fit a slot, every copy of a name included
function dcFit(slot) {
  const names = new Set(dcChoices(slot, true).map(([n]) => n));
  return Object.entries(D.calc?.eq || {}).filter(([id, e]) => names.has(iname(id)) && (slot === 'w' ? e.s === 'w' : slot === 'sh' ? e.s === 'sh' : slot.startsWith('ac') ? e.s === 'ac' : e.s === 'ar' && e.p === +slot.slice(2))).map(([id]) => id);
}
// short text of what a slot's item adds
// an accessory just put on takes off the other one when its list has that one's type (item row 1211; the game's own rule, 0x3b74a0…0x3b7948)
let DCX = null;      // what it took off: [slot, its name, the name of the new one], shown until the next change
function dcAcOff(k) {
  const o = {ac1: 'ac2', ac2: 'ac1'}[k], a = o && DC.slots[k]?.id, b = o && DC.slots[o]?.id;
  DCX = null;
  if (!a || !b || !(EQ(a)?.no || []).includes(EQ(b)?.y)) return;
  DC.slots[o] = dcEmpty(); DCX = [o, iname(b), iname(a)];
}
function dcSum(it) {
  if (!it) return '';
  const e = it.e;
  return [
    it.atk ? `ATK ${it.atk}` : '', it.mag ? `MAG ATK ${it.mag}` : '',
    it.def ? `DEF ${it.def}` : '', it.res ? `RES ${it.res}` : '',
    (it.eld || []).map((v, j) => v ? `${DC_ELEM[j]} ${v > 0 ? '+' : ''}${v}` : '').filter(Boolean).join(' '),
    ...BONUS_KEYS.map((n, j) => it.stats[j] ? `${n}${it.stats[j] > 0 ? '+' : ''}${it.stats[j]}` : ''),
    it.hit ? `Hit ${it.hit > 0 ? '+' : ''}${it.hit}` : '', it.crit ? `Critical +${dcNum(it.crit / 255 * 100, 2)}%` : '',
    e.s === 'w' ? Object.entries({Slash: it.kinds[0], Strike: it.kinds[2], Thrust: it.kinds[1]}).filter(([, v]) => v).map(([n, v]) => `${n} ${v}`).join(' ') : '',
    e.s === 'w' ? it.el.map((v, j) => v ? `${DC_ELEM[j]} +${v}` : '').filter(Boolean).join(' ') : '',
    KILLER_NAMES[it.slay] ? `Slayer (${KILLER_NAMES[it.slay]}) +10%` : '',
  ].filter(Boolean).join(' · ');
}
// type filter of the picker: a weapon's class (the one its skills go by, DC_WCLASS: Axe holds Axes and Cudgels), the weight
// of armor and shields, the kind of an accessory
const DC_CLASS_IC = {1: 'ico_skil_swo', 2: 'ico_skil_bh_swo', 3: 'ico_skil_axe', 4: 'ico_skil_spr', 5: 'ico_skil_bow', 6: 'ico_skil_rod',
  7: 'ico_skil_elm', 8: 'ico_skil_div'};
const dcKind = (k, id) => k === 'w' ? String(DC_WCLASS[EQ(id)?.t] || '') : (k.startsWith('ac') ? D.items[id]?.s : D.items[id]?.t) || '';
function dcKinds(k) {
  const have = new Set([...dcChoices(k).map(([, id]) => id), ...dcOwn(k).map(o => o.id)].map(id => dcKind(k, id)).filter(Boolean));
  if (k !== 'w') { const o = ['Light', 'Medium', 'Heavy']; return [...have].sort((a, b) => o.indexOf(a) - o.indexOf(b) || a.localeCompare(b)).map(v => [v, v, '', '']); }
  const types = c => [...new Set(Object.entries(D.calc?.eq || {}).filter(([, e]) => e.s === 'w' && String(DC_WCLASS[e.t]) === c).map(([id]) => D.items[id]?.t).filter(Boolean))].sort();
  return [...have].sort().map(c => [c, D.skills?.classes?.find(x => String(x.id) === c)?.n || c, D.icons?.[DC_CLASS_IC[c]] || '', types(c).join(', ')]);
}
// can the loaded character equip it? The game's own check (0x3c4db4): a party member by the party mask, the avatar by race and
// sex (bi, read from the game; not known in an older reading: any avatar will do). Without a character, everything passes
function dcCan(id) {
  const g = DC.game, u = EQ(id)?.u, k = PARTY.indexOf(g?.at);
  if (!g || !u) return true;
  return k >= 0 ? !!(u[0] >> k & 1) : g.bi == null ? !!u[1] : !!(u[1] >> g.bi & 1);
}
// the picker of a slot: one search over your copies and every item of the game, yours first
function dcPickHtml(k) {
  const p = DCP, q = p.q.trim().toLowerCase(), hit = n => q.split(/\s+/).every(w => n.toLowerCase().includes(w));
  const other = k === 'ac1' ? 'ac2' : k === 'ac2' ? 'ac1' : null, used = other && DC.slots[other].own ? dcOwnKey(DC.slots[other].own) : '';
  const mine = p.f === 'game' ? [] : dcOwn(k).filter(o => hit(iname(o.id) + ' ' + o.at) && dcOwnKey(o) !== used && (DC.any || dcCan(o.id)) && (!p.c || dcKind(k, o.id) === p.c))
    .sort((a, b) => b.on - a.on || iname(a.id).localeCompare(iname(b.id)) || b.up - a.up);
  const all = p.f === 'mine' ? [] : dcChoices(k).filter(([n, id]) => hit(n) && (DC.any || dcCan(id)) && (!p.c || dcKind(k, id) === p.c));
  const kinds = dcKinds(k);
  const row = (id, attr, right, sl) => `<a class="dcpi" ${attr}>${iimg(id)}<span><b>${esc(iname(id))}${dcMark(sl)}</b>${right}<small>${esc(dcSum(dcItem(sl)))}</small></span></a>`;
  const N = 150;
  const st = DCI.state === 'ok' ? 'Read from the game now' : DCI.items.length ? `From the last reading, ${new Date(DCI.t).toLocaleString('en-GB', {dateStyle: 'short', timeStyle: 'short'})}` : 'Open the game in RPCS3 to see your items here';
  return `<div class="dcpk"><div class="dcpt"><input data-dpq placeholder="Search your items and the game's…" value="${esc(p.q)}">
      ${WEB ? '' : `<span class="gseg">${[['', 'All'], ['mine', 'Mine'], ['game', 'Game']].map(([v, l]) => `<button data-dpf="${v}"${p.f === v ? ' class="on"' : ''}>${l}</button>`).join('')}</span>`}<a href="javascript:void 0" data-dpx title="Close">✕</a></div>
    ${DC.game ? `<label class="dcpu"><input type="checkbox" data-dpu${DC.any ? '' : ' checked'}> Only What ${esc(DC.game.at)} Can Equip</label>` : ''}
    ${kinds.length > 1 ? `<div class="dcpc">${[['', 'All Types', '', ''], ...kinds].map(([v, n, ic, t]) => `<button data-dpc="${esc(v)}"${(p.c || '') === v ? ' class="on"' : ''}${t ? ` title="${esc(t)}"` : ''}>${ic ? `<img src="${ic}" alt="">` : ''}${esc(n)}</button>`).join('')}</div>` : ''}
    <div class="dcpl">${WEB || p.f === 'game' ? '' : `<h4>Your Items <small>${esc(st)}</small></h4>` + (mine.slice(0, N).map(o => row(o.id, `data-dpo="${esc(dcOwnKey(o))}"`,
      `${o.on ? '<i class="pill on">Equipped</i>' : ''}${o.x?.s ? '<i class="pill ap" title="The stats this copy got when it was appraised">Appraised</i>' : ''}<em>${esc(o.at)}</em>`, dcOwnSlot(o))).join('') || '<p class="sub">None for this slot.</p>') +
        (mine.length > N ? `<p class="sub">${fmtN(mine.length - N)} more: type to narrow the list.</p>` : '')}
      ${p.f === 'mine' ? '' : `${WEB ? '' : '<h4>All Items in the Game</h4>'}` + (all.slice(0, N).map(([, id]) => row(id, `data-dpi="${id}"`, `<em>${esc(D.items[id]?.t || '')}</em><span class="dcpw">${usedBy(id)}${EQ(id)?.u?.[3] > 1 ? `<em>Lv. ${EQ(id).u[3]}+${EQ(id).u[4] ? ` · GR ${EQ(id).u[4]}+` : ''}</em>` : ''}</span>`, {...dcEmpty(), id})).join('') || '<p class="sub">No item with this name.</p>') +
        (all.length > N ? `<p class="sub">${fmtN(all.length - N)} more: type to narrow the list.</p>` : '')}</div></div>`;
}
// the game's small face of a character (icons ico_cn_00…06 of its icon table: a silhouette for the avatar, the five of the
// party, and the sixth, a blue hawk helmet, for Scardigne)
const DC_FACES = ['Avatar', 'Leonard', 'Yulie', 'Eldore', 'Kara', 'Caesar', 'Scardigne'];
function dcFace(n) {
  const i = DC_FACES.indexOf(n), u = D.icons?.['ico_cn_0' + (i < 0 ? 6 : i)];
  return u ? `<img class="dcface" src="${u}" alt="">` : '';
}
// everything a character wears now
function dcWear(at) {
  const L = DCI.items.filter(o => o.at === at && o.on), out = {};
  for (const o of L) {
    const e = EQ(o.id), k = e.s === 'w' ? 'w' : e.s === 'sh' ? 'sh' : e.s === 'ac' ? (out.ac1 ? 'ac2' : 'ac1') : 'ar' + e.p;
    if (DC.slots[k] && !out[k]) out[k] = dcOwnSlot(o);
  }
  if (!Object.keys(out).length) return;
  for (const [k] of DC_SLOTS) DC.slots[k] = out[k] || dcEmpty();
  const g = DCI.people?.[at];
  DC.game = g ? {at, ...g} : null;
  dcFromGame();
}
// level and passives as the loaded character has them in the game. A learned passive always counts: the game builds
// the list from the learned skills alone (0x54b9d8 → 0x3be888), nothing has to be equipped
function dcFromGame() {
  const g = DC.game;
  if (!g) return;
  DC.plv = g.lv; DC.shot = null;
  if (!g.sk) return;
  const has = new Set(g.sk);
  DC.sup = {}; DC.pas = {};
  for (const r of D.skills?.list || []) if (r.k === 3 && has.has(r.x)) DC.sup[r.c + '|' + r.o] = DC.pas[r.c + '|' + r.o] = true;
}
// are level and passives still the ones of the game?
function dcAsGame() {
  const g = DC.game;
  if (!g || DC.shot || +DC.plv !== g.lv) return false;
  if (!g.sk) return true;
  const has = new Set(g.sk);
  return dcStatUps().every(r => !!DC.sup[r.key] === has.has(r.x)) &&
    (D.skills?.list || []).every(r => r.k !== 3 || !!DC.pas[r.c + '|' + r.o] === has.has(r.x));
}
// is the calculator holding exactly what the character wears? Then its sums must be the game's own
function dcCheck(c) {
  const g = DC.game;
  if (!g || DC.shot || +DC.plv !== g.lv) return null;
  const worn = (DCI?.items || []).filter(o => o.at === g.at && o.on).map(dcOwnKey).sort().join();
  const here = DC_SLOTS.map(([k]) => DC.slots[k].own).filter(Boolean).map(dcOwnKey).sort().join();
  if (worn !== here || DC_SLOTS.some(([k]) => DC.slots[k].id && !DC.slots[k].own)) return null;
  // the numbers the game keeps with the equipment on; it adds the passives later, so they are left out here too
  return [['HP', c.lvb.lvHP + c.pg[0], g.full[0]], ['MP', c.lvb.lvMP + c.pg[1], g.full[1]], ...DC_STATS.map((k, j) => [k, Math.max(0, c.lvb['lv' + k] + c.gear[j]), g.full[j + 2]]), ['ATK', c.atk, g.atk], ['MAG ATK', c.mag, g.mag]];
}

// one piece of equipment: what it adds, as the recalculation 0x3b0fe0 sums it
function dcItem(sl) {
  const e = EQ(sl.id);
  if (!e) return null;
  const ups = D.enhance?.[sl.id] || [];
  const n = Math.min(sl.lv || 0, ups.length), elv = sl.el && n ? Math.max(1, Math.min(sl.elv || 0, n)) : 0, a = n - elv;
  const half = sl.broken && 'du' in e;      // durability 0: weapon vt96 (+12) ≤ 0
  let atk = 0, mag = 0, el = 0;
  const add = [0, 0, 0, 0, 0, 0, 0, 0];
  // a normal level adds the stat table's value for the n-th normal level (vt84 0x3f3874, instance +40/+42);
  // an element level adds that element's value and leaves ATK alone (+48…+54); the stat bonus table goes by the
  // total level (instance +24…+38)
  for (let i = 0; i < a; i++) { atk += ups[i][2] || 0; mag += ups[i][3] || 0; }
  for (let i = 0; i < elv; i++) el += ups[i][7] || 0;
  for (let i = 0; i < n; i++) BONUS_KEYS.forEach((k, j) => { add[j] += ups[i][4]?.[k] || 0; });
  // one of your copies: what it adds is in the copy itself, enhancement and appraisal together. An appraised copy does
  // not use the item's own stat bonuses (0x3b0fe0 leaves row 1202 out when instance +23 is set)
  const x = sl.own?.x;
  if (x) { atk = x.a[0]; mag = x.a[1]; x.b.forEach((v, j) => { add[j] = v; }); }
  const r = {e, n: x ? sl.lv : n, stats: x?.s ? [0, 0, 0, 0, 0, 0, 0, 0] : e.b.slice(0, 8)};
  // stat bonuses: the item's own (1202, never halved) + its enhancement adds (halved, truncated, when broken)
  add.forEach((v, j) => { r.stats[j] += half ? Math.trunc(f32(v * 0.5)) : v; });
  if (e.s === 'w') {
    // ATK / MAG ATK: vt168 / vt172 — (1301 value + enhancement) × 0.5 when broken, truncated
    r.atk = Math.trunc(f32((e.a[0] + atk) * (half ? 0.5 : 1)));
    r.mag = Math.trunc(f32((e.a[1] + mag) * (half ? 0.5 : 1)));
    r.hit = e.a[2];
    r.crit = f32((e.a[3] + (x ? x.c * 255 : 0)) * (half ? 0.5 : 1));      // vt176 0x3ef0ec: record ÷ 255 + instance +44
    // elements (vt180…vt192): an enhanced element = its levels + the weapon's own value; once any element is
    // enhanced, the weapon's other elements count 0
    const enh = [0, 0, 0, 0];
    if (x) x.e.forEach((v, j) => { enh[j] = v; });
    else if (sl.el && elv) enh[DC_ELEM.indexOf(sl.el)] = el;
    const any = enh.some(v => v);
    r.el = e.e.map((v, j) => enh[j] ? enh[j] + v : any ? 0 : v);
    r.kinds = e.k;
    r.slay = e.a[4];
  } else if (e.s === 'ac') {
    r.atk = e.a[0]; r.mag = e.a[1]; r.hit = e.a[2]; r.crit = e.a[3];
  }
  // DEF and RES: the item's own value + enhancement or appraisal, in the same two places as a weapon's ATK and MAG ATK
  // (armor and shield vt168 0x3ee36c / vt172 0x3ee248, instance +40 / +42); element defence as a weapon's elements
  if (e.d) {
    const gear = e.s !== 'ac';
    r.def = e.d[0] + (gear ? atk : 0); r.res = (e.d[1] || 0) + (gear ? mag : 0);
    if (gear) { const enh = x ? x.e : [0, 0, 0, 0], any = enh.some(v => v); r.eld = (e.e || [0, 0, 0, 0]).map((v, j) => enh[j] ? enh[j] + v : any ? 0 : v); }
  }
  return r;
}
const BONUS_KEYS = ['HP', 'MP', 'STR', 'VIT', 'INT', 'SPR', 'AGI', 'DEX'];

// the player's stats without equipment from the level (D.calc.lv, see core.gamedata.player_levels): start values
// (chara_btl_param 420) + the level-up rows 1…level (chara_levelup 520), + the Stat Up passives checked (+5 each)
const DC_STAT_UP = /^\+(\d+) (STR|VIT|INT|SPR|AGI|DEX)$/;
// skills a player can learn: the ones of the skill menu (tr, learning_skill.cfg.bin). The others (the last ones of each class) are
// leftovers. A passive the loaded character really has always counts
const skReal = r => !!r.tr || !D.skills?.points;
function dcStatUps() {
  return (D.skills?.list || []).filter(r => r.k === 3 && (skReal(r) || DC.sup[r.c + '|' + r.o]) && DC_STAT_UP.test(r.b?.a || ''))
    .map(r => { const m = r.b.a.match(DC_STAT_UP); return {...r, key: r.c + '|' + r.o, st: m[2], v: +m[1]}; });
}
// Max HP and Max MP passives: [HP, MP]
const dcPoolUp = () => ['HP', 'MP'].map(k => (D.skills?.list || []).reduce((t, r) => {
  const m = r.k === 3 && DC.sup[r.c + '|' + r.o] && (r.b?.a || '').match(/^\+(\d+) Max (HP|MP)$/);
  return t + (m && m[2] === k ? +m[1] : 0);
}, 0));
function dcLevelBase() {
  const L = D.calc?.lv, out = {}, up = {}, g = DC.game;
  const at = (n, j) => { let v = L ? L.b[j + 2] : 0; for (let i = 0; L && i < Math.max(1, Math.min(L.n, n || 1)); i++) v += L.g[i][j + 2]; return v; };
  for (const r of dcStatUps()) if (DC.sup[r.key]) up[r.st] = (up[r.st] || 0) + r.v;
  // HP and MP work the same way (kinds 1 and 2 of the same list)
  const pool = dcPoolUp();
  ['HP', 'MP'].forEach((k, i) => { out['lv' + k] = at(+DC.plv, i - 2) + (g ? g.base[i] - at(g.lv, i - 2) : 0); out['up' + k] = pool[i]; });
  DC_STATS.forEach((k, j) => {
    // a character of the game: its own stats, moved along the level table when another level is tried
    const v = at(+DC.plv, j) + (g ? g.base[j + 2] - at(g.lv, j) : 0);
    out['lv' + k] = v; out['up' + k] = up[k] || 0; out[k] = v + (up[k] || 0);
    if (DC.shot && k in DC.shot) out[k] = DC.shot[k];          // read from a picture of the Status screen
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
    const base = lvb[k];
    st[k] = Math.max(0, Math.min(65535, base + gear[j]));
    st['base' + k] = base;
  });
  // Max HP / MP in battle: with the equipment + the HP Up / MP Up passives (0x5b9710)
  const pg = [0, 1].map(i => Object.values(its).reduce((t, it) => t + (it ? it.stats[i] : 0), 0));
  const hpMax = Math.max(1, lvb.lvHP + pg[0] + lvb.upHP), mpMax = Math.max(0, lvb.lvMP + pg[1] + lvb.upMP);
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
  const bf = dcBuffOn();
  for (const x of bf) if (x.d.el) A[x.d.el] += x.b.v[0];
  const bHit = bf.reduce((t, x) => x.d.hit ? f32(t + x.d.hit[0] * f32(x.b.v[x.d.hit[1]] / 100)) : t, 0);
  const bCrit = bf.reduce((t, x) => x.d.crit ? f32(t + f32(x.b.v[x.d.crit[1]] / 100)) : t, 0);
  const r = {its, st, gear, lvb, pg, hpMax, mpMax, atk, mag, menuMag: mag + st.INT, menuAtk, pAtk, fs, hitB: f32(hitB + bHit), bHit, bf,
    critP: f32(f32(critP + f32(pCrit / 100)) + bCrit), bCrit, pCrit, A,
    hit: f32(f32(0.2 * st.AGI) + f32(0.8 * st.DEX)), wt: w?.e.t, slay: w?.slay || 0};
  r.magB = r.menuMag + dcBuffAdd(r, 'mag', r.menuMag);     // MAG with the buffs (magic block +36)
  return r;
}

// the attack of one hit of a skill (damage block B76, 0x5aaab8): stored ATK + the six stats × the skill's weights
// (0x5aa820, in the game's order of operations). Weights: the skill's HPダメージ row 180, each 0…15 → battle_base
// 0x9fdcef7b (×0.1); without row 180 the default STR × 1 (0x5a6d88). Then the passives: Prowess ATK as is, Final Stand
// from the attack before any status (0x59f87c reads the source block)
const DC_W0 = [10, 0, 0, 0, 0, 0];
function dcAtk(c, sk) {
  // Shield Splitter: your DEF + VIT takes the place of the whole attack (0x58bedc copies block +84 over +76, after the
  // statuses), so ATK, Prowess and ATK buffs do nothing, and what a buff takes from or adds to your DEF counts
  if (sk?.dm?.df) {
    const b = Object.values(c.its).reduce((t, it) => t + (it?.def || 0), 0) + c.st.VIT, bAdd = dcBuffAdd(c, 'own', b);
    return {b, w: [0, 1, 0, 0, 0, 0], fsAdd: 0, bAdd, atk: f32(b + bAdd), df: b - c.st.VIT};
  }
  const wt = D.formulas?.wt || [];
  const w = (sk?.dm?.w || DC_W0).map(n => f32(wt[n] ?? n / 10));
  const s = ['STR', 'VIT', 'INT', 'SPR', 'AGI', 'DEX'].map(k => c.st[k]);
  let f = f32(s[2] * w[2]);
  f = f32(s[0] * w[0] + f); f = f32(s[4] * w[4] + f); f = f32(s[5] * w[5] + f); f = f32(s[1] * w[1] + f); f = f32(s[3] * w[3] + f);
  const b = f32(c.atk + f);
  const fsAdd = c.fs.reduce((t, v) => t + Math.trunc(f32(f32(Math.trunc(b) * f32(v / 100)) * f32(dcStage(c) / 100))), 0);
  const bAdd = dcBuffAdd(c, 'atk', b);
  return {b, w, fsAdd, bAdd, atk: f32(b + c.pAtk + fsAdd + bAdd)};
}
// skills of the equipped weapon's class with a damage value (player_skill wheels 1–6; the class of a weapon type:
// 0x5a46e0, the skill check 0x3ae474)
const DC_WCLASS = {1: 1, 2: 1, 3: 1, 6: 2, 18: 2, 22: 2, 19: 3, 26: 3, 5: 4, 21: 4, 7: 5, 23: 5, 4: 6, 20: 6};
// Magic (wheels 7 and 8): the skill check 0x3ae474 has no weapon test for them, so every damage spell is listed
function dcSkills(wt) {
  const cl = DC_WCLASS[wt];
  return (D.skills?.list || []).filter(r => r.dm && skReal(r) && r.k !== 3 && r.n !== 'reserve' && (r.dm.mg ? r.c === 7 || r.c === 8 : r.c === cl))
    .map(r => ({...r, key: r.c + '|' + r.o}));
}
const DC_V = ['Slash', 'Strike', 'Thrust', 'Magic', 'Fire', 'Water', 'Wind', 'Earth', 'Holy'];

// buffs from active skills (core.gamedata BUFFS). Per status: [sign, % value index, flat value index]. Each amount =
// whole part of (the value before any status × value % ÷ 100) + the flat value, all added up (0x59f808 reads the
// untouched block): ATK 0x59f620 / 0x59f4bc (physical block +76), MAG 0x59ef08 / 0x59ed8c (magic block +36), hit
// bonus +16 ± value ÷ 100 (0x59ea94 / 0x59e9d0, added to the chance by 0x5ab034), critical + value ÷ 100 (0x59e760).
// The same status never stacks (0x565ce8), so one skill per status.
// l: our English name of the status (the key is the game's own, Japanese); ic: its icons (core/icon_map STATUS_ICONS). A
// status that raises one thing and lowers another sets both flags in the game (table 0x1417018), so it has two icons
const DC_BUFF = {
  '物理攻撃力UP': {l: 'ATK Up', ic: 'atk_up', atk: [1, 0, 1]},
  '物理攻撃力UP、物理防御力DOWN': {l: 'ATK Up, DEF Down', ic: 'atk_up def_down', atk: [1, 0, 2], own: [-1, 1, 2]},
  '物理防御力UP、物理攻撃力DOWN': {l: 'DEF Up, ATK Down', ic: 'def_up atk_down', atk: [-1, 0, 2], own: [1, 0, 2]},
  '魔法力UP、魔法防御力DOWN': {l: 'MAG Up, MAG DEF Down', ic: 'mag_up mdef_down', mag: [1, 0, 2]},
  '魔法防御力UP、魔法力DOWN': {l: 'MAG DEF Up, MAG Down', ic: 'mdef_up mag_down', mag: [-1, 1, 2]},
  '命中率UP、回避率DOWN': {l: 'Hit Up, Evasion Down', ic: 'hit_up eva_down', hit: [1, 0]},
  '回避率UP、命中率DOWN': {l: 'Evasion Up, Hit Down', ic: 'eva_up hit_down', hit: [-1, 1]},
  'クリティカル率UP': {l: 'Critical Up', ic: '', crit: [1, 0]},
  // the four Seekers: + value 1 to that element's attack in the damage block (0x59fe74), next to the weapon's own, so it also counts
  // when a skill with no element takes the weapon's best one
  '炎属性値UP': {l: 'Fire Attack Up', ic: '', el: 'Fire'}, '水属性値UP': {l: 'Water Attack Up', ic: '', el: 'Water'},
  '風属性値UP': {l: 'Wind Attack Up', ic: '', el: 'Wind'}, '土属性値UP': {l: 'Earth Attack Up', ic: '', el: 'Earth'},
};
// the skills that apply each status, strongest first, one entry per name
function dcBuffSkills() {
  const g = {};
  for (const r of D.skills?.list || []) for (const b of r.bf || []) {
    if (!DC_BUFF[b.j] || r.n === 'reserve' || !skReal(r)) continue;
    const l = g[b.j] = g[b.j] || [];
    if (!l.some(x => x.n === r.n.replace(/^\+/, '')) && !l.some(x => x.n === r.n)) l.push({n: r.n, key: r.c + '|' + r.o, b});
  }
  for (const l of Object.values(g)) l.sort((x, y) => y.b.v[0] - x.b.v[0] || y.b.v[1] - x.b.v[1] || y.b.v[2] - x.b.v[2]);
  return g;
}
function dcBuffOn() {
  const g = dcBuffSkills(), out = [];
  for (const [j, key] of Object.entries(DC.buf || {})) {
    const x = (g[j] || []).find(y => y.key === key);
    if (x) out.push({j, n: x.n, b: x.b, d: DC_BUFF[j]});
  }
  return out;
}
function dcBuffAdd(c, kind, val) {
  const v0 = Math.trunc(val);
  return c.bf.reduce((t, x) => {
    const f = x.d[kind];
    if (!f) return t;
    return t + f[0] * (Math.trunc(f32(v0 * f32(x.b.v[f[1]] / 100))) + (x.b.v[f[2]] || 0));
  }, 0);
}
// Twin Blades: its status value 1 (battle_cmd row 160, core.gamedata buff_text), when picked
function dcTwinSkill() { return (D.skills?.list || []).find(r => r.bf?.some(b => b.j === '二刀流')); }
// it is a Sword skill: only a Sword, Cleaver or Shortsword can use it (skill class = weapon class, 0x3aeba0)
const dcTwinOk = () => { const r = dcTwinSkill(); return !!r && DC_WCLASS[EQ(DC.slots.w.id)?.t] === r.c; };
function dcTwin() { const r = dcTwinSkill(); return DC.twin && dcTwinOk() ? r.bf.find(b => b.j === '二刀流').v[0] : 0; }
// one status: its icons, its name and the list of skills. Without a status icon in the game, the icon of its first skill
function dcStRow(j, d, l, on, attr) {
  const own = (d.ic || '').split(' ').map(i => D.icons?.['st_' + i]).filter(Boolean).map(u => `<img src="${u}" alt="">`).join('');
  const sk = own ? null : (D.skills?.list || []).find(r => r.c + '|' + r.o === l[0]?.key);
  return `<label class="dcbf${l.some(x => x.key === on) ? ' on' : ''}"><span class="dcbi">${own || (sk ? skIco(sk) : '')}</span><b>${esc(d.l)}</b>
    <select ${attr}="${esc(j)}" title="${esc(l.filter(x => x.key === on).map(x => x.n + ' — ' + x.b.a)[0] || '')}"><option value="">None</option>${l.map(x => `<option value="${esc(x.key)}"${on === x.key ? ' selected' : ''}>${esc(x.n)} — ${esc(x.b.a)}</option>`).join('')}</select></label>`;
}
function dcBuffHtml(c) {
  const g = dcBuffSkills();
  const keys = Object.keys(DC_BUFF).filter(j => g[j]);
  return `<div class="dch"><h3>Buffs on You</h3>${dcTip('One skill per status: the same status does not stack (the stronger one stays), different statuses add up. Each % is taken from the value without buffs, then the flat value is added.')}</div>
    <div class="dcbfs">${keys.map(j => dcStRow(j, DC_BUFF[j], g[j], DC.buf[j], 'data-dbuf')).join('')}${dcTwinSkill() ? `<label class="dcbf${!dcTwinOk() ? ' off' : DC.twin ? ' on' : ''}"${dcTwinOk() ? '' : ' title="Needs a Sword, Cleaver or Shortsword"'}><span class="dcbi">${skIco(dcTwinSkill())}</span><input type="checkbox" data-dtwin${!dcTwinOk() ? ' disabled' : DC.twin ? ' checked' : ''}> <b>${esc(dcTwinSkill().n)}</b> <span class="sub">(${esc(dcTwinSkill().bf.find(b => b.j === '二刀流').a)}; ${dcTwinOk() ? 'Sword Skill' : 'Needs a Sword, Cleaver or Shortsword'})</span></label>` : ''}</div>
    ${dcMore(`<p class="note">Only the buffs that change ATK, MAG, hit, critical or an element. Game code: <code>0x565ce8</code> (which buffs stack),
      <code>0x59f620</code> / <code>0x59f4bc</code> (ATK), <code>0x59ef08</code> / <code>0x59ed8c</code> (MAG), <code>0x59ea94</code> / <code>0x59e9d0</code> (hit),
      <code>0x59e760</code> (critical), <code>0x59fe74</code> (element attack), <code>0x58fa98</code> → <code>0x5a2048</code> (Twin Blades: + the whole part of 30% of each physical hit, normal or critical, added like Slayer).${WEB ? '' : ' See <a href="#/skills/buffs">Buffs</a>.'}</p>`)}`;
}
// debuffs on the target (core.gamedata status_text, d = 1). The target's callback 0x59f2f4 lowers its defence B80
// (DEF + VIT; monsters have DEF 0) by 0x59f06c and its magic defence M40 (MAG DEF + SPR) by 0x59eb1c: each amount =
// whole part of (the value before any status × value 1 ÷ 100) + value 2. Element defence (target block +272 Fire,
// +276 Water, +280 Wind, +284 Earth) − whole part of (|value| × value 2 % + value 1) (0x5a0508 …, the callback
// 0x5a0a08); monsters have 0 there, so − value 1. The damage formulas subtract it (D[elem]): + 0.01 per point to m.
const DC_DEBUFF = {
  '物理防御力DOWN': {k: 'def', l: 'DEF Down', ic: 'def_down'},
  '魔法防御力DOWN': {k: 'mdef', l: 'MAG DEF Down', ic: 'mdef_down'},
  '炎属性耐性DOWN': {k: 'el', e: 'Fire', l: 'Fire Defence Down', ic: 'firedef_down'},
  '水属性耐性DOWN': {k: 'el', e: 'Water', l: 'Water Defence Down', ic: 'waterdef_down'},
  '風属性耐性DOWN': {k: 'el', e: 'Wind', l: 'Wind Defence Down', ic: 'winddef_down'},
  '土属性耐性DOWN': {k: 'el', e: 'Earth', l: 'Earth Defence Down', ic: 'earthdef_down'},
};
function dcDebuffSkills() {
  const g = {};
  const add = (r, b, key) => {
    if (b.d !== 1 || !DC_DEBUFF[b.j] || r.n === 'reserve') return;
    const l = g[b.j] = g[b.j] || [];
    if (!l.some(x => x.n === r.n.replace(/^\+/, '')) && !l.some(x => x.n === r.n)) l.push({n: r.n, key, b});
  };
  for (const r of D.skills?.list || []) if (skReal(r)) for (const b of r.bf || []) add(r, b, r.c + '|' + r.o);
  for (const r of D.skills?.knight || []) for (const b of r.bf || []) add(r, b, 'k|' + r.i);
  for (const l of Object.values(g)) l.sort((x, y) => y.b.v[0] - x.b.v[0] || y.b.v[1] - x.b.v[1]);
  return g;
}
function dcDebuffOn() {
  const g = dcDebuffSkills(), out = [];
  for (const [j, key] of Object.entries(DC.dbf || {})) {
    const x = (g[j] || []).find(y => y.key === key);
    if (x) out.push({j, n: x.n, b: x.b, d: DC_DEBUFF[j]});
  }
  return out;
}
function dcDefDown(val, kind) {
  const v0 = Math.trunc(val);
  return dcDebuffOn().reduce((t, x) => x.d.k === kind ? t + Math.trunc(f32(v0 * f32(x.b.v[0] / 100))) + (x.b.v[1] || 0) : t, 0);
}
const dcElemDown = e => !e ? 0 : dcDebuffOn().reduce((t, x) => x.d.k === 'el' && x.d.e === e
  ? t + Math.trunc(f32(f32(0 * f32(x.b.v[1] / 100)) + x.b.v[0])) : t, 0);
function dcDebuffHtml() {
  const g = dcDebuffSkills();
  const keys = Object.keys(DC_DEBUFF).filter(j => g[j]);
  return `<div class="dch"><h3>Debuffs on the Target</h3>${dcTip("One skill per status, as in the game; different statuses add up. DEF is the target's DEF + VIT (monsters have DEF 0), MAG DEF its MAG DEF + SPR; each % is taken from the value without debuffs, then the flat value is subtracted. Each point of element defence taken off adds 1% to hits of that element.")}</div>
    <div class="dcbfs">${keys.map(j => dcStRow(j, DC_DEBUFF[j], g[j], DC.dbf[j], 'data-ddbf')).join('')}</div>
    ${dcMore(`<p class="note">Game code: <code>0x59f2f4</code> (the target's statuses), <code>0x59f06c</code> (DEF), <code>0x59eb1c</code> (MAG DEF), <code>0x5a0a08</code> → <code>0x5a0508</code> … (element defence),
      <code>0x5abb74</code> / <code>0x5aaea8</code> (m). Not included: Holy Light's Undead debuff (the Undead damage cut is not in the calculator).${WEB ? '' : ' See <a href="#/skills/debuffs">Debuffs</a>.'}</p>`)}`;
}
// HP left (empty = full) and the step of Final Stand: 100 − the whole part of 100 × HP ÷ Max HP, kept 1…100 (0x55d2d4)
const dcHpLeft = c => DC.hpc == null ? c.hpMax : Math.max(1, Math.min(c.hpMax, DC.hpc));
const dcStage = c => Math.min(100, Math.max(1, 100 - Math.floor(100 * dcHpLeft(c) / c.hpMax)));
// passive skills of D.skills that work with this weapon type and change physical damage or critical
function dcPassives(wt) {
  if (!wt) return [];
  return (D.skills?.list || []).filter(r => r.b?.wt?.includes(wt) && (r.b.pw || r.b.hp?.k === 'atk') && (skReal(r) || DC.pas[r.c + '|' + r.o]))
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

// damage multiplier of a skill (battle_cmd row 710 → entry +14/+16, ÷ 100 by 0x425a14): both 0 → 1, one 0 → the
// other, else a random number between them. Runtime effect 29 (0x593898 → 0x5951bc / 0x5c3cb0) multiplies each result
// of a one-hit skill (row 650 = 1) by it after the hit: whole part, at most 9,999 (0x595134 → 0x5c3cb0).
// Skills of 2–5 hits (row 650 = hits): effect 29 first groups the results by target (0x589f40 adds each result to the
// group of its target, 0x5c25f8; 0x5896c4 reads a group) and counts the hits that landed (state ≠ 1, 0x5c3b38); with 2
// or more landed, every hit on that target is multiplied by 1 + (k − 1) × (landed − 1) / (hits − 1) (0x593a1c…0x593b38);
// with only 1 landed, × 1. So all hits landing → each × k. The game's damage line shows the sum of the hits.
function dcMult(sk) {
  const [a, b] = (sk.dm.x || [0, 0]).map(v => f32(v / 100));
  if (!a && !b) return [1, 1];
  if (!a) return [b, b];
  if (!b) return [a, a];
  return [Math.min(a, b), Math.max(a, b)];
}
// what a skill with a rule of its own adds to a hit x (dm.r, core.gamedata), like the other bonuses of 0x58f760 (added to the hit
// after the critical, before the whole part). s: {press, dist: 0 near / 1 / 2 far, hp: share of HP left, hate}
const dcOwn0 = () => ({press: 30, dist: 0, hp: 1, hate: 300});
function dcOwnAdd(r, x, s) {
  if (!r || r[0] === 'hit') return 0;
  if (r[0] === 'press') return f32(x * f32(f32(Math.min(r[1], Math.trunc(s.press / 5) * 5) / 100) * r[2]));
  if (r[0] === 'dist') return f32(x * f32(r[1 + s.dist] / 100)) - x;
  if (r[0] === 'hp') return Math.trunc(f32(f32(r[1] / 100) * f32(f32(1 - s.hp) * x)));
  return Math.trunc(f32(f32(r[1] / 100) * f32(Math.min(1, s.hate / r[2]) * x)));
}
const dcTimes = (n, k) => Math.min(9999, Math.trunc(f32(n * k)));
function dcMultTxt(sk) {
  const [a, b] = dcMult(sk), r = x => +x.toFixed(2);
  if (sk.dm.h > 1) return `${sk.dm.h} hits: with L of them landing (2 or more), each landed hit × 1 + (k − 1) × (L − 1) ÷ ${sk.dm.h - 1}, k = ${a === b ? r(a) : r(a) + ' to ' + r(b)} (so × k when all land, × 1 if only one lands)`;
  return a === b ? `× ${r(a)}` : `× ${r(a)} to ${r(b)} (random)`;
}

// Slayer weapons, physical hits only (the magic routine 0x58f254 never asks for it)
const dcSlay = x => f32(x * f32(1.1) - x), dcKills = (c, foe) => c.slay > 0 && c.slay === foe.fam;

// one physical hit of a skill (0x5aac48 → 0x5abb74 → 0x567e1c). kind = the first of Slash / Strike / Thrust / Magic the
// skill has a value for, else Slash; element = the first of Fire … Holy it has, else the attacker's highest element
function dcHit(c, foe, part, sk, atkB) {
  const v = sk.dm.v;
  const ki = v.slice(0, 4).findIndex(x => x), kind = DC_V[ki < 0 ? 0 : ki];
  let ei = v.slice(4).findIndex(x => x), elem = ei < 0 ? null : DC_V[4 + ei];
  if (!elem) { let best = 0; for (const n of ['Fire', 'Water', 'Wind', 'Earth']) if (c.A[n] > best) { best = c.A[n]; elem = n; } }
  const atkV = (c.A[kind] || 0) + v[DC_V.indexOf(kind)] + (elem ? (c.A[elem] || 0) + v[DC_V.indexOf(elem)] : 0);
  const res = (part[kind] || 0) + (elem ? part[elem] || 0 : 0);
  let m = f32(0.01 * (atkV - res + dcElemDown(elem)));   // enemies have no defence values (0x3a932c sets them to 0); element debuffs lower them
  m = Math.max(-0.5, Math.min(1, m));
  const base = f32(atkB - f32(0.5 * (foe.B80 ?? foe.VIT)));   // attack − 0.5 × (DEF + VIT); enemy DEF = 0; minus DEF debuffs
  const d = Math.min(9999, f32(base * f32(1 + m)));
  const cr = f32(d * 1.5);                         // critical: after the 9,999 cap
  // 0x567e1c: below 0 → 0, truncated; spread for physical hits: n or n − 1 when n ≥ 3 (0x5630f8 with x = 0);
  // then the bonuses of the chosen result (0x58f760), truncated at the end
  const fix = x => Math.max(0, Math.trunc(x));
  // Twin Blades (二刀流): + whole part of D × value 1 ÷ 100 (0x58fa98 → 0x5a2048, D = the hit as dealt, normal or
  // critical, after the spread: f30 from 0x567e1c); Slayer: + D × 1.1 − D when the weapon's family
  // (item 1301[4]) is the enemy's (chara_visual 340; 0x55b558); the sum is truncated
  const tw = dcTwin(), kill = dcKills(c, foe);
  const own = {...dcOwn0(), ...DC.own, hp: dcHpLeft(c) / c.hpMax};
  const slay = x => { let t = x + dcOwnAdd(sk.dm.r, x, own); if (tw) t += Math.trunc(f32(x * f32(tw / 100))); if (kill) t = f32(t + dcSlay(x)); return Math.trunc(t); };
  const n = fix(d), nc = fix(cr);
  const [k0, k1] = dcMult(sk), h = sk.dm.h || 1;
  const r = {m, kind, elem, base, k: [k0, k1], n: dcTimes(slay(n), k1), lo: dcTimes(slay(n >= 3 ? n - 1 : n), k0),
    nc: dcTimes(slay(nc), k1), loc: dcTimes(slay(nc >= 3 ? nc - 1 : nc), k0), h};
  // several hits on the same part, all landing, no criticals: the sum the game shows; one landed: that hit × 1
  if (h > 1) {
    // L hits landed (state ≠ 1, 0x5c3b38): with L ≥ 2 every landed hit is × 1 + (k − 1) × (L − 1) ÷ (hits − 1)
    // (single floats: fsubs, fmuls, fdivs, fadds at 0x593ac4…0x593b0c), with L = 1 × 1; whole part, at most 9,999
    // (0x5c3cb0, 0x5ab2f8). The game shows the sum of the landed hits.
    // Critical (runtime effect 13, 0x58a63c → 0x562f48) is rolled for each hit on its own; a critical hit is × 1.5
    // and counts as landed, so a mix is the sum of each hit's own value
    const fL = (k, L) => L < 2 ? 1 : f32(f32(f32(f32(k - 1) * (L - 1)) / (h - 1)) + 1);
    const tot = x => Array.from({length: h}, (_, i) => h - i).map(L => [L,
      L * dcTimes(slay(x >= 3 ? x - 1 : x), fL(k0, L)), L * dcTimes(slay(x), fL(k1, L))]);
    r.byL = tot(n); r.byLc = tot(nc);
  }
  return r;
}

// one magic hit (runtime effect 20, 0x58f254): block 0x563700 → 0x5aadd0 / 0x5aaea8, damage 0x5aba94, spread 0x5631b0.
// M36 = MAG ATK + INT (the MAG of the Status screen), M40 = enemy MAG DEF (0 for enemies) + SPR, M32 = power (row 170).
// m = 0.01 × (your Magic + the spell's Magic + your element + the spell's element − the part's Magic and element),
// element = the first of Fire … Holy the spell has, else Fire (0x5aaea8). No critical, no guard; the hit roll is effect 19.
// Holy Light (skill ids 0xfdd256c2, 0x64db0778) on a target that is not of type 9 uses power × (1 + m) (0x5ab9f8).
function dcMagic(c, foe, part, sk) {
  const G = D.formulas?.mg;
  if (!G) return null;
  const v = sk.dm.v, ei = v.slice(4).findIndex(x => x > 0), elem = DC_V[4 + (ei < 0 ? 0 : ei)];
  const atkV = (c.A.Magic || 0) + v[3] + (c.A[elem] || 0) + v[DC_V.indexOf(elem)];
  const res = (part.Magic || 0) + (part[elem] || 0);
  let m = f32(f32(atkV - res + dcElemDown(elem)) * G.k);
  m = Math.max(G.mlo, Math.min(G.mhi, m));
  const p = sk.dm.p, M36 = c.magB, M40 = foe.M40 ?? foe.SPR;
  const holy = sk.i === 0xfdd256c2 || sk.i === 0x64db0778;
  let base;
  if (holy && foe.fam !== 9) base = p;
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
  const [k0, k1] = sk.dm.h > 1 ? [1, 1] : dcMult(sk);
  return {m, elem, base, n: dcTimes(n, k1), lo: dcTimes(lo, k0), k: [k0, k1], holy};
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
// "By Monster": every stats table of the monster (D.calc.mons: name → stats key → place → levels met there), with the
// level range its brackets cover; any level in that range can be picked (e.g. read in game with a level patch)
const dcMonNames = () => Object.keys(D.calc?.mons || {}).sort((a, b) => a.localeCompare(b));
function dcMonVars(name) {
  return Object.entries(D.calc?.mons?.[name] || {}).map(([sk, places]) => {
    const brs = D.calc?.st?.[sk] || [];
    const lo = Math.min(...brs.map(b => b[0][0])), hi = Math.max(...brs.map(b => b[0][1]));
    const met = Object.values(places).flat();
    return {sk, places, lo, hi, first: met.length ? Math.min(...met) : lo};
  }).filter(v => isFinite(v.lo)).sort((a, b) => a.lo - b.lo || a.first - b.first);
}
const dcPlaceName = k => k.startsWith('f:') ? mname(k.slice(2)) : (D.quests?.[k.slice(2)]?.t || k.slice(2));
const dcFoeNames = () => Object.keys(D.calc?.foes || {}).filter(n => dcQuests(n).length).sort((a, b) => a.localeCompare(b));

P.damage = () => {
  crumbs([['Tools', '#/'], ['Damage Calculator', '#/tools/damage']]);
  if (!DC) dcLoad();
  dcInvLoad(); DCP = null;
  setTimeout(dcRender);
  if (!WEB) dcInvRead().then(() => { if (DCI.state === 'ok' && !DCP) { dcSave(); dcRender(); } });
  return page(`<h1>Damage Calculator${WEB ? ' <span class="pill">Beta</span>' : ''}</h1><p class="lead">Set up your character on the left; the damage on the right follows every change. Every rule is read from the game code${WEB ? '' : ' (see <a href="#/tools/formulas">Game Formulas</a>)'}.</p><div id="dcalc"></div>`);
};

function dcRender() {
  const el = document.getElementById('dcalc');
  if (!el) return;
  const c = dcChar();
  const qs = dcQuests(DC.foe);
  let pick = qs.find(x => x.q + '|' + x.sk === DC.q) || qs[0];
  if (pick && !pick.lvs.includes(+DC.lv)) DC.lv = pick.lvs[0];
  // the monster's stats table for the level: one whose brackets hold it, the general one first (common, then the
  // map's, then a quest's own); a level no table covers is moved to the nearest level that one does
  const mvs = dcMonVars(DC.mfoe);
  const mlo = mvs.length ? Math.min(...mvs.map(v => v.lo)) : 0, mhi = mvs.length ? Math.max(...mvs.map(v => v.hi)) : 0;
  if (mvs.length && !DC.mlv) DC.mlv = Math.min(...mvs.map(v => v.first));
  if (mvs.length) DC.mlv = Math.max(mlo, Math.min(mhi, DC.mlv));
  const rank = v => (v.sk.startsWith('common:') ? 0 : v.sk.startsWith('map_') ? 1 : 2);
  const mv = mvs.filter(v => dcFoe(v.sk, DC.mlv)).sort((a, b) => rank(a) - rank(b) || Object.keys(b.places).length - Object.keys(a.places).length)[0]
    || mvs.sort((a, b) => rank(a) - rank(b))[0];
  const byMon = DC.tmode === 'm';
  const qpick = pick;
  if (byMon) pick = mv ? {sk: mv.sk} : null;
  const foe0 = pick ? dcFoe(pick.sk, byMon ? +DC.mlv : +DC.lv) : null;
  const foe = foe0 ? {...foe0, fam: D.calc.fam?.[byMon ? DC.mfoe : DC.foe], B80: foe0.VIT - dcDefDown(foe0.VIT, 'def'), M40: foe0.SPR - dcDefDown(foe0.SPR, 'mdef')} : null;
  const num = (x, d = 1) => (Math.round(x * 10 ** d) / 10 ** d).toLocaleString('en-US');
  const pct = x => num(x * 100, 2) + '%';

  // ---- equipment ----
  const slotRow = ([k, label]) => {
    const sl = DC.slots[k], e = EQ(sl.id), ups = D.enhance?.[sl.id] || [];
    const it = c.its[k];
    let extra = '';
    if (sl.own) {
      extra += sl.own.apr ? `<span class="pill on" title="Rank G with these three stats, each at the middle of what the appraiser can give">Appraised · ${esc(opAprTxt(sl.own))}</span>` : `<span class="pill on" title="One of your copies (${esc(sl.own.at)}), with the numbers it has in the game">Yours${sl.el ? ` · ${sl.el} ${sl.elv}` : ''}${sl.own.x?.s ? ' · Appraised' : ''}</span>` +
        (ups.length && !sl.own.x?.s ? `<a href="javascript:void 0" data-ded="${k}" title="Try another enhancement on this item (as an item of the game, not your copy)">Change Enhancement</a>` : '');
    } else if (e && ups.length) {
      extra += `<label>Enhancement <select data-dlv="${k}">${Array.from({length: ups.length + 1}, (_, i) => `<option value="${i}"${i === it.n ? ' selected' : ''}>+${i}</option>`).join('')}</select></label>`;
      if (e.s === 'w' && it.n) extra += `<label>Element <select data-del="${k}"><option value="">None</option>${['Fire', 'Water', 'Wind', 'Earth'].map(n => `<option${sl.el === n ? ' selected' : ''}>${n}</option>`).join('')}</select></label>` +
        (sl.el ? `<label>Element Levels <select data-delv="${k}">${Array.from({length: it.n}, (_, i) => i + 1).map(i => `<option value="${i}"${i === Math.max(1, Math.min(sl.elv, it.n)) ? ' selected' : ''}>${i}</option>`).join('')}</select></label>` : '');
    }
    if (e && 'du' in e && e.s === 'w') extra += `<label title="Durability 0: the weapon's ATK, MAG ATK, critical bonus and enhancement stat bonuses are halved (game code: weapon vt96 / vt168 / vt176)"><input type="checkbox" data-dbr="${k}"${sl.broken ? ' checked' : ''}> Broken (Durability 0)</label>`;
    const sum = dcSum(it);
    const shut = k === 'sh' && !sl.id && DC.slots.w.id && !DC_SHIELD_TYPES.has(EQ(DC.slots.w.id)?.t);
    if (DCX?.[0] === k && !sl.id) extra += `<span class="sub">${esc(DCX[1])} came off: it cannot be worn with ${esc(DCX[2])}</span>`;
    return `<div class="dceq${sl.id ? '' : ' none'}${DCP?.k === k ? ' on' : ''}"><div class="dceq-h"><span>${esc(label)}</span>${sl.id ? `<a href="javascript:void 0" data-dclr="${k}" title="Remove">✕</a>` : ''}</div>
      ${shut ? `<span class="sub">Not with ${/^[AEIOU]/.test(D.items[DC.slots.w.id]?.t || '') ? 'an' : 'a'} ${esc(D.items[DC.slots.w.id]?.t || 'weapon of this type')}</span>`
        : `<button class="dcpb" data-dpk="${k}">${sl.id ? iimg(sl.id) + `<b>${esc(iname(sl.id) + (sl.own ? dcMark(sl) : ''))}</b>` : '<span class="sub">+ Pick an Item</span>'}</button>`}
      ${sum ? `<div class="dcsum sub">${esc(sum)}${WEB ? '' : ` · <a href="#/item/${sl.id}">Item Page</a>`}</div>` : ''}${extra ? `<div class="dceq-x">${extra}</div>` : ''}</div>${DCP?.k === k ? `<div class="dcph">${dcPickHtml(k)}</div>` : ''}`;
  };
  // the avatar first, then the game's own order
  const wear = [...new Set((DCI?.items || []).filter(o => o.on).map(o => o.at))].sort((a, b) => (b === 'Avatar') - (a === 'Avatar'));
  const wearHtml = WEB ? '' : `<div class="dcchars">${wear.length ? `${wear.map(n => `<button class="btn sm${DC.game?.at === n ? ' on' : ''}" data-dwear="${esc(n)}" title="Load what ${esc(n)} wears now, with level and passives">${dcFace(n)}${esc(n)}</button>`).join('')}` : `<span class="sub">${DCI?.state === 'ok' ? 'No character wears anything the calculator knows.' : 'With the game open in RPCS3, your characters\' gear can be loaded here.'}</span>`}</div>`;

  // ---- stats ----
  const chk = dcCheck(c), bad = (chk || []).filter(([, a, b]) => a !== b);
  const chkHtml = !chk ? '' : bad.length ? `<p class="dcbad">Not the same as the game: ${bad.map(([n, a, b]) => `${n} ${a}, in the game ${b}`).join(' · ')}</p>`
    : `<span class="dcok" title="Level and equipment give the same numbers the game keeps: ${chk.map(([n, a]) => `${n} ${a}`).join(' · ')}">✓ Same as the Game</span>`;
  const sg = v => `${v > 0 ? '+' : '−'}${Math.abs(v)}`;
  const statIn = [['HP', c.hpMax, c.pg[0]], ['MP', c.mpMax, c.pg[1]]].map(([k, v, gr]) => `<div class="dcst"><span>${k}</span><b>${v}</b><small class="sub">Level ${c.lvb['lv' + k]}${c.lvb['up' + k] ? ` · Passives +${c.lvb['up' + k]}` : ''}${gr ? ` · Gear ${sg(gr)}` : ''}</small></div>`).join('') + DC_STATS.map((k, j) => `<div class="dcst"><span>${k}</span><b>${c.st[k]}</b><small class="sub">${DC.shot && k in DC.shot ? `Without Gear ${c.lvb[k]}`
    : `Level ${c.lvb['lv' + k]}${c.lvb['up' + k] ? ` · Passives +${c.lvb['up' + k]}` : ''}`}${c.gear[j] ? ` · Gear ${sg(c.gear[j])}` : ''}</small></div>`).join('');
  const L = D.calc?.lv, g = DC.game;
  const who = DC.shot ? `<span class="pill on">From Your Screenshot</span><a href="javascript:void 0" data-dshot title="Use level and passives instead">✕</a>`
    : g ? `<span class="dcwho">${dcFace(g.at)}${esc(g.at)}</span>` : '';
  const statHead = `<div class="gcopt dcsh">${who}${L && !DC.shot ? `<label>Level <select data-dplv>${Array.from({length: L.n}, (_, i) => `<option${i + 1 === +DC.plv ? ' selected' : ''}>${i + 1}</option>`).join('')}</select></label>` : ''}
    ${chkHtml && !bad.length ? chkHtml : ''}${g && !dcAsGame() ? `<a href="javascript:void 0" data-dback>Back to the Game's Level and Passives</a>` : ''}</div>${bad.length ? chkHtml : ''}
    ${g && !g.sk ? '<p class="sub">The passives of this character were not read yet: with the game open, choose the character again.</p>' : ''}`;

  // ---- target ----
  const foeOpts = `<datalist id="dl-foe">${dcFoeNames().map(n => `<option value="${esc(n)}">`).join('')}</datalist><datalist id="dl-mon">${dcMonNames().map(n => `<option value="${esc(n)}">`).join('')}</datalist>`;
  const qOpts = qs.map(x => `<option value="${esc(x.q + '|' + x.sk)}"${x === qpick ? ' selected' : ''}>${esc(x.Q.t || x.q)}${x.Q.gr ? ` · GR ${x.Q.gr}+` : ''} · Lv. ${x.lvs.join(', ')}</option>`).join('');
  const lvOpts = qpick ? qpick.lvs.map(l => `<option${l === +DC.lv ? ' selected' : ''}>${l}</option>`).join('') : '';

  const sks = dcSkills(c.wt), sk = sks.find(x => x.key === DC.sk) || sks[0];
  const why = !foe ? (byMon ? (mv ? 'No stats for this level.' : 'Pick an enemy.') : qs.length ? 'No stats for this level.' : 'This enemy is in no quest. Pick another enemy.')
    : !sk ? 'Pick a weapon to choose one of its skills.' : '';
  const res = why ? null : sk.dm.mg ? dcMagicRes(c, foe, pick, sk) : dcPhysRes(c, foe, pick, sk);
  const foeBox = foe ? `<div class="dcfoe">${['HP', ...DC_STATS].map(k => `<span>${k}<b>${fmtN(foe[k])}</b></span>`).join('')}</div>` : '';

  // ---- the page: tabs on the left, target and damage always in view on the right ----
  const nEq = DC_SLOTS.filter(([k]) => DC.slots[k].id).length, nB = dcBuffOn().length + (dcTwin() ? 1 : 0), nD = dcDebuffOn().length;
  const tabs = [['eq', 'Equipment', `${nEq} of ${DC_SLOTS.length}`], ['st', 'Stats', `Lv. ${DC.shot ? 'Screenshot' : DC.plv}`], ['sk', 'Skill', sk ? sk.n : '—'],
    ['bf', 'Buffs', nB ? `${nB} Active` : 'None'], ['db', 'Debuffs', nD ? `${nD} Active` : 'None']];
  const tab = tabs.some(t => t[0] === DC.tab) ? DC.tab : 'eq';
  const body = {
    eq: () => `<div class="dch"><h3>Equipment</h3>${dcTip('A shield goes only with a Sword, Cleaver, Shortsword or Spear: with a shield on, the weapon list shows only those (the game\'s rule as players see it; the check was not found in the game code). A shield changes your stats here, not the damage. Unnamed test items (“? ? ?”) are not listed.')}</div>
      <div class="dceqs">${DC_SLOTS.map(slotRow).join('')}</div>${WEB ? '' : ocrHtml(c)}`,
    st: () => `<div class="dch"><h3>Your Stats</h3></div>${statHead}<div class="dcstats">${statIn}</div>${dcPassHtml(c)}`,
    sk: () => sk ? `<div class="dch"><h3>Skill</h3></div>${dcSkillSel(sks, sk)}` : `<p class="sub">Pick a weapon to choose one of its skills.</p>`,
    bf: () => dcBuffHtml(c), db: () => dcDebuffHtml(),
  }[tab]();
  const oldTop = el.querySelector('.dcpl')?.scrollTop;
  el.innerHTML = foeOpts + wearHtml + `<div class="dclay"><div class="dcmain">
      <div class="dctabs" role="tablist">${tabs.map(([k, n, i]) => `<button role="tab" aria-selected="${k === tab}" data-dtab="${k}"${k === tab ? ' class="on"' : ''}><b>${n}</b><small>${esc(i)}</small></button>`).join('')}</div>
      <div class="dcbox">${body}</div></div>
    <aside class="dcside">
      <div class="dcbox"><div class="dch"><h3>Target</h3><div class="gseg"><button data-dtm="q"${byMon ? '' : ' class="on"'}>By Quest</button><button data-dtm="m"${byMon ? ' class="on"' : ''}>By Monster</button></div></div>
        <div class="dctg">${byMon ? `<label><span>Enemy</span><input list="dl-mon" data-dmon value="${esc(DC.mfoe)}" placeholder="Type or pick…"></label>
          ${mvs.length ? `<label class="s"><span>Level</span><input type="number" min="${mlo}" max="${mhi}" data-dmlv value="${DC.mlv}"></label>` : ''}`
          : `<label><span>Enemy</span><input list="dl-foe" data-dfoe value="${esc(DC.foe)}" placeholder="Type or pick…"></label>
          ${qs.length ? `<label class="s"><span>Level</span><select data-dlvl>${lvOpts}</select></label><label class="w"><span>Quest</span><select data-dq>${qOpts}</select></label>` : ''}`}</div>
        ${foeBox}
        ${KILLER_NAMES[foe?.fam] ? `<p class="sub">Family: ${KILLER_NAMES[foe.fam]}${dcKills(c, foe) ? ' · <b class="dcok">Slayer +10%</b>' : c.slay ? ` · Your weapon slays ${KILLER_NAMES[c.slay]}` : ''}</p>` : ''}</div>
      <div class="dcbox">${why ? `<div class="dch"><h3>Damage</h3></div><p class="sub">${why}</p>` : dcResHtml(c, res, sk)}</div>
    </aside></div>`;
  if (oldTop && el.querySelector('.dcpl')) el.querySelector('.dcpl').scrollTop = oldTop;

  const q = (s, f) => el.querySelectorAll(s).forEach(f);
  const re = () => { dcSave(); dcRender(); };
  // the picker: typing only redraws the list, so the text box keeps the cursor
  const wirePick = () => {
    const h = el.querySelector('.dcph'); if (!h || !DCP) return;
    const k = DCP.k, set = v => { DC.slots[k] = v; DCP = null; dcAcOff(k); re(); };
    h.querySelectorAll('[data-dpo]').forEach(a => a.onclick = () => { const o = DCI.items.find(y => dcOwnKey(y) === a.dataset.dpo); if (o) set(dcOwnSlot(o)); });
    h.querySelectorAll('[data-dpi]').forEach(a => a.onclick = () => set({...dcEmpty(), id: a.dataset.dpi}));
    h.querySelectorAll('[data-dpf]').forEach(b => b.onclick = () => { DCP.f = b.dataset.dpf; h.innerHTML = dcPickHtml(k); wirePick(); });
    h.querySelectorAll('[data-dpu]').forEach(b => b.onchange = () => { DC.any = !b.checked; dcSave(); h.innerHTML = dcPickHtml(k); wirePick(); });
    h.querySelectorAll('[data-dpc]').forEach(b => b.onclick = () => { DCP.c = b.dataset.dpc; h.innerHTML = dcPickHtml(k); wirePick(); });
    h.querySelector('[data-dpx]').onclick = () => { DCP = null; re(); };
    const i = h.querySelector('[data-dpq]');
    i.oninput = () => { DCP.q = i.value; const t = document.createElement('div'); t.innerHTML = dcPickHtml(k); h.querySelector('.dcpl').replaceWith(t.querySelector('.dcpl')); wirePick(); };
    i.onkeydown = e => { if (e.key === 'Escape') { DCP = null; re(); } else if (e.key === 'Enter') h.querySelector('.dcpi')?.click(); };
  };
  q('[data-dpk]', b => b.onclick = () => {
    const k = b.dataset.dpk;
    if (DCP?.k === k) { DCP = null; re(); return; }
    DCP = {k, q: '', f: DCP?.f || ''}; re();
    el.querySelector('[data-dpq]')?.focus();
    // your items as they are now, then the list again
    dcInvRead().then(() => { if (DCP?.k === k && !DCP.q && document.contains(el)) { dcSave(); const f = document.activeElement?.matches?.('[data-dpq]'); dcRender(); if (f) el.querySelector('[data-dpq]')?.focus(); } });
  });
  wirePick();
  q('[data-ded]', a => a.onclick = () => { const x = {...DC.slots[a.dataset.ded]}; delete x.own; DC.slots[a.dataset.ded] = x; re(); });
  q('[data-dwear]', b => b.onclick = async () => { await dcInvRead(); dcWear(b.dataset.dwear); DCP = null; re(); });
  q('[data-dclr]', a => a.onclick = () => { DC.slots[a.dataset.dclr] = {id: '', lv: 0, el: '', elv: 0, broken: false}; re(); });
  q('[data-dlv]', s => s.onchange = () => { const x = DC.slots[s.dataset.dlv]; x.lv = +s.value; x.elv = Math.max(1, Math.min(x.elv, x.lv)); if (!x.lv) { x.el = ''; x.elv = 0; } re(); });
  q('[data-del]', s => s.onchange = () => { const x = DC.slots[s.dataset.del]; x.el = s.value; x.elv = s.value ? x.lv : 0; re(); });
  q('[data-delv]', s => s.onchange = () => { DC.slots[s.dataset.delv].elv = +s.value; re(); });
  q('[data-down]', s => s.onchange = () => { DC.own = {...DC.own, [s.dataset.down]: Math.max(0, Math.trunc(+s.value) || 0)}; re(); });
  q('[data-dbr]', s => s.onchange = () => { DC.slots[s.dataset.dbr].broken = s.checked; re(); });
  q('[data-dplv]', s => s.onchange = () => { DC.plv = +s.value; re(); });
  q('[data-dsup]', s => s.onchange = () => { DC.sup[s.dataset.dsup] = DC.pas[s.dataset.dsup] = s.checked; re(); });
  q('[data-dpall]', b => b.onclick = () => {
    const on = b.dataset.dpall === '1';
    for (const r of D.skills?.list || []) if (r.k === 3 && (!on || skReal(r))) DC.sup[r.c + '|' + r.o] = DC.pas[r.c + '|' + r.o] = on;
    re();
  });
  q('[data-dpcl]', b => b.onclick = () => {
    // every passive shown in this class: all on, or all off when they already are
    const l = [...b.parentNode.querySelectorAll('[data-dsup]')], on = !l.every(x => x.checked);
    for (const x of l) DC.sup[x.dataset.dsup] = DC.pas[x.dataset.dsup] = on;
    re();
  });
  q('[data-dback]', a => a.onclick = () => { dcFromGame(); re(); });
  q('[data-dshot]', a => a.onclick = () => { DC.shot = null; re(); });
  q('.dcmore', d => d.ontoggle = () => { DCM[d.dataset.dmore] = d.open; });
  q('[data-dtab]', b => b.onclick = () => { DC.tab = b.dataset.dtab; DCP = null; re(); });
  q('[data-dpart]', b => b.onclick = () => { DC.part = +b.dataset.dpart; re(); });
  q('[data-dfoe]', i => i.onchange = () => { if (D.calc?.foes?.[i.value.trim()]) { DC.foe = i.value.trim(); DC.q = ''; DC.lv = 0; } re(); });
  q('[data-dq]', s => s.onchange = () => { DC.q = s.value; DC.lv = 0; re(); });
  q('[data-dtm]', b => b.onclick = () => { DC.tmode = b.dataset.dtm; re(); });
  q('[data-dmon]', i => i.onchange = () => { if (D.calc?.mons?.[i.value.trim()]) { DC.mfoe = i.value.trim(); DC.mlv = 0; } re(); });
  q('[data-dmlv]', i => i.onchange = () => { DC.mlv = Math.trunc(+i.value) || 0; re(); });
  q('[data-dlvl]', s => s.onchange = () => { DC.lv = +s.value; re(); });
  q('[data-dsk]', b => b.onclick = () => { DC.sk = b.dataset.dsk; re(); });
  q('[data-dskt]', b => b.onclick = () => {
    // the other tab opens on the skill last used there
    const m = b.dataset.dskt === '1', l = dcSkills(c.wt).filter(x => !!x.dm.mg === m), last = m ? DC.skM : DC.skA;
    DC[m ? 'skA' : 'skM'] = el.querySelector('[data-dsk].on')?.dataset.dsk || '';
    const to = l.find(x => x.key === last) || l[0];
    if (to) { DC.sk = to.key; re(); }
  });
  q('[data-ocr]', b => b.onclick = () => ocrRun(b.dataset.ocr === 'clip'));
  q('[data-dtwin]', s => s.onchange = () => { DC.twin = s.checked; re(); });
  q('[data-dbuf]', s => s.onchange = () => { if (s.value) DC.buf[s.dataset.dbuf] = s.value; else delete DC.buf[s.dataset.dbuf]; re(); });
  q('[data-ddbf]', s => s.onchange = () => { DC.dbf = DC.dbf || {}; if (s.value) DC.dbf[s.dataset.ddbf] = s.value; else delete DC.dbf[s.dataset.ddbf]; re(); });
  q('[data-dhpl]', s => s.onchange = () => { const v = Math.trunc(+s.value); DC.hpc = s.value === '' || v >= +s.max ? null : Math.max(1, v || 1); re(); });
}
const dcNum = (x, d = 1) => (Math.round(x * 10 ** d) / 10 ** d).toLocaleString('en-US');
// the skill picker: a tab for attacks and one for magic; one row per kind (every weapon skill has exactly one of Slash,
// Strike, Thrust) or per element, in the order of the game's skill list (player_skill row 131, as on the Skills page). Holy is called No Element in the game's skill texts
const DC_ROWS = [['Strike', 'ico_attr_a'], ['Thrust', 'ico_attr_t'], ['Slash', 'ico_attr_s']];
const DC_MROWS = [['Fire', 'ico_attr_f'], ['Water', 'ico_attr_i'], ['Wind', 'ico_attr_w'], ['Earth', 'ico_attr_e'], ['Holy', '']];
// as in the game's skill text: the icon of each kind and element with its value, "+2 / +3"
const dcVals = x => [...DC_ROWS, ...DC_MROWS].filter(([k, ic]) => ic && x.dm.v[DC_V.indexOf(k)]).map(([k, ic]) =>
  `<i>${D.icons?.[ic] ? `<img src="${D.icons[ic]}" alt="">` : k + ' '}+${x.dm.v[DC_V.indexOf(k)]}</i>`).join('<u>/</u>');
function dcSkillSel(sks, sk) {
  const mg = !!sk.dm.mg, val = (x, k) => x.dm.v[DC_V.indexOf(k)] || 0, small = u => u ? `<img src="${u}" alt="">` : '';
  const chip = x => {
    const v = dcVals(x);
    return `<button data-dsk="${esc(x.key)}"${x.key === sk.key ? ' class="on"' : ''} title="${esc(`${x.n} · ${x.dm.v.map((y, j) => y ? DC_V[j] + ' +' + y : '').filter(Boolean).join(' / ')}${mg ? ' · Power ' + x.dm.p : ''}${x.mp ? ' · MP ' + x.mp : ''}`)}">${skIco(x)}${esc(x.n)}${v}</button>`;
  };
  const rows = (mg ? DC_MROWS : DC_ROWS).map(([k, ic]) => [k, ic, sks.filter(x => !!x.dm.mg === mg && val(x, k))]).filter(r => r[2].length);
  const has = m => sks.some(x => !!x.dm.mg === m);
  const tab = (m, n) => `<button data-dskt="${m ? 1 : 0}"${m === mg ? ' class="on"' : has(m) ? '' : ' disabled title="Pick a weapon first"'}>${n}</button>`;
  return `<div class="gseg dctm">${tab(false, 'Attacks')}${tab(true, 'Magic')}</div>
    <div class="dcsk">${rows.map(([k, ic, l]) => `<div><b>${small(D.icons?.[ic])}${k === 'Holy' ? 'No Element' : k}</b><span>${l.map(chip).join('')}</span></div>`).join('')}</div>`;
}
// ---- result: one physical skill ----
// skills of several hits: the total for each number of hits that land (all … 1)
const byLHtml = (rows, w) => rows.map(([L, a, b], i) => `<div${i ? ' class="sub"' : ''}>${L} ${w}${L > 1 && w === 'hit' ? 's' : ''}: ${a === b ? fmtN(b) : fmtN(a) + '–' + fmtN(b)}</div>`).join('');
// what a result holds: tiles [label, value], parts {n name, r resistances, m bonus, a normal, b critical, l lines for fewer
// hits}, line (what the skill uses), det (how it is worked out), extra (a choice that belongs to the spell)
function dcPhysRes(c, foe, pick, sk) {
  const num = dcNum;
  const pct = x => num(x * 100, 2) + '%';
  const A = dcAtk(c, sk);
  const ws = ['STR', 'VIT', 'INT', 'SPR', 'AGI', 'DEX'].map((k, j) => A.w[j] ? `${num(A.w[j], 1)} × ${k} ${c.st[k]}` : '').filter(Boolean).join(' + ');
  const hitC = Math.max(0, Math.min(1, f32(0.9 + f32(0.001 * f32(c.hit - foe.eva)) + c.hitB + (sk.dm.r?.[0] === 'hit' ? sk.dm.r[1] / 100 : 0))));
  const tiles = [['Hit Chance', pct(hitC), `Your hit value ${num(c.hit)}, enemy evasion ${num(foe.eva)}`], ['Critical Chance', pct(c.critP)], ['ATK of This Skill', num(A.atk), `ATK on the Status screen: ${fmtN(c.menuAtk)}`]];
  let e0 = null;
  const rows = foe.parts.map((p, i) => {
    const h = dcHit(c, foe, p, sk, A.atk);
    if (!e0) e0 = h;
    const rtxt = ['Slash', 'Strike', 'Thrust', 'Fire', 'Water', 'Wind', 'Earth'].filter(k => p[k]).map(k => `${k} ${p[k] > 0 ? '+' : ''}${p[k]}`).join(' · ');
    const pn = D.calc?.pn?.[pick.sk]?.[i];
    const rg = (a, b) => a === b ? fmtN(b) : fmtN(a) + '–' + fmtN(b);
    return {n: pn || (i === 0 ? 'Whole Body' : 'Part ' + (i + 1)), r: rtxt, m: h.m, h: h.h,
      a: h.h > 1 ? rg(h.byL[0][1], h.byL[0][2]) : rg(h.lo, h.n), b: h.h > 1 ? rg(h.byLc[0][1], h.byLc[0][2]) : rg(h.loc, h.nc),
      l: h.h > 1 ? [byLHtml(h.byL, 'hit'), byLHtml(h.byLc, 'critical')] : null};
  });
  return {tiles, parts: rows, extra: dcOwnHtml(c, sk), line: sk.dm.df ? `DEF ${fmtN(A.df)} + VIT ${c.st.VIT}` : `${sk.dm.w ? ws : ws + ' (Default)'}`, det: `<p class="sub">One hit of ${esc(sk.n)}, outside a combo, with the buffs you chose and no other statuses. Each hit lands on one body part; its values change the damage.
    Part names: the game's lock-on targets that hold each part (<code>.cfp</code> TARGET_FP); a target with two parts shows (1) and (2) —
    the first is used while its condition holds (for example before the head is broken, or while the enemy charges an attack).
    Kind: <b>${e0.kind}</b>${e0.elem ? ` · Element: <b>${e0.elem}</b>${sk.dm.v[DC_V.indexOf(e0.elem)] ? '' : ' (your weapon\'s, because the skill has none)'}` : ''}.</p>
    <div class="fbox"><div>ATK of this skill = ${sk.dm.df ? `your DEF ${fmtN(A.df)} + VIT ${c.st.VIT}` : `stored ATK ${fmtN(c.atk)} + ${esc(ws)}`} = ${num(A.b)}${c.pAtk && !sk.dm.df ? ` + ${fmtN(c.pAtk)} (Prowess)` : ''}${A.fsAdd ? ` + ${fmtN(A.fsAdd)} (Final Stand)` : ''}${A.bAdd ? ` ${A.bAdd > 0 ? '+' : '−'} ${fmtN(Math.abs(A.bAdd))} (Buffs)` : ''} = ${num(A.atk)}</div>
      <div>Base = ${num(A.atk)} − 0.5 × ${foe.B80 !== foe.VIT ? `(VIT ${foe.VIT} − ${foe.VIT - foe.B80} Debuffs)` : `VIT ${foe.VIT}`} = ${num(e0.base)}</div>
      <div>m = 0.01 × (your ${e0.kind} + the skill's ${e0.kind}${e0.elem ? ` + your ${e0.elem} + the skill's ${e0.elem}` : ''} − the part's values for both${dcElemDown(e0.elem) ? ` + ${dcElemDown(e0.elem)} (${e0.elem} Defence Debuff)` : ''}), kept between −0.5 and +1</div>
      <div>Damage = Base × (1 + m), at most 9,999 · Critical × 1.5 · Then n or n − 1</div>${dcTwin() ? `
      <div>Then + the whole part of ${dcTwin()}% of it (Twin Blades)</div>` : ''}${dcKills(c, foe) ? `
      <div>Then + 10% of it (Slayer)</div>` : ''}
      <div>Then the skill's multiplier: ${esc(dcMultTxt(sk))} (whole part, at most 9,999)</div>${(sk.dm.h || 1) > 1 ? `
      <div>Each hit rolls its own critical: a critical hit counts as landed and gets the same multiplier, so with some critical and some normal hits the total is the sum of each hit's own value</div>` : ''}</div>`};
}
// the choice that belongs to a skill with a rule of its own
function dcOwnHtml(c, sk) {
  const r = sk.dm.r, s = {...dcOwn0(), ...DC.own}; if (!r) return '';
  const k = x => '× ' + dcNum(x, 2), now = v => `<span class="sub">${v}</span>`;
  if (r[0] === 'press') return `<label class="dchp">Button Presses <input type="number" min="0" max="99" value="${s.press}" data-down="press">${now(k(1 + dcOwnAdd(r, 1, s)))}</label>`;
  if (r[0] === 'dist') return `<label class="dchp">Distance <select data-down="dist">${[`Up to ${r[4]}`, `${r[4]} to ${r[5]}`, `Over ${r[5]}`].map((n, i) => `<option value="${i}"${i === +s.dist ? ' selected' : ''}>${n} (${k(r[1 + i] / 100)})</option>`).join('')}</select></label>`;
  if (r[0] === 'hate') return `<label class="dchp">Hate on You <input type="number" min="0" max="9999" value="${s.hate}" data-down="hate">${now(k(1 + r[1] / 100 * Math.min(1, s.hate / r[2])))}</label>`;
  if (r[0] === 'hp') return `<label class="dchp">HP Left <input type="number" min="1" max="${c.hpMax}" value="${dcHpLeft(c)}" data-dhpl> / ${c.hpMax}${now(k(1 + r[1] / 100 * (1 - dcHpLeft(c) / c.hpMax)))}</label>`;
  return `<p class="sub">Hit Chance ${r[1]}% Included</p>`;
}
// ---- result: one spell ----
function dcMagicRes(c, foe, pick, sk) {
  const num = dcNum;
  if (!D.formulas?.mg) return {tiles: [], parts: [], line: '', det: '<p class="sub">The magic constants were not found in battle_base.</p>'};
  const G = D.formulas.mg;
  let e0 = null;
  const rows = foe.parts.map((p, i) => {
    const h = dcMagic(c, foe, p, sk);
    if (!e0) e0 = h;
    const rtxt = ['Fire', 'Water', 'Wind', 'Earth'].filter(k => p[k]).map(k => `${k} ${p[k] > 0 ? '+' : ''}${p[k]}`).join(' · ');
    const pn = D.calc?.pn?.[pick.sk]?.[i];
    return {n: pn || (i === 0 ? 'Whole Body' : 'Part ' + (i + 1)), r: rtxt, m: h.m, h: 1, a: h.lo === h.n ? fmtN(h.n) : fmtN(h.lo) + '–' + fmtN(h.n), b: null};
  });
  const formula = e0.holy && foe.fam !== 9
    ? `<div>Holy Light on a target that is not Undead: Damage = Power ${sk.dm.p} × (1 + m) = ${num(e0.base * (1 + e0.m))} (your MAG does not count)</div>`
    : `<div>Base = (MAG ${fmtN(c.magB)} − enemy SPR ${foe.SPR}${foe.M40 !== foe.SPR ? ` + ${foe.SPR - foe.M40} (Debuffs)` : ''}) × ${G.f} + Power ${sk.dm.p}, kept between ${G.lo} × Power and ${fmtN(G.hi)} × Power = ${num(e0.base)}</div>
      <div>Damage = Base × (1 + m), at most 9,999</div>`;
  const tiles = [['Power', sk.dm.p], ['Your MAG', fmtN(c.magB), c.magB !== c.menuMag ? `MAG on the Status screen: ${fmtN(c.menuMag)}` : ''],
    ['Enemy SPR', `${foe.SPR}${foe.M40 !== foe.SPR ? ` → ${foe.M40}` : ''}`]];
  return {tiles, parts: rows, line: `Multiplier ${dcMultTxt(sk).replace(' (random)', '')} · MP ${sk.mp}`, det: `<p class="sub">One hit of ${esc(sk.n)}, with the buffs you chose and no other statuses. Spells cannot be critical hits or be blocked
      (game code: runtime effects 12, 19 and 20 are queued, not 13 or 14 — <code>0x58da64</code>); effect 19 (<code>0x58a508</code>) rolls the same hit chance as weapons. The body part's element value changes the damage.</p>
    <div class="fbox"><div>MAG = MAG ATK ${fmtN(c.mag)} (weapon and accessories) + INT ${c.st.INT} = ${fmtN(c.menuMag)}${c.magB !== c.menuMag ? ` · With Buffs ${fmtN(c.magB)}` : ''}</div>${formula}
      <div>m = ${G.k} × (your Magic + the spell's Magic + your ${e0.elem} + the spell's ${e0.elem} − the part's values for both${dcElemDown(e0.elem) ? ` + ${dcElemDown(e0.elem)} (${e0.elem} Defence Debuff)` : ''}), kept between ${G.mlo} and +${G.mhi}</div>
      <div>Then up to ${G.sp * 100}% less, at random (whole part of a random number below Damage × ${G.sp})</div>
      <div>Then the spell's multiplier: ${esc(dcMultTxt(sk))} (whole part, at most 9,999)</div></div>`};
}
// the damage panel: the picked body part in large figures, every part under it (a click picks it)
function dcResHtml(c, r, sk) {
  const P = r.parts, i = P[DC.part] ? DC.part : 0, p = P[i];
  const fsr = sk.dm.mg || sk.dm.df ? [] : dcPassives(c.wt).filter(x => DC.pas[x.key] && x.b.hp?.k === 'atk');
  const hp = fsr.map(x => `<label class="dchp">${esc(x.n)}: HP Left <input type="number" min="1" max="${c.hpMax}" value="${dcHpLeft(c)}" data-dhpl> / ${c.hpMax}<span class="sub">+${fmtN(dcAtk(c, sk).fsAdd)} ATK</span></label>`).join('');
  return `<div class="dch"><h3>Damage</h3><button class="dcskb" data-dtab="sk" title="Choose another skill">${skIco(sk)}${esc(sk.n)}${dcVals(sk)}</button></div>
    ${p ? `<div class="dcbig"><div><span>${esc(p.n)}${p.h > 1 ? ` · ${p.h} Hits` : ''}</span><b>${p.a}</b></div>${p.b ? `<div class="cr"><span>Critical</span><b>${p.b}</b></div>` : ''}</div>
      ${p.l ? dcMore(`<div class="dcfew"><div>${p.l[0]}</div><div>${p.l[1]}</div></div>`, 'If Fewer Hits Land') : ''}` : ''}
    <div class="dct3">${r.tiles.map(([n, v, t]) => `<div${t ? ` title="${esc(t)}"` : ''}><span>${n}</span><b>${v}</b></div>`).join('')}</div>
    ${hp}
    ${P.length > 1 ? `<div class="dcparts">${P.map((x, j) => `<button data-dpart="${j}"${j === i ? ' class="on"' : ''} title="${esc(x.r || 'No resistances')}"><span>${esc(x.n)}</span><em class="${x.m > 0 ? 'weak' : x.m < 0 ? 'strong' : ''}">${x.m > 0 ? '+' : ''}${dcNum(x.m * 100, 0)}%</em><b>${x.a}</b></button>`).join('')}</div>` : ''}
    ${dcMore(`<p class="sub">Uses: ${esc(r.line)}</p>${r.det}<p class="note">Not included: combo bonus, statuses and passives other than the ones chosen here, extra effects of skills, Magic Damage Up statuses (no player skill gives them). The enemy's level in each quest is read from the quest's enemy table (<code>ene_grp</code> row 521, 4th value; game code <code>0x23e964</code> → <code>0x23d884</code> → <code>0x3a41a4</code>).</p>`, 'How It Is Worked Out')}`;
}
// the passives in one line; the list to change them opens under it
function dcPassHtml(c) {
  const ps = dcPassives(c.wt), on = ps.filter(r => DC.pas[r.key]), now = new Set(ps.map(r => r.key));
  const sum = [...['HP', 'MP'].filter(k => c.lvb['up' + k]).map(k => `${k} +${c.lvb['up' + k]}`), ...(DC.shot ? [] : DC_STATS.filter(k => c.lvb['up' + k]).map(k => `${k} +${c.lvb['up' + k]}`)),
    c.pAtk ? `ATK +${c.pAtk}` : '', c.pCrit ? `Critical +${c.pCrit}%` : '', ...on.filter(r => r.b.hp).map(r => r.n)].filter(Boolean);
  // one row per skill class, in the order of its list in the game: HP, MP and stats, and what the weapon in hand
  // can use (Prowess, Final Stand); those of other weapons do nothing now, so they are left out
  const use = r => r.k === 3 && r.b && r.n !== 'reserve' && (skReal(r) || DC.sup[r.c + '|' + r.o]) && (/^\+\d+ Max (HP|MP)$/.test(r.b.a || '') || (!DC.shot && DC_STAT_UP.test(r.b.a || '')) || now.has(r.c + '|' + r.o));
  const groups = (D.skills?.classes || []).map(k => [k, (D.skills?.list || []).filter(r => r.c === k.id && use(r)).map(r => ({...r, key: r.c + '|' + r.o}))]).filter(([, l]) => l.length);
  const pill = r => {
    return `<label${r.b.c ? ` title="${esc(r.b.c)}"` : ''}><input type="checkbox" data-dsup="${esc(r.key)}"${DC.sup[r.key] || DC.pas[r.key] ? ' checked' : ''}><b>${esc(r.n.replace(/\(Lv\. (\d+)\)/, '$1'))}</b> ${esc(now.has(r.key) ? r.b.a : r.b.a.split(' ')[0])}</label>`;
  };
  const full = l => l.every(r => DC.sup[r.key] || DC.pas[r.key]);
  // (Final Stand's own field, HP Left, is in the damage panel: its bonus is a share of the attack of the skill used)
  return `<div class="dch dcpdh"><h3>Passives</h3>${dcTip('A learned passive always counts, and all of them add up. The ones for a weapon (Prowess, Final Stand) work only with that weapon, are listed only while you hold it, and do not show on the Status screen. Click a class to check all of it.')}<span class="sub">${sum.length ? esc(sum.join(' · ')) : 'None'}</span>
      <span class="r"><button class="btn sm" data-dpall="1">All</button><button class="btn sm" data-dpall="0">None</button></span></div>
    <div class="dcsup">${groups.map(([k, l]) => `<div><button data-dpcl="${k.id}" title="${full(l) ? 'Clear' : 'Check'} all of ${esc(k.n)}">${D.icons?.[DC_CLASS_IC[k.id]] ? `<img src="${D.icons[DC_CLASS_IC[k.id]]}" alt="">` : ''}${esc(k.n)}</button><span>${l.map(pill).join('')}</span></div>`).join('')}</div>`;
}
const KILLER_NAMES = {1: 'Human', 2: 'Beast', 3: 'Insect', 4: 'Plant', 5: 'Troll', 6: 'Golem', 7: 'Dragon', 8: 'Elemental',
  9: 'Undead', 10: 'Daemos', 11: 'Lizard', 12: 'Gigas', 13: 'Incorruptus'};

// ======================================================================
// Screenshot reader: a picture of the Status screen (equipment list and Stats) → equipment, enhancement levels,
// level and stats. The words come from Windows' own text recognition (main.py read_screenshot / read_clipboard_picture,
// core/ocr.py); everything below only picks them apart.
// ======================================================================
const OCR_LABELS = ['ATK', 'DEF', 'STR', 'VIT', 'INT', 'MAG', 'RES', 'SPR', 'AGI', 'DEX'];
// letters the recognizer mixes up, the same way on both sides of a comparison
const ocrNorm = t => String(t || '').toLowerCase()
  .replace(/Ⅳ|ⅳ/g, 'iv').replace(/Ⅲ|ⅲ/g, 'iii').replace(/Ⅱ|ⅱ/g, 'ii').replace(/Ⅰ|ⅰ/g, 'i')
  .replace(/[l1|!í]/g, 'i').replace(/0/g, 'o').replace(/[^a-z]/g, '');
const ocrLabel = t => {
  const u = String(t || '').toUpperCase().replace(/5/g, 'S').replace(/0/g, 'O').replace(/[1|]/g, 'I').replace(/[^A-Z]/g, '');
  return OCR_LABELS.includes(u) ? u : null;
};
const ocrNum = t => {
  const s = String(t || '').replace(/[Oo]/g, '0').replace(/[lI|]/g, '1').replace(/[,.]/g, '');
  return /^\d{1,5}$/.test(s) ? +s : null;
};
// words → rows (same line on the screen)
function ocrRows(words, split = true) {
  const ws = words.filter(w => w && w.t).map(w => ({...w, yc: w.y + w.h / 2})).sort((a, b) => a.yc - b.yc);
  const rows = [];
  for (const w of ws) {
    const r = rows.find(r => Math.abs(r.yc - w.yc) < Math.max(r.h, w.h) * 0.5);
    if (r) { r.ws.push(w); r.h = Math.max(r.h, w.h); } else rows.push({yc: w.yc, h: w.h, ws: [w]});
  }
  if (!split) { rows.forEach(r => r.ws.sort((a, b) => a.x - b.x)); return rows; }
  // a line is cut where words are far apart (the Status screen has two panels side by side)
  const out = [];
  for (const r of rows) {
    r.ws.sort((a, b) => a.x - b.x);
    let cur = null;
    for (const w of r.ws) {
      if (cur && w.x - (cur.ws.at(-1).x + cur.ws.at(-1).w) <= Math.max(r.h, 10) * 2.5) cur.ws.push(w);
      else { cur = {yc: r.yc, h: r.h, ws: [w]}; out.push(cur); }
    }
  }
  return out;
}
// edit distance (for names the recognizer got one or two letters wrong)
function ocrDist(a, b) {
  const d = Array.from({length: b.length + 1}, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    let prev = d[0]; d[0] = i;
    for (let j = 1; j <= b.length; j++) { const t = d[j]; d[j] = Math.min(d[j] + 1, d[j - 1] + 1, prev + (a[i - 1] === b[j - 1] ? 0 : 1)); prev = t; }
  }
  return d[b.length];
}
function ocrParse(words) {
  const rows = ocrRows(words), stats = {};
  let level = null;
  for (const r of ocrRows(words, false)) {
    r.ws.forEach((w, i) => {
      const lab = ocrLabel(w.t);
      if (lab && !(lab in stats)) {
        // the nearest number to its right on the same line, before the next label
        for (let j = i + 1; j < r.ws.length; j++) {
          if (ocrLabel(r.ws[j].t)) break;
          const n = ocrNum(r.ws[j].t);
          if (n != null) { stats[lab] = n; break; }
        }
      }
      const m = /^lv\.?(\d{1,2})$/i.exec(w.t.replace(/\s/g, '')) || (/^lv\.?$/i.test(w.t) && ocrNum(r.ws[i + 1]?.t) != null ? [0, ocrNum(r.ws[i + 1].t)] : null);
      if (m && level == null && +m[1] >= 1 && +m[1] <= 99) level = +m[1];
    });
  }
  // equipment: a line whose letters end with an item's name (a few stray letters from the icon may come first)
  const names = new Map();
  for (const [k] of DC_SLOTS) for (const [n, id] of [...dcAll(k), ...dcAll(k, true)]) { const key = ocrNorm(n); if (key.length >= 4 && !names.has(key)) names.set(key, id); }
  const items = [];
  for (const r of rows) {
    const raw = r.ws.map(w => w.t).join(' ');
    const pm = /\+\s*([0-9lIO|]{1,2})\s*$/.exec(raw);
    const plus = pm ? ocrNum(pm[1]) : 0;
    const txt = ocrNorm(pm ? raw.slice(0, pm.index) : raw);
    if (txt.length < 4) continue;
    // exact: the line ends with the name (up to 3 stray letters before it, from the icon); else close: the end of the
    // line is one letter off a name (two for long names), and no other name is as close
    let best = null;
    for (const [key, id] of names) {
      if (txt.endsWith(key) && txt.length - key.length <= 3 && (!best || key.length > best.key.length)) best = {key, id, q: 2};
    }
    if (!best) {
      let bd = 99, tie = false;
      for (const [key, id] of names) {
        if (key.length < 6) continue;
        for (const cut of [0, 1, 2, 3]) {
          if (txt.length - cut < key.length - 2) break;
          const dd = ocrDist(txt.slice(cut), key);
          if (dd <= (key.length >= 12 ? 2 : 1)) {
            if (dd < bd) { bd = dd; best = {key, id, q: 1}; tie = false; } else if (dd === bd && best.id !== id) tie = true;
          }
        }
      }
      if (tie) best = null;
    }
    if (best) items.push({id: best.id, q: best.q, plus: plus || 0, y: r.yc, h: r.h, raw});
  }
  return {stats, level, items};
}
// two passes (prepared picture first): stats and level from the first that has them, items from both
function ocrMerge(res) {
  // items: one per screen line (same height in both passes), the exact match wins over a close one
  const out = {stats: {}, level: null, items: []};
  for (const p of res.passes || []) {
    const r = ocrParse(p || []);
    for (const [k, v] of Object.entries(r.stats)) if (!(k in out.stats)) out.stats[k] = v;
    if (out.level == null) out.level = r.level;
    for (const it of r.items) {
      const o = out.items.find(x => Math.abs(x.y - it.y) < Math.max(x.h, it.h) * 0.6);
      if (!o) out.items.push(it);
      else if (it.q > o.q) Object.assign(o, it);
      else if (it.q === o.q && it.id === o.id && !o.plus && it.plus) o.plus = it.plus;
    }
  }
  out.items.sort((a, b) => a.y - b.y);
  return out;
}
// put what was read into the calculator
function ocrApply(r) {
  const slots = {}, notes = [];
  for (const it of r.items) {
    const e = EQ(it.id);
    if (!e) continue;
    const k = e.s === 'w' ? 'w' : e.s === 'sh' ? 'sh' : e.s === 'ac' ? (slots.ac1 ? 'ac2' : 'ac1') : 'ar' + e.p;
    if (slots[k] || !DC.slots[k]) continue;
    const ups = D.enhance?.[it.id] || [];
    slots[k] = {id: it.id, lv: Math.min(it.plus, ups.length), el: '', elv: 0, broken: false};
    if (it.plus > ups.length) notes.push(`${iname(it.id)}: +${it.plus} read, the item goes to +${ups.length}`);
  }
  if (Object.keys(slots).length) for (const [k] of DC_SLOTS) DC.slots[k] = slots[k] || {id: '', lv: 0, el: '', elv: 0, broken: false};
  if (DC.slots.w.id && DC.slots.sh.id && !DC_SHIELD_TYPES.has(EQ(DC.slots.w.id)?.t)) DC.slots.sh = {id: '', lv: 0, el: '', elv: 0, broken: false};
  const got = DC_STATS.filter(k => k in r.stats);
  if (got.length >= 4) {
    // stats without the equipment: what the picture shows less what the items add
    DC.game = null; DC.shot = {};
    const gear = dcChar().gear;
    DC_STATS.forEach((k, j) => { if (k in r.stats) DC.shot[k] = r.stats[k] - gear[j]; });
  }
  if (r.level) DC.plv = Math.min(D.calc?.lv?.n || 90, r.level);
  DC.ocr = {n: Object.keys(slots).length, stats: r.stats, level: r.level, notes, missing: DC_STATS.filter(k => !(k in r.stats))};
}
async function ocrRun(clip) {
  const st = document.getElementById('dcocrst');
  if (!API?.read_screenshot) { if (st) st.textContent = 'The screenshot reader works in the Windows app only.'; return; }
  if (st) st.textContent = 'Reading the picture…';
  let res;
  try { res = clip ? await API.read_clipboard_picture() : await API.read_screenshot(); } catch (e) { res = {error: 'failed', detail: String(e)}; }
  if (!res) { if (st) st.textContent = ''; return; }
  if (res.error) {
    const why = {'no-image': 'There is no picture in the clipboard. Copy a screenshot first (Print Screen, or Win + Shift + S).',
      'no-engine': 'Windows has no text recognition language installed (Settings → Time & Language → Language: add English).',
      'windows-only': 'The screenshot reader works on Windows only.', timeout: 'Reading took too long.'}[res.error] || 'The picture could not be read.';
    if (st) st.textContent = why + (res.detail ? ' (' + res.detail + ')' : '');
    return;
  }
  ocrApply(ocrMerge(res));
  dcSave(); dcRender();
}
function ocrHtml(c) {
  const o = DC.ocr;
  let msg = '';
  if (o) {
    const chk = (lab, mine) => o.stats[lab] == null ? '' : o.stats[lab] === mine ? ` · ${lab} ${o.stats[lab]} ✓` : ` · ${lab}: picture ${o.stats[lab]}, calculator ${mine} ✗`;
    // all good: every stat read, no notes, and the ATK and MAG of the picture match what the calculator gets from it
    const ok = !o.missing.length && !o.notes.length && ['ATK', 'MAG'].every(l => o.stats[l] != null) &&
      o.stats.ATK === c.menuAtk && o.stats.MAG === c.menuMag;
    const elem = c.its.w?.n ? ' Enhancement elements are not on the Status screen: set your weapon\'s below if it has one.' : '';
    msg = `Read: ${o.n} item${o.n === 1 ? '' : 's'}${o.level ? ` · Lv. ${o.level}` : ''} · ${DC_STATS.length - o.missing.length} of 6 stats${o.missing.length ? ` (not read: ${o.missing.join(', ')})` : ''}${chk('ATK', c.menuAtk)}${chk('MAG', c.menuMag)}.
      ${o.notes.map(esc).join(' · ')}${ok ? ' Everything matches.' + elem : ' Check the list below and fix what was misread.' + elem}`;
  }
 return `<div class="gcopt dcocr"><button class="btn sm" data-ocr="file">Read a Screenshot…</button><button class="btn sm" data-ocr="clip">Paste a Screenshot</button>
    ${dcTip("A picture of the Status screen (the equipment list and Stats, as in the game): the calculator fills in your equipment with its +levels and your stats. The text is read by Windows' own text recognition, on this computer.")}<span class="sub" id="dcocrst">${msg}</span></div>`;
}
