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
  CB = {c: 3, kind: '', ac: 7, n: 7, hit: 1000, wp: 0, off: {}};
  try { Object.assign(CB, JSON.parse(localStorage.getItem(CB_KEY) || '{}')); } catch (e) { /* storage not available */ }
}
const cbSave = () => { try { localStorage.setItem(CB_KEY, JSON.stringify(CB)); } catch (e) { /* storage not available */ } };
const cbVal = (r, k) => r.dm.v[DC_V.indexOf(k)] || 0;
const cbPart = r => r.g === 1 && !r.cm ? 'Finisher' : CB_GROUP[r.g] || '?';
// damage of one use, all hits landing (a combo never misses), against a part with no weakness: hits × multiplier × (1 + 1% per point)
const cbStr = r => { const [a, b] = r.dm.x.map(v => v / 100), k = !a && !b ? 1 : !a ? b : !b ? a : (a + b) / 2;
  return r.dm.h * k * (1 + (Math.max(...r.dm.v.slice(0, 3)) + Math.max(...r.dm.v.slice(4))) / 100); };
const cbSkills = c => (D.skills?.list || []).filter(r => r.c === c && r.cc && r.dm && !r.dm.mg && !(r.k & 1) && r.n !== 'reserve').map(r => ({r, id: r.i, s: cbStr(r), ac: r.cc}));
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
const cbSeq = (b, W) => `<div class="cbseq">${b.seq.map((x, i) => `${i ? '<span class="cbarr">›</span>' : ''}<span class="cbsk" title="${esc(cbPart(x.r))} · ${x.ac} AC · Bonus +${Math.round((W[i] - 1) * 100)}%">${skIco(x.r)}<span>${esc(x.r.n)}<small>${fmtN(Math.round(x.s * W[i] * CB.hit))}</small></span></span>`).join('')}${b.f ? `<span class="cbarr">›</span><span class="cbsk fin" title="Total ÷ number of skills"><span>Final Hit<small>${fmtN(Math.round(b.f * CB.hit))}</small></span></span>` : ''}</div>`;
function cbRender() {
  const el = document.getElementById('cbx'); if (!el) return;
  const W = D.formulas.cb[CB_WT[CB.c]], all = cbSkills(CB.c);
  if (CB.kind && !all.some(x => cbVal(x.r, CB.kind) > 0)) CB.kind = '';
  const fit = all.filter(x => !CB.kind || cbVal(x.r, CB.kind) > 0), pool = fit.filter(x => !CB.off[x.id]);
  const best = cbBest(pool, W, CB.ac, CB.n, k => Math.max(0, 10 - (k === CB.kind ? CB.wp : 0)));
  // more AC only when it gives more damage
  const rows = []; for (const b of best) if (!rows.length || b.t > rows[rows.length - 1].t + 1e-9) rows.push(b);
  const top = rows[rows.length - 1], eff = rows.reduce((p, b) => !p || b.t / b.ac > p.t / p.ac + 1e-9 ? b : p, null);
  const num = (k, l, lo, hi, tip) => `<label class="cbf"><span>${l}${tip ? ` ${dcTip(tip)}` : ''}</span><input type="number" data-cb="${k}" min="${lo}" max="${hi}" value="${CB[k]}"></label>`;
  const card = (t, b) => `<div class="cbcard"><div class="cbh"><h3>${t}</h3><span><b>${fmtN(Math.round(b.t * CB.hit))}</b> damage · <b>${b.ac}</b> AC · <b>${fmtN(Math.round(b.t * CB.hit / b.ac))}</b> per AC</span></div>${cbSeq(b, W)}</div>`;
  el.innerHTML = `<div class="chips">${(D.skills.classes || []).filter(c => CB_WT[c.id]).map(c => `<a class="chip${c.id === CB.c ? ' on' : ''}" data-cbc="${c.id}">${esc(c.n)}</a>`).join('')}</div>
    <div class="chips sm">${[['', 'Any Damage'], ...CB_KINDS.map(k => [k[0], k[0]])].filter(([k]) => !k || all.some(x => cbVal(x.r, k) > 0)).map(([k, l]) => `<a class="chip${k === CB.kind ? ' on' : ''}" data-cbk="${k}">${k ? cbIcon(k) + ' ' : ''}${l}</a>`).join('')}</div>
    <div class="cbfs">${num('ac', 'AC to Spend', 2, 15, 'The most AC the whole combo may cost.')}${num('n', 'Most Skills', 2, 7, 'The Master skills of the weapon (Axe Master…) raise it from 2 to 7.')}
      ${CB.kind ? num('wp', `Weapon's ${CB.kind} Value`, 0, 20, 'The final hit needs 10 points of one kind: this value + the value of every skill. 0 = it works with any weapon.') : ''}
      ${num('hit', 'Damage of a × 1 Skill', 1, 9999, 'What a basic skill (Shatter, Slash…) deals to your enemy. It only sets the size of the numbers, not which combo is best.')}</div>
    ${!top ? '<p class="sub">No combo fits these choices.</p>' : `${card(eff === top ? 'Most Damage and Best Use of AC' : 'Most Damage', top)}${eff === top ? '' : card('Best Use of AC', eff)}
      <h3>The Best Combo for Each AC</h3><div class="tbl"><table><thead><tr><th class="num">AC</th><th>Combo</th><th class="num">Damage</th><th class="num">Per AC</th></tr></thead><tbody>${rows.map(b =>
        `<tr><td class="num"><b>${b.ac}</b></td><td>${cbSeq(b, W)}</td><td class="num"><b>${fmtN(Math.round(b.t * CB.hit))}</b></td><td class="num">${fmtN(Math.round(b.t * CB.hit / b.ac))}</td></tr>`).join('')}</tbody></table></div>`}
    <h3>Skills You Can Use</h3><p class="sub">Click a skill you do not have, or do not want, to leave it out.${fit.some(x => CB.off[x.id]) ? ' <a data-cball="1">Use All Again</a>' : ''}</p>
    ${['Ground', 'Launch', 'Air', 'Slam', 'Finisher'].map(p => { const l = fit.filter(x => cbPart(x.r) === p).sort((a, b) => b.s - a.s); return l.length ? `<div class="cbgr"><b>${p}</b><div class="chips sm">${l.map(x =>
      `<a class="chip${CB.off[x.id] ? ' cboff' : ''}" data-cbo="${x.id}">${skIco(x.r)} ${esc(x.r.n)} <small>× ${+x.s.toFixed(2)} · ${x.ac} AC</small></a>`).join('')}</div></div>` : ''; }).join('')}`;
}
P.combos = () => {
  crumbs([['Tools', '#/'], ['Combos', '#/tools/combos']]);
  if (!D.formulas?.cb || !cbSkills(3).length) return page('<h1>Combos</h1><p class="sub">The combo data was not found in the game files.</p>');
  if (!CB) cbLoad();
  setTimeout(() => {
    const el = document.getElementById('cbx'); if (!el) return;
    el.onclick = e => {
      const t = e.target.closest('[data-cbc],[data-cbk],[data-cbo],[data-cball]'); if (!t) return;
      const d = t.dataset;
      if (d.cbc) CB.c = +d.cbc; else if (d.cbk !== undefined) CB.kind = d.cbk; else if (d.cbo) { if (CB.off[d.cbo]) delete CB.off[d.cbo]; else CB.off[d.cbo] = 1; } else CB.off = {};
      cbSave(); cbRender();
    };
    el.onchange = e => { const k = e.target.dataset.cb; if (!k) return; const v = Math.round(+e.target.value) || 0; CB[k] = Math.max(+e.target.min, Math.min(+e.target.max, v)); cbSave(); cbRender(); };
    cbRender();
  }, 0);
  return page(`<h1>Combos</h1><p class="lead">Pick your weapon and how much AC you want to spend, and get the combo that deals the most damage. Only sequences the game allows are used.</p>
    ${sec('Combo Optimizer', '', 'var(--violet)')}<div id="cbx"></div>
    <p class="note">For a target with no weakness, with no criticals and one button press per skill. The strength of a skill is the same in and out of a combo. Spells can also end a combo; they are not used here because they depend on MAG, not on ATK.</p>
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
