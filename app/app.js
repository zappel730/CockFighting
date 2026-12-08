/* Screens for the scorer: Play (scores + money) and Setup (players, teams, games, course). */
{
const G = window.Games;
const KEY = 'cf.round.v2', OLD_KEY = 'sidegames.v1';
const PAR = [4,5,3,4,4,4,3,5,4, 4,4,3,5,4,4,3,4,5];
const SI  = [7,3,17,1,11,9,15,5,13, 8,2,18,4,12,10,16,6,14];
const $ = id => document.getElementById(id);
const esc = s => String(s).replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const money = v => (v < 0 ? '−$' : '$') + Math.abs(v).toFixed(Math.abs(v) % 1 ? 2 : 0);
const pad = a => Array.from({ length: 18 }, (_, i) => a[i] ?? null);
const label = d => d <= -3 ? 'Albatross' : d === -2 ? 'Eagle' : d === -1 ? 'Birdie' : d === 0 ? 'Par' : d === 1 ? 'Bogey' : d === 2 ? 'Double bogey' : '+' + d;

function sample() {
  const sc = [[4,5,3,5,4,4,3,6,4,5,4],[5,4,4,4,5,4,3,5,5,4,4],[4,6,3,4,4,5,2,5,4,4,5],[5,5,3,4,3,4,4,5,4,5,4]];
  const games = {};
  G.GAMES.forEach(g => { games[g.id] = G.defaults(g); });
  ['skins', 'nassau', 'wolf', 'vegas'].forEach(id => { games[id].on = true; });
  return {
    v: 2, title: 'Saturday game', hole: 11, pairing: 0, allow: 100,
    players: [{ name: 'Dana', hcp: 8 }, { name: 'Raj', hcp: 12 }, { name: 'Tom', hcp: 5 }, { name: 'Lee', hcp: 15 }],
    course: { par: PAR.slice(), si: SI.slice() },
    scores: sc.map(pad),
    holeIn: { wolf: { 0: '2', 1: 'lone', 2: '0', 3: '1', 4: 'lone', 5: '3', 6: 'blind', 7: '2', 8: '1', 9: '2', 10: '3' }, scotch: { 0: 'A', 2: 'B', 4: 'A', 6: 'B', 7: 'A', 9: 'B' } },
    games
  };
}

// Bring a round saved by the first prototype over to the new format.
function migrate(old) {
  const s = sample();
  s.players = old.names.map(n => ({ name: n, hcp: 0 }));
  s.scores = old.scores.map(pad);
  s.hole = old.hole || 0;
  s.holeIn = { wolf: {}, scotch: {} };
  G.GAMES.forEach(g => { s.games[g.id].on = false; });
  if (old.on) {
    Object.assign(s.games.skins, { on: !!old.on.skins, stake: old.st.skins, carry: old.carry !== false });
    Object.assign(s.games.nassau, { on: !!old.on.nassau, front: old.st.nassau, back: old.st.nassau, overall: old.st.nassau });
    Object.assign(s.games.birdies, { on: !!old.on.birdie, stake: old.st.birdie });
  }
  s.title = 'My round';
  return s;
}

let S, R;
function load(data) {
  if (data && data.v === 2) return data;
  try { const s = JSON.parse(localStorage.getItem(KEY)); if (s && s.v === 2) return s; } catch (e) {}
  try { const o = JSON.parse(localStorage.getItem(OLD_KEY)); if (o && Array.isArray(o.names)) return migrate(o); } catch (e) {}
  return sample();
}
function fill(s) { // make sure every game has every option, even after we add new ones
  G.GAMES.forEach(g => { s.games[g.id] = Object.assign(G.defaults(g), s.games[g.id] || {}); });
  s.holeIn = Object.assign({ wolf: {}, scotch: {} }, s.holeIn || {});
  return s;
}
const save = () => { try { localStorage.setItem(KEY, JSON.stringify(S)); } catch (e) {} };
const active = id => R.games[id];
const usesNet = () => G.GAMES.some(g => active(g.id) && S.games[g.id].net);
const name = i => (S.players[i].name || 'Player ' + (i + 1));

/* ---------------- Play view ---------------- */
function renderHole() {
  const h = S.hole, c = R.ctx;
  $('hh').textContent = 'Hole ' + (h + 1);
  $('hpar').textContent = 'Par ' + S.course.par[h] + ' · Stroke index ' + S.course.si[h];
  $('strip').innerHTML = S.course.par.map((_, i) => `<button data-h="${i}" class="${i === h ? 'cur' : c.done(i) ? 'done' : ''}" aria-label="Hole ${i + 1}"${i === h ? ' aria-current="true"' : ''}>${i + 1}</button>`).join('');
  const net = usesNet();
  $('players').innerHTML = S.players.map((p, i) => {
    const v = S.scores[i][h], d = v == null ? null : v - S.course.par[h], k = net ? c.strokes(i, h) : 0;
    const dots = k ? ` <span class="dots" title="${k} handicap stroke${k > 1 ? 's' : ''}">${'•'.repeat(k)}</span>` : '';
    return `<div class="prow"><div><span class="nm">${esc(name(i))}${dots}</span><span class="tag ${d != null && d < 0 ? 'b' : ''}">${d == null ? 'No score yet' : label(d) + (k ? ', net ' + (v - k) : '')}</span></div>
      <button class="btn" data-p="${i}" data-d="-1" aria-label="One less stroke for ${esc(name(i))}">−</button>
      <div class="sc ${v == null ? 'empty' : ''}">${v ?? '–'}</div>
      <button class="btn" data-p="${i}" data-d="1" aria-label="One more stroke for ${esc(name(i))}">+</button></div>`;
  }).join('');

  let ins = '';
  if (active('wolf')) {
    const w = R.games.wolf.extra.wolves[h], ch = S.holeIn.wolf[h], o = S.games.wolf;
    const opt = (v, t) => `<button class="btn sm" data-wolf="${v}" aria-pressed="${ch === v}">${t}</button>`;
    ins += `<div class="hin"><h3>Wolf: ${esc(name(w))} picks</h3><div class="opts">${S.players.map((_, i) => i === w ? '' : opt(String(i), esc(name(i)))).join('')}${opt('lone', 'Lone wolf (' + o.lone + 'x)')}${opt('blind', 'Blind wolf (' + o.blind + 'x)')}</div></div>`;
  }
  if (active('scotch')) {
    const [A, B] = R.ctx.teams(), ch = S.holeIn.scotch[h];
    const opt = (v, t) => `<button class="btn sm" data-prox="${v}" aria-pressed="${ch === v}">${t}</button>`;
    ins += `<div class="hin"><h3>Scotch: closest to the pin</h3><div class="opts">${opt('A', esc(R.ctx.teamName(A)))}${opt('B', esc(R.ctx.teamName(B)))}</div></div>`;
  }
  $('holeins').innerHTML = ins;
  const res = G.GAMES.filter(g => active(g.id) && R.games[g.id].hole[h]).map(g => `<li><b>${g.name}</b> ${esc(R.games[g.id].hole[h])}</li>`);
  $('holeres').innerHTML = res.length ? res.join('') : (c.done(h) ? '' : '<li class="note" style="border:0">Tap − or + to enter each score. The first tap starts at par.</li>');
  $('strip').querySelector('.cur')?.scrollIntoView({ block: 'nearest', inline: 'center' });
}

function renderMoney() {
  const t = R.total, max = Math.max(1, ...t.map(Math.abs));
  $('ledger').innerHTML = t.map((v, i) => {
    const w = Math.abs(v) / max * 50;
    return `<div class="led"><span>${esc(name(i))}</span><div class="bar2"><div class="fill" style="left:${v < 0 ? 50 - w : 50}%;width:${w}%;background:var(${v < 0 ? '--red' : '--green2'})"></div></div><span class="amt ${v > 0 ? 'pos' : v < 0 ? 'neg' : ''}">${v > 0 ? '+' : ''}${money(v)}</span></div>`;
  }).join('');
  const blocked = G.GAMES.filter(g => S.games[g.id].on && G.blocked(g, S.players.length, S.games[g.id]));
  $('blockedmsg').innerHTML = blocked.map(g => `<p class="warnline">${g.name} is paused: ${esc(G.blocked(g, S.players.length, S.games[g.id]).replace(/^./, c => c.toLowerCase()))}.</p>`).join('');
  const p = G.settle(t);
  $('pay').innerHTML = p.length ? p.map(([a, b, m]) => `<li><span>${esc(name(a))} pays ${esc(name(b))}</span><b>${money(m)}</b></li>`).join('') : '<li>Everyone is even so far.</li>';
  const on = G.GAMES.filter(g => active(g.id));
  $('bygame').innerHTML = on.length ? `<thead><tr><th>Game</th>${S.players.map((_, i) => `<th>${esc(name(i))}</th>`).join('')}</tr></thead><tbody>` +
    on.map(g => `<tr><td>${g.name}</td>${R.games[g.id].net.map(v => `<td class="${v > 0 ? 'pos' : v < 0 ? 'neg' : ''}">${v ? money(v) : '–'}</td>`).join('')}</tr>`).join('') +
    `<tr class="tot"><td>Total</td>${t.map(v => `<td class="${v > 0 ? 'pos' : v < 0 ? 'neg' : ''}">${money(v)}</td>`).join('')}</tr></tbody>` : '<tbody><tr><td>No games on. Turn some on in Setup.</td></tr></tbody>';
  $('logs').innerHTML = on.filter(g => R.games[g.id].log.length).map(g => `<details><summary>${g.name} details</summary><ul>${R.games[g.id].log.map(l => `<li>${esc(l)}</li>`).join('')}</ul></details>`).join('');
  return p;
}

function renderCard() {
  const par = S.course.par, net = usesNet(), skin = active('skins') ? R.games.skins.extra.skinHoles : {};
  const sum = (row, s, e) => { let t = 0; for (let h = s; h < e; h++) { if (row[h] == null) return t || ''; t += row[h]; } return t; };
  const cols = (fn, s, e) => Array.from({ length: e - s }, (_, k) => fn(s + k)).join('');
  const cur = h => h === S.hole ? ' cur' : '';
  let html = `<thead><tr><th>Hole</th>${cols(h => `<th class="${cur(h)}">${h + 1}</th>`, 0, 9)}<th>Out</th>${cols(h => `<th class="${cur(h)}">${h + 1}</th>`, 9, 18)}<th>In</th><th>Tot</th></tr></thead><tbody>`;
  html += `<tr class="par"><td>Par</td>${cols(h => `<td>${par[h]}</td>`, 0, 9)}<td class="tot">${sum(par, 0, 9)}</td>${cols(h => `<td>${par[h]}</td>`, 9, 18)}<td class="tot">${sum(par, 9, 18)}</td><td class="tot">${sum(par, 0, 18)}</td></tr>`;
  html += `<tr class="si"><td>Index</td>${cols(h => `<td>${S.course.si[h]}</td>`, 0, 9)}<td class="tot"></td>${cols(h => `<td>${S.course.si[h]}</td>`, 9, 18)}<td class="tot"></td><td class="tot"></td></tr>`;
  S.scores.forEach((row, i) => {
    const td = h => {
      const v = row[h], k = net ? R.ctx.strokes(i, h) : 0, d = v == null ? 0 : v - par[h];
      const inner = v == null ? '' : d < 0 ? `<span class="bd">${v}</span>` : d > 0 ? `<span class="bo">${v}</span>` : v;
      return `<td class="${skin[h] === i ? 'skin' : ''}${cur(h)}">${inner}${k ? `<sup class="dots">${'•'.repeat(k)}</sup>` : ''}</td>`;
    };
    html += `<tr><td>${esc(name(i))}</td>${cols(td, 0, 9)}<td class="tot">${sum(row, 0, 9)}</td>${cols(td, 9, 18)}<td class="tot">${sum(row, 9, 18)}</td><td class="tot">${row.every(v => v != null) ? row.reduce((a, b) => a + b, 0) : ''}</td></tr>`;
  });
  $('card').innerHTML = html + '</tbody>';
}

let lastPay = [];
function render() {
  R = G.computeAll(S);
  $('title').textContent = S.title || 'Round';
  const on = G.GAMES.filter(g => active(g.id)).map(g => g.name);
  $('subtitle').textContent = S.players.length + ' players' + (on.length ? ' · ' + on.join(', ') : ' · no games on');
  renderHole(); lastPay = renderMoney(); renderCard(); save();
}

/* ---------------- Setup view ---------------- */
function optField(g, o, x) {
  const id = `g-${g.id}-${x.k}`, l = typeof x.l === 'function' ? x.l(o) : x.l;
  if (x.show && !x.show(o)) return '';
  if (x.t === 'bool') return `<label class="chk"><input type="checkbox" id="${id}" data-g="${g.id}" data-k="${x.k}"${o[x.k] ? ' checked' : ''}> ${esc(l)}</label>`;
  if (x.t === 'select') return `<div><label for="${id}">${esc(l)}</label><select id="${id}" data-g="${g.id}" data-k="${x.k}">${x.c.map(([v, t]) => `<option value="${v}"${o[x.k] === v ? ' selected' : ''}>${esc(t)}</option>`).join('')}</select></div>`;
  const step = x.t === 'money' ? '0.05' : '1';
  return `<div><label for="${id}">${esc(l)}${x.t === 'money' ? ' ($)' : ''}</label><input type="number" inputmode="decimal" min="0" step="${step}" id="${id}" data-g="${g.id}" data-k="${x.k}" data-t="${x.t}" value="${o[x.k]}"></div>`;
}

function renderSetup() {
  const focus = document.activeElement && document.activeElement.id;
  $('plist').innerHTML = S.players.map((p, i) => `<div class="pl">
    <div><label for="pl-name-${i}">Player ${i + 1}</label><input type="text" id="pl-name-${i}" data-pl="${i}" data-f="name" maxlength="20" value="${esc(p.name)}"></div>
    <div><label for="pl-hcp-${i}">Handicap</label><input type="number" inputmode="decimal" id="pl-hcp-${i}" data-pl="${i}" data-f="hcp" step="1" min="-10" max="54" value="${p.hcp}"></div>
    <button class="btn" data-rm="${i}" aria-label="Remove ${esc(name(i))}"${S.players.length <= 2 ? ' disabled' : ''}>×</button></div>`).join('');
  $('addp').disabled = S.players.length >= 6;
  $('allow').value = String(S.allow);
  renderTeams();
  const n = S.players.length;
  $('games').innerHTML = G.GAMES.map(g => {
    const o = S.games[g.id], why = G.blocked(g, n, o), on = o.on && !why;
    return `<article class="game ${on ? 'on' : why ? 'off' : ''}">
      <div class="ghead"><div><h3>${g.name}</h3><p>${esc(g.blurb)}</p></div>
      <label class="sw" title="Play ${g.name}"><input type="checkbox" id="g-${g.id}-on" data-g="${g.id}" data-k="on" aria-label="Play ${g.name}"${o.on ? ' checked' : ''}${g.pending ? ' disabled' : ''}><span></span></label></div>
      ${why && (o.on || g.pending) ? `<div class="why">${esc(why)}</div>` : why ? `<div class="note" style="margin:0">${esc(why)}</div>` : ''}
      ${o.on && g.opts.length ? `<div class="gopts">${g.opts.map(x => optField(g, o, x)).join('')}</div>` : ''}
    </article>`;
  }).join('');
  $('cname').value = S.title || '';
  const row = (lab, arr, f) => `<tr><th>${lab}</th>${arr.map((v, h) => `<td><input type="number" id="${f}-${h}" data-c="${f}" data-h="${h}" min="${f === 'par' ? 3 : 1}" max="${f === 'par' ? 6 : 18}" value="${v}" aria-label="${lab} hole ${h + 1}"></td>`).join('')}</tr>`;
  $('course').innerHTML = `<table><thead><tr><th>Hole</th>${S.course.par.map((_, h) => `<th>${h + 1}</th>`).join('')}</tr></thead><tbody>${row('Par', S.course.par, 'par')}${row('Index', S.course.si, 'si')}</tbody></table>`;
  if (focus && $(focus)) $(focus).focus();
}

function renderTeams() {
  const four = S.players.length === 4;
  $('teamcard').hidden = !four;
  if (!four) return;
  $('pairs').innerHTML = G.PAIRINGS.map(([A, B], k) => `<label><input type="radio" name="pair" value="${k}"${S.pairing === k ? ' checked' : ''}> <span><b>${esc(A.map(name).join(' & '))}</b> vs <b>${esc(B.map(name).join(' & '))}</b></span></label>`).join('');
}

/* ---------------- Events ---------------- */
$('players').addEventListener('click', e => {
  const b = e.target.closest('[data-p]'); if (!b) return;
  const i = +b.dataset.p, h = S.hole, v = S.scores[i][h];
  S.scores[i][h] = v == null ? S.course.par[h] : Math.min(15, Math.max(1, v + +b.dataset.d));
  render();
});
$('holeins').addEventListener('click', e => {
  const w = e.target.closest('[data-wolf]'), p = e.target.closest('[data-prox]');
  if (w) { const v = w.dataset.wolf; S.holeIn.wolf[S.hole] = S.holeIn.wolf[S.hole] === v ? undefined : v; }
  if (p) { const v = p.dataset.prox; S.holeIn.scotch[S.hole] = S.holeIn.scotch[S.hole] === v ? undefined : v; }
  if (w || p) render();
});
$('strip').addEventListener('click', e => { const b = e.target.closest('[data-h]'); if (b) { S.hole = +b.dataset.h; render(); } });
$('prev').onclick = () => { S.hole = (S.hole + 17) % 18; render(); };
$('next').onclick = () => { S.hole = (S.hole + 1) % 18; render(); };
$('copy').onclick = async () => {
  const txt = (S.title || 'Round') + ' — settle up:\n' + (lastPay.length ? lastPay.map(([a, b, m]) => `${name(a)} pays ${name(b)} ${money(m)}`).join('\n') : 'Everyone is even.');
  try { await navigator.clipboard.writeText(txt); $('copied').textContent = 'Copied.'; } catch (e) { $('copied').textContent = 'Your browser blocked copying.'; }
};

const setup = $('v-setup');
setup.addEventListener('input', e => {
  const t = e.target;
  if (t.dataset.pl != null) {
    const p = S.players[+t.dataset.pl];
    if (t.dataset.f === 'name') p.name = t.value; else p.hcp = t.value === '' ? 0 : +t.value;
    renderTeams(); render(); return;
  }
  if (t.dataset.g && (t.type === 'number')) { S.games[t.dataset.g][t.dataset.k] = Math.max(0, +t.value || 0); render(); return; }
  if (t.dataset.c) { const v = +t.value; if (v) { S.course[t.dataset.c][+t.dataset.h] = v; render(); } return; }
  if (t.id === 'cname') { S.title = t.value; render(); }
});
setup.addEventListener('change', e => {
  const t = e.target;
  if (t.dataset.g && t.type !== 'number') {
    S.games[t.dataset.g][t.dataset.k] = t.type === 'checkbox' ? t.checked : t.value;
    render(); renderSetup(); return;
  }
  if (t.name === 'pair') { S.pairing = +t.value; render(); return; }
  if (t.id === 'allow') { S.allow = +t.value; render(); }
});
setup.addEventListener('click', e => {
  const rm = e.target.closest('[data-rm]');
  if (rm) {
    const i = +rm.dataset.rm;
    ask('Remove ' + name(i) + ' and their scores?', () => {
      S.players.splice(i, 1); S.scores.splice(i, 1); S.holeIn.wolf = {}; S.pairing = 0;
      render(); renderSetup();
    });
  }
});
$('addp').onclick = () => {
  if (S.players.length >= 6) return;
  S.players.push({ name: '', hcp: 0 }); S.scores.push(pad([])); S.holeIn.wolf = {}; S.pairing = 0;
  render(); renderSetup(); $('pl-name-' + (S.players.length - 1)).focus();
};
function ask(text, fn) {
  $('confirm').innerHTML = `<span class="note" style="margin:0 8px 0 0">${esc(text)}</span><button class="btn warn" id="yes">Yes</button> <button class="btn" id="no">Cancel</button>`;
  $('confirm').scrollIntoView({ block: 'nearest' });
  $('yes').onclick = () => { $('confirm').innerHTML = ''; fn(); };
  $('no').onclick = () => { $('confirm').innerHTML = ''; };
  $('yes').focus();
}
$('newround').onclick = () => ask('Clear every score and hole choice?', () => { S.scores = S.players.map(() => pad([])); S.holeIn = { wolf: {}, scotch: {} }; S.hole = 0; render(); renderSetup(); });
$('sample').onclick = () => ask('Replace this round with the sample round?', () => { S = fill(sample()); render(); renderSetup(); });

function route() {
  const v = location.hash === '#setup' ? 'setup' : 'play';
  $('v-play').hidden = v !== 'play'; $('v-setup').hidden = v !== 'setup';
  $('tab-play').setAttribute('aria-current', v === 'play' ? 'page' : 'false');
  $('tab-setup').setAttribute('aria-current', v === 'setup' ? 'page' : 'false');
  if (v === 'setup') renderSetup();
}
addEventListener('hashchange', route);

// Golf-ball dimples on the logo.
const g = $('dm'), ns = 'http://www.w3.org/2000/svg';
for (let y = 48, row = 0; y <= 172; y += 12.2, row++) for (let x = 38 + (row % 2 ? 7 : 0); x <= 162; x += 14) {
  if ((x - 100) ** 2 + (y - 110) ** 2 < 52 ** 2 && (x - 134) ** 2 + (y - 94) ** 2 > 15 ** 2 && !(y < 86 && x > 114)) {
    const c = document.createElementNS(ns, 'circle'); c.setAttribute('cx', x); c.setAttribute('cy', y.toFixed(1)); c.setAttribute('r', 3.6); g.appendChild(c);
  }
}

function start(data) {
  S = fill(load(data));
  window.claude?.hot?.snapshot?.(() => S);
  render(); route();
}
window.claude?.hot?.ready ? window.claude.hot.ready(start) : start(window.claude?.hot?.data ?? {});
}
