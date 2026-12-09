/* Event sign-up pages: organizers create events and share a link; golfers sign up.
   On the live site data lives in Supabase (see supabase/schema.sql). Inside the Claude preview it
   uses the artifact's shared db, and with neither it keeps events on this device only. */
{
// On the real website, links point at this page; inside the Claude preview, at the artifact.
const SHARE_BASE = window.self === window.top && location.protocol.startsWith('http')
  ? location.origin + location.pathname
  : 'https://claude.ai/artifact/BmZsf1AXfgj2zDA7XMpNu4';
const GAMES = [['cockfight', 'Cock Fight'], ['skins', 'Skins'], ['nassau', 'Nassau'], ['wolf', 'Wolf'], ['nines', 'Nines'], ['vegas', 'Vegas'], ['scotch', 'Scotch'], ['birdies', 'Birdies'], ['lrc', 'Left Right Center']];
const GNAME = Object.fromEntries(GAMES);
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const newId = () => Math.random().toString(36).slice(2, 10);
const pad2 = n => String(n).padStart(2, '0');
const today = () => { const d = new Date(); return d.getFullYear() + '-' + pad2(d.getMonth() + 1) + '-' + pad2(d.getDate()); };
const parseDay = s => { const [y, m, d] = String(s || '').split('-').map(Number); return y ? new Date(y, m - 1, d) : null; };
const fmtDay = (s, o = { weekday: 'short', month: 'short', day: 'numeric' }) => { const d = parseDay(s); return d ? d.toLocaleDateString(undefined, o) : ''; };
const fmtTime = t => { if (!t) return ''; const [h, m] = t.split(':').map(Number); return ((h + 11) % 12 + 1) + ':' + pad2(m) + (h < 12 ? ' am' : ' pm'); };
const shareUrl = id => SHARE_BASE + '#e-' + id;

/* ---------- storage: shared db, or this device as a fallback ---------- */
function dbStore(db) {
  const rows = s => s.docs.map(d => Object.assign({ id: d.id }, d.data()));
  return {
    shared: true,
    events: (cb, err) => db.collection('events').onSnapshot(s => cb(rows(s), s.metadata.fromCache), err),
    event: (id, cb, err) => db.doc('events/' + id).onSnapshot(s => cb(s.exists ? Object.assign({ id: s.id }, s.data()) : null, s.metadata.fromCache), err),
    players: (id, cb, err) => db.collection('events/' + id + '/players').onSnapshot(s => cb(rows(s), s.metadata.fromCache), err),
    async saveEvent(id, e) { id = id || newId(); await db.doc('events/' + id).set(e); return id; },
    patchEvent: (id, p) => db.doc('events/' + id).update(p),
    async deleteEvent(id) {
      const s = await db.collection('events/' + id + '/players').get();
      for (const d of s.docs) await db.doc('events/' + id + '/players/' + d.id).delete();
      await db.doc('events/' + id).delete();
    },
    addPlayer: (id, p) => db.doc('events/' + id + '/players/' + newId()).set(p),
    updatePlayer: (id, pid, u) => db.doc('events/' + id + '/players/' + pid).update(u),
    removePlayer: (id, pid) => db.doc('events/' + id + '/players/' + pid).delete()
  };
}
function localStore() {
  const K = 'cf.events.local';
  let data = { events: {}, players: {} };
  try { data = JSON.parse(localStorage.getItem(K)) || data; } catch (e) {}
  const subs = new Set();
  const emit = () => { try { localStorage.setItem(K, JSON.stringify(data)); } catch (e) {} subs.forEach(f => f()); };
  const sub = f => { subs.add(f); f(); return () => subs.delete(f); };
  const list = o => Object.entries(o || {}).map(([id, v]) => Object.assign({ id }, v));
  return {
    shared: false,
    events: cb => sub(() => cb(list(data.events), false)),
    event: (id, cb) => sub(() => cb(data.events[id] ? Object.assign({ id }, data.events[id]) : null, false)),
    players: (id, cb) => sub(() => cb(list(data.players[id]), false)),
    async saveEvent(id, e) { id = id || newId(); data.events[id] = e; emit(); return id; },
    async patchEvent(id, p) { Object.assign(data.events[id], p); emit(); },
    async deleteEvent(id) { delete data.events[id]; delete data.players[id]; emit(); },
    async addPlayer(id, p) { (data.players[id] = data.players[id] || {})[newId()] = p; emit(); },
    async updatePlayer(id, pid, u) { if (data.players[id] && data.players[id][pid]) Object.assign(data.players[id][pid], u); emit(); },
    async removePlayer(id, pid) { if (data.players[id]) delete data.players[id][pid]; emit(); }
  };
}

/* Supabase: golfers use the public database actions (no account); organizers sign in by email link. */
function sbStore(sb, me, signedIn) {
  const TK = 'cf.signup.tokens';
  const tokens = () => { try { return JSON.parse(localStorage.getItem(TK)) || {}; } catch (e) { return {}; } };
  const setToken = (id, t) => { const all = tokens(); if (t) all[id] = t; else delete all[id]; try { localStorage.setItem(TK, JSON.stringify(all)); } catch (e) {} };
  const fromRow = r => ({
    id: r.id, name: r.name, date: r.event_date, time: r.tee_time ? String(r.tee_time).slice(0, 5) : '', course: r.course || '',
    max: r.max_players || 0, deadline: r.signup_deadline || '', games: r.games || [], fee: r.fee || '', notes: r.notes || '',
    status: r.status, teams: r.teams || null, scoring: r.scoring || null, isOwner: r.is_owner != null ? !!r.is_owner : r.owner_id === me,
    count: Array.isArray(r.signups) && r.signups[0] && r.signups[0].count != null ? r.signups[0].count : undefined
  });
  const toRow = e => ({
    name: e.name, event_date: e.date, tee_time: e.time || null, course: e.course || null, max_players: e.max || null,
    signup_deadline: e.deadline || null, games: e.games || [], fee: e.fee || null, notes: e.notes || null, status: e.status || 'open', scoring: e.scoring || null
  });
  const fail = error => { const msg = (error && error.message) || ''; const e = new Error(msg); e.code = /^[a-z_]+$/.test(msg) ? msg : (error && error.code) || 'unknown'; return e; };
  const kicks = new Set();
  const refresh = () => kicks.forEach(k => k());
  function poll(fn, ms) {
    let stop = false, timer = null;
    const run = async () => { clearTimeout(timer); if (stop) return; try { await fn(); } catch (e) {} if (!stop) timer = setTimeout(run, document.hidden ? ms * 4 : ms); };
    kicks.add(run); run();
    return () => { stop = true; clearTimeout(timer); kicks.delete(run); };
  }
  const watchers = {};
  function watch(id) {
    if (watchers[id]) return watchers[id];
    const w = watchers[id] = { ev: new Set(), pl: new Set(), errs: new Set() };
    w.stop = poll(async () => {
      const { data, error } = await sb.rpc('get_event', { p_event: id });
      if (error && error.code !== '22P02') { w.errs.forEach(f => f(error)); return; }   // 22P02: not a valid event id
      const key = JSON.stringify([error ? null : data, tokens()]);
      if (key === w.last) return;
      w.last = key;
      const mine = tokens();
      const ev = !error && data ? fromRow(data) : null;
      const ps = ((!error && data && data.signups) || []).map(s => ({ id: s.id, name: s.name, hcp: s.handicap == null ? '' : +s.handicap, note: s.note || '', tee: s.tee || '', at: s.created_at, by: mine[s.id] ? me : null }));
      w.ev.forEach(f => f(ev, false)); w.pl.forEach(f => f(ps, false));
    }, 15000);
    return w;
  }
  const unwatch = id => { const w = watchers[id]; if (w && !w.ev.size && !w.pl.size) { w.stop(); delete watchers[id]; } };
  return {
    supa: true, listCounts: true,
    events(cb, err) {
      if (!signedIn) { cb([], false); return () => {}; }
      return poll(async () => {
        const { data, error } = await sb.from('events').select('*, signups(count)').order('event_date');
        if (error) { if (err) err(error); return; }
        cb(data.map(fromRow), false);
      }, 30000);
    },
    event(id, cb, err) { const w = watch(id); w.last = null; w.ev.add(cb); if (err) w.errs.add(err); return () => { w.ev.delete(cb); w.errs.delete(err); unwatch(id); }; },
    players(id, cb) { const w = watch(id); w.pl.add(cb); return () => { w.pl.delete(cb); unwatch(id); }; },
    async saveEvent(id, e) {
      const q = id ? sb.from('events').update(toRow(e)).eq('id', id) : sb.from('events').insert(toRow(e));
      const { data, error } = await q.select('id').single();
      if (error) throw fail(error);
      refresh(); return data.id;
    },
    async patchEvent(id, p) {
      const u = {}; if ('status' in p) u.status = p.status; if ('teams' in p) u.teams = p.teams;
      const { error } = await sb.from('events').update(u).eq('id', id); if (error) throw fail(error); refresh();
    },
    async deleteEvent(id) { const { error } = await sb.from('events').delete().eq('id', id); if (error) throw fail(error); refresh(); },
    async addPlayer(id, p) {
      const args = { p_event: id, p_name: p.name, p_handicap: p.hcp === '' ? null : p.hcp, p_note: p.note || null, p_tee: p.tee || null };
      let { data, error } = await sb.rpc('join_event', args);
      // a database that hasn't been updated yet doesn't know about tees: sign up without them
      if (error && error.code === 'PGRST202') { delete args.p_tee; ({ data, error } = await sb.rpc('join_event', args)); }
      if (error) throw fail(error);
      setToken(data.id, data.cancel_token); refresh();
    },
    async updatePlayer(eventId, pid, u) {
      const row = {}; if ('tee' in u) row.tee = u.tee || null; if ('hcp' in u) row.handicap = u.hcp === '' ? null : u.hcp;
      const { error } = await sb.from('signups').update(row).eq('id', pid); if (error) throw fail(error); refresh();
    },
    async removePlayer(eventId, pid) {
      const t = tokens()[pid];
      if (t) { const { data } = await sb.rpc('leave_event', { p_signup: pid, p_token: t }); if (data) { setToken(pid); refresh(); return; } }
      if (signedIn) { const { error } = await sb.from('signups').delete().eq('id', pid); if (error) throw fail(error); }
      setToken(pid); refresh();
    }
  };
}

let store = null, me = null, canWrite = true, organizer = false, sbClient = null, authEmail = '';
let events = [], eventsLoaded = false;
const counts = {}, countSubs = {};
let cur = { id: null, ev: undefined, players: [], unsubs: [], loaded: false };
let tb = null;   // the organizer's team draft for the open event: { size, tiers, list: [[player ids]], dirty }

/* ---------- helpers ---------- */
function state(ev, n) {
  if (!ev) return 'open';
  if (ev.status === 'closed' || (ev.deadline && today() > ev.deadline) || (ev.date && today() > ev.date)) return 'closed';
  if (ev.max && n >= ev.max) return 'full';
  return 'open';
}
const statusPill = (ev, n) => { const s = state(ev, n); return `<span class="status ${s === 'open' ? '' : s}">${s === 'open' ? 'Sign-ups open' : s === 'full' ? 'Full, waitlist open' : 'Sign-ups closed'}</span>`; };
const calBlock = (d, sm) => { const x = parseDay(d); return x ? `<div class="cal${sm ? ' sm' : ''}" aria-hidden="true"><b>${x.toLocaleDateString(undefined, { month: 'short' })}</b><span>${x.getDate()}</span><i>${x.toLocaleDateString(undefined, { weekday: 'short' })}</i></div>` : ''; };
const chips = games => (games || []).filter(g => GNAME[g]).map(g => `<span class="chip">${esc(GNAME[g])}</span>`).join('');
function meter(n, max) {
  const pct = max ? Math.min(100, n / max * 100) : 0;
  return `<div class="meter"><div class="lab"><span>${n} of ${max || '∞'} spots filled</span><span>${max ? Math.max(0, max - n) + ' left' : ''}</span></div><div class="track"><div class="fill${max && n >= max ? ' full' : ''}" style="width:${pct}%"></div></div></div>`;
}
async function copy(text, btn) {
  try { await navigator.clipboard.writeText(text); btn.textContent = 'Copied'; }
  catch (e) { btn.textContent = 'Select the link and copy it'; }
  setTimeout(() => { btn.textContent = btn.dataset.label || 'Copy link'; }, 2500);
}
function setHero(html) { $('hero').innerHTML = html; }
function sortPlayers(ps) { return ps.slice().sort((a, b) => (a.at || '').localeCompare(b.at || '') || a.id.localeCompare(b.id)); }

/* ---------- events list ---------- */
function watchCounts() {
  if (store.listCounts) { events.forEach(e => { counts[e.id] = e.count || 0; }); return; }
  const ids = new Set(events.map(e => e.id));
  for (const id of Object.keys(countSubs)) if (!ids.has(id)) { countSubs[id](); delete countSubs[id]; delete counts[id]; }
  for (const e of events.slice(0, 40)) if (!countSubs[e.id]) countSubs[e.id] = store.players(e.id, ps => { counts[e.id] = ps.length; if (route().v === 'list') renderList(); }, () => {});
}
function evCard(e) {
  const n = counts[e.id] ?? 0;
  return `<article class="ev">${calBlock(e.date, true)}<div>
    <h3><a href="#e-${esc(e.id)}">${esc(e.name)}</a>${e.sample ? '<span class="sample">Sample</span>' : ''}</h3>
    <p class="meta">${esc([fmtTime(e.time), e.course].filter(Boolean).join(' · '))}</p>
    ${statusPill(e, n)}
    <div class="chips">${chips(e.games)}</div>
    <div style="margin-top:12px">${meter(n, e.max)}</div>
    <div class="acts"><a class="btn sm pri" href="#e-${esc(e.id)}">Open sign-up page</a><button class="btn sm" data-copy="${esc(e.id)}" data-label="Copy link">Copy link</button></div>
  </div></article>`;
}
function renderList() {
  setHero(`<div class="txt"><h1>Events</h1><p>Create an event, share the link, and let your group sign themselves up.</p></div>`);
  if (store.supa && !organizer) { $('view').innerHTML = `<div class="wrap">${signInCard()}</div>`; bindAuth(); return; }
  if (!eventsLoaded) { $('view').innerHTML = '<div class="wrap"><section class="card"><p class="note" id="loadnote">Loading events…</p></section></div>'; return; }
  const t = today();
  const up = events.filter(e => !e.date || e.date >= t).sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.time || '').localeCompare(b.time || ''));
  const past = events.filter(e => e.date && e.date < t).sort((a, b) => b.date.localeCompare(a.date));
  const who = store.supa ? `<p class="note" style="margin:-4px 0 14px">Signed in as ${esc(authEmail)} · <button class="linkbtn" id="signout">Sign out</button></p>` : '';
  $('view').innerHTML = `<div class="wrap"><section class="card"><h2>${store.supa ? 'Your upcoming events' : 'Upcoming'}</h2>${who}
    ${up.length ? `<div class="elist">${up.map(evCard).join('')}</div>` : `<div class="empty">No upcoming events yet.${organizer ? '<br><br><a class="btn gold" href="#new">Create your first event</a>' : ''}</div>`}
    ${past.length ? `<details class="past"><summary>Past events (${past.length})</summary><div class="elist">${past.map(evCard).join('')}</div></details>` : ''}
  </section></div>`;
  bindAuth();
}

/* ---------- organizer sign-in (Supabase) ---------- */
function signInCard() {
  return `<section class="card"><h2>Organize an event</h2>
    <p style="margin-top:0">Sign in with your email to create events and manage sign-ups. We'll email you a sign-in link, so there's no password to remember.</p>
    <form id="authf" novalidate>
      <div><label for="a-email">Email</label><input type="email" id="a-email" autocomplete="email" inputmode="email" placeholder="you@example.com" style="font:500 16px Urbanist,sans-serif;width:100%;min-height:46px;padding:9px 12px;border-radius:12px;border:1.5px solid var(--line);background:var(--bg);color:var(--ink)"></div>
      <p class="err" id="aerr" role="alert"></p>
      <div><button class="btn gold" type="submit" id="asend">Email me a sign-in link</button></div>
    </form>
    <p class="note">Playing in an event? Open the link your organizer sent you. No account needed.</p></section>`;
}
function bindAuth() {
  const f = $('authf');
  if (f) f.addEventListener('submit', async e => {
    e.preventDefault();
    const em = $('a-email').value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { $('aerr').textContent = 'Enter a valid email address.'; $('a-email').focus(); return; }
    $('asend').disabled = true;
    const { error } = await sbClient.auth.signInWithOtp({ email: em, options: { emailRedirectTo: location.origin + location.pathname } });
    if (error) {
      $('asend').disabled = false;
      $('aerr').textContent = /rate|seconds|too many/i.test(error.message || '') ? 'Too many sign-in emails were sent. Wait a few minutes and try again.' : 'Couldn’t send the email. Check the address and try again.';
      return;
    }
    f.outerHTML = `<p class="ok">Check ${esc(em)} for a sign-in link, and open it on this device.</p>`;
  });
  const so = $('signout');
  if (so) so.onclick = async () => { await sbClient.auth.signOut(); location.hash = ''; location.reload(); };
}

/* ---------- Cock Fight points ---------- */
const CF = window.Cockfight;
const pointsOf = ev => CF.normalize(ev && ev.scoring && ev.scoring.points);
const teesOf = ev => (ev && ev.scoring && Array.isArray(ev.scoring.tees) ? ev.scoring.tees.filter(t => !CF.teeProblem(t)) : []);
const isCF = ev => (ev.games || []).includes('cockfight');
// Adds each player's tees, course handicap and quota (when the event is a Cock Fight with tees set up).
function withQuota(ev, ps) {
  const tees = teesOf(ev), byId = Object.fromEntries(tees.map(t => [t.id, t]));
  ps.forEach(p => {
    p.teeObj = isCF(ev) ? byId[p.tee] || (tees.length === 1 ? tees[0] : null) : null;
    p.ch = p.teeObj ? CF.courseHandicap(p.hcp, p.teeObj) : null;
    p.quota = p.ch == null ? null : CF.QUOTA_BASE - p.ch;
  });
  return ps;
}
const teeRow = (t = {}) => `<div class="teerow" data-tid="${esc(t.id || newId())}">
  <div><label>Tees</label><input type="text" data-tf="name" maxlength="20" placeholder="Blue" value="${esc(t.name)}"></div>
  <div><label>Course rating</label><input type="number" data-tf="rating" step="0.1" min="55" max="85" inputmode="decimal" placeholder="72.4" value="${esc(t.rating)}"></div>
  <div><label>Slope</label><input type="number" data-tf="slope" step="1" min="55" max="155" inputmode="numeric" placeholder="131" value="${esc(t.slope)}"></div>
  <div><label>Par</label><input type="number" data-tf="par" step="1" min="54" max="80" inputmode="numeric" placeholder="72" value="${esc(t.par)}"></div>
  <button type="button" class="btn sm" data-tdel aria-label="Remove these tees">Remove</button></div>`;
function readTees() {
  const out = [];
  for (const r of document.querySelectorAll('.teerow')) {
    const g = k => r.querySelector(`[data-tf=${k}]`).value.trim();
    const t = { id: r.dataset.tid, name: g('name'), rating: g('rating'), slope: g('slope'), par: g('par') };
    if (!t.name && !t.rating && !t.slope && !t.par) continue;   // an empty row is ignored
    const bad = CF.teeProblem(t);
    if (bad) {
      const L = CF.TEE_LIMITS[bad];
      return { bad: r.querySelector(`[data-tf=${bad}]`), msg: bad === 'name' ? 'Give each set of tees a name.' : `${t.name || 'Tees'}: ${{ rating: 'course rating', slope: 'slope', par: 'par' }[bad]} must be between ${L[0]} and ${L[1]}.` };
    }
    out.push({ id: t.id, name: t.name, rating: Math.round(+t.rating * 10) / 10, slope: Math.round(+t.slope), par: Math.round(+t.par) });
  }
  if (new Set(out.map(t => t.name.toLowerCase())).size < out.length) return { msg: 'Each set of tees needs a different name.' };
  return { tees: out };
}
function pointsForm(ev) {
  const pts = pointsOf(ev);
  return `<fieldset class="pts" id="ptsbox"${(ev.games || []).includes('cockfight') ? '' : ' hidden'}>
    <legend>Cock Fight points</legend>
    <p class="note" style="margin:0 0 12px">It's a quota game: each player's quota is 36 minus their course handicap, and they try to beat it with points.</p>
    <h3 class="ptsh">Tees</h3>
    <p class="note" style="margin:0 0 10px">Course rating, slope and par for each set of tees (on the scorecard or the USGA's course rating site). Players pick their tees when they sign up.</p>
    <div id="teerows">${(ev.scoring && Array.isArray(ev.scoring.tees) && ev.scoring.tees.length ? ev.scoring.tees : [{}]).map(teeRow).join('')}</div>
    <button type="button" class="btn sm" id="teeadd" style="margin-top:8px">Add tees</button>
    <h3 class="ptsh" style="margin-top:18px">Points per hole</h3>
    <p class="note" style="margin:0 0 10px">Points each player earns for their score on a hole. Use minus numbers to take points away.</p>
    <div class="ptsgrid">${CF.RESULTS.map(([k, n]) => `<div><label for="p-${k}">${esc(n)}</label><input type="number" id="p-${k}" data-pt="${k}" step="0.5" min="${CF.MIN}" max="${CF.MAX}" inputmode="decimal" value="${pts[k]}"></div>`).join('')}</div>
    <button type="button" class="linkbtn" id="ptsreset" style="margin-top:10px">Reset to the standard points</button>
  </fieldset>`;
}
function readPoints() {
  const raw = {}; document.querySelectorAll('[data-pt]').forEach(i => { raw[i.dataset.pt] = i.value.trim(); });
  for (const [k, n] of CF.RESULTS) { const v = Number(raw[k]); if (raw[k] === '' || !isFinite(v)) return { bad: k, name: n }; if (v < CF.MIN || v > CF.MAX) return { bad: k, name: n, range: true }; }
  return { points: CF.normalize(raw) };
}
const pointsView = ev => `<div class="ptsview"><b>Cock Fight quota</b><p style="margin:0 0 10px;font-size:15px">Your quota is 36 minus your course handicap for the tees you play. Beat it with points.</p>
  ${teesOf(ev).length ? `<div class="ptschips" style="margin-bottom:12px">${teesOf(ev).map(t => `<span class="ptchip">${esc(t.name)} <strong>${esc(t.rating)} / ${esc(t.slope)}</strong> · par ${esc(t.par)}</span>`).join('')}</div>` : ''}
  <b>Points per hole</b><div class="ptschips">${CF.RESULTS.map(([k, n]) => { const v = pointsOf(ev)[k]; return `<span class="ptchip ${v > 0 ? 'up' : v < 0 ? 'down' : ''}">${esc(n)} <strong>${esc(CF.fmt(v))}</strong></span>`; }).join('')}</div></div>`;

/* ---------- create / edit ---------- */
function renderForm(editId) {
  const e = editId ? events.find(x => x.id === editId) || {} : { max: '', games: ['cockfight'] };
  setHero(`<div class="txt"><h1>${editId ? 'Edit event' : 'Create an event'}</h1><p>You'll get a link to share as soon as you save.</p></div>`);
  if (!organizer) {
    $('view').innerHTML = store.supa ? `<div class="wrap">${signInCard()}</div>` : '<div class="wrap"><section class="card"><p>Only the organizer can create events.</p></section></div>';
    bindAuth(); return;
  }
  $('view').innerHTML = `<div class="wrap"><section class="card"><form id="evf" novalidate>
    <div><label for="f-name">Event name <span class="req">*</span></label><input type="text" id="f-name" maxlength="60" placeholder="Wednesday Skins" value="${esc(e.name)}"></div>
    <div class="cols">
      <div><label for="f-date">Date <span class="req">*</span></label><input type="date" id="f-date" value="${esc(e.date)}"></div>
      <div><label for="f-time">First tee time</label><input type="time" id="f-time" value="${esc(e.time)}"></div>
      <div><label for="f-max">Spots</label><input type="number" id="f-max" min="2" max="1000" inputmode="numeric" placeholder="No limit" value="${esc(e.max || '')}"></div>
      <div><label for="f-deadline">Sign-ups close</label><input type="date" id="f-deadline" value="${esc(e.deadline)}"></div>
    </div>
    <div><label for="f-course">Course</label><input type="text" id="f-course" maxlength="60" placeholder="Course or club name" value="${esc(e.course)}"></div>
    <div><span id="glab" style="display:block;font-size:14px;color:var(--mute);font-weight:600;margin-bottom:6px">Games</span><div class="gpick" role="group" aria-labelledby="glab">${GAMES.map(([id, n]) => `<label><input type="checkbox" name="g" value="${id}"${(e.games || []).includes(id) ? ' checked' : ''}>${n}</label>`).join('')}</div></div>
    ${pointsForm(e)}
    <div><label for="f-fee">Entry and stakes</label><input type="text" id="f-fee" maxlength="80" placeholder="$20 skins buy-in, $5 Nassau" value="${esc(e.fee)}"></div>
    <div><label for="f-notes">Notes for players</label><textarea id="f-notes" maxlength="600" placeholder="Shotgun start, carts included, bring cash for the skins pot.">${esc(e.notes)}</textarea></div>
    <p class="err" id="ferr" role="alert"></p>
    <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn gold" type="submit" id="fsave">${editId ? 'Save changes' : 'Create event and get link'}</button><a class="btn" href="${editId ? '#e-' + esc(editId) : '#events'}">Cancel</a></div>
  </form></section></div>`;
  $('f-name').focus();
  document.querySelectorAll('input[name=g]').forEach(c => c.addEventListener('change', () => { $('ptsbox').hidden = !document.querySelector('input[name=g][value=cockfight]').checked; }));
  $('teeadd').onclick = () => { $('teerows').insertAdjacentHTML('beforeend', teeRow()); $('teerows').lastElementChild.querySelector('input').focus(); };
  $('teerows').addEventListener('click', e => { const d = e.target.closest('[data-tdel]'); if (d) { d.closest('.teerow').remove(); if (!$('teerows').children.length) $('teerows').insertAdjacentHTML('beforeend', teeRow()); } });
  $('ptsreset').onclick = () => document.querySelectorAll('[data-pt]').forEach(i => { i.value = CF.DEFAULT_POINTS[i.dataset.pt]; });
  $('evf').addEventListener('submit', async ev => {
    ev.preventDefault();
    const v = id => $(id).value.trim();
    const name = v('f-name'), date = v('f-date'), deadline = v('f-deadline');
    if (!name) return fail('Give the event a name.', 'f-name');
    if (!date) return fail('Pick a date.', 'f-date');
    if (deadline && deadline > date) return fail('Sign-ups should close on or before the event date.', 'f-deadline');
    const pr = readPoints();
    const tr = readTees();
    if (!$('ptsbox').hidden) {
      if (tr.msg) { fail(tr.msg); if (tr.bad) tr.bad.focus(); return; }
      if (pr.bad) return fail(pr.range ? `Points for ${pr.name} must be between ${CF.MIN} and ${CF.MAX}.` : `Enter the points for ${pr.name}.`, 'p-' + pr.bad);
    }
    const data = Object.assign({}, editId ? events.find(x => x.id === editId) : {}, {
      name, date, deadline, time: v('f-time'), course: v('f-course'), fee: v('f-fee'), notes: $('f-notes').value.trim(),
      max: Math.min(1000, Math.max(0, parseInt(v('f-max'), 10) || 0)), games: [...document.querySelectorAll('input[name=g]:checked')].map(x => x.value)
    });
    if (data.games.includes('cockfight')) data.scoring = { points: pr.points, tees: tr.tees };
    delete data.id;
    if (!editId) Object.assign(data, { status: 'open', createdBy: me, createdAt: new Date().toISOString() });
    $('fsave').disabled = true;
    try { const id = await store.saveEvent(editId || null, data); location.hash = 'e-' + id; }
    catch (e) { $('fsave').disabled = false; fail(e && e.code === 'quota_exceeded' ? 'Storage is full. Delete some old events and try again.' : 'Couldn’t save the event. Check your connection and try again.'); }
  });
}
function fail(msg, focusId) { $('ferr').textContent = msg; if (focusId) $(focusId).focus(); }

/* ---------- event page ---------- */
function openEvent(id) {
  if (cur.id === id) return renderEvent();
  cur.unsubs.forEach(u => u());
  cur = { id, ev: undefined, players: [], unsubs: [], loaded: false };
  tb = null;
  const timer = setTimeout(() => { if (!cur.loaded) { const n = $('evload'); if (n) n.textContent = 'Can’t reach this event yet. It will appear when the connection returns.'; } }, 10000);
  cur.unsubs.push(store.event(id, (ev, cache) => { cur.ev = ev; if (!cache) { cur.loaded = true; clearTimeout(timer); } if (route().id === id) renderEvent(); }, () => { cur.loaded = true; clearTimeout(timer); cur.ev = cur.ev || null; renderEvent(); }));
  cur.unsubs.push(store.players(id, ps => { cur.players = sortPlayers(ps); if (route().id === id) renderEvent(); }, () => {}));
  renderEvent();
}


/* ---------- Cock Fight teams ---------- */
const TIER = 'ABCDEFGHIJ';
const hnum = p => (p.ch != null ? p.ch : p.hcp === '' || p.hcp == null ? Infinity : +p.hcp);
const hcpText = p => (p.quota != null ? 'Q ' + p.quota : p.hcp === '' || p.hcp == null ? 'no hcp' : String(p.hcp));
const teamQuota = ps => (ps.length && ps.every(p => p.quota != null) ? ` · Quota ${ps.reduce((a, p) => a + p.quota, 0)}` : '');
const shuffle = a => { for (let i = a.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [a[i], a[j]] = [a[j], a[i]]; } return a; };
const teamCount = (n, size) => Math.max(1, Math.ceil(n / size));
// Lowest handicaps are tier A. With T teams, each tier holds T players, so every team can get one from each tier.
// Players with no handicap go to the bottom tier.
function tierMap(ps, size) {
  const T = teamCount(ps.length, size), m = {};
  ps.slice().sort((a, b) => hnum(a) - hnum(b) || a.name.localeCompare(b.name)).forEach((p, i) => { m[p.id] = Math.min(Math.floor(i / T), size - 1); });
  return m;
}
function randomTeams(ps, size, tiers) {
  const T = teamCount(ps.length, size), teams = Array.from({ length: T }, () => []);
  if (!tiers) shuffle(ps.slice()).forEach((p, i) => teams[i % T].push(p.id));
  else {
    const tm = tierMap(ps, size);
    for (let t = 0; t < size; t++) {
      const order = shuffle([...Array(T).keys()]);
      shuffle(ps.filter(p => tm[p.id] === t)).forEach((p, i) => teams[order[i]].push(p.id));
    }
  }
  return teams;
}
const savedTeams = ev => (ev.teams && Array.isArray(ev.teams.list) ? ev.teams : null);
const sameTeams = (a, b) => JSON.stringify(a ? [a.size, !!a.tiers, a.list] : null) === JSON.stringify(b ? [b.size, !!b.tiers, b.list] : null);
function cleanList(list, field) { const ids = new Set(field.map(p => p.id)); return list.map(t => t.filter(id => ids.has(id))); }

function tierLegend(field, size) {
  const tm = tierMap(field, size), out = [];
  for (let t = 0; t < size; t++) {
    const ps = field.filter(p => tm[p.id] === t); if (!ps.length) continue;
    const hs = ps.map(hnum).filter(isFinite);
    const range = hs.length ? (Math.min(...hs) === Math.max(...hs) ? Math.min(...hs) : Math.min(...hs) + ' to ' + Math.max(...hs)) + (hs.length < ps.length ? ', plus no handicap' : '') : 'no handicap';
    out.push(`<span class="tierkey"><span class="tier t${t}">${TIER[t]}</span>${ps.length} player${ps.length === 1 ? '' : 's'} · ${esc(range)}</span>`);
  }
  return `<div class="tierkeys">${out.join('')}</div>`;
}

// Teams as players see them once the organizer saves.
function teamsView(ev, field) {
  const st = savedTeams(ev); if (!st) return '';
  const byId = Object.fromEntries(field.map(p => [p.id, p]));
  const list = cleanList(st.list, field).filter(t => t.length);
  if (!list.length) return '';
  const tm = st.tiers ? tierMap(field, st.size) : null;
  return `<section class="card full"><h2>Teams</h2><div class="groups">${list.map((t, i) => `<div class="group"><h3>Team ${i + 1}<small>${teamQuota(t.map(id => byId[id]))}</small></h3><ol class="tlist">${t.map(id => byId[id]).sort((a, b) => (tm ? tm[a.id] - tm[b.id] : 0)).map(p => `<li${p.by && p.by === me ? ' class="mine"' : ''}>${tm ? `<span class="tier t${tm[p.id]}">${TIER[tm[p.id]]}</span>` : ''}<span class="tn">${esc(p.name)}</span><small>${esc(hcpText(p))}</small></li>`).join('')}</ol></div>`).join('')}</div></section>`;
}

// The organizer's builder: team size, tiers on or off, randomize or pick by hand, then save.
function teamBuilder(ev, field) {
  const st = savedTeams(ev);
  if (!tb || !tb.dirty) tb = st ? { size: st.size, tiers: !!st.tiers, list: cleanList(st.list, field), dirty: false } : { size: tb ? tb.size : 4, tiers: tb ? tb.tiers : true, list: [], dirty: false };
  else tb.list = cleanList(tb.list, field);
  const byId = Object.fromEntries(field.map(p => [p.id, p]));
  const tm = tb.tiers ? tierMap(field, tb.size) : null;
  const placed = new Set(tb.list.flat());
  const loose = field.filter(p => !placed.has(p.id));
  const T = tb.list.length;
  const mover = p => `<select class="mv" data-mv="${esc(p.id)}" aria-label="Move ${esc(p.name)}"><option value="">Move</option>${tb.list.map((_, i) => `<option value="${i}">Team ${i + 1}</option>`).join('')}<option value="new">New team</option>${placed.has(p.id) ? '<option value="off">Take off team</option>' : ''}</select>`;
  const person = p => `<li>${tm ? `<span class="tier t${tm[p.id]}">${TIER[tm[p.id]]}</span>` : ''}<span class="tn">${esc(p.name)}</span><small>${esc(hcpText(p))}</small>${mover(p)}</li>`;
  const sortT = ids => ids.map(id => byId[id]).sort((a, b) => (tm ? tm[a.id] - tm[b.id] : 0) || hnum(a) - hnum(b));
  const short = tb.list.filter(t => t.length && t.length < tb.size).length;
  const status = !T ? 'No teams yet. Randomize them, or pick them by hand.'
    : tb.dirty || !sameTeams(tb, st) ? 'Not saved yet. Players can’t see these teams until you save.'
    : 'Saved. Players can see these teams on the event page.';
  return `<section class="card full" id="teamsec"><h2>Cock Fight teams</h2>
    <p class="note" style="margin:-6px 0 14px">${field.length} player${field.length === 1 ? '' : 's'} in the field. Add anyone who didn't sign up with the form above.${tb.tiers ? ' Tiers put the lowest handicaps in A (course handicaps when tees are set); each team gets one player from each tier.' : ''}</p>
    <div class="tctl">
      <div><label for="t-size">Players per team</label><input type="number" id="t-size" min="2" max="10" inputmode="numeric" value="${tb.size}"></div>
      <label class="tchk"><input type="checkbox" id="t-tiers"${tb.tiers ? ' checked' : ''}> Split the field into tiers by handicap</label>
    </div>
    ${tb.tiers && field.length ? tierLegend(field, tb.size) : ''}
    <div class="btnrow">
      <button class="btn pri" id="t-rand" ${field.length < 2 ? 'disabled' : ''}>${T ? 'Randomize again' : 'Randomize teams'}</button>
      <button class="btn" id="t-hand" ${field.length < 2 ? 'disabled' : ''}>Pick teams by hand</button>
      <button class="btn gold" id="t-save" ${!T || (!tb.dirty && sameTeams(tb, st)) ? 'disabled' : ''}>Save and show players</button>
      ${T || st ? '<button class="btn" id="t-clear">Clear teams</button>' : ''}
    </div>
    <p class="ok" id="t-status" style="margin-top:12px;color:${tb.dirty || !sameTeams(tb, st) ? 'var(--mute)' : 'var(--green2)'}">${esc(status)}${T ? ` ${T} team${T === 1 ? '' : 's'}${short ? `, ${short} short of ${tb.size}` : ''}${loose.length ? `, ${loose.length} not on a team` : ''}.` : ''}</p>
    <p class="err" id="t-err" role="alert"></p>
    ${T ? `<div class="groups">${tb.list.map((t, i) => `<div class="group"><h3>Team ${i + 1} <small>${t.length} of ${tb.size}${teamQuota(t.map(id => byId[id]))}</small></h3>${t.length ? `<ol class="tlist">${sortT(t).map(person).join('')}</ol>` : '<p class="note" style="margin:0">Empty. Move players here.</p>'}</div>`).join('')}</div>` : ''}
    ${T && loose.length ? `<div class="group loose"><h3>Not on a team <small>${loose.length}</small></h3><ol class="tlist">${loose.slice().sort((a, b) => (tm ? tm[a.id] - tm[b.id] : 0) || hnum(a) - hnum(b)).map(person).join('')}</ol></div>` : ''}
  </section>`;
}
function bindTeams(ev, field) {
  if (!$('teamsec')) return;
  // redraw after the current event finishes, so the control that changed isn't removed while it still has focus
  const redraw = () => setTimeout(() => { const y = window.scrollY; if (document.activeElement) document.activeElement.blur(); renderEvent(); window.scrollTo(0, y); }, 0);
  $('t-size').onchange = e => { const v = Math.min(10, Math.max(2, parseInt(e.target.value, 10) || 4)); tb.size = v; tb.dirty = true; redraw(); };
  $('t-tiers').onchange = e => { tb.tiers = e.target.checked; tb.dirty = true; redraw(); };
  $('t-rand').onclick = () => { tb.list = randomTeams(field, tb.size, tb.tiers); tb.dirty = true; redraw(); };
  $('t-hand').onclick = () => {
    if (tb.list.flat().length && !confirm('Start over with empty teams? This clears the current teams.')) return;
    tb.list = Array.from({ length: teamCount(field.length, tb.size) }, () => []); tb.dirty = true; redraw();
  };
  $('t-save').onclick = async () => {
    $('t-save').disabled = true;
    try { await store.patchEvent(ev.id, { teams: { size: tb.size, tiers: tb.tiers, list: tb.list.filter(t => t.length) } }); tb.dirty = false; tb.list = tb.list.filter(t => t.length); redraw(); }
    catch (e) { $('t-save').disabled = false; $('t-err').textContent = 'Couldn’t save the teams. Check your connection and try again.'; }
  };
  const c = $('t-clear'); if (c) c.onclick = async () => {
    if (!confirm('Clear all teams? Players will no longer see them.')) return;
    try { await store.patchEvent(ev.id, { teams: null }); tb = { size: tb.size, tiers: tb.tiers, list: [], dirty: false }; redraw(); }
    catch (e) { $('t-err').textContent = 'Couldn’t clear the teams. Check your connection and try again.'; }
  };
  document.querySelectorAll('[data-mv]').forEach(sel => sel.onchange = () => {
    const id = sel.dataset.mv, to = sel.value; if (!to) return;
    tb.list = tb.list.map(t => t.filter(x => x !== id));
    if (to === 'new') tb.list.push([id]); else if (to !== 'off') tb.list[+to].push(id);
    tb.dirty = true; redraw();
  });
}

function renderEvent() {
  const ev = cur.ev;
  if (ev === undefined) { setHero('<div class="txt"><h1>Loading event…</h1></div>'); $('view').innerHTML = '<div class="wrap"><section class="card"><p class="note" id="evload">Loading…</p></section></div>'; return; }
  if (ev === null) {
    setHero('<div class="txt"><h1>Event not found</h1><p>The link may be wrong, or the organizer removed this event.</p></div>');
    $('view').innerHTML = `<div class="wrap"><section class="card"><a class="btn" href="#events">See all events</a></section></div>`; return;
  }
  const ps = withQuota(ev, cur.players), max = +ev.max || 0;
  const tees = isCF(ev) ? teesOf(ev) : [];
  const teeSelect = (id, val, label) => tees.length > 1 ? `<select id="${id}" ${label ? `aria-label="${esc(label)}"` : ''}>${val ? '' : '<option value="">Pick your tees</option>'}${tees.map(t => `<option value="${esc(t.id)}"${t.id === val ? ' selected' : ''}>${esc(t.name)} (${esc(t.rating)} / ${esc(t.slope)})</option>`).join('')}</select>` : '';
  const inList = max ? ps.slice(0, max) : ps, wait = max ? ps.slice(max) : [];
  const st = state(ev, ps.length);
  const own = store.supa ? !!ev.isOwner : organizer;
  setHero(`${calBlock(ev.date)}<div class="txt"><h1>${esc(ev.name)}</h1><p>${esc([fmtDay(ev.date, { weekday: 'long', month: 'long', day: 'numeric' }), fmtTime(ev.time) && 'first tee ' + fmtTime(ev.time), ev.course].filter(Boolean).join(' · '))}</p><div class="chips">${chips(ev.games)}</div></div>`);

  const mine = own ? [] : ps.filter(p => p.by && p.by === me);
  let formHtml;
  if (st === 'closed' && !own) formHtml = `<h2>Sign-ups are closed</h2><p>Contact the organizer if you need to change your spot.</p>`;
  else if (!canWrite) formHtml = `<h2>Sign up</h2><p>This preview can only take sign-ups from people the organizer has invited. Ask them to add you.</p>`;
  else if (own) formHtml = `<h2>Add a player</h2><p class="note" style="margin:-6px 0 12px">Add people who haven't signed up themselves. To play yourself, add your own name.</p>
    <form id="suf" novalidate>
      <div><label for="s-name">Name <span class="req">*</span></label><input type="text" id="s-name" maxlength="40" autocomplete="off"></div>
      <div class="cols"><div><label for="s-hcp">${isCF(ev) ? 'Handicap index' : 'Handicap'}</label><input type="number" id="s-hcp" step="0.1" min="-10" max="54" inputmode="decimal"></div>${tees.length > 1 ? `<div><label for="s-tee">Tees <span class="req">*</span></label>${teeSelect('s-tee', '')}</div>` : ''}</div>
      ${isCF(ev) ? '<p class="note" style="margin:-4px 0 0">For a plus handicap, put a minus sign: +2.0 is -2.</p>' : ''}
      <div><label for="s-note">Note</label><input type="text" id="s-note" maxlength="100"></div>
      <p class="err" id="serr" role="alert"></p>
      <button class="btn gold" type="submit" id="ssave">Add player</button>
    </form>`;
  else formHtml = `<h2>${mine.length ? 'Add another player' : st === 'full' ? 'Join the waitlist' : 'Sign up'}</h2>
    ${mine.length ? `<p class="ok">You're in as ${mine.map(p => esc(p.name)).join(', ')}.</p>` : ''}
    <form id="suf" novalidate>
      <div><label for="s-name">Name <span class="req">*</span></label><input type="text" id="s-name" maxlength="40" autocomplete="name"></div>
      <div class="cols"><div><label for="s-hcp">${isCF(ev) ? 'Handicap index' : 'Handicap'}</label><input type="number" id="s-hcp" step="0.1" min="-10" max="54" inputmode="decimal"></div>${tees.length > 1 ? `<div><label for="s-tee">Tees <span class="req">*</span></label>${teeSelect('s-tee', '')}</div>` : ''}</div>
      ${isCF(ev) ? '<p class="note" style="margin:-4px 0 0">For a plus handicap, put a minus sign: +2.0 is -2.</p>' : ''}
      <div><label for="s-note">Note for the organizer</label><input type="text" id="s-note" maxlength="100" placeholder="Pair me with Raj, need a cart…"></div>
      <p class="err" id="serr" role="alert"></p>
      <button class="btn gold" type="submit" id="ssave">${st === 'full' ? 'Join the waitlist' : 'Sign me up'}</button>
      ${st === 'closed' ? '<p class="note">Sign-ups are closed to players. As the organizer you can still add people.</p>' : ''}
    </form>`;

  const row = p => `<li><div><span class="nm">${esc(p.name)}</span>${!own && p.by && p.by === me ? '<span class="me">You</span>' : ''}<span class="sub">${esc([p.hcp !== '' && p.hcp != null ? (isCF(ev) ? 'Index ' : 'Handicap ') + (+p.hcp < 0 ? '+' + -p.hcp : p.hcp) : '', p.teeObj && tees.length > 1 && !own ? p.teeObj.name + ' tees' : '', p.ch != null ? 'Course hcp ' + p.ch : '', p.note].filter(Boolean).join(' · '))}</span>${p.quota != null ? `<span class="quota">Quota ${p.quota}</span>` : isCF(ev) && tees.length ? `<span class="sub">${p.hcp === '' || p.hcp == null ? 'Needs a handicap index for a quota' : 'Needs tees for a quota'}</span>` : ''}${own && tees.length > 1 ? `<span class="rowtee">${teeSelect('t-' + p.id, p.tee && tees.some(t => t.id === p.tee) ? p.tee : '', 'Tees for ' + p.name).replace('<select ', `<select data-tee="${esc(p.id)}" class="mv" `)}</span>` : ''}</div>
    ${own || (p.by && p.by === me) ? `<button class="btn sm" data-rm="${esc(p.id)}" aria-label="Remove ${esc(p.name)}">Remove</button>` : '<span></span>'}</li>`;

  const orgHtml = own ? `<section class="card full"><h2>Organizer tools</h2>
      <label for="sharelink">Share this link with your players</label>
      <div class="share"><input id="sharelink" readonly value="${esc(shareUrl(ev.id))}"><button class="btn pri" data-copy="${esc(ev.id)}" data-label="Copy link">Copy link</button></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
        <button class="btn" id="toggle">${ev.status === 'closed' ? 'Reopen sign-ups' : 'Close sign-ups'}</button>
        <a class="btn" href="#edit-${esc(ev.id)}">Edit details</a>
        <button class="btn" id="copylist" data-label="Copy player list">Copy player list</button>
        <button class="btn" id="delev">Delete event</button><span id="confirm"></span>
      </div>
    </section>` : '';

  $('view').innerHTML = `<div class="wrap two">
    <section class="card full">${statusPill(ev, ps.length)}<div style="margin-top:12px">${meter(inList.length, max)}</div>
      <div class="facts">${ev.fee ? `<div><b>Entry and stakes</b><span>${esc(ev.fee)}</span></div>` : ''}${ev.deadline ? `<div><b>Sign-ups close</b><span>${esc(fmtDay(ev.deadline))}</span></div>` : ''}${ev.time ? `<div><b>First tee</b><span>${esc(fmtTime(ev.time))}</span></div>` : ''}</div>
      ${(ev.games || []).includes('cockfight') ? pointsView(ev) : ''}
      ${ev.notes ? `<p class="notes">${esc(ev.notes)}</p>` : ''}</section>
    ${own ? '' : teamsView(ev, inList)}
    <section class="card">${formHtml}</section>
    <section class="card"><h2>Who's playing</h2>${inList.length ? `<ol class="plist">${inList.map(row).join('')}</ol>` : '<div class="empty">Nobody yet. Be the first.</div>'}
      ${wait.length ? `<h3 style="margin-top:18px">Waitlist</h3><ol class="plist">${wait.map(row).join('')}</ol>` : ''}</section>
    ${own ? teamBuilder(ev, inList) : ''}
    ${orgHtml}
  </div>`;
  bindEvent(ev);
  bindTeams(ev, inList);
}

function bindEvent(ev) {
  const own = store.supa ? !!ev.isOwner : organizer;
  const f = $('suf');
  if (f) f.addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('s-name').value.trim();
    if (!name) { $('serr').textContent = 'Enter your name.'; $('s-name').focus(); return; }
    if (cur.players.some(p => p.name.toLowerCase() === name.toLowerCase())) { $('serr').textContent = name + ' is already on the list.'; return; }
    const hv = $('s-hcp').value.trim();
    const teeSel = $('s-tee'), tees = isCF(ev) ? teesOf(ev) : [];
    if (teeSel && !teeSel.value) { $('serr').textContent = 'Pick your tees.'; teeSel.focus(); return; }
    const tee = teeSel ? teeSel.value : tees.length === 1 ? tees[0].id : '';
    $('ssave').disabled = true;
    try { await store.addPlayer(ev.id, { name, hcp: hv === '' ? '' : +hv, note: $('s-note').value.trim(), tee, by: me, at: new Date().toISOString() }); if (own && $('s-name')) { $('s-name').value = ''; $('s-hcp').value = ''; $('s-note').value = ''; if ($('s-tee')) $('s-tee').value = ''; $('ssave').disabled = false; $('s-name').focus(); } }
    catch (err) {
      $('ssave').disabled = false;
      const c = err && err.code;
      $('serr').textContent = c === 'invalid_argument' ? 'This preview can’t take your sign-up. Ask the organizer to add you.'
        : c === 'name_taken' ? name + ' is already on the list.'
        : c === 'signups_closed' ? 'Sign-ups for this event are closed.'
        : c === 'event_full' ? 'This event can’t take any more sign-ups.'
        : c === 'event_not_found' ? 'This event no longer exists.'
        : 'Couldn’t save. Check your connection and try again.';
    }
  });
  document.querySelectorAll('[data-tee]').forEach(sel => sel.onchange = () => { if (sel.value) store.updatePlayer(ev.id, sel.dataset.tee, { tee: sel.value }).catch(() => { sel.value = ''; }); });
  const t = $('toggle'); if (t) t.onclick = () => store.patchEvent(ev.id, { status: ev.status === 'closed' ? 'open' : 'closed' }).catch(() => {});
  const cl = $('copylist'); if (cl) cl.onclick = () => {
    const ps = cur.players, max = +ev.max || 0;
    const line = (p, i) => (i + 1) + '. ' + p.name + (p.hcp !== '' && p.hcp != null ? ' (' + p.hcp + ')' : '');
    copy(ev.name + ' – ' + fmtDay(ev.date) + '\n' + (max ? ps.slice(0, max) : ps).map(line).join('\n') + (max && ps.length > max ? '\nWaitlist:\n' + ps.slice(max).map(line).join('\n') : ''), cl);
  };
  const d = $('delev'); if (d) d.onclick = () => {
    $('confirm').innerHTML = '<span class="note" style="margin:0 6px">Delete this event and its sign-ups?</span><button class="btn warn sm" id="yes">Delete</button> <button class="btn sm" id="no">Cancel</button>';
    $('yes').focus();
    $('yes').onclick = async () => { await store.deleteEvent(ev.id); location.hash = 'events'; };
    $('no').onclick = () => { $('confirm').innerHTML = ''; };
  };
}

document.addEventListener('click', e => {
  const c = e.target.closest('[data-copy]'); if (c) copy(shareUrl(c.dataset.copy), c);
  const r = e.target.closest('[data-rm]');
  if (r && cur.id) store.removePlayer(cur.id, r.dataset.rm).catch(() => {});
});

/* ---------- routing ---------- */
function route() {
  const h = location.hash.slice(1);
  if (h.startsWith('e-')) return { v: 'event', id: h.slice(2) };
  if (h.startsWith('edit-')) return { v: 'edit', id: h.slice(5) };
  if (h === 'new') return { v: 'new' };
  return { v: 'list' };
}
function show() {
  if (!store) return;
  const r = route();
  $('newbtn').hidden = !organizer || r.v === 'new';
  if (r.v === 'event') openEvent(r.id);
  else if (r.v === 'new') renderForm();
  else if (r.v === 'edit') renderForm(r.id);
  else renderList();
  window.scrollTo(0, 0);
}
addEventListener('hashchange', show);

/* ---------- start ---------- */
const dg = $('dm'), ns = 'http://www.w3.org/2000/svg';
for (let y = 48, row = 0; y <= 172; y += 12.2, row++) for (let x = 38 + (row % 2 ? 7 : 0); x <= 162; x += 14) {
  if ((x - 100) ** 2 + (y - 110) ** 2 < 52 ** 2 && (x - 134) ** 2 + (y - 94) ** 2 > 15 ** 2 && !(y < 86 && x > 114)) { const c = document.createElementNS(ns, 'circle'); c.setAttribute('cx', x); c.setAttribute('cy', y.toFixed(1)); c.setAttribute('r', 3.6); dg.appendChild(c); }
}
const withTimeout = (p, ms) => Promise.race([p, new Promise(r => setTimeout(() => r(null), ms))]);

function deviceId() {
  try { const id = localStorage.getItem('cf.device') || newId(); localStorage.setItem('cf.device', id); return id; } catch (e) { return 'device'; }
}

async function boot() {
  const cfg = window.CF_CONFIG || {};
  if (window.self === window.top && window.supabase && cfg.supabaseUrl && cfg.supabaseKey) {
    try {
      sbClient = window.supabase.createClient(cfg.supabaseUrl, cfg.supabaseKey, { auth: { flowType: 'pkce', detectSessionInUrl: true, persistSession: true } });
      const { data } = await sbClient.auth.getSession();
      if (/[?&](code|error)=/.test(location.search)) history.replaceState(null, '', location.pathname + location.hash);
      const session = data && data.session;
      organizer = !!session; authEmail = session ? session.user.email || '' : '';
      me = session ? session.user.id : deviceId();
      store = sbStore(sbClient, me, organizer); canWrite = true;
    } catch (e) { store = null; }
  }
  if (store) { startEvents(); return; }
  let db = null, user = null;
  if (window.claude && window.claude.use) {
    try { [db, user] = await withTimeout(Promise.all([window.claude.use('db'), window.claude.use('user')]), 12000) || [null, null]; } catch (e) { db = null; }
  }
  if (db) {
    store = dbStore(db);
    try { me = user ? await user.id() : null; } catch (e) { me = null; }
    try { const w = user ? await user.can('data.write') : null; canWrite = w !== false; } catch (e) {}
    try { organizer = !!(user && ((await user.canEdit()) || (await user.isOwner()))); } catch (e) { organizer = false; }
  } else {
    store = localStore(); organizer = true; canWrite = true;
    me = deviceId();
    $('banner').innerHTML = '<p class="banner">Preview mode: events are saved on this device only, so share links won’t show your events to anyone else yet.</p>';
  }
  startEvents();
}
function startEvents() {
  const t = setTimeout(() => { const n = $('loadnote'); if (n) n.textContent = 'Can’t reach saved events yet. They will appear when the connection returns.'; }, 10000);
  store.events((list, cache) => {
    events = list;
    if (!cache) { eventsLoaded = true; clearTimeout(t); }
    else if (list.length) eventsLoaded = true;
    watchCounts();
    if (route().v === 'list') renderList();
  }, () => { eventsLoaded = true; clearTimeout(t); if (route().v === 'list') renderList(); });
  show();
}
boot();
}
