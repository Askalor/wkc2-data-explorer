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
  CB = {c: 3, kind: '', ac: 7, n: 0, w: '', mine: true, off: {}};      // n: 0 = as many as the character can; w: weapon picked, '' = automatic
  try { Object.assign(CB, JSON.parse(localStorage.getItem(CB_KEY) || '{}')); } catch (e) { /* storage not available */ }
  if (CB.n === 7 && 'hit' in CB) CB.n = 0; delete CB.hit; delete CB.wp;      // the player had to type these before
}
const cbSave = () => { try { localStorage.setItem(CB_KEY, JSON.stringify(CB)); } catch (e) { /* storage not available */ } };
const cbVal = (r, k) => r.dm.v[DC_V.indexOf(k)] || 0;
const cbPart = r => r.g === 1 && !r.cm ? 'Finisher' : CB_GROUP[r.g] || '?';
// ---------- who hits, and with what: found by the app, never asked ----------
// from the characters read from the game (Live Inventory; the last reading is kept), else the calculator's own setup, else an example
const cbIs = (id, c) => DC_WCLASS[EQ(id)?.t] === c;
function cbSetups(c) {
  const out = [], own = DCI.items.filter(o => cbIs(o.id, c)), ppl = Object.keys(DCI.people || {});
  const slots = at => { const o = {}; for (const x of DCI.items.filter(y => y.at === at && y.on)) { const e = EQ(x.id), k = e.s === 'w' ? 'w' : e.s === 'sh' ? 'sh' : e.s === 'ac' ? (o.ac1 ? 'ac2' : 'ac1') : 'ar' + e.p; if (!o[k]) o[k] = dcOwnSlot(x); } return o; };
  const state = (sl, g, at) => {
    const has = g?.sk ? new Set(g.sk) : null, pas = {}, st = {slots: {}, plv: g?.lv || 80, sup: pas, pas, game: g ? {at, ...g} : null, shot: null, hpc: null, buf: {}, dbf: {}, twin: false, slayer: false, undead: false, any: true};
    for (const x of D.skills?.list || []) if (x.k === 3 && (!has || has.has(x.x))) pas[x.c + '|' + x.o] = true;
    for (const [k] of DC_SLOTS) st.slots[k] = sl[k] || dcEmpty();
    if (st.slots.sh.id && !DC_SHIELD_TYPES.has(EQ(st.slots.w.id)?.t)) st.slots.sh = dcEmpty();
    return st;
  };
  const nm = sl => iname(sl.id) + (sl.own ? dcMark(sl) : sl.lv ? `+${sl.lv}` : '');
  for (const at of ppl) { const sl = slots(at); if (sl.w && cbIs(sl.w.id, c)) out.push({key: 'on|' + at, at, name: `${at}: ${nm(sl.w)}`, sl: sl.w, st: state(sl, DCI.people[at], at), sk: DCI.people[at].sk}); }
  // the other weapons of this class, in the hands of the Avatar (or of the first character)
  const me = ppl.includes('Avatar') ? 'Avatar' : ppl[0];
  if (me) for (const o of own.filter(x => !x.on)) { const w = dcOwnSlot(o); out.push({key: 'own|' + dcOwnKey(o), at: me, name: `${me}: ${nm(w)}`, sl: w, st: state({...slots(me), w}, DCI.people[me], me), sk: DCI.people[me].sk}); }
  if (DC.slots.w.id && cbIs(DC.slots.w.id, c) && !DC.slots.w.own) out.push({key: 'calc', at: '', name: `Damage Calculator: ${nm(DC.slots.w)}`, sl: DC.slots.w, st: {...DC, buf: {}, dbf: {}, twin: false, slayer: false}, sk: DC.game?.sk});
  // an example: the released weapon of the class with the most ATK, fully upgraded: on your Avatar, or on a Lv. 80 character with nothing else
  let ex = null;
  for (const [id, e] of Object.entries(D.calc.eq)) {
    if (e.s !== 'w' || !cbIs(id, c) || !/[A-Za-z]/.test(iname(id)) || /^[?(]/.test(iname(id))) continue;
    const w = {...dcEmpty(), id, lv: (D.enhance?.[id] || []).length}, a = dcItem(w).atk;
    if (!ex || a > ex.a) ex = {a, w};
  }
  if (ex) out.push({key: 'ex', at: me || '', name: `Example: ${nm(ex.w)}`, sl: ex.w, st: state({...(me ? slots(me) : {}), w: ex.w}, me ? DCI.people[me] : null, me || ''), sk: me ? DCI.people[me].sk : null});
  return out;
}
// an enemy of the player's level with nothing special: the middle VIT of all of them, no weakness and no resistance
const CB_VIT = {};
const cbVit = lv => CB_VIT[lv] ??= (l => l[l.length >> 1] || 0)(Object.keys(D.calc.st).map(k => dcFoe(k, lv)?.VIT).filter(v => v).sort((a, b) => a - b));
// the damage of one use, every hit landing (a combo never misses), as the Damage Calculator works it out
function cbHits(c, setup) {
  const lv = Math.max(1, Math.min(80, +setup.st.plv || 80)), foe = {VIT: cbVit(lv)};
  return opWith(setup.st, () => {
    const ch = dcChar();
    return {A: ch.A, lv, list: cbSkills(c).map(x => { const h = dcHit(ch, foe, {}, x.r, dcAtk(ch, x.r).atk), a = h.byL ? h.byL[0] : [0, h.lo, h.n]; return {...x, s: (a[1] + a[2]) / 2}; })};
  });
}
const cbSkills = c => (D.skills?.list || []).filter(r => r.c === c && r.cc && r.dm && !r.dm.mg && !(r.k & 1) && r.n !== 'reserve').map(r => ({r, id: r.i, ac: r.cc}));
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
const cbIcon = k => { const u = D.icons?.[CB_KINDS.find(x => x[0] === k)?.[1]]; return u ? `<img src="${u}" alt="${k}">` : ''; };
const cbSeq = (b, W) => `<div class="cbseq">${b.seq.map((x, i) => `${i ? '<span class="cbarr">›</span>' : ''}<span class="cbsk" title="${esc(cbPart(x.r))} · ${x.ac} AC · Bonus +${Math.round((W[i] - 1) * 100)}%">${skIco(x.r)}<span>${esc(x.r.n)}<small>${fmtN(Math.round(x.s * W[i]))}</small></span></span>`).join('')}${b.f ? `<span class="cbarr">›</span><span class="cbsk fin" title="Total ÷ number of skills"><span>Final Hit<small>${fmtN(Math.round(b.f))}</small></span></span>` : ''}</div>`;
function cbRender() {
  const el = document.getElementById('cbx'); if (!el) return;
  const W = D.formulas.cb[CB_WT[CB.c]], ups = cbSetups(CB.c), me = ups.find(u => u.key === CB.w) || ups[0], H = cbHits(CB.c, me), all = H.list;
  // with fewer than 2 learned skills of this weapon there is no combo to show: every skill is used, and the page says so
  const learned = me.sk ? new Set(me.sk) : null, few = learned && all.filter(x => learned.has(x.r.x)).length < 2;
  const know = learned && CB.mine && !few ? learned : null, max = CB.n || (know ? cbLen(CB.c, me.sk) : 7);
  if (CB.kind && !all.some(x => cbVal(x.r, CB.kind) > 0)) CB.kind = '';
  const fit = all.filter(x => (!CB.kind || cbVal(x.r, CB.kind) > 0) && (!know || know.has(x.r.x))), pool = fit.filter(x => !CB.off[x.id]);
  const best = cbBest(pool, W, CB.ac, max, k => Math.max(0, 10 - (H.A[k] || 0)));      // the weapon's own values count for the final hit
  // more AC only when it gives more damage
  const rows = []; for (const b of best) if (!rows.length || b.t > rows[rows.length - 1].t + 1e-9) rows.push(b);
  const top = rows[rows.length - 1], eff = rows.reduce((p, b) => !p || b.t / b.ac > p.t / p.ac + 1e-9 ? b : p, null);
  const card = (t, b) => `<div class="cbcard"><div class="cbh"><h3>${t}</h3><span><b>${fmtN(Math.round(b.t))}</b> damage · <b>${b.ac}</b> AC · <b>${fmtN(Math.round(b.t / b.ac))}</b> per AC</span></div>${cbSeq(b, W)}</div>`;
  el.innerHTML = `<div class="chips">${(D.skills.classes || []).filter(c => CB_WT[c.id]).map(c => `<a class="chip${c.id === CB.c ? ' on' : ''}" data-cbc="${c.id}">${esc(c.n)}</a>`).join('')}</div>
    <div class="chips sm">${[['', 'Any Damage'], ...CB_KINDS.map(k => [k[0], k[0]])].filter(([k]) => !k || all.some(x => cbVal(x.r, k) > 0)).map(([k, l]) => `<a class="chip${k === CB.kind ? ' on' : ''}" data-cbk="${k}">${k ? cbIcon(k) + ' ' : ''}${l}</a>`).join('')}</div>
    <div class="cbfs"><label class="cbf"><span>Weapon</span><select data-cb="w">${ups.map(u => `<option value="${esc(u.key)}"${u === me ? ' selected' : ''}>${esc(u.name)}</option>`).join('')}</select></label>
      <label class="cbf"><span>AC to Spend</span><select data-cb="ac">${Array.from({length: 14}, (_, i) => i + 2).map(n => `<option${n === CB.ac ? ' selected' : ''}>${n}</option>`).join('')}</select></label>
      <label class="cbf"><span>Longest Combo</span><select data-cb="n"><option value="0">Automatic (${know ? cbLen(CB.c, me.sk) : 7})</option>${[2, 3, 4, 5, 6, 7].map(n => `<option value="${n}"${n === CB.n ? ' selected' : ''}>${n} Skills</option>`).join('')}</select></label>
      ${me.sk && !few ? `<label class="cbck"><input type="checkbox" data-cb="mine"${CB.mine ? ' checked' : ''}> Only Skills You Have Learned</label>` : ''}</div>
    <p class="sub">${me.key === 'ex' && me.at ? `This is an example weapon${ups.length > 1 ? '' : ', because none of yours is of this class'}, with the real stats, armor, accessories and passives of your ${esc(me.at)} (Lv. ${me.st.plv}).` : me.key === 'ex' ? 'Your characters were not read yet, so this is an example weapon on a Lv. 80 character with no armor. Open <a href="#/tools/live">Live Inventory</a> with the game running to use yours.' : `The damage uses the real numbers of ${me.at ? `your ${esc(me.at)}` : 'the setup of the Damage Calculator'} (Lv. ${me.st.plv}): this weapon, armor, accessories, stats and passives.`} The target is a typical Lv. ${H.lv} enemy (VIT ${cbVit(H.lv)}, no weakness).${few ? ' You have not learned enough combo skills of this weapon yet, so all of them are used.' : ''}</p>
    ${!top ? `<p class="sub">No combo fits these choices.${know ? ' Try without "Only Skills You Have Learned".' : ''}</p>` : `${card(eff === top ? 'Most Damage and Best Use of AC' : 'Most Damage', top)}${eff === top ? '' : card('Best Use of AC', eff)}
      <h3>The Best Combo for Each AC</h3><div class="tbl"><table><thead><tr><th class="num">AC</th><th>Combo</th><th class="num">Damage</th><th class="num">Per AC</th></tr></thead><tbody>${rows.map(b =>
        `<tr><td class="num"><b>${b.ac}</b></td><td>${cbSeq(b, W)}</td><td class="num"><b>${fmtN(Math.round(b.t))}</b></td><td class="num">${fmtN(Math.round(b.t / b.ac))}</td></tr>`).join('')}</tbody></table></div>`}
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
      const t = e.target.closest('[data-cbc],[data-cbk],[data-cbo],[data-cball]'); if (!t) return;
      const d = t.dataset;
      if (d.cbc) { CB.c = +d.cbc; CB.w = ''; } else if (d.cbk !== undefined) CB.kind = d.cbk; else if (d.cbo) { if (CB.off[d.cbo]) delete CB.off[d.cbo]; else CB.off[d.cbo] = 1; } else CB.off = {};
      cbSave(); cbRender();
    };
    el.onchange = e => { const k = e.target.dataset.cb; if (!k) return; CB[k] = k === 'mine' ? e.target.checked : k === 'w' ? e.target.value : +e.target.value; cbSave(); cbRender(); };
    cbRender();
    const t = DCI.t; await dcInvRead(); if (DCI.t !== t && document.getElementById('cbx')) cbRender();      // the game is open: the equipment of now
  }, 0);
  return page(`<h1>Combos</h1><p class="lead">Pick your weapon and how much AC you want to spend, and get the combo that deals the most damage. Only sequences the game allows are used.</p>
    ${sec('Combo Optimizer', '', 'var(--violet)')}<div id="cbx"></div>
    <p class="note">With no criticals, no buffs and one button press per skill. The numbers come from the rules of the <a href="#/tools/damage">Damage Calculator</a>. Spells can also end a combo; they are not used here because they depend on MAG, not on ATK.</p>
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
