// Combos (#/tools/combos): the best combo of a weapon for an AC limit, and the rules. All of it from the game code and files, see
// docs/FORMATS.md → Combos. A skill of a combo deals its own damage × the bonus of its position (D.formulas.cb); with 4 skills or more
// and 10 points of one kind or element, a final hit = total ÷ number of skills is added.
const CB_KEY = 'wkc2.combos';
const CB_WT = {1: 2, 2: 18, 3: 19, 4: 5, 5: 23, 6: 4};      // skill class -> a weapon type of it (the types of a class share the bonus)
const CB_KINDS = [['Slash', 'ico_attr_s'], ['Strike', 'ico_attr_a'], ['Thrust', 'ico_attr_t'], ['Fire', 'ico_attr_f'], ['Water', 'ico_attr_i'], ['Wind', 'ico_attr_w'], ['Earth', 'ico_attr_e']];
// what a skill is in a sequence (player_skill 130[1]) and what may come next (170, a mask of these groups)
const CB_GROUP = {1: 'Ground', 3: 'Launch', 4: 'Air', 5: 'Slam', 7: 'Spell'};
let CB = null;
function cbLoad() {
  // src: every weapon of the game (the default: the game does not have to be open) or the player's own. n: 0 = as many as possible
  // id, up, lv: weapon ('' = the best one), upgrade ('' = full) and level for the game's weapons; w: weapon picked among the player's
  CB = {src: 'all', c: 3, kind: '', ac: 7, n: 0, id: '', up: '', lv: 80, w: '', mine: true, off: {}, foe: '', flv: '', part: '', own: {}, show: false};
  try { Object.assign(CB, JSON.parse(localStorage.getItem(CB_KEY + (window.WKVER || '')) || '{}')); } catch (e) { /* storage not available */ }
  if (CB.n === 7 && 'hit' in CB) CB.n = 0; delete CB.hit; delete CB.wp;      // the player had to type these before
}
const cbSave = () => { try { localStorage.setItem(CB_KEY + (window.WKVER || ''), JSON.stringify(CB)); } catch (e) { /* storage not available */ } };
const cbVal = (r, k) => r.dm.v[DC_V.indexOf(k)] || 0;
const cbPart = r => r.g === 1 && !r.cm ? 'Finisher' : CB_GROUP[r.g] || '?';
// ---------- who hits, and with what ----------
function cbState(sl, g, at, lv) {
  const has = g?.sk ? new Set(g.sk) : null, pas = {}, st = {slots: {}, plv: g?.lv || lv || 80, sup: pas, pas, game: g ? {at, ...g} : null, shot: null, hpc: null, buf: {}, dbf: {}, twin: false, undead: false, any: true};
  for (const x of D.skills?.list || []) if (x.k === 3 && (has ? has.has(x.x) : skReal(x))) pas[x.c + '|' + x.o] = true;
  for (const [k] of DC_SLOTS) st.slots[k] = sl[k] || dcEmpty();
  if (st.slots.sh.id && !DC_SHIELD_TYPES.has(EQ(st.slots.w.id)?.t)) st.slots.sh = dcEmpty();
  return st;
}
const cbSeqIds = () => CB.own[CB.c] || [];
const cbName = sl => iname(sl.id) + (sl.own ? dcMark(sl) : sl.lv ? `+${sl.lv}` : '');
// every weapon of the game of a class that a level can equip, each at the upgrade asked, on a character with no armor and every passive
function cbWeapons(c, lv, up) {
  const seen = new Set(), out = [];
  for (const [id, e] of Object.entries(D.calc.eq)) {
    if (e.s !== 'w' || !cbIs(id, c) || opTest(id) || !inGame(id) || !/[A-Za-z]/.test(iname(id)) || e.u?.[3] > lv) continue;
    const sl = {...dcEmpty(), id, lv: up === '' ? opMax(id) : Math.min(+up, opMax(id))}, it = dcItem(sl), k = iname(id) + '|' + JSON.stringify([it.stats, it.atk, it.crit, it.kinds, it.el]);
    if (seen.has(k)) continue;
    seen.add(k); out.push({key: id, name: `${cbName(sl)} · ATK ${it.atk}`, sl, atk: it.atk, own: !e.u || !!e.u[1], st: cbState({w: sl}, null, '', lv), sk: null});
  }
  return out.sort((a, b) => a.name.localeCompare(b.name));
}
// the player's: the characters read from the game (Live Inventory; the last reading is kept) and the Damage Calculator's setup
const cbIs = (id, c) => DC_WCLASS[EQ(id)?.t] === c;
function cbSetups(c) {
  const out = [], own = DCI.items.filter(o => cbIs(o.id, c)), ppl = Object.keys(DCI.people || {});
  const slots = at => { const o = {}; for (const x of DCI.items.filter(y => y.at === at && y.on)) { const e = EQ(x.id), k = e.s === 'w' ? 'w' : e.s === 'sh' ? 'sh' : e.s === 'ac' ? (o.ac1 ? 'ac2' : 'ac1') : 'ar' + e.p; if (!o[k]) o[k] = dcOwnSlot(x); } return o; };
  const state = cbState, nm = cbName;
  for (const at of ppl) { const sl = slots(at); if (sl.w && cbIs(sl.w.id, c)) out.push({key: 'on|' + at, at, name: `${at}: ${nm(sl.w)}`, sl: sl.w, st: state(sl, DCI.people[at], at), sk: DCI.people[at].sk}); }
  // the other weapons of this class, in the hands of the Avatar (or of the first character)
  const me = ppl.includes('Avatar') ? 'Avatar' : ppl[0];
  if (me) for (const o of own.filter(x => !x.on)) { const w = dcOwnSlot(o); out.push({key: 'own|' + dcOwnKey(o), at: me, name: `${me}: ${nm(w)}`, sl: w, st: state({...slots(me), w}, DCI.people[me], me), sk: DCI.people[me].sk}); }
  if (DC.slots.w.id && cbIs(DC.slots.w.id, c) && !DC.slots.w.own) out.push({key: 'calc', at: '', name: `Damage Calculator: ${nm(DC.slots.w)}`, sl: DC.slots.w, st: {...DC, buf: {}, dbf: {}, twin: false}, sk: DC.game?.sk});
  return out;
}
// an enemy of the player's level with nothing special: the middle VIT of all of them, no weakness and no resistance
const CB_VIT = {};
const cbVit = lv => CB_VIT[lv] ??= (l => l[l.length >> 1] || 0)(Object.keys(D.calc.st).map(k => dcFoe(k, lv)?.VIT).filter(v => v).sort((a, b) => a - b));
const CB_SPR = {};
const cbSpr = lv => CB_SPR[lv] ??= (l => l[l.length >> 1] || 0)(Object.keys(D.calc.st).map(k => dcFoe(k, lv)?.SPR).filter(v => v).sort((a, b) => a - b));
// the enemy picked, if any: its levels ({key: stats table|level, l: where}) and the parts of its body that can be hit
function cbFoeLevels(n) {
  const m = new Map();
  for (const [sk, places] of Object.entries(D.calc?.mons?.[n] || {})) for (const [p, lvs] of Object.entries(places)) for (const lv of lvs) {
    const f = dcFoe(sk, lv); if (!f) continue;
    const k = lv + JSON.stringify([f.VIT, f.SPR, f.parts]); if (!m.has(k)) m.set(k, {key: sk + '|' + lv, sk, lv, f, at: new Set()});
    m.get(k).at.add(dcPlaceName(p));
  }
  return [...m.values()].sort((a, b) => a.lv - b.lv).map(x => { const at = [...x.at]; return {...x, l: `Lv. ${x.lv} · ${at[0]}${at.length > 1 ? ` +${at.length - 1}` : ''}`}; });
}
function cbFoe() {
  const L = CB.foe ? cbFoeLevels(CB.foe) : []; if (!L.length) return null;
  const x = L.find(y => y.key === CB.flv) || L[L.length - 1], n = x.f.parts.length, names = D.calc.pn?.[x.sk] || [];
  const parts = x.f.parts.map((_, i) => [i, names[i] || `Part ${i + 1}`]).slice(n > 1 ? 1 : 0), i = parts.some(y => String(y[0]) === String(CB.part)) ? +CB.part : parts[0]?.[0] ?? 0;
  return {n: CB.foe, x, L, parts, i, part: x.f.parts[i] || {}, foe: {...x.f, fam: D.calc.fam?.[CB.foe]}};
}
// the damage of one use, every hit landing (a combo never misses), as the Damage Calculator works it out
function cbHits(c, setup) {
  const lv = Math.max(1, Math.min(80, +setup.st.plv || 80)), F = cbFoe(), foe = F?.foe || {VIT: cbVit(lv), SPR: cbSpr(lv)}, part = F?.part || {};
  return opWith(setup.st, () => {
    const ch = dcChar();
    return {A: ch.A, lv, foe: F, list: cbSkills(c).map(x => { const h = dcHit(ch, foe, part, x.r, dcAtk(ch, x.r).atk), a = h.byL ? h.byL[0] : [0, h.lo, h.n]; return {...x, s: (a[1] + a[2]) / 2}; }),
      sp: D.formulas.mg && D.formulas.cbm ? (D.skills?.list || []).filter(r => r.cc && r.g === 7 && r.dm?.mg && skReal(r)).map(r => { const h = dcMagic(ch, foe, part, r); return {r, id: r.i, ac: r.cc, s: (h.lo + h.n) / 2}; }) : []};
  });
}
const cbSkills = c => (D.skills?.list || []).filter(r => r.c === c && r.cc && r.dm && !r.dm.mg && !(r.k & 1) && r.n !== 'reserve' && skReal(r)).map(r => ({r, id: r.i, ac: r.cc}));
// how many skills fit in a combo: 2, and one more for each Master skill learned (0x5f03ec)
const cbLen = (c, sk) => !sk ? 7 : Math.min(7, 2 + (D.skills?.list || []).filter(r => r.c === c && r.k === 3 && /Allows \w+-hit combos/.test(r.d || '') && sk.includes(r.x)).length);
// The best combo for each AC total. The bonus never falls along a combo, so inside a group the weaker skills go first: adding the skills from
// weak to strong covers every order worth trying. State = skills so far, AC, points (0…10) of one kind; one pass per kind for the final hit.
function cbBest(pool, W, maxAc, maxN, need) {
  const by = f => pool.filter(f).sort((a, b) => a.s - b.s), g = n => by(x => x.r.g === n && x.r.cm);
  const G = g(1), L = g(3), A = g(4), S = g(5), F = by(x => x.r.g === 1 && !x.r.cm), best = [];
  const see = (st, fin) => { if (st.n < 2) return; const f = st.n >= 4 && fin ? st.d / st.n : 0, t = st.d + f; if (!best[st.ac] || t > best[st.ac].t + 1e-9) best[st.ac] = {t, f, ac: st.ac, st}; };
  CB_KINDS.forEach(([kind], ki) => {
    const lim = need(kind), full = st => st.p >= lim;
    const add = (st, x) => st.n < maxN && st.ac + x.ac <= maxAc ? {n: st.n + 1, ac: st.ac + x.ac, p: Math.min(lim, st.p + cbVal(x.r, kind)), d: st.d + x.s * W[st.n], x, up: st} : null;
    const put = (m, st) => { if (!st) return; const k = st.n * 1000 + st.ac * 20 + st.p, o = m.get(k); if (!o || st.d > o.d) m.set(k, st); };
    const grow = (m, l) => { for (const x of l) for (const st of [...m.values()]) put(m, add(st, x)); return m; };
    const end = (m, l) => { for (const st of m.values()) for (const x of l) { const e = add(st, x); if (e) see(e, full(e)); } };
    const gr = grow(new Map([[0, {n: 0, ac: 0, p: 0, d: 0}]]), G), up = new Map();
    for (const st of gr.values()) see(st, full(st));
    end(gr, F);
    for (const st of gr.values()) for (const x of L) put(up, add(st, x));
    grow(up, A);
    for (const st of up.values()) see(st, full(st));
    end(up, S);
  });
  return best.filter(Boolean).map(b => { const seq = []; for (let st = b.st; st.x; st = st.up) seq.unshift(st.x); return {...b, seq}; });
}
// ---------- a combo made by the player ----------
// the main element of a skill: the largest of Magic, Fire … Holy, the first one when equal (0x426e28)
const cbMain = r => { let k = 3, v = 0; for (let j = 3; j < 9; j++) if ((r.dm.v[j] || 0) > v) { v = r.dm.v[j]; k = j; } return DC_V[k]; };
// Icewyrm Claw, Waterfall or Storm Diver followed at once by a skill whose main element is Wind: the final hit comes with any length (0x55e6f4, table 0x11b3368)
const CB_PAIR = new Set([0x79d8beef, 0x0edf8e79, 0x33bfa7c9]);
function cbOwn(H, W) {
  const all = [...H.list, ...H.sp], seq = (CB.own[CB.c] || []).map(id => all.find(x => x.id === id)).filter(Boolean), Wm = D.formulas.cbm || [];
  const mul = seq.map((x, i) => (x.r.dm.mg ? Wm : W)[i] || 1), d = seq.reduce((t, x, i) => t + x.s * mul[i], 0), n = seq.length;
  const pts = DC_V.filter(k => k !== 'Magic').map(k => [k, seq.reduce((t, x) => t + cbVal(x.r, k), H.A[k] || 0)]).sort((a, b) => b[1] - a[1])[0];
  const pair = seq.some((x, i) => CB_PAIR.has(x.id) && seq[i + 1] && cbMain(seq[i + 1].r) === 'Wind'), fin = n > 1 && (pair || n >= 4 && pts[1] >= 10), f = fin ? d / n : 0;
  return {seq, mul, ac: seq.reduce((t, x) => t + x.ac, 0), t: d + f, f, pts, pair};
}
// what can come next (player_skill 170, a mask of the groups; 0x5f6b40): never the same skill twice, 7 skills and 15 AC at most. A spell cannot be the first
function cbNext(H, o) {
  const last = o.seq[o.seq.length - 1], used = new Set(o.seq.map(x => x.id));
  if (o.seq.length >= 7) return [];
  return [...H.list, ...H.sp].filter(x => !used.has(x.id) && o.ac + x.ac <= 15 && (last ? last.r.cm & 1 << (x.r.g - 1) : x.r.g !== 7));
}
function cbOwnHtml(H, W, best, max) {
  const o = cbOwn(H, W), nx = cbNext(H, o), n = o.seq.length, b = best.find(x => x.ac === o.ac), Wm = D.formulas.cbm || [], fin = o.pair || o.pts[1] >= 10;
  const grp = p => { const l = nx.filter(x => cbPart(x.r) === p).sort((a, y) => y.s - a.s); return l.length ? `<div class="cbgr"><b>${p}</b><div class="chips sm">${l.map(x => `<a class="chip" data-cba="${x.id}">${skIco(x.r)} ${esc(x.r.n)} <small>${fmtN(Math.round(x.s * ((x.r.dm.mg ? Wm : W)[n] || 1)))} · ${x.ac} AC</small></a>`).join('')}</div></div>` : ''; };
  const why = n < 2 ? '' : o.f ? (o.pair ? 'Final Hit: this pair of skills always gives it.' : `Final Hit: ${o.pts[1]} points of ${o.pts[0]}.`)
    : n < 4 ? 'No Final Hit: it needs 4 skills or more.' : `No Final Hit: ${o.pts[1]} of 10 points (${o.pts[0]}).`;
  return `<div class="cbcard"><div class="cbh"><h3>Your Combo</h3><span>${n ? `<b>${fmtN(Math.round(o.t))}</b> damage · <b>${o.ac}</b> AC · <b>${fmtN(Math.round(o.t / o.ac))}</b> per AC` : ''}</span></div>
      ${n ? cbSeq({...o, own: true}, W) : '<p class="sub">Click a skill below to start. Then click the ones that come next.</p>'}
      ${n ? `<p class="sub cbinfo">${why ? why + ' ' : ''}${n > 1 && b ? `The best combo for ${o.ac} AC deals ${fmtN(Math.round(b.t))}. ` : ''}${n > max ? `You have learned combos of ${max} skills. ` : ''}<a data-cbz="1">Remove Last</a> · <a data-cbz="all">Clear</a></p>` : ''}</div>
    ${nx.length ? ['Ground', 'Launch', 'Air', 'Slam', 'Finisher', 'Spell'].map(grp).join('') : `<p class="sub">Nothing can come after this ${n >= 7 ? 'one: 7 skills is the longest combo' : 'skill'}.</p>`}`;
}
const cbIcon = k => { const u = D.icons?.[CB_KINDS.find(x => x[0] === k)?.[1]]; return u ? `<img src="${u}" alt="${k}">` : ''; };
const cbSeq = (b, W) => `<div class="cbseq">${b.seq.map((x, i) => { const k = b.mul?.[i] ?? W[i]; return `${i ? '<span class="cbarr">›</span>' : ''}<span class="cbsk"${b.own ? ` data-cbx="${i}"` : ''} title="${esc(cbPart(x.r))} · ${x.ac} AC${b.own ? ' · Click to Remove It and What Comes After' : ''}">${skIco(x.r)}<span>${esc(x.r.n)}<small>${fmtN(Math.round(x.s * k))}${k > 1 ? ` <em>+${Math.round((k - 1) * 100)}%</em>` : ''}</small></span></span>`; }).join('')}${b.f ? `<span class="cbarr">›</span><span class="cbsk fin" title="Total ÷ number of skills"><span>Final Hit<small>${fmtN(Math.round(b.f))}</small></span></span>` : ''}</div>`;
function cbRender() {
  const el = document.getElementById('cbx'); if (!el) return;
  const W = D.formulas.cb[CB_WT[CB.c]], game = WEB || CB.src !== 'mine', names = cbSkills(CB.c);
  if (CB.kind && !names.some(x => cbVal(x.r, CB.kind) > 0)) CB.kind = '';
  const ups = game ? cbWeapons(CB.c, CB.lv, CB.up) : cbSetups(CB.c);
  // the combos of a weapon with the choices of the page
  const run = u => {
    const H = cbHits(CB.c, u), all = H.list, learned = u.sk ? new Set(u.sk) : null;
    // with fewer than 2 learned skills of this weapon there is no combo to show: every skill is used, and the page says so
    const few = learned && all.filter(x => learned.has(x.r.x)).length < 2, know = learned && CB.mine && !few ? learned : null;
    const fit = all.filter(x => (!CB.kind || cbVal(x.r, CB.kind) > 0) && (!know || know.has(x.r.x)));
    const best = cbBest(fit.filter(x => !CB.off[x.id]), W, CB.ac, CB.n || (know ? cbLen(CB.c, u.sk) : 7), k => Math.max(0, 10 - (H.A[k] || 0)));      // the weapon's own values count for the final hit
    return {u, H, few, know, fit, best, v: best.reduce((m, b) => Math.max(m, b.t), 0)};
  };
  // no weapon picked: every one of them is tried (party-only weapons are left to the list)
  const pick = ups.find(u => u.key === (game ? CB.id : CB.w)), any = ups.filter(u => u.own);
  const R = pick ? run(pick) : !ups.length ? null : game ? (any.length ? any : ups).map(run).reduce((a, b) => b.v > a.v ? b : a) : run(ups[0]);
  const chips = `${WEB ? '' : `<div class="cbsrc"><span class="gseg">${[['all', 'All Weapons'], ['mine', 'My Character']].map(([v, l]) => `<button data-cbs="${v}"${(v === 'all') === game ? ' class="on"' : ''}>${l}</button>`).join('')}</span></div>`}
    <div class="chips">${(D.skills.classes || []).filter(c => CB_WT[c.id]).map(c => `<a class="chip${c.id === CB.c ? ' on' : ''}" data-cbc="${c.id}">${esc(c.n)}</a>`).join('')}</div>
    <div class="chips sm">${[['', 'Any Damage'], ...CB_KINDS.map(k => [k[0], k[0]])].filter(([k]) => !k || names.some(x => cbVal(x.r, k) > 0)).map(([k, l]) => `<a class="chip${k === CB.kind ? ' on' : ''}" data-cbk="${k}">${k ? cbIcon(k) + ' ' : ''}${l}</a>`).join('')}</div>`;
  const sel = (k, l, o, v) => `<label class="cbf"><span>${l}</span><select data-cb="${k}">${o.map(([x, t]) => `<option value="${esc(x)}"${String(x) === String(v) ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></label>`;
  const level = game ? sel('lv', 'Your Level', Array.from({length: 80}, (_, i) => [80 - i, 80 - i]), CB.lv) : '';
  if (!R) {
    el.innerHTML = chips + (game ? `<div class="cbfs">${level}</div><p class="sub">No weapon of this class can be equipped at Lv. ${CB.lv}.</p>` : `<p class="sub">${Object.keys(DCI.people || {}).length ? 'You have no weapon of this class.' : 'Your items were not read yet. Open <a href="#/tools/live">Live Inventory</a> with the game running once, and they stay saved here.'} <a data-cbs="all">Use All Weapons</a></p>`);
    return;
  }
  const {u: me, H, few, know, fit, best} = R;
  // more AC only when it gives more damage
  const rows = []; for (const b of best) if (!rows.length || b.t > rows[rows.length - 1].t + 1e-9) rows.push(b);
  const top = rows[rows.length - 1], eff = rows.reduce((p, b) => !p || b.t / b.ac > p.t / p.ac + 1e-9 ? b : p, null);
  const card = (t, b) => `<div class="cbcard"><div class="cbh"><h3>${t}</h3><span><b>${fmtN(Math.round(b.t))}</b> damage · <b>${b.ac}</b> AC · <b>${fmtN(Math.round(b.t / b.ac))}</b> per AC</span></div>${cbSeq(b, W)}</div>`;
  const foes = dcMonNames().length;
  if (foes && !document.getElementById('dl-cbf')) document.body.insertAdjacentHTML('beforeend', `<datalist id="dl-cbf">${dcMonNames().map(n => `<option value="${esc(n)}">`).join('')}</datalist>`);
  const topUp = Math.max(...ups.map(u => opMax(u.sl.id)));
  el.innerHTML = `${chips}
    <div class="cbfs">${game ? sel('id', 'Weapon', [['', `Best Weapon: ${pick ? 'Automatic' : cbName(me.sl)}`], ...ups.map(u => [u.key, u.name])], pick ? CB.id : '') + sel('up', 'Upgrade', [['', 'Fully Upgraded'], ...Array.from({length: topUp}, (_, i) => [topUp - 1 - i, topUp - 1 - i ? `+${topUp - 1 - i}` : 'Not Upgraded'])], CB.up) + level
      : sel('w', 'Weapon', ups.map(u => [u.key, u.name]), me.key)}
      ${sel('ac', 'AC to Spend', Array.from({length: 14}, (_, i) => [i + 2, i + 2]), CB.ac)}
      ${sel('n', 'Longest Combo', [[0, `Automatic (${know ? cbLen(CB.c, me.sk) : 7})`], ...[2, 3, 4, 5, 6, 7].map(n => [n, `${n} Skills`])], CB.n)}
      ${me.sk && !few ? `<label class="cbck"><input type="checkbox" data-cb="mine"${CB.mine ? ' checked' : ''}> Only Skills You Have Learned</label>` : ''}
      ${foes ? `<label class="cbf"><span>Enemy (Optional)</span><input list="dl-cbf" data-cbfoe value="${esc(CB.foe)}" placeholder="Typical Enemy"></label>${H.foe ? sel('flv', 'Enemy Level', H.foe.L.map(x => [x.key, x.l]), H.foe.x.key) + (H.foe.parts.length > 1 ? sel('part', 'Body Part', H.foe.parts, H.foe.i) : '') + '<a class="cbclr" data-cbnf="1">Typical Enemy</a>' : ''}` : ''}</div>
    <p class="sub">${game ? `The damage is for ${pick ? 'this weapon' : `${WEB ? esc(cbName(me.sl)) : `<a href="#/item/${me.sl.id}">${esc(cbName(me.sl))}</a>`}, the weapon with the strongest combo for these choices,`} on a Lv. ${CB.lv} character with every passive and no armor or accessories.` : `The damage uses the real numbers of ${me.at ? `your ${esc(me.at)}` : 'the setup of the Damage Calculator'} (Lv. ${me.st.plv}): this weapon, armor, accessories, stats and passives.`} ${H.foe ? `The target is ${esc(H.foe.n)}, Lv. ${H.foe.x.lv} (VIT ${H.foe.foe.VIT}${H.foe.parts.length > 1 ? `, ${esc(H.foe.parts.find(y => y[0] === H.foe.i)[1])}` : ''}).` : `The target is a typical Lv. ${H.lv} enemy (VIT ${cbVit(H.lv)}, no weakness).`}${few ? ' You have not learned enough combo skills of this weapon yet, so all of them are used.' : ''}</p>
    ${!top ? `<p class="sub">No combo fits these choices.${know ? ' Try without "Only Skills You Have Learned".' : ''}</p>` : `${card(eff === top ? 'Most Damage and Best Use of AC' : 'Most Damage', top)}${eff === top ? '' : card('Best Use of AC', eff)}
      <h3>The Best Combo for Each AC</h3><div class="tbl"><table><thead><tr><th class="num">AC</th><th>Combo</th><th class="num">Damage</th><th class="num">Per AC</th></tr></thead><tbody>${rows.map(b =>
        `<tr><td class="num"><b>${b.ac}</b></td><td>${cbSeq(b, W)}</td><td class="num"><b>${fmtN(Math.round(b.t))}</b></td><td class="num">${fmtN(Math.round(b.t / b.ac))}</td></tr>`).join('')}</tbody></table></div>`}
    <details class="fold cbown"${CB.show ? ' open' : ''}><summary>Build Your Own Combo</summary>${cbOwnHtml(H, W, best, know ? cbLen(CB.c, me.sk) : 7)}</details>
    <h3>Skills You Can Use</h3><p class="sub">Click a skill you do not have, or do not want, to leave it out.${fit.some(x => CB.off[x.id]) ? ' <a data-cball="1">Use All Again</a>' : ''}</p>
    ${['Ground', 'Launch', 'Air', 'Slam', 'Finisher'].map(p => { const l = fit.filter(x => cbPart(x.r) === p).sort((a, b) => b.s - a.s); return l.length ? `<div class="cbgr"><b>${p}</b><div class="chips sm">${l.map(x =>
      `<a class="chip${CB.off[x.id] ? ' cboff' : ''}" data-cbo="${x.id}">${skIco(x.r)} ${esc(x.r.n)} <small>${fmtN(Math.round(x.s))} · ${x.ac} AC</small></a>`).join('')}</div></div>` : ''; }).join('')}`;
}
P.combos = () => {
  crumbs([['Tools', '#/'], ['Combos', '#/tools/combos']]);
  if (!D.formulas?.cb || !cbSkills(3).length) return page('<h1>Combos</h1><p class="sub">The combo data was not found in the game files.</p>');
  if (!CB) cbLoad();
  if (!DC) dcLoad();
  dcInvLoad();
  setTimeout(async () => {
    const el = document.getElementById('cbx'); if (!el) return;
    el.onclick = e => {
      const t = e.target.closest('[data-cbs],[data-cbc],[data-cbk],[data-cbo],[data-cball],[data-cba],[data-cbx],[data-cbz],[data-cbnf]'); if (!t) return;
      const d = t.dataset;
      if (d.cbs) CB.src = d.cbs; else if (d.cbc) { CB.c = +d.cbc; CB.w = CB.id = ''; } else if (d.cbk !== undefined) CB.kind = d.cbk; else if (d.cbo) { if (CB.off[d.cbo]) delete CB.off[d.cbo]; else CB.off[d.cbo] = 1; }
      else if (d.cba) CB.own[CB.c] = [...cbSeqIds(), +d.cba]; else if (d.cbx) CB.own[CB.c] = cbSeqIds().slice(0, +d.cbx); else if (d.cbz) CB.own[CB.c] = d.cbz === 'all' ? [] : cbSeqIds().slice(0, -1);
      else if (d.cbnf) CB.foe = CB.flv = CB.part = ''; else CB.off = {};
      cbSave(); cbRender();
    };
    el.addEventListener('toggle', e => { if (e.target.classList.contains('cbown')) { CB.show = e.target.open; cbSave(); } }, true);
    el.onchange = e => { const k = e.target.dataset.cb;
      if ('cbfoe' in e.target.dataset) { const v = e.target.value.trim(), n = dcMonNames().find(x => x.toLowerCase() === v.toLowerCase()) || ''; if (n !== CB.foe) { CB.foe = n; CB.flv = CB.part = ''; } cbSave(); cbRender(); return; }
      if (!k) return; CB[k] = k === 'mine' ? e.target.checked : k === 'w' || k === 'id' || k === 'up' || k === 'flv' || k === 'part' ? e.target.value : +e.target.value; cbSave(); cbRender(); };
    cbRender();
    const t = DCI.t; await dcInvRead(); if (DCI.t !== t && document.getElementById('cbx')) cbRender();      // the game is open: the equipment of now
  }, 0);
  return page(`<h1>Combos</h1><p class="lead">Pick a weapon and how much AC you want to spend, and get the combo that deals the most damage. Only sequences the game allows are used.</p>
    ${sec('Combo Optimizer', '', 'var(--violet)')}<div id="cbx"></div>
    <p class="note">With no criticals, no buffs and one button press per skill. The numbers come from the rules of the <a href="#/tools/damage">Damage Calculator</a>. Spells can also end a combo; the best combos leave them out because they depend on MAG, not on ATK, but your own combo can have one.</p>
    ${sec('Which Skill Can Follow Which', '', 'var(--violet)')}
    ${fTb(['Skill', 'Examples', 'What Can Come Next'], [['Ground', 'Most skills', ['Shatter', 'Crush'], 'Ground, Launch, Finisher, Spell'], ['Launch', 'Lifts the enemy', ['Catapult', 'Corkscrew'], 'Air, Slam, Spell'],
      ['Air', 'Used in midair', ['Sky Strike', 'Sky Gasher'], 'Air, Slam, Spell'], ['Slam', 'Comes down from the air', ['Cannonball', 'Storm Diver'], 'Spell'],
      ['Finisher', 'Costs 3 AC', ['Nightmare', 'Deathdriver'], 'Nothing: always the last'], ['Spell', 'The simple ones only', ['Fireball', 'Icebolt'], 'Nothing: always the last']]
      .map(([n, t, ex, nx]) => [`<b>${n}</b><div class="sub">${t}</div>`, ex.map(e => { const r = (D.skills.list || []).find(x => x.n === e && x.cc); return r ? `<span class="cbsk" style="margin-right:14px">${skIco(r)}${esc(e)}</span>` : esc(e); }).join(''), nx]))}
    <ul class="flist"><li>The same skill cannot be used twice in one combo.</li>
      <li><b>To add a spell</b>, pick a weapon skill first. After that, the buttons that change the tab go between your weapon and Elemental Magic only, and the spell can go in the last place. Only 8 spells work: ${esc((D.skills.list || []).filter(r => r.cc && r.g === 7).map(r => r.n).join(', '))}.</li>
      <li>A combo costs 1 to 3 AC per skill and <b>no MP</b>, even with skills that cost MP outside it.</li>
      <li>It has 2 skills at first. The Master skills of each weapon raise the limit up to 7.</li>
      <li>Skills with an extra effect (Arm Breaker, Blind Swing, Crowd Control…) and area skills cannot be used in combos.</li></ul>
    ${sec('How the Damage Works', '', 'var(--violet)')}${fCombo(D.formulas)}
    <p class="note">Read from the game code and files, not tested in game: order of the skills <code>0x5f6b40</code> and <code>player_skill</code> rows 130 and 170, AC <code>battle_cmd</code> row 660, no MP <code>0x591ac4</code>, no repeats <code>0x397d4c</code>.
      The game also refuses combos with Launch, Air or Slam skills on some targets (<code>0x29cd38</code>); which ones was not found yet.</p>`);
};
