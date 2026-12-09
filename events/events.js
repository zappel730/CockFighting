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
const groupUrl = id => SHARE_BASE + '#g-' + id;
const scoreUrl = (id, key) => SHARE_BASE + '#score-' + id + (key ? '.' + key : '');
// Scoring keys from scoring links, remembered on this device so a group can keep entering scores.
const SK = 'cf.score.keys';
function scoreKey(id) { try { return (JSON.parse(localStorage.getItem(SK)) || {})[id] || null; } catch (e) { return null; } }
function rememberScoreKey(id, key) { try { const all = JSON.parse(localStorage.getItem(SK)) || {}; all[id] = key; localStorage.setItem(SK, JSON.stringify(all)); } catch (e) {} }
const emptyCard = () => Array(18).fill(null);
// A player's scorecards, one per round (up to 4). Accepts what each storage keeps: a list of cards, cards by round
// number ({ "1": [...], "2": [...] }), or one card from before rounds existed.
function normCards(x, legacy) {
  const out = [];
  if (Array.isArray(x)) { if (x.length && Array.isArray(x[0])) x.forEach((c, i) => { out[i] = c; }); else if (x.length) out[0] = x; }
  else if (x && typeof x === 'object') Object.keys(x).forEach(k => { const i = Number(k) - 1; if (i >= 0 && i < 4) out[i] = x[k]; });
  if (!out[0] && Array.isArray(legacy)) out[0] = legacy;
  for (let i = 0; i < 4; i++) out[i] = Array.isArray(out[i]) ? out[i].slice(0, 18).concat(Array(Math.max(0, 18 - out[i].length)).fill(null)) : emptyCard();
  return out;
}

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
    removePlayer: (id, pid) => db.doc('events/' + id + '/players/' + pid).delete(),
    setScore: (id, pid, round, hole, v, cards) => db.doc('events/' + id + '/players/' + pid).update({ cards: Object.fromEntries(cards.map((c, i) => [String(i + 1), c])) })
  };
}
function localStore() {
  const K = 'cf.events.local';
  let data = { events: {}, players: {} };
  try { data = JSON.parse(localStorage.getItem(K)) || data; } catch (e) {}
  data.groups = data.groups || {}; data.members = data.members || {};
  const subs = new Set();
  const emit = () => { try { localStorage.setItem(K, JSON.stringify(data)); } catch (e) {} subs.forEach(f => f()); };
  const sub = f => { subs.add(f); f(); return () => subs.delete(f); };
  const list = o => Object.entries(o || {}).map(([id, v]) => Object.assign({ id }, v));
  return {
    shared: false,
    events: cb => sub(() => cb(list(data.events), false)),
    event: (id, cb) => sub(() => { const e = data.events[id]; cb(e ? Object.assign({ id }, e, { groupName: e.groupId && data.groups[e.groupId] ? data.groups[e.groupId].name : '' }) : null, false); }),
    groups: cb => sub(() => cb(list(data.groups).map(g => Object.assign(g, { isOwner: true, count: Object.keys(data.members[g.id] || {}).length })))),
    mine: cb => sub(() => cb({ groups: [], events: [] })),
    group: (id, cb) => sub(() => {
      const g = data.groups[id];
      if (!g) return cb(null);
      cb(Object.assign({ id }, g, { isOwner: true, members: list(data.members[id]).sort((a, b) => a.name.toLowerCase().localeCompare(b.name.toLowerCase())),
        events: list(data.events).filter(e => e.groupId === id).map(e => Object.assign(e, { count: Object.keys(data.players[e.id] || {}).length })) }));
    }),
    async saveGroup(id, g) { id = id || newId(); data.groups[id] = Object.assign({ status: 'open' }, data.groups[id], g); emit(); return id; },
    async patchGroup(id, p) { Object.assign(data.groups[id], p); emit(); },
    async deleteGroup(id) { delete data.groups[id]; delete data.members[id]; Object.values(data.events).forEach(e => { if (e.groupId === id) e.groupId = ''; }); emit(); },
    async joinGroup(gid, p) {
      const ms = data.members[gid] = data.members[gid] || {};
      if (Object.values(ms).some(m => m.name.toLowerCase() === p.name.toLowerCase())) { const e = new Error('name_taken'); e.code = 'name_taken'; throw e; }
      ms[newId()] = p; emit();
    },
    async removeMember(gid, mid) { if (data.members[gid]) delete data.members[gid][mid]; emit(); },
    async addGroupToEvent(eid) {
      const e = data.events[eid]; if (!e || !e.groupId) return 0;
      const ps = data.players[eid] = data.players[eid] || {}, have = new Set(Object.values(ps).map(p => p.name.toLowerCase()));
      const tees = e.scoring && Array.isArray(e.scoring.tees) ? e.scoring.tees : [];
      let n = 0;
      list(data.members[e.groupId]).sort((a, b) => (a.at || '').localeCompare(b.at || '')).forEach(m => {
        if (have.has(m.name.toLowerCase())) return;
        ps[newId()] = { name: m.name, hcp: m.hcp, note: '', tee: tees.length === 1 ? tees[0].id : '', at: new Date(Date.now() + n).toISOString() }; n++;
      });
      emit(); return n;
    },
    profile: async () => null,
    saveProfile: async () => {},
    players: (id, cb) => sub(() => cb(list(data.players[id]), false)),
    async saveEvent(id, e) { id = id || newId(); data.events[id] = e; emit(); return id; },
    async patchEvent(id, p) { Object.assign(data.events[id], p); emit(); },
    async deleteEvent(id) { delete data.events[id]; delete data.players[id]; emit(); },
    async addPlayer(id, p) { (data.players[id] = data.players[id] || {})[newId()] = p; emit(); },
    async updatePlayer(id, pid, u) { if (data.players[id] && data.players[id][pid]) Object.assign(data.players[id][pid], u); emit(); },
    async removePlayer(id, pid) { if (data.players[id]) delete data.players[id][pid]; emit(); },
    async setScore(id, pid, round, hole, v) { const p = data.players[id] && data.players[id][pid]; if (!p) return; const c = normCards(p.cards, p.strokes); c[round - 1][hole - 1] = v; p.cards = c; delete p.strokes; emit(); }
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
    status: r.status, teams: r.teams || null, scoring: r.scoring || null, live: !!r.live_scoring, canScore: !!r.can_score, scoreKey: r.score_key || '', isOwner: r.is_owner != null ? !!r.is_owner : r.owner_id === me,
    groupId: r.group_id || (r.group && r.group.id) || '', groupName: (r.group && r.group.name) || '',
    count: r.count != null ? Number(r.count) : Array.isArray(r.signups) && r.signups[0] && r.signups[0].count != null ? r.signups[0].count : undefined
  });
  const GK = 'cf.group.tokens';
  const gtokens = () => { try { return JSON.parse(localStorage.getItem(GK)) || {}; } catch (e) { return {}; } };
  const setGToken = (id, t) => { const all = gtokens(); if (t) all[id] = t; else delete all[id]; try { localStorage.setItem(GK, JSON.stringify(all)); } catch (e) {} };
  const groupFromRow = r => ({
    id: r.id, name: r.name, notes: r.notes || '', status: r.status || 'open', isOwner: !!r.is_owner,
    members: (r.members || []).map(m => ({ id: m.id, name: m.name, hcp: m.handicap == null ? '' : +m.handicap, at: m.created_at, by: m.mine || gtokens()[m.id] ? me : null })),
    events: (r.events || []).map(fromRow)
  });
  const toRow = e => ({
    name: e.name, event_date: e.date, tee_time: e.time || null, course: e.course || null, max_players: e.max || null,
    signup_deadline: e.deadline || null, games: e.games || [], fee: e.fee || null, notes: e.notes || null, status: e.status || 'open', scoring: e.scoring || null,
    // only send the group when there is one (or was one), so databases from before groups still save events
    ...(e.groupId ? { group_id: e.groupId } : e.groupWas ? { group_id: null } : {})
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
      let { data, error } = await sb.rpc('get_event', { p_event: id, p_key: scoreKey(id) });
      if (error && error.code === 'PGRST202') ({ data, error } = await sb.rpc('get_event', { p_event: id }));   // database not updated yet
      if (error && error.code !== '22P02') { w.errs.forEach(f => f(error)); return; }   // 22P02: not a valid event id
      const key = JSON.stringify([error ? null : data, tokens()]);
      if (key === w.last) return;
      w.last = key;
      const mine = tokens();
      const ev = !error && data ? fromRow(data) : null;
      const ps = ((!error && data && data.signups) || []).map(s => ({ id: s.id, name: s.name, hcp: s.handicap == null ? '' : +s.handicap, note: s.note || '', tee: s.tee || '', cards: normCards(data.scores && data.scores[s.id]), at: s.created_at, by: mine[s.id] || s.mine ? me : null }));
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
    groups(cb) {
      if (!signedIn) { cb([]); return () => {}; }
      return poll(async () => {
        const { data, error } = await sb.from('groups').select('id, name, notes, status, group_members(count)').order('name');
        cb(error ? [] : data.map(g => ({ id: g.id, name: g.name, notes: g.notes || '', status: g.status, isOwner: true, count: g.group_members && g.group_members[0] ? g.group_members[0].count : 0 })));
      }, 30000);
    },
    mine(cb) {
      if (!signedIn) { cb({ groups: [], events: [] }); return () => {}; }
      return poll(async () => {
        const { data, error } = await sb.rpc('my_stuff');
        cb(error || !data ? { groups: [], events: [] } : { groups: data.groups || [], events: (data.events || []).map(fromRow) });
      }, 30000);
    },
    group(id, cb, err) {
      let last = null;
      return poll(async () => {
        const { data, error } = await sb.rpc('get_group', { p_group: id });
        if (error && !['22P02', 'PGRST202'].includes(error.code)) { if (err) err(error); return; }
        const k = JSON.stringify([error ? null : data, gtokens()]);
        if (k === last) return;
        last = k; cb(!error && data ? groupFromRow(data) : null);
      }, 15000);
    },
    async saveGroup(id, g) {
      const row = { name: g.name, notes: g.notes || null };
      const q = id ? sb.from('groups').update(row).eq('id', id) : sb.from('groups').insert(row);
      const { data, error } = await q.select('id').single();
      if (error) throw fail(error);
      refresh(); return data.id;
    },
    async patchGroup(id, p) { const { error } = await sb.from('groups').update({ status: p.status }).eq('id', id); if (error) throw fail(error); refresh(); },
    async deleteGroup(id) { const { error } = await sb.from('groups').delete().eq('id', id); if (error) throw fail(error); refresh(); },
    async joinGroup(gid, p) {
      const { data, error } = await sb.rpc('join_group', { p_group: gid, p_name: p.name, p_handicap: p.hcp === '' ? null : p.hcp });
      if (error) throw fail(error);
      setGToken(data.id, data.cancel_token); refresh();
    },
    async removeMember(gid, mid) {
      const { data } = await sb.rpc('leave_group', { p_member: mid, p_token: gtokens()[mid] || null });
      if (!data && signedIn) { const { error } = await sb.from('group_members').delete().eq('id', mid); if (error) throw fail(error); }
      setGToken(mid); refresh();
    },
    async addGroupToEvent(eid) { const { data, error } = await sb.rpc('add_group_to_event', { p_event: eid }); if (error) throw fail(error); refresh(); return data || 0; },
    async profile() {
      if (!signedIn) return null;
      const { data } = await sb.from('profiles').select('name, handicap').eq('user_id', me).maybeSingle();
      return data ? { name: data.name || '', hcp: data.handicap == null ? '' : +data.handicap } : null;
    },
    async saveProfile(p) {
      const { error } = await sb.from('profiles').upsert({ user_id: me, name: p.name || null, handicap: p.hcp === '' || p.hcp == null ? null : p.hcp, updated_at: new Date().toISOString() });
      if (error) throw fail(error);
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
      const u = {}; if ('status' in p) u.status = p.status; if ('teams' in p) u.teams = p.teams; if ('live' in p) u.live_scoring = p.live; if ('scoring' in p) u.scoring = p.scoring;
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
    async setScore(eventId, pid, round, hole, v) {
      const args = { p_event: eventId, p_signup: pid, p_hole: hole, p_strokes: v, p_key: scoreKey(eventId), p_round: round };
      let { error } = await sb.rpc('set_score', args);
      if (error && error.code === 'PGRST202' && round === 1) { delete args.p_round; ({ error } = await sb.rpc('set_score', args)); }   // database not updated yet
      if (error) throw fail(error); refresh();
    },
    async removePlayer(eventId, pid) {
      const t = tokens()[pid];
      if (t || signedIn) { const { data } = await sb.rpc('leave_event', { p_signup: pid, p_token: t || null }); if (data) { setToken(pid); refresh(); return; } }
      if (signedIn) { const { error } = await sb.from('signups').delete().eq('id', pid); if (error) throw fail(error); }
      setToken(pid); refresh();
    }
  };
}

let store = null, me = null, canWrite = true, organizer = false, sbClient = null, authEmail = '';
// signedIn: has an account session (Supabase). Organizing needs one; players can sign in or play as guests.
let signedIn = false, profile = null, groupsList = [], groupsLoaded = false, myStuff = { groups: [], events: [] };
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
function groupCard(g, mineOnly) {
  return `<article class="ev grp"><div class="gicon" aria-hidden="true">${esc((g.name || '?').trim().slice(0, 1).toUpperCase())}</div><div>
    <h3><a href="#g-${esc(g.id)}">${esc(g.name)}</a></h3>
    <p class="meta">${mineOnly ? 'You’re a member' : `You organize this group${g.count != null ? ` · ${g.count} member${g.count === 1 ? '' : 's'}` : ''}`}${g.status === 'closed' ? ' · Not taking new members' : ''}</p>
    <div class="acts"><a class="btn sm pri" href="#g-${esc(g.id)}">Open group</a>${mineOnly ? '' : `<button class="btn sm" data-gcopy="${esc(g.id)}" data-label="Copy group link">Copy group link</button>`}</div>
  </div></article>`;
}
function renderList() {
  setHero(`<div class="txt"><h1>${store.supa && signedIn ? 'Your golf' : 'Events'}</h1><p>Make a group for the people you play with, set up its events, and share the links. Players sign themselves up, with an account or as guests.</p></div>`);
  if (store.supa && !signedIn) { $('view').innerHTML = `<div class="wrap">${signInCard()}</div>`; bindAuth(); return; }
  if (!eventsLoaded) { $('view').innerHTML = '<div class="wrap"><section class="card"><p class="note" id="loadnote">Loading events…</p></section></div>'; return; }
  const t = today();
  const up = events.filter(e => !e.date || e.date >= t).sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.time || '').localeCompare(b.time || ''));
  const past = events.filter(e => e.date && e.date < t).sort((a, b) => b.date.localeCompare(a.date));
  const who = store.supa ? `<p class="note" style="margin:-4px 0 14px">Signed in as ${esc(authEmail)} · <a href="#account">Account</a> · <button class="linkbtn" id="signout">Sign out</button></p>` : '';
  const owned = new Set(groupsList.map(g => g.id)), memberOf = myStuff.groups.filter(g => !owned.has(g.id));
  const groupsHtml = store.groups ? `<section class="card"><div class="lbhead"><h2>Your groups</h2>${organizer ? '<a class="btn sm" href="#newgroup">Create a group</a>' : ''}</div>
    <p class="note" style="margin:-6px 0 14px">A group is the people you play with regularly. It keeps one roster and one link for a whole series of events.</p>
    ${groupsList.length || memberOf.length ? `<div class="elist">${groupsList.map(g => groupCard(g)).join('')}${memberOf.map(g => groupCard(g, true)).join('')}</div>`
      : `<div class="empty">No groups yet.${organizer ? '<br><br><a class="btn" href="#newgroup">Create a group</a>' : ''}</div>`}</section>` : '';
  myStuff.events.forEach(e => { counts[e.id] = e.count || 0; });
  const playing = myStuff.events.filter(e => !e.date || e.date >= t);
  const playingHtml = store.supa && playing.length ? `<section class="card"><h2>Events you’re playing in</h2><div class="elist">${playing.map(evCard).join('')}</div></section>` : '';
  $('view').innerHTML = `<div class="wrap">${playingHtml}${groupsHtml}<section class="card"><h2>${store.supa ? 'Events you organize' : 'Upcoming'}</h2>${who}
    ${up.length ? `<div class="elist">${up.map(evCard).join('')}</div>` : `<div class="empty">No upcoming events yet.${organizer ? '<br><br><a class="btn gold" href="#new">Create your first event</a>' : ''}</div>`}
    ${past.length ? `<details class="past"><summary>Past events (${past.length})</summary><div class="elist">${past.map(evCard).join('')}</div></details>` : ''}
  </section></div>`;
  bindAuth();
}

/* ---------- organizer sign-in (Supabase) ---------- */
function signInCard() {
  return `<section class="card"><h2>Sign in or create an account</h2>
    <p style="margin-top:0">Enter your email and we'll send you a sign-in link. There's no password to remember, and the first link creates your account.</p>
    <ul class="ticks"><li><b>Organizers</b> need an account to create groups and events and to run scoring.</li>
      <li><b>Players</b> can sign in to keep their groups and events in one place and to manage their sign-ups from any device, or skip it and play as a guest.</li></ul>
    <form id="authf" novalidate>
      <div><label for="a-email">Email</label><input type="email" id="a-email" autocomplete="email" inputmode="email" placeholder="you@example.com" style="font:500 16px Urbanist,sans-serif;width:100%;min-height:46px;padding:9px 12px;border-radius:12px;border:1.5px solid var(--line);background:var(--bg);color:var(--ink)"></div>
      <p class="err" id="aerr" role="alert"></p>
      <div><button class="btn gold" type="submit" id="asend">Email me a sign-in link</button></div>
    </form>
    <p class="note">Playing as a guest? Just open the link your organizer sent you. No account needed.</p></section>`;
}
function bindAuth() {
  const f = $('authf');
  if (f) f.addEventListener('submit', async e => {
    e.preventDefault();
    const em = $('a-email').value.trim();
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { $('aerr').textContent = 'Enter a valid email address.'; $('a-email').focus(); return; }
    $('asend').disabled = true;
    const { error } = await sbClient.auth.signInWithOtp({ email: em, options: { emailRedirectTo: location.origin + location.pathname } });
    try { const back = sessionStorage.getItem('cf.after.pending'); if (back) localStorage.setItem('cf.after', back); } catch (e) {}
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
const gamesOf = ev => CF.gamesNorm(ev && ev.scoring && ev.scoring.games);
const roundsOf = ev => CF.roundsOf(ev && ev.scoring);
const moneyOf = ev => (ev && ev.scoring && ev.scoring.money) || {};
const allowOf = ev => { const a = ev && ev.scoring && ev.scoring.allowance; return a === 0 || a ? Number(a) : 100; };
// Everything the scoring engine needs from the event.
const setupOf = ev => ({ points: pointsOf(ev), allowance: allowOf(ev), par: (ev.scoring && ev.scoring.par) || [], si: (ev.scoring && ev.scoring.si) || [], games: gamesOf(ev),
  rounds: roundsOf(ev), skinsIn: (ev.scoring && ev.scoring.skinsIn) || {}, money: moneyOf(ev), tiebreak: tbOf(ev), tieOrder: (ev.scoring && ev.scoring.tieOrder) || {} });
const tbOf = ev => CF.tiebreakOf(ev && ev.scoring);
const tbText = ev => { const t = tbOf(ev); return CF.TIEBREAKS[t.method] + (t.then === 'manual' ? ', then the organizer decides' : t.method !== 'split' && t.method !== 'manual' ? ', then split the money' : ''); };
const teesOf = ev => (ev && ev.scoring && Array.isArray(ev.scoring.tees) ? ev.scoring.tees.filter(t => !CF.teeProblem(t)) : []);
const isCF = ev => (ev.games || []).includes('cockfight');
// Adds each player's tees, course handicap and quota (when the event is a Cock Fight with tees set up).
function withQuota(ev, ps) {
  const tees = teesOf(ev), byId = Object.fromEntries(tees.map(t => [t.id, t]));
  ps.forEach(p => {
    p.teeObj = isCF(ev) ? byId[p.tee] || (tees.length === 1 ? tees[0] : null) : null;
    p.ch = p.teeObj ? CF.courseHandicap(p.hcp, p.teeObj) : null;
    p.ph = CF.playingHandicap(p.ch, allowOf(ev));   // after the organizer's handicap allowance
    p.quota = p.ph == null ? null : CF.QUOTA_BASE - p.ph;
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
    <h3 class="ptsh" style="margin-top:18px">Handicap allowance</h3>
    <div class="cols"><div><label for="p-allow">Percent of course handicap</label><input type="number" id="p-allow" min="0" max="100" step="1" inputmode="numeric" value="${allowOf(ev)}"></div></div>
    <p class="note" style="margin:6px 0 0">100 is full handicap. Quota = 36 − (course handicap × this percent), rounded.</p>
    <h3 class="ptsh" style="margin-top:18px">Holes</h3>
    <p class="note" style="margin:0 0 10px">Par for each hole is needed to count points. Stroke index (1 = hardest hole) is only needed for net skins. You can fill these in later.</p>
    ${holesGrid(ev)}
    <h3 class="ptsh" style="margin-top:18px">Rounds</h3>
    <div class="cols"><div><label for="p-rounds">Number of rounds</label><select id="p-rounds">${[1, 2, 3, 4].map(n => `<option value="${n}"${roundsOf(ev) === n ? ' selected' : ''}>${n}</option>`).join('')}</select></div></div>
    <p class="note" style="margin:6px 0 0">Every round uses the same holes. With more than one round you can pay out each round, the overall total, or both.</p>
    <h3 class="ptsh" style="margin-top:18px">Games in this event</h3>
    <div class="gopts">
      <label class="tchk"><input type="checkbox" id="g-team"${gamesOf(ev).team ? ' checked' : ''}> Team quota <span class="note" style="margin:0">(set the team format when you build teams)</span></label>
      <label class="tchk"><input type="checkbox" id="g-ind"${gamesOf(ev).individual ? ' checked' : ''}> Individual quota</label>
      <label class="tchk"><input type="checkbox" id="g-gross"${gamesOf(ev).gross.on ? ' checked' : ''}> Gross skins</label>
      <div class="subopts" id="grossopts"${gamesOf(ev).gross.on ? '' : ' hidden'}><label class="tchk"><input type="checkbox" id="g-gcarry"${gamesOf(ev).gross.carry ? ' checked' : ''}> Ties carry over to the next hole</label><label class="tchk" style="gap:8px">Played as <select id="g-gmode" class="mv" style="width:auto">${Object.entries(CF.SKIN_MODES).map(([m, n]) => `<option value="${m}"${gamesOf(ev).gross.mode === m ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>
      <label class="tchk"><input type="checkbox" id="g-net"${gamesOf(ev).net.on ? ' checked' : ''}> Net skins <span class="note" style="margin:0">(uses the handicap allowance and stroke indexes)</span></label>
      <div class="subopts" id="netopts"${gamesOf(ev).net.on ? '' : ' hidden'}><label class="tchk"><input type="checkbox" id="g-ncarry"${gamesOf(ev).net.carry ? ' checked' : ''}> Ties carry over to the next hole</label><label class="tchk" style="gap:8px">Played as <select id="g-nmode" class="mv" style="width:auto">${Object.entries(CF.SKIN_MODES).map(([m, n]) => `<option value="${m}"${gamesOf(ev).net.mode === m ? ' selected' : ''}>${n}</option>`).join('')}</select></label></div>
      <p class="note" style="margin:4px 0 0">Choose who's in each skins game on the event page after people sign up.
        Team best ball: each team's low score on a hole. Team combined: each team's scores added up, and a team needs all its players in that skins game.
        A team's skins money is split among its players. Team skins use the teams you build on the event page.</p>
    </div>
    <h3 class="ptsh" style="margin-top:18px">Buy-ins and payouts</h3>
    <div class="cols">
      <div><label for="m-buy">Buy-in per player ($)</label><input type="number" id="m-buy" min="0" step="1" inputmode="decimal" value="${esc(moneyOf(ev).buyin ?? '')}"></div>
      <div id="m-gbw"><label for="m-gbuy">Gross skins buy-in ($)</label><input type="number" id="m-gbuy" min="0" step="1" inputmode="decimal" value="${esc(moneyOf(ev).grossBuyin ?? '')}"></div>
      <div id="m-nbw"><label for="m-nbuy">Net skins buy-in ($)</label><input type="number" id="m-nbuy" min="0" step="1" inputmode="decimal" value="${esc(moneyOf(ev).netBuyin ?? '')}"></div>
    </div>
    <p class="note" style="margin:6px 0 10px">Players in a skins game pay its buy-in on top. Leave a skins buy-in empty to pay those skins out of the main pot.
      A percent is a share of that game's pot. Skins money is split by skins won. Ties share the money for the places they cover.</p>
    <div id="payrows">${(Array.isArray(moneyOf(ev).lines) ? moneyOf(ev).lines : []).map(l => payRow(l, roundsOf(ev))).join('')}</div>
    <button type="button" class="btn sm" id="payadd">Add a payout</button>
    <p class="note" id="paysum" style="margin:8px 0 0"></p>
    <h3 class="ptsh" style="margin-top:18px">Tiebreakers</h3>
    <div class="cols">
      <div><label for="tb-method">When players or teams tie</label><select id="tb-method">${Object.entries(CF.TIEBREAKS).map(([k, n]) => `<option value="${k}"${tbOf(ev).method === k ? ' selected' : ''}>${esc(n)}</option>`).join('')}</select></div>
      <div id="tb-thenw"><label for="tb-then">If they're still tied</label><select id="tb-then"><option value="split"${tbOf(ev).then === 'split' ? ' selected' : ''}>Split the money</option><option value="manual"${tbOf(ev).then === 'manual' ? ' selected' : ''}>Organizer decides</option></select></div>
    </div>
    <p class="note" id="tb-help" style="margin:6px 0 0"></p>
    <h3 class="ptsh" style="margin-top:18px">Points per hole</h3>
    <p class="note" style="margin:0 0 10px">Points each player earns for their score on a hole. Use minus numbers to take points away.</p>
    <div class="ptsgrid">${CF.RESULTS.map(([k, n]) => `<div><label for="p-${k}">${esc(n)}</label><input type="number" id="p-${k}" data-pt="${k}" step="0.5" min="${CF.MIN}" max="${CF.MAX}" inputmode="decimal" value="${pts[k]}"></div>`).join('')}</div>
    <button type="button" class="linkbtn" id="ptsreset" style="margin-top:10px">Reset to the standard points</button>
  </fieldset>`;
}
function holesGrid(ev) {
  const par = (ev.scoring && ev.scoring.par) || [], si = (ev.scoring && ev.scoring.si) || [];
  const half = (from, label) => `<div class="hgrid" role="group" aria-label="${label}">
    <span class="hl">Hole</span>${[...Array(9)].map((_, i) => `<span class="hn">${from + i + 1}</span>`).join('')}
    <span class="hl">Par</span>${[...Array(9)].map((_, i) => `<input type="number" data-par="${from + i}" min="3" max="6" inputmode="numeric" aria-label="Par, hole ${from + i + 1}" value="${esc(par[from + i] ?? '')}">`).join('')}
    <span class="hl">SI</span>${[...Array(9)].map((_, i) => `<input type="number" data-si="${from + i}" min="1" max="18" inputmode="numeric" aria-label="Stroke index, hole ${from + i + 1}" value="${esc(si[from + i] ?? '')}">`).join('')}
  </div>`;
  return half(0, 'Front nine') + half(9, 'Back nine') + '<p class="note" id="partotal" style="margin:6px 0 0"></p>';
}
function readSetup() {
  const a = $('p-allow').value.trim(), allowance = Number(a);
  if (a === '' || !isFinite(allowance) || allowance < 0 || allowance > 100) return { msg: 'Handicap allowance must be between 0 and 100 percent.', focus: 'p-allow' };
  const col = k => [...document.querySelectorAll(`[data-${k}]`)].sort((x, y) => x.dataset[k] - y.dataset[k]).map(i => i.value.trim());
  let par = col('par'), si = col('si');
  const empty = arr => arr.every(v => v === '');
  if (!empty(par) && par.some(v => v === '')) return { msg: 'Fill in the par for every hole, or leave them all empty for now.' };
  if (!empty(si) && si.some(v => v === '')) return { msg: 'Fill in the stroke index for every hole, or leave them all empty.' };
  par = empty(par) ? [] : par.map(Number); si = empty(si) ? [] : si.map(Number);
  const bad = CF.holesProblem(par, si);
  if (bad === 'par') return { msg: 'Each hole’s par must be 3, 4, 5 or 6.' };
  if (bad === 'si') return { msg: 'Stroke indexes must use each number from 1 to 18 once.' };
  if (!par.length) return { msg: 'Enter the par for each hole. Points can\u2019t be counted without them.', el: document.querySelector('[data-par="0"]') };
  const games = { team: $('g-team').checked, individual: $('g-ind').checked, gross: { on: $('g-gross').checked, carry: $('g-gcarry').checked, mode: $('g-gmode').value }, net: { on: $('g-net').checked, carry: $('g-ncarry').checked, mode: $('g-nmode').value } };
  if (games.net.on && !si.length) return { msg: 'Net skins need the stroke index for each hole.', el: document.querySelector('[data-si="0"]') };
  const R = Number($('p-rounds').value) || 1;
  const mr = readMoney(games, R); if (mr.msg) return mr;
  const tiebreak = CF.tiebreakOf({ tiebreak: { method: $('tb-method').value, then: $('tb-then').value } });
  if (tiebreak.method === 'hardest' && !si.length) return { msg: 'The hardest-holes tiebreaker needs the stroke index for each hole.', el: document.querySelector('[data-si="0"]') };
  return { setup: { allowance: Math.round(allowance), par, si, games, rounds: R, money: mr.money, tiebreak } };
}
function payWhen(sel, R) {
  return [...Array(R)].map((_, i) => `<option value="r${i + 1}"${sel === 'r' + (i + 1) ? ' selected' : ''}>${R > 1 ? 'Round ' + (i + 1) : 'The round'}</option>`).join('') + (R > 1 ? `<option value="all"${sel === 'all' ? ' selected' : ''}>Overall</option>` : '');
}
function payRow(l = {}, R = 1) {
  const g = l.game || 'individual', skin = g === 'gross' || g === 'net';
  return `<div class="payrow">
    <div><label>Game</label><select data-pf="game">${Object.entries(CF.GAME_NAMES).map(([k, n]) => `<option value="${k}"${g === k ? ' selected' : ''}>${n}</option>`).join('')}</select></div>
    <div><label>When</label><select data-pf="scope">${payWhen(l.scope || 'r1', R)}</select></div>
    <div class="pplace${skin ? ' off' : ''}"><label>Place</label><input type="number" data-pf="place" min="1" max="50" step="1" inputmode="numeric" value="${esc(l.place || 1)}"></div>
    <div><label>Amount</label><input type="number" data-pf="value" min="0" step="0.01" inputmode="decimal" value="${esc(l.value ?? '')}"></div>
    <div><label>In</label><select data-pf="unit"><option value="%"${l.unit === '$' ? '' : ' selected'}>% of pot</option><option value="$"${l.unit === '$' ? ' selected' : ''}>$</option></select></div>
    <button type="button" class="btn sm" data-pdel aria-label="Remove this payout">Remove</button></div>`;
}
function readMoney(games, R) {
  const amt = id => { const v = $(id).value.trim(); return v === '' ? null : Number(v); };
  const buyin = amt('m-buy'), grossBuyin = games.gross.on ? amt('m-gbuy') : null, netBuyin = games.net.on ? amt('m-nbuy') : null;
  for (const [v, n] of [[buyin, 'Buy-in'], [grossBuyin, 'Gross skins buy-in'], [netBuyin, 'Net skins buy-in']]) if (v != null && !(v >= 0 && v <= 100000)) return { msg: `${n} must be a dollar amount.` };
  const lines = [];
  for (const r of document.querySelectorAll('.payrow')) {
    const f = k => r.querySelector(`[data-pf=${k}]`).value.trim();
    const l = { game: f('game'), scope: f('scope'), unit: f('unit'), value: Number(f('value')) };
    if (f('value') === '') continue;
    const name = CF.GAME_NAMES[l.game];
    if (!(l.value > 0)) return { msg: `${name}: the amount must be more than 0.`, el: r.querySelector('[data-pf=value]') };
    if (l.unit === '%' && l.value > 100) return { msg: `${name}: a percent can't be more than 100.`, el: r.querySelector('[data-pf=value]') };
    if (l.game === 'team' && !games.team || l.game === 'individual' && !games.individual || l.game === 'gross' && !games.gross.on || l.game === 'net' && !games.net.on) return { msg: `${name} isn't turned on above, so it can't have a payout.` };
    if (l.game !== 'gross' && l.game !== 'net') {
      const pl = Number(f('place'));
      if (!(Number.isInteger(pl) && pl >= 1 && pl <= 50)) return { msg: `${name}: the place must be a whole number from 1 to 50.`, el: r.querySelector('[data-pf=place]') };
      l.place = pl;
    }
    lines.push(l);
  }
  // percents taken from the same pot can't add up to more than 100
  const potOf = g => (g === 'gross' && grossBuyin ? 'gross skins' : g === 'net' && netBuyin ? 'net skins' : 'main');
  const pct = {}; lines.filter(l => l.unit === '%').forEach(l => { pct[potOf(l.game)] = (pct[potOf(l.game)] || 0) + l.value; });
  for (const [pot, v] of Object.entries(pct)) if (v > 100.001) return { msg: `Payouts from the ${pot} pot add up to ${Math.round(v * 100) / 100}%, more than 100%.` };
  const keep = x => (x == null ? null : Math.round(x * 100) / 100);
  return { money: { buyin: keep(buyin), grossBuyin: keep(grossBuyin), netBuyin: keep(netBuyin), lines }, pct };
}
function readPoints() {
  const raw = {}; document.querySelectorAll('[data-pt]').forEach(i => { raw[i.dataset.pt] = i.value.trim(); });
  for (const [k, n] of CF.RESULTS) { const v = Number(raw[k]); if (raw[k] === '' || !isFinite(v)) return { bad: k, name: n }; if (v < CF.MIN || v > CF.MAX) return { bad: k, name: n, range: true }; }
  return { points: CF.normalize(raw) };
}
const pointsView = ev => `<div class="ptsview"><b>Cock Fight quota</b><p style="margin:0 0 10px;font-size:15px">Your quota is 36 minus your course handicap for the tees you play. Beat it with points.</p>
  ${teesOf(ev).length ? `<div class="ptschips" style="margin-bottom:12px">${teesOf(ev).map(t => `<span class="ptchip">${esc(t.name)} <strong>${esc(t.rating)} / ${esc(t.slope)}</strong> · par ${esc(t.par)}</span>`).join('')}</div>` : ''}
  <p class="note" style="margin:0 0 10px">Ties: ${esc(tbText(ev))}.</p>
  <b>Points per hole</b><div class="ptschips">${CF.RESULTS.map(([k, n]) => { const v = pointsOf(ev)[k]; return `<span class="ptchip ${v > 0 ? 'up' : v < 0 ? 'down' : ''}">${esc(n)} <strong>${esc(CF.fmt(v))}</strong></span>`; }).join('')}</div></div>`;

/* ---------- create / edit ---------- */
// A new event in a group starts from the group's latest event: same games, scoring, payouts, course and stakes.
function templateFor(gid) {
  const prev = events.filter(x => x.groupId === gid).sort((a, b) => (b.date || '').localeCompare(a.date || ''))[0];
  if (!prev) return null;
  const scoring = prev.scoring ? Object.assign({}, prev.scoring) : null;
  if (scoring) { delete scoring.tieOrder; delete scoring.skinsIn; }
  return { max: prev.max || '', games: prev.games || [], scoring, fee: prev.fee, notes: prev.notes, course: prev.course, time: prev.time, fromName: prev.name };
}
function renderForm(editId) {
  const gid0 = editId ? ((events.find(x => x.id === editId) || {}).groupId || '') : route().group || '';
  const e = editId ? events.find(x => x.id === editId) || {} : templateFor(gid0) || { max: '', games: ['cockfight'] };
  const gname = (groupsList.find(g => g.id === gid0) || {}).name;
  setHero(`<div class="txt"><h1>${editId ? 'Edit event' : 'Create an event'}</h1><p>${!editId && e.fromName ? `Settings are copied from ${esc(e.fromName)}. Change anything you like. ` : ''}You'll get a link to share as soon as you save.</p></div>`);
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
    ${store.groups && (groupsList.length || gid0) ? `<div><label for="f-group">Group</label><select id="f-group"><option value="">Not part of a group</option>${groupsList.map(g => `<option value="${esc(g.id)}"${g.id === gid0 ? ' selected' : ''}>${esc(g.name)}</option>`).join('')}${gid0 && !groupsList.some(g => g.id === gid0) ? `<option value="${esc(gid0)}" selected>${esc(gname || 'This group')}</option>` : ''}</select>
      <p class="note" style="margin:6px 0 0">Events in a group show on the group's page, and you can add every member with one click.</p></div>` : ''}
    <div><span id="glab" style="display:block;font-size:14px;color:var(--mute);font-weight:600;margin-bottom:6px">Games</span><div class="gpick" role="group" aria-labelledby="glab">${GAMES.map(([id, n]) => `<label><input type="checkbox" name="g" value="${id}"${(e.games || []).includes(id) ? ' checked' : ''}>${n}</label>`).join('')}</div></div>
    ${pointsForm(e)}
    <div><label for="f-fee">Entry and stakes</label><input type="text" id="f-fee" maxlength="80" placeholder="$20 skins buy-in, $5 Nassau" value="${esc(e.fee)}"></div>
    <div><label for="f-notes">Notes for players</label><textarea id="f-notes" maxlength="600" placeholder="Shotgun start, carts included, bring cash for the skins pot.">${esc(e.notes)}</textarea></div>
    <p class="err" id="ferr" role="alert"></p>
    <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn gold" type="submit" id="fsave">${editId ? 'Save changes' : 'Create event and get link'}</button><a class="btn" href="${editId ? '#e-' + esc(editId) : '#events'}">Cancel</a></div>
  </form></section></div>`;
  $('f-name').focus();
  document.querySelectorAll('input[name=g]').forEach(c => c.addEventListener('change', () => { $('ptsbox').hidden = !document.querySelector('input[name=g][value=cockfight]').checked; }));
  const showSkins = () => { $('grossopts').hidden = $('m-gbw').hidden = !$('g-gross').checked; $('netopts').hidden = $('m-nbw').hidden = !$('g-net').checked; };
  $('g-gross').onchange = $('g-net').onchange = showSkins; showSkins();
  const paySum = () => {
    const g = { team: true, individual: true, gross: { on: $('g-gross').checked }, net: { on: $('g-net').checked } };
    const r = readMoney(g, Number($('p-rounds').value) || 1);
    $('paysum').textContent = r.pct ? Object.entries(r.pct).map(([pot, v]) => `${Math.round(v * 100) / 100}% of the ${pot} pot is paid out.`).join(' ') : '';
  };
  $('payadd').onclick = () => { $('payrows').insertAdjacentHTML('beforeend', payRow({}, Number($('p-rounds').value) || 1)); $('payrows').lastElementChild.querySelector('select').focus(); };
  $('payrows').addEventListener('click', e => { const d = e.target.closest('[data-pdel]'); if (d) { d.closest('.payrow').remove(); paySum(); } });
  $('payrows').addEventListener('change', e => { if (e.target.dataset.pf === 'game') { const r = e.target.closest('.payrow'); r.querySelector('.pplace').classList.toggle('off', ['gross', 'net'].includes(e.target.value)); } paySum(); });
  $('payrows').addEventListener('input', paySum);
  $('p-rounds').onchange = () => { const R = Number($('p-rounds').value) || 1; document.querySelectorAll('[data-pf=scope]').forEach(sel => { const v = sel.value; sel.innerHTML = payWhen(v === 'all' && R === 1 ? 'r1' : Number(v.slice(1)) > R ? 'r' + R : v, R); }); };
  paySum();
  const TB_HELP = {
    split: 'Tied players or teams share the money for the places they cover.',
    cards: 'Compares +/− on holes 10–18, then 13–18, 16–18, then the 18th. For overall standings it uses the final round.',
    hardest: 'Compares +/− hole by hole, starting with stroke index 1. For overall standings it uses the final round.',
    lowhc: 'The lower playing handicap wins. For teams, the lower total.',
    highhc: 'The higher playing handicap wins. For teams, the higher total.',
    manual: 'After a playoff or a coin flip, you pick the winner on the event page. Until you do, the tied players split the money.'
  };
  const tbShow = () => { const m = $('tb-method').value; $('tb-thenw').hidden = m === 'split' || m === 'manual'; $('tb-help').textContent = TB_HELP[m] + ' Ties are only broken once everyone in them has finished. Skins don\u2019t use tiebreakers.'; };
  $('tb-method').onchange = tbShow; tbShow();
  const parTotal = () => { const v = [...document.querySelectorAll('[data-par]')].map(i => Number(i.value) || 0); const t = v.reduce((x, y) => x + y, 0); $('partotal').textContent = t ? `Par: out ${v.slice(0, 9).reduce((x, y) => x + y, 0)}, in ${v.slice(9).reduce((x, y) => x + y, 0)}, total ${t}` : ''; };
  document.querySelectorAll('[data-par]').forEach(i => i.addEventListener('input', parTotal)); parTotal();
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
      const sr = readSetup(); if (sr.msg) { fail(sr.msg, sr.focus); if (sr.el) sr.el.focus(); return; }
      if (pr.bad) return fail(pr.range ? `Points for ${pr.name} must be between ${CF.MIN} and ${CF.MAX}.` : `Enter the points for ${pr.name}.`, 'p-' + pr.bad);
    }
    const data = Object.assign({}, editId ? events.find(x => x.id === editId) : {}, {
      name, date, deadline, time: v('f-time'), course: v('f-course'), fee: v('f-fee'), notes: $('f-notes').value.trim(),
      max: Math.min(1000, Math.max(0, parseInt(v('f-max'), 10) || 0)), games: [...document.querySelectorAll('input[name=g]:checked')].map(x => x.value)
    });
    if (data.games.includes('cockfight')) data.scoring = Object.assign({}, data.scoring, { points: pr.points, tees: tr.tees }, readSetup().setup);
    if ($('f-group')) { data.groupWas = data.groupId || ''; data.groupId = $('f-group').value; }
    delete data.id; delete data.groupName; delete data.fromName; delete data.count;
    if (!editId) Object.assign(data, { status: 'open', createdBy: me, createdAt: new Date().toISOString() });
    $('fsave').disabled = true;
    const groupWas = data.groupWas; delete data.groupWas;
    try { const id = await store.saveEvent(editId || null, store.supa ? Object.assign({}, data, { groupWas }) : data); location.hash = 'e-' + id; }
    catch (e) { $('fsave').disabled = false; fail(e && e.code === 'quota_exceeded' ? 'Storage is full. Delete some old events and try again.' : 'Couldn’t save the event. Check your connection and try again.'); }
  });
}
function fail(msg, focusId) { $('ferr').textContent = msg; if (focusId) $(focusId).focus(); }

/* ---------- event page ---------- */
const renderCur = () => (route().v === 'score' ? renderScore() : renderEvent());
function openEvent(id) {
  if (cur.id === id) return renderCur();
  cur.unsubs.forEach(u => u());
  cur = { id, ev: undefined, players: [], unsubs: [], loaded: false };
  tb = null; lbTab = null;
  const timer = setTimeout(() => { if (!cur.loaded) { const n = $('evload'); if (n) n.textContent = 'Can’t reach this event yet. It will appear when the connection returns.'; } }, 10000);
  cur.unsubs.push(store.event(id, (ev, cache) => { cur.ev = ev; if (!cache) { cur.loaded = true; clearTimeout(timer); } if (route().id === id) renderCur(); }, () => { cur.loaded = true; clearTimeout(timer); cur.ev = cur.ev || null; renderCur(); }));
  cur.unsubs.push(store.players(id, ps => { cur.players = sortPlayers(ps).map(p => Object.assign({}, p, { cards: normCards(p.cards, p.strokes) })); if (route().id === id) renderCur(); }, () => {}));
  renderCur();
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
const teamFmt = t => [t.mode === 'best' ? 'best' : 'combined', t.mode === 'best' ? Math.max(1, Math.min(+t.count || 1, t.size)) : 0];
const sameTeams = (a, b) => JSON.stringify(a ? [a.size, !!a.tiers, a.list, teamFmt(a)] : null) === JSON.stringify(b ? [b.size, !!b.tiers, b.list, teamFmt(b)] : null);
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
  if (!tb || !tb.dirty) tb = st ? { size: st.size, tiers: !!st.tiers, list: cleanList(st.list, field), mode: st.mode || 'combined', count: st.count || 1, dirty: false }
    : { size: tb ? tb.size : 4, tiers: tb ? tb.tiers : true, list: [], mode: tb ? tb.mode : 'combined', count: tb ? tb.count : 1, dirty: false };
  else tb.list = cleanList(tb.list, field);
  tb.count = Math.max(1, Math.min(tb.count || 1, tb.size));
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
    ${isCF(ev) ? `<div class="tctl" style="margin-top:12px">
      <div style="width:auto"><label for="t-mode">Team score</label><select id="t-mode"><option value="combined"${tb.mode === 'best' ? '' : ' selected'}>Combined: every player's points count</option><option value="best"${tb.mode === 'best' ? ' selected' : ''}>Better ball: the best players on each hole count</option></select></div>
      ${tb.mode === 'best' && tb.size > 2 ? `<div style="width:auto"><label for="t-count">Counts on each hole</label><select id="t-count">${[...Array(tb.size)].map((_, i) => `<option value="${i + 1}"${tb.count === i + 1 ? ' selected' : ''}>Best ${i + 1} of ${tb.size}</option>`).join('')}</select></div>` : ''}
    </div>
    <p class="note">${tb.mode === 'best' ? `On each hole, the best ${tb.size > 2 ? tb.count : 1} score${(tb.size > 2 ? tb.count : 1) === 1 ? '' : 's'} on the team count. Each player's quota is spread evenly over 18 holes, so a player helps the team on a hole when they beat their share of quota there.` : 'The team score is every player’s points minus their quotas, added together.'}</p>` : ''}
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
  if ($('t-mode')) $('t-mode').onchange = e => { tb.mode = e.target.value; tb.dirty = true; redraw(); };
  if ($('t-count')) $('t-count').onchange = e => { tb.count = +e.target.value; tb.dirty = true; redraw(); };
  $('t-rand').onclick = () => { tb.list = randomTeams(field, tb.size, tb.tiers); tb.dirty = true; redraw(); };
  $('t-hand').onclick = () => {
    if (tb.list.flat().length && !confirm('Start over with empty teams? This clears the current teams.')) return;
    tb.list = Array.from({ length: teamCount(field.length, tb.size) }, () => []); tb.dirty = true; redraw();
  };
  $('t-save').onclick = async () => {
    $('t-save').disabled = true;
    try { await store.patchEvent(ev.id, { teams: { size: tb.size, tiers: tb.tiers, list: tb.list.filter(t => t.length), mode: teamFmt(tb)[0], count: tb.size > 2 ? teamFmt(tb)[1] || 1 : 1 } }); tb.dirty = false; tb.list = tb.list.filter(t => t.length); redraw(); }
    catch (e) { $('t-save').disabled = false; $('t-err').textContent = 'Couldn’t save the teams. Check your connection and try again.'; }
  };
  const c = $('t-clear'); if (c) c.onclick = async () => {
    if (!confirm('Clear all teams? Players will no longer see them.')) return;
    try { await store.patchEvent(ev.id, { teams: null }); tb = { size: tb.size, tiers: tb.tiers, list: [], mode: tb.mode, count: tb.count, dirty: false }; redraw(); }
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
  setHero(`${calBlock(ev.date)}<div class="txt">${ev.groupId && store.groups ? `<a class="grouplink" href="#g-${esc(ev.groupId)}">${esc(ev.groupName || 'Group')}</a>` : ''}<h1>${esc(ev.name)}</h1><p>${esc([fmtDay(ev.date, { weekday: 'long', month: 'long', day: 'numeric' }), fmtTime(ev.time) && 'first tee ' + fmtTime(ev.time), ev.course].filter(Boolean).join(' · '))}</p><div class="chips">${chips(ev.games)}</div></div>`);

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
    ${guestNote()}
    <form id="suf" novalidate>
      <div><label for="s-name">Name <span class="req">*</span></label><input type="text" id="s-name" maxlength="40" autocomplete="name" value="${!mine.length && profile ? esc(profile.name) : ''}"></div>
      <div class="cols"><div><label for="s-hcp">${isCF(ev) ? 'Handicap index' : 'Handicap'}</label><input type="number" id="s-hcp" step="0.1" min="-10" max="54" inputmode="decimal" value="${!mine.length && profile ? esc(profile.hcp) : ''}"></div>${tees.length > 1 ? `<div><label for="s-tee">Tees <span class="req">*</span></label>${teeSelect('s-tee', '')}</div>` : ''}</div>
      ${isCF(ev) ? '<p class="note" style="margin:-4px 0 0">For a plus handicap, put a minus sign: +2.0 is -2.</p>' : ''}
      <div><label for="s-note">Note for the organizer</label><input type="text" id="s-note" maxlength="100" placeholder="Pair me with Raj, need a cart…"></div>
      <p class="err" id="serr" role="alert"></p>
      <button class="btn gold" type="submit" id="ssave">${st === 'full' ? 'Join the waitlist' : 'Sign me up'}</button>
      ${st === 'closed' ? '<p class="note">Sign-ups are closed to players. As the organizer you can still add people.</p>' : ''}
    </form>`;

  const row = p => `<li><div><span class="nm">${esc(p.name)}</span>${!own && p.by && p.by === me ? '<span class="me">You</span>' : ''}<span class="sub">${esc([p.hcp !== '' && p.hcp != null ? (isCF(ev) ? 'Index ' : 'Handicap ') + (+p.hcp < 0 ? '+' + -p.hcp : p.hcp) : '', p.teeObj && tees.length > 1 && !own ? p.teeObj.name + ' tees' : '', p.ch != null ? 'Course hcp ' + p.ch : '', p.ch != null && p.ph !== p.ch ? 'Playing hcp ' + p.ph : '', p.note].filter(Boolean).join(' · '))}</span>${p.quota != null ? `<span class="quota">Quota ${p.quota}</span>` : isCF(ev) && tees.length ? `<span class="sub">${p.hcp === '' || p.hcp == null ? 'Needs a handicap index for a quota' : 'Needs tees for a quota'}</span>` : ''}${own && tees.length > 1 ? `<span class="rowtee">${teeSelect('t-' + p.id, p.tee && tees.some(t => t.id === p.tee) ? p.tee : '', 'Tees for ' + p.name).replace('<select ', `<select data-tee="${esc(p.id)}" class="mv" `)}</span>` : ''}</div>
    ${own || (p.by && p.by === me) ? `<button class="btn sm" data-rm="${esc(p.id)}" aria-label="Remove ${esc(p.name)}">Remove</button>` : '<span></span>'}</li>`;

  const orgHtml = own ? `<section class="card full"><h2>Organizer tools</h2>
      <label for="sharelink">Share this link with your players</label>
      <div class="share"><input id="sharelink" readonly value="${esc(shareUrl(ev.id))}"><button class="btn pri" data-copy="${esc(ev.id)}" data-label="Copy link">Copy link</button></div>
      ${isCF(ev) ? `<div class="livebox">
        <div><b>Live scoring is ${ev.live ? 'on' : 'off'}</b><span class="note" style="display:block;margin:2px 0 0">${ev.live ? 'Anyone with the scoring link can enter scores. Turn it off when the round is done to lock the scores.' : 'Turn it on when play starts, then send the scoring link to each group. You can always enter scores yourself.'}</span></div>
        <div class="btnrow" style="margin-top:0">
          <button class="btn ${ev.live ? '' : 'pri'}" id="livetog">${ev.live ? 'Turn off live scoring' : 'Turn on live scoring'}</button>
          <a class="btn gold" href="#score-${esc(ev.id)}">Enter scores</a>
        </div>
        ${ev.live && (ev.scoreKey || !store.supa) ? `<label for="scorelink" style="margin-top:10px">Scoring link for groups (only send it to players)</label>
          <div class="share"><input id="scorelink" readonly value="${esc(scoreUrl(ev.id, ev.scoreKey))}"><button class="btn pri" id="copyscore" data-label="Copy scoring link">Copy scoring link</button></div>` : ''}
      </div>` : ''}
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
        <button class="btn" id="toggle">${ev.status === 'closed' ? 'Reopen sign-ups' : 'Close sign-ups'}</button>
        <a class="btn" href="#edit-${esc(ev.id)}">Edit details</a>
        <button class="btn" id="copylist" data-label="Copy player list">Copy player list</button>
        ${ev.groupId && store.addGroupToEvent ? `<button class="btn" id="addgroup">Add everyone from ${esc(ev.groupName || 'the group')}</button>` : ''}
        <button class="btn" id="delev">Delete event</button><span id="confirm"></span>
      </div>
      <p class="note" id="addgroupmsg" role="status" style="margin:8px 0 0"></p>
    </section>` : '';

  $('view').innerHTML = `<div class="wrap two">
    <section class="card full">${statusPill(ev, ps.length)}<div style="margin-top:12px">${meter(inList.length, max)}</div>
      <div class="facts">${ev.fee ? `<div><b>Entry and stakes</b><span>${esc(ev.fee)}</span></div>` : ''}${ev.deadline ? `<div><b>Sign-ups close</b><span>${esc(fmtDay(ev.deadline))}</span></div>` : ''}${ev.time ? `<div><b>First tee</b><span>${esc(fmtTime(ev.time))}</span></div>` : ''}</div>
      ${(ev.games || []).includes('cockfight') ? pointsView(ev) : ''}
      ${ev.notes ? `<p class="notes">${esc(ev.notes)}</p>` : ''}</section>
    ${isCF(ev) ? leaderboard(ev, inList, own) : ''}
    ${isCF(ev) ? moneyCard(ev, inList, own) : ''}
    ${own ? '' : teamsView(ev, inList)}
    <section class="card">${formHtml}</section>
    <section class="card"><h2>Who's playing</h2>${inList.length ? `<ol class="plist">${inList.map(row).join('')}</ol>` : '<div class="empty">Nobody yet. Be the first.</div>'}
      ${wait.length ? `<h3 style="margin-top:18px">Waitlist</h3><ol class="plist">${wait.map(row).join('')}</ol>` : ''}</section>
    ${own ? teamBuilder(ev, inList) : ''}
    ${own && isCF(ev) ? skinsEntries(ev, inList) : ''}
    ${orgHtml}
  </div>`;
  bindEvent(ev);
  bindTeams(ev, inList);
  bindCockfight(ev);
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
    try {
      await store.addPlayer(ev.id, { name, hcp: hv === '' ? '' : +hv, note: $('s-note').value.trim(), tee, by: me, at: new Date().toISOString() });
      rememberMe(own, name, hv);
      if (own && $('s-name')) { $('s-name').value = ''; $('s-hcp').value = ''; $('s-note').value = ''; if ($('s-tee')) $('s-tee').value = ''; $('ssave').disabled = false; $('s-name').focus(); } }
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
  const ag = $('addgroup'); if (ag) ag.onclick = async () => {
    ag.disabled = true;
    try { const n = await store.addGroupToEvent(ev.id); $('addgroupmsg').textContent = n ? `Added ${n} player${n === 1 ? '' : 's'} from the group.` : 'Everyone in the group is already on the list.'; }
    catch (e) { $('addgroupmsg').textContent = 'Couldn’t add the group. Check your connection and try again.'; }
    ag.disabled = false;
  };
  const lt = $('livetog'); if (lt) lt.onclick = () => { lt.disabled = true; store.patchEvent(ev.id, { live: !ev.live }).catch(() => { lt.disabled = false; }); };
  const cs = $('copyscore'); if (cs) cs.onclick = () => copy(scoreUrl(ev.id, ev.scoreKey), cs);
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

/* ---------- Cock Fight: leaderboard and scoring ---------- */
const fmtDiff = d => (d == null ? '–' : d === 0 ? 'E' : (d > 0 ? '+' : '−') + Math.abs(d));
const diffCls = d => (d > 0 ? 'up' : d < 0 ? 'down' : '');
const thruText = n => (n >= 18 ? 'F' : n ? String(n) : '–');
function positions(rows) {   // "T2" for ties
  if (rows.some(r => 'pos' in r)) return rows.map(r => (r.pos == null ? '' : (r.tie ? 'T' : '') + r.pos));
  return rows.map((r, i) => { const same = rows.filter(x => x.diff === r.diff && x.thru !== 0).length > 1; const first = rows.findIndex(x => x.diff === r.diff); return r.diff == null || r.thru === 0 ? '' : (same ? 'T' : '') + (first + 1); });
}
function resultsFor(ev, field) {
  const st = savedTeams(ev);
  const teams = st ? { list: cleanList(st.list, field).filter(t => t.length), mode: st.mode, count: st.size > 2 ? st.count : 1 } : null;
  return CF.eventResults(setupOf(ev), field.map(p => ({ id: p.id, name: p.name, ch: p.ch, cards: p.cards })), teams);
}
const anyScores = field => field.some(p => (p.cards || []).some(c => (c || []).some(v => v)));
const usd = v => '$' + (Math.round(v * 100) / 100).toLocaleString(undefined, { minimumFractionDigits: Number.isInteger(Math.round(v * 100) / 100) ? 0 : 2, maximumFractionDigits: 2 });
let lbTab = null;   // which round the leaderboard shows ('r1'.. or 'all')

function teamTable(rows, nm, label) {
  const pos = positions(rows);
  return `<h3 class="lbh">Teams <small>${esc(label)}</small></h3><div class="lbwrap"><table class="lb"><thead><tr><th>Pos</th><th>Team</th><th>Thru</th><th>Pts</th><th>Quota</th><th>+/−</th></tr></thead><tbody>
    ${rows.map((t, i) => `<tr><td>${pos[i]}</td><td><b>Team ${t.n}</b><span class="lbsub">${t.ids.map(nm).join(', ')}${t.tb && !t.tie ? ` · tiebreak: ${esc(t.tb)}` : ''}</span></td><td>${thruText(t.thru)}</td><td>${t.thru ? t.total ?? '–' : '–'}</td><td>${t.quota ?? '–'}</td><td class="df ${t.thru ? diffCls(t.diff) : ''}">${t.thru ? fmtDiff(t.diff) : '–'}</td></tr>`).join('')}</tbody></table></div>`;
}
function indTable(rows) {
  const pos = positions(rows);
  return `<h3 class="lbh">Individual</h3><div class="lbwrap"><table class="lb"><thead><tr><th>Pos</th><th>Player</th><th>Thru</th><th>Pts</th><th>Quota</th><th>+/−</th></tr></thead><tbody>
    ${rows.map((p, i) => `<tr><td>${pos[i]}</td><td><b>${esc(p.name)}</b>${p.tb && !p.tie ? `<span class="lbsub">Tiebreak: ${esc(p.tb)}</span>` : ''}</td><td>${thruText(p.thru)}</td><td>${p.total}</td><td>${p.quota}</td><td class="df ${diffCls(p.diff)}">${fmtDiff(p.diff)}</td></tr>`).join('')}</tbody></table></div>`;
}
function skinsBlock(name, games, nm, carry) {
  if (!games.length) return '';
  if (games.some(g => !g.ready)) return `<h3 class="lbh">${name}</h3><p class="note" style="margin-top:0">${games.some(g => g.why === 'teams') ? 'Team skins start once the organizer builds teams.' : 'Net skins need the stroke index for each hole.'}</p>`;
  const tnm = nm; nm = id => (/^team-\d+$/.test(id) ? `Team ${id.slice(5)}` : tnm(id));
  const count = {}; games.forEach(g => Object.entries(g.won).forEach(([id, n]) => { count[id] = (count[id] || 0) + n; }));
  const won = games.length === 1 ? games[0].holes.filter(h => h.winner) : [];
  const carrying = games.length === 1 ? games[0].carry : 0;
  return `<h3 class="lbh">${name} <small>${carry ? 'Ties carry over' : 'No carry-overs'}</small></h3>
    ${Object.keys(count).length ? `<div class="ptschips">${Object.entries(count).sort((a, b) => b[1] - a[1]).map(([id, n]) => `<span class="ptchip">${nm(id)} <strong>${n}</strong></span>`).join('')}</div>` : '<p class="note" style="margin-top:0">No skins won yet.</p>'}
    ${won.length ? `<p class="note">${won.map(h => `Hole ${h.hole}: ${nm(h.winner)}${h.value > 1 ? ` (${h.value} skins)` : ''}`).join(' · ')}</p>` : ''}
    ${carrying ? `<p class="note">${carrying} skin${carrying === 1 ? '' : 's'} carrying over.</p>` : ''}`;
}
function leaderboard(ev, field, own) {
  const g = gamesOf(ev), can = store.supa ? ev.canScore : own || ev.live, scored = anyScores(field);
  const enter = can ? `<a class="btn gold sm" href="#score-${esc(ev.id)}">Enter scores</a>` : '';
  if (!scored) return ev.live || own ? `<section class="card full"><div class="lbhead"><h2>Leaderboard</h2>${enter}</div><div class="empty">No scores yet.${ev.live ? ' They show up here as groups enter them.' : ''}</div></section>` : '';
  const RES = resultsFor(ev, field), R = RES.R, byId = Object.fromEntries(field.map(p => [p.id, p])), nm = id => esc(byId[id] ? byId[id].name : '?');
  const started = RES.rounds.map(r => r.players.some(p => p.thru));
  if (!lbTab || (lbTab !== 'all' && Number(lbTab.slice(1)) > R) || (lbTab === 'all' && R === 1)) lbTab = R > 1 && started.filter(Boolean).length > 1 ? 'all' : 'r' + (Math.max(0, started.lastIndexOf(true)) + 1);
  const tabs = R > 1 ? `<div class="seg lbtabs" role="group" aria-label="Round">${RES.rounds.map((_, i) => `<button class="btn sm ${lbTab === 'r' + (i + 1) ? 'pri' : ''}" data-lbtab="r${i + 1}" aria-pressed="${lbTab === 'r' + (i + 1)}">Round ${i + 1}</button>`).join('')}<button class="btn sm ${lbTab === 'all' ? 'pri' : ''}" data-lbtab="all" aria-pressed="${lbTab === 'all'}">Overall</button></div>` : '';
  const st = savedTeams(ev), fmtTxt = st && st.mode === 'best' ? `Better ball, best ${st.size > 2 ? st.count : 1} of ${st.size}` : 'Combined';
  const view = lbTab === 'all' ? RES.overall : RES.rounds[Number(lbTab.slice(1)) - 1];
  const skinGames = type => (lbTab === 'all' ? RES.rounds : [view]).map(r => r.skins[type]).filter(Boolean);
  let html = '';
  if (g.team && view.team.length) html += teamTable(view.team, nm, fmtTxt);
  if (g.individual && view.individual.length) html += indTable(view.individual);
  const modeTxt = k => (g[k].mode === 'individual' ? '' : ' · ' + CF.SKIN_MODES[g[k].mode].toLowerCase());
  if (g.gross.on) html += skinsBlock('Gross skins' + modeTxt('gross') + (lbTab === 'all' ? ', all rounds' : ''), skinGames('gross'), nm, g.gross.carry);
  if (g.net.on) html += skinsBlock('Net skins' + modeTxt('net') + (lbTab === 'all' ? ', all rounds' : ''), skinGames('net'), nm, g.net.carry);
  if (g.gross.on || g.net.on) html += '<p class="note">Skins count the scores entered so far, so they can change until every group finishes.</p>';
  if (!RES.rounds[0].hasPar) html += `<p class="err" style="margin-top:12px">Points can't be counted until the organizer enters the par for each hole.</p>`;
  return `<section class="card full" id="lbcard"><div class="lbhead"><h2>Leaderboard</h2>${enter}</div>${tabs}
    ${html || '<p class="note">Scores are in. Turn on team or individual quota or skins in the event settings to see standings.</p>'}
    <p class="note">+/− is points minus quota. During a round it counts quota only for the holes played (quota ÷ 18 per hole). Ties: ${esc(tbText(ev).toLowerCase())}.</p></section>`;
}

// Who owes what: pots, payouts (as things stand) and each player's net.
function moneyCard(ev, field, own) {
  const m = moneyOf(ev), lines = Array.isArray(m.lines) ? m.lines : [];
  if (!m.buyin && !m.grossBuyin && !m.netBuyin && !lines.length) return '';
  const RES = resultsFor(ev, field), PAY = CF.payouts(setupOf(ev), field, RES), g = gamesOf(ev);
  const nm = id => esc((field.find(p => p.id === id) || {}).name || '?');
  const potName = { main: 'Main pot', gross: 'Gross skins pot', net: 'Net skins pot' };
  const entrants = type => field.filter(p => CF.inSkins(setupOf(ev), p.id, type)).length;
  const potRow = x => `<span class="ptchip">${potName[x.pot]} <strong>${usd(x.size)}</strong>${x.pot === 'main' ? ` · ${field.length} × ${usd(m.buyin || 0)}` : ` · ${entrants(x.pot)} × ${usd(x.pot === 'gross' ? m.grossBuyin : m.netBuyin)}`}</span>`;
  const warn = PAY.potUse.filter(x => x.allocated > x.size + 0.005).map(x => `${potName[x.pot]}: ${usd(x.allocated)} is set to be paid out but only ${usd(x.size)} is in it.`)
    .concat(PAY.potUse.filter(x => x.size && x.allocated < x.size - 0.005).map(x => `${potName[x.pot]}: ${usd(x.size - x.allocated)} isn't assigned to any payout.`));
  const groups = PAY.groups.map(gr => `<div class="paygrp"><b>${esc(gr.label)}</b> <span class="note" style="margin:0">${usd(gr.total)}${gr.perSkin ? ` · ${usd(gr.perSkin)} a skin` : ''}</span>
      ${gr.rows.length ? `<ul>${gr.rows.map(r => `<li>${r.place ? `<span class="pl">${r.place}</span>` : ''}${r.team ? `Team ${r.team} <span class="lbsub" style="display:inline">(${r.ids.map(nm).join(', ')})</span>` : nm(r.ids[0])}${r.what ? ` · ${r.what}` : ''}${r.tb ? ` <span class="lbsub" style="display:inline">(tiebreak: ${esc(r.tb)})</span>` : ''}<b>${usd(r.amount)}</b></li>`).join('')}</ul>` : '<p class="note" style="margin:4px 0 0">Nobody yet.</p>'}</div>`).join('');
  const people = field.filter(p => PAY.byPlayer[p.id]).map(p => ({ p, x: PAY.byPlayer[p.id] })).sort((a, b) => b.x.net - a.x.net || a.p.name.localeCompare(b.p.name));
  return `<section class="card full"><h2>Money</h2>
    <p class="note" style="margin:-6px 0 12px">The app keeps track of who owes what. Money changes hands outside the app.${anyScores(field) ? ' Payouts below are as things stand and change until scoring is done.' : ''}</p>
    <div class="ptschips">${PAY.potUse.map(potRow).join('')}</div>
    ${own && warn.length ? `<p class="err" style="margin-top:10px">${warn.map(esc).join(' ')}</p>` : ''}
    ${groups ? `<div class="paygrid">${groups}</div>` : ''}
    ${PAY.unclaimed > 0.005 && anyScores(field) ? `<p class="note">${usd(PAY.unclaimed)} not won yet.</p>` : ''}
    ${own ? tieSettle(ev, PAY, nm) : ''}
    <h3 class="lbh">Each player</h3><div class="lbwrap"><table class="lb lbm"><thead><tr><th>Player</th><th>Paid in</th><th>Won</th><th>Net</th></tr></thead><tbody>
      ${people.map(({ p, x }) => `<tr><td><b>${esc(p.name)}</b>${g.gross.on || g.net.on ? `<span class="lbsub">${{ both: [g.gross.on && 'Gross skins', g.net.on && 'Net skins'].filter(Boolean).join(' + ') || 'No skins', gross: g.gross.on ? 'Gross skins' : 'No skins', net: g.net.on ? 'Net skins' : 'No skins', none: 'No skins' }[CF.skinsChoice(setupOf(ev), p.id)]}</span>` : ''}</td><td>${usd(x.paid)}</td><td>${usd(x.won)}</td><td class="df ${diffCls(x.net)}">${x.net > 0 ? '+' : x.net < 0 ? '−' : ''}${usd(Math.abs(x.net))}</td></tr>`).join('')}
    </tbody></table></div></section>`;
}

// Organizer: ties the tiebreaker leaves to them (after a playoff or a coin flip).
const ordinal = n => n + (n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th');
function tieSettle(ev, PAY, nm) {
  const picks = (ev.scoring && ev.scoring.tieOrder) || {}, any = Object.values(picks).some(v => v && v.length);
  if (!PAY.unsettled.length && !any) return '';
  const who = (u, i) => (u.key.startsWith('team|') ? `Team ${esc(u.ids[i])} (${u.members[i].map(nm).join(', ')})` : nm(u.ids[i]));
  return `<div class="tiebox"><h3 class="lbh">Ties to settle</h3>
    ${PAY.unsettled.length ? PAY.unsettled.map(u => `<div class="tierow"><label for="tie-${esc(u.key)}-${u.place}">${esc(u.label)}: tied for ${ordinal(u.place)} (${usd(u.amount)}). Who won the playoff?</label>
      <select id="tie-${esc(u.key)}-${u.place}" data-tiepick="${esc(u.key)}" data-ids="${esc(JSON.stringify(u.ids))}" style="width:auto"><option value="">Pick the winner</option>${u.ids.map((id, i) => `<option value="${esc(id)}">${who(u, i)}</option>`).join('')}</select></div>`).join('')
      : '<p class="note" style="margin:0">Every tie is settled.</p>'}
    <p class="note" style="margin:8px 0 0">${PAY.unsettled.length ? 'Until you pick, tied players split the money.' : ''}${any ? ' <button type="button" class="linkbtn" id="tiereset">Undo all tie decisions</button>' : ''}</p>
    <p class="err" id="tieerr" role="alert"></p></div>`;
}

// Organizer: who is in gross skins, net skins, both or neither.
function skinsEntries(ev, field) {
  const g = gamesOf(ev); if (!g.gross.on && !g.net.on) return '';
  const setup = setupOf(ev);
  const opts = [g.gross.on && g.net.on && ['both', 'Gross and net'], g.gross.on && ['gross', 'Gross only'], g.net.on && ['net', 'Net only'], ['none', 'Not in skins']].filter(Boolean);
  const val = id => { const c = CF.skinsChoice(setup, id); return opts.some(o => o[0] === c) ? c : opts[0][0]; };
  const count = type => field.filter(p => CF.inSkins(setup, p.id, type)).length;
  return `<section class="card full"><h2>Skins entries</h2>
    <p class="note" style="margin:-6px 0 12px">Everyone is in every skins game until you change it. ${g.gross.on ? `${count('gross')} in gross skins. ` : ''}${g.net.on ? `${count('net')} in net skins.` : ''}</p>
    ${field.length ? `<div class="skgrid">${field.map(p => `<label class="skrow"><span>${esc(p.name)}</span><select data-skin="${esc(p.id)}" class="mv" style="width:auto">${opts.map(([k, n]) => `<option value="${k}"${val(p.id) === k ? ' selected' : ''}>${n}</option>`).join('')}</select></label>`).join('')}</div>` : '<p class="note">Nobody has signed up yet.</p>'}
    <p class="err" id="skerr" role="alert"></p></section>`;
}
function bindCockfight(ev) {
  const saveTies = tieOrder => store.patchEvent(ev.id, { scoring: Object.assign({}, ev.scoring, { tieOrder }) }).catch(() => { if ($('tieerr')) $('tieerr').textContent = 'Couldn’t save that. Check your connection and try again.'; });
  document.querySelectorAll('[data-tiepick]').forEach(sel => sel.onchange = () => {
    if (!sel.value) return;
    const key = sel.dataset.tiepick, ids = JSON.parse(sel.dataset.ids), all = Object.assign({}, ev.scoring && ev.scoring.tieOrder);
    all[key] = (all[key] || []).filter(x => !ids.includes(String(x))).concat([sel.value]);
    saveTies(all);
  });
  const tr = $('tiereset'); if (tr) tr.onclick = () => saveTies({});
  document.querySelectorAll('[data-lbtab]').forEach(b => b.onclick = () => { lbTab = b.dataset.lbtab; const y = window.scrollY; renderEvent(); window.scrollTo(0, y); });
  document.querySelectorAll('[data-skin]').forEach(sel => sel.onchange = () => {
    const skinsIn = Object.assign({}, ev.scoring && ev.scoring.skinsIn, { [sel.dataset.skin]: sel.value });
    store.patchEvent(ev.id, { scoring: Object.assign({}, ev.scoring, { skinsIn }) }).catch(() => { if ($('skerr')) $('skerr').textContent = 'Couldn’t save that. Check your connection and try again.'; });
  });
}

// Scoring page state: which players, which hole, and hole-by-hole or full card.
let sc = { id: null, group: '', hole: 1, round: 1, mode: '', pick: [] };
const SG = 'cf.score.group';
function scoreGroups(ev, field) {
  const st = savedTeams(ev), out = [];
  if (st) cleanList(st.list, field).forEach((t, i) => { if (t.length) out.push({ id: 't' + i, name: 'Team ' + (i + 1), ids: t }); });
  return out;
}
function renderScore() {
  const ev = cur.ev;
  if (!ev) return renderEvent();
  const own = store.supa ? !!ev.isOwner : organizer;
  const can = store.supa ? ev.canScore : own || ev.live;
  const field = withQuota(ev, max0(ev, cur.players));
  setHero(`<div class="txt"><h1>Scores</h1><p>${esc(ev.name)} · <a href="#e-${esc(ev.id)}" style="color:#fff">Back to the event</a></p></div>`);
  const wrap = h => { $('view').innerHTML = `<div class="wrap">${h}</div>`; };
  if (!isCF(ev)) return wrap('<section class="card"><p>Scoring is for Cock Fight events.</p></section>');
  if (!can) return wrap(`<section class="card"><h2>${ev.live ? 'Use your scoring link' : 'Live scoring is off'}</h2><p>${ev.live ? 'Open the scoring link your organizer sent to your group to enter scores.' : 'The organizer turns on live scoring when play starts. You can follow the leaderboard on the event page.'}</p><a class="btn" href="#e-${esc(ev.id)}">See the leaderboard</a></section>`);
  if (!field.length) return wrap('<section class="card"><p>Nobody has signed up yet.</p></section>');

  if (sc.id !== ev.id) {
    let saved = {}; try { saved = JSON.parse(localStorage.getItem(SG) || '{}')[ev.id] || {}; } catch (e) {}
    sc = { id: ev.id, group: saved.group || '', hole: saved.hole || 1, round: saved.round || 1, mode: own ? 'card' : 'hole', pick: saved.pick || [] };
  }
  const groups = scoreGroups(ev, field);
  if (!sc.group || (sc.group[0] === 't' && !groups.some(g => g.id === sc.group))) sc.group = own ? 'all' : groups.length ? groups[0].id : 'pick';
  const remember = () => { try { const all = JSON.parse(localStorage.getItem(SG) || '{}'); all[ev.id] = { group: sc.group, hole: sc.hole, round: sc.round, pick: sc.pick }; localStorage.setItem(SG, JSON.stringify(all)); } catch (e) {} };
  const grp = groups.find(g => g.id === sc.group);
  const ids = sc.group === 'all' ? field.map(p => p.id) : grp ? grp.ids : sc.pick.filter(id => field.some(p => p.id === id));
  const byId = Object.fromEntries(field.map(p => [p.id, p]));
  const ps = ids.map(id => byId[id]).filter(Boolean);
  const R = roundsOf(ev); sc.round = Math.min(Math.max(1, sc.round || 1), R);
  field.forEach(p => { p.strokes = p.cards[sc.round - 1]; });   // the card for the round being scored
  const RES = resultsFor(ev, field), S = RES.rounds[sc.round - 1], setup = setupOf(ev), par = setup.par, si = setup.si;
  const mode = sc.mode;

  const picker = `<div class="tctl">
      <div style="width:auto;min-width:220px"><label for="sc-group">Scoring for</label><select id="sc-group">
        ${groups.map(g => `<option value="${g.id}"${sc.group === g.id ? ' selected' : ''}>${esc(g.name)}: ${g.ids.map(id => esc(byId[id].name)).join(', ')}</option>`).join('')}
        <option value="pick"${sc.group === 'pick' ? ' selected' : ''}>Pick players…</option>
        <option value="all"${sc.group === 'all' ? ' selected' : ''}>Everyone (${field.length})</option>
      </select></div>
      ${R > 1 ? `<div style="width:auto"><label for="sc-round">Round</label><select id="sc-round">${[...Array(R)].map((_, i) => `<option value="${i + 1}"${sc.round === i + 1 ? ' selected' : ''}>Round ${i + 1}</option>`).join('')}</select></div>` : ''}
      <div class="seg" role="group" aria-label="View"><button class="btn sm ${mode === 'hole' ? 'pri' : ''}" data-mode="hole" aria-pressed="${mode === 'hole'}">Hole by hole</button><button class="btn sm ${mode === 'card' ? 'pri' : ''}" data-mode="card" aria-pressed="${mode === 'card'}">Full card</button></div>
    </div>
    ${sc.group === 'pick' ? `<div class="pickgrid">${field.slice().sort((a, b) => a.name.localeCompare(b.name)).map(p => `<label class="tchk"><input type="checkbox" data-pick="${esc(p.id)}"${sc.pick.includes(p.id) ? ' checked' : ''}> ${esc(p.name)}</label>`).join('')}</div>` : ''}
    ${S.hasPar ? '' : `<p class="err" style="margin-top:12px">The par for each hole isn't set yet, so points can't be counted. Scores you enter are still saved.${own ? ` <a href="#edit-${esc(ev.id)}">Enter the pars</a>` : ''}</p>`}
    <p class="err" id="sc-err" role="alert"></p>`;

  let body = '';
  if (!ps.length) body = '<p class="note">Pick the players you’re scoring for.</p>';
  else if (mode === 'hole') {
    const h = sc.hole - 1, hp = par[h];
    const done = n => ps.every(p => p.strokes && p.strokes[n]);
    body = `<div class="holestrip" role="group" aria-label="Holes">${[...Array(18)].map((_, n) => `<button class="hb${n === h ? ' on' : ''}${done(n) ? ' done' : ''}" data-hole="${n + 1}" aria-label="Hole ${n + 1}${done(n) ? ', scored' : ''}"${n === h ? ' aria-current="true"' : ''}>${n + 1}</button>`).join('')}</div>
      <div class="holehead"><h2>Hole ${h + 1}</h2><span>${hp ? 'Par ' + hp : 'Par not set'}${si.length ? ' · SI ' + si[h] : ''}</span></div>
      <ol class="srows">${ps.map(p => {
        const v = p.strokes && p.strokes[h], r = S.byId[p.id], res = v && hp ? CF.result(v, hp) : null;
        const resName = res ? CF.RESULTS.find(x => x[0] === res)[1] : '';
        return `<li><div class="sname"><b>${esc(p.name)}</b><span class="lbsub">${r.quota != null ? `Quota ${r.quota} · ${r.total} pts · <span class="df ${diffCls(r.diff)}">${fmtDiff(r.diff)}</span>` : 'No quota (needs handicap and tees)'}</span></div>
          <div class="step"><button class="btn" data-st="${esc(p.id)}" data-d="-1" aria-label="${esc(p.name)} one less">−</button><output aria-live="polite">${v || '–'}</output><button class="btn" data-st="${esc(p.id)}" data-d="1" aria-label="${esc(p.name)} one more">+</button></div>
          <span class="res">${res ? `${esc(resName)} · <b>${r.hp[h]} pt${r.hp[h] === 1 ? '' : 's'}</b>` : ''}</span>
          ${v ? `<button class="linkbtn clr" data-clr="${esc(p.id)}" aria-label="Clear ${esc(p.name)}'s score">Clear</button>` : '<span></span>'}</li>`;
      }).join('')}</ol>
      <div class="btnrow"><button class="btn" data-hole="${Math.max(1, sc.hole - 1)}"${sc.hole === 1 ? ' disabled' : ''}>Previous hole</button><button class="btn pri" data-hole="${Math.min(18, sc.hole + 1)}"${sc.hole === 18 ? ' disabled' : ''}>Next hole</button></div>`;
  } else {
    const head = `<tr><th class="sticky">Player</th>${[...Array(18)].map((_, n) => `<th>${n + 1}</th>`).join('')}<th>Pts</th><th>Quota</th><th>+/−</th></tr>
      <tr class="parrow"><th class="sticky">Par</th>${[...Array(18)].map((_, n) => `<td>${par[n] || ''}</td>`).join('')}<td></td><td></td><td></td></tr>`;
    body = `<div class="cardwrap"><table class="scard"><thead>${head}</thead><tbody>${ps.map(p => {
      const r = S.byId[p.id];
      return `<tr><th class="sticky">${esc(p.name)}</th>${[...Array(18)].map((_, n) => { const v = p.strokes && p.strokes[n]; const res = v && par[n] ? CF.result(v, par[n]) : ''; return `<td class="${res}"><input type="number" min="1" max="20" inputmode="numeric" id="c-${esc(p.id)}-${n}" data-cell="${esc(p.id)}" data-h="${n + 1}" data-r="${sc.round}" data-orig="${v || ''}" aria-label="${esc(p.name)}, hole ${n + 1}" value="${v || ''}"></td>`; }).join('')}
        <td><b>${r.thru ? r.total : '–'}</b></td><td>${r.quota ?? '–'}</td><td class="df ${diffCls(r.diff)}">${r.thru ? fmtDiff(r.diff) : '–'}</td></tr>`;
    }).join('')}</tbody></table></div>
    <p class="note">Type a score and press Tab or Enter to save it. Clear a box to remove a score.</p>`;
  }

  // keep what someone is typing in the full card when fresh scores arrive
  // Only for the same round: put the cursor back, and keep anything typed but not saved yet.
  const a = document.activeElement, keep = a && a.dataset && a.dataset.cell && a.dataset.r === String(sc.round) ? { id: a.id, value: a.value, typed: a.value.trim() !== a.dataset.orig } : null;
  wrap(`<section class="card">${picker}${body}</section>`);
  if (keep && $(keep.id)) { const el = $(keep.id); if (keep.typed) el.value = keep.value; el.focus(); }

  const save = async (pid, hole, v, round = sc.round) => {
    const p = cur.players.find(x => x.id === pid) || byId[pid];
    const cards = p.cards.map(c => c.slice()); cards[round - 1][hole - 1] = v;
    const live = cur.players.find(x => x.id === pid); if (live) live.cards = cards;   // show it right away
    try { await store.setScore(ev.id, pid, round, hole, v, cards); }
    catch (e) {
      const m = e && e.code === 'not_allowed' ? 'Live scoring was turned off, so scores are locked. Ask the organizer.' : 'Couldn’t save that score. Check your connection and try again.';
      if ($('sc-err')) $('sc-err').textContent = m;
    }
  };
  $('sc-group').onchange = e => { sc.group = e.target.value; remember(); renderScore(); };
  if ($('sc-round')) $('sc-round').onchange = e => { sc.round = +e.target.value; sc.hole = 1; remember(); renderScore(); };
  document.querySelectorAll('[data-mode]').forEach(b => b.onclick = () => { sc.mode = b.dataset.mode; renderScore(); });
  document.querySelectorAll('[data-pick]').forEach(c => c.onchange = () => { sc.pick = [...document.querySelectorAll('[data-pick]:checked')].map(x => x.dataset.pick); remember(); renderScore(); });
  document.querySelectorAll('[data-hole]').forEach(b => b.onclick = () => { sc.hole = +b.dataset.hole; remember(); renderScore(); window.scrollTo(0, 0); });
  document.querySelectorAll('[data-st]').forEach(b => b.onclick = () => {
    const p = byId[b.dataset.st], h = sc.hole, cur0 = p.strokes && p.strokes[h - 1];
    let v = cur0 ? cur0 + Number(b.dataset.d) : (Number(par[h - 1]) || 4) + (Number(b.dataset.d) < 0 ? -1 : 0);
    v = Math.max(1, Math.min(20, v));
    save(p.id, h, v); renderScore();
  });
  document.querySelectorAll('[data-clr]').forEach(b => b.onclick = () => { save(b.dataset.clr, sc.hole, null); renderScore(); });
  // Read the score the moment it changes (the box may be redrawn before the save runs), then save and redraw just
  // after the change event, which fires while focus is leaving the box.
  // Saves on change, on leaving the box and on Enter: a box restored after a redraw doesn't report a change, and
  // anything that already matches the saved score is skipped.
  const commit = inp => {
    const raw = inp.value.trim(), pid = inp.dataset.cell, hole = +inp.dataset.h, round = sc.round;
    if (raw === inp.dataset.orig) return;   // this box wasn't changed (a box that was redrawn away can still report leaving)
    inp.dataset.orig = raw;
    setTimeout(() => {
      const v = raw === '' ? null : Math.round(Number(raw));
      if (v != null && !(v >= 1 && v <= 20)) { if ($('sc-err')) $('sc-err').textContent = 'Scores must be between 1 and 20.'; const el = $(`c-${pid}-${hole - 1}`); if (el) el.value = ''; return; }
      if ($('sc-err')) $('sc-err').textContent = '';
      const p = cur.players.find(x => x.id === pid); if (!p || (p.cards[round - 1][hole - 1] || null) === v) return;
      save(pid, hole, v, round);   // the round the score was typed in, even if someone has switched rounds since
      renderScore();
    }, 0);
  };
  document.querySelectorAll('[data-cell]').forEach(inp => {
    inp.onchange = () => commit(inp);
    inp.onblur = () => commit(inp);
    inp.onkeydown = e => { if (e.key === 'Enter') { e.preventDefault(); commit(inp); } };
  });
}
const max0 = (ev, ps) => { const m = +ev.max || 0; return m ? ps.slice(0, m) : ps; };

/* ---------- accounts ---------- */
// Shown above the sign-up form to players: sign in, or carry on as a guest.
function guestNote() {
  if (!store.supa) return '';
  if (signedIn) return `<p class="note" style="margin:-6px 0 12px">Signed in as ${esc(authEmail)}. Your sign-up is saved to your account.</p>`;
  return `<p class="note" style="margin:-6px 0 12px">Signing up as a guest. Have an account? <a href="#signin">Sign in</a> to keep your events and groups in one place.</p>`;
}
// A signed-in player's first sign-up fills in their account's name and handicap.
function rememberMe(own, name, hv) {
  if (own || !signedIn || !store.saveProfile || (profile && profile.name)) return;
  profile = { name, hcp: hv === '' ? '' : +hv };
  store.saveProfile(profile).catch(() => {});
}
function renderSignIn() {
  setHero('<div class="txt"><h1>Sign in</h1><p>One account for organizing and for playing.</p></div>');
  if (!store.supa) { $('view').innerHTML = '<div class="wrap"><section class="card"><p>Accounts work on the live site.</p></section></div>'; return; }
  if (signedIn) { $('view').innerHTML = `<div class="wrap"><section class="card"><p>You're signed in as ${esc(authEmail)}.</p><a class="btn" href="#events">Go to your groups and events</a></section></div>`; return; }
  $('view').innerHTML = `<div class="wrap">${signInCard()}</div>`; bindAuth();
}
function renderAccount() {
  setHero('<div class="txt"><h1>Your account</h1><p>Your name and handicap fill in sign-up forms for you.</p></div>');
  if (!store.supa || !signedIn) return renderSignIn();
  const p = profile || { name: '', hcp: '' };
  $('view').innerHTML = `<div class="wrap"><section class="card"><p class="note" style="margin-top:0">Signed in as ${esc(authEmail)}</p>
    <form id="accf" novalidate>
      <div class="cols"><div><label for="ac-name">Your name</label><input type="text" id="ac-name" maxlength="40" autocomplete="name" value="${esc(p.name)}"></div>
      <div><label for="ac-hcp">Handicap index</label><input type="number" id="ac-hcp" step="0.1" min="-10" max="54" inputmode="decimal" value="${esc(p.hcp)}"></div></div>
      <p class="note" style="margin:-4px 0 0">For a plus handicap, put a minus sign: +2.0 is -2. Changing it here doesn't change events you've already signed up for.</p>
      <p class="err" id="acerr" role="alert"></p>
      <div class="btnrow"><button class="btn gold" type="submit" id="acsave">Save</button><button type="button" class="btn" id="signout">Sign out</button></div>
    </form></section></div>`;
  bindAuth();
  $('accf').addEventListener('submit', async e => {
    e.preventDefault();
    const hv = $('ac-hcp').value.trim();
    if (hv !== '' && !(+hv >= -10 && +hv <= 54)) { $('acerr').textContent = 'Handicap index must be between -10 and 54.'; return; }
    const next = { name: $('ac-name').value.trim(), hcp: hv === '' ? '' : Math.round(+hv * 10) / 10 };
    $('acsave').disabled = true;
    try { await store.saveProfile(next); profile = next; $('acerr').className = 'ok'; $('acerr').textContent = 'Saved.'; }
    catch (err) { $('acerr').className = 'err'; $('acerr').textContent = 'Couldn’t save. Check your connection and try again.'; }
    $('acsave').disabled = false;
  });
}

/* ---------- groups: a roster and a series of events ---------- */
let curGroup = { id: null };
function openGroup(id) {
  if (curGroup.id === id) return renderGroup();
  if (curGroup.unsub) curGroup.unsub();
  curGroup = { id, g: undefined };
  curGroup.unsub = store.group ? store.group(id, g => { curGroup.g = g; if (route().v === 'group' && route().id === id) renderGroup(); }, () => { if (curGroup.g === undefined) { curGroup.g = null; renderGroup(); } }) : null;
  if (!store.group) curGroup.g = null;
  renderGroup();
}
function renderGroup() {
  const g = curGroup.g;
  if (g === undefined) { setHero('<div class="txt"><h1>Loading group…</h1></div>'); $('view').innerHTML = '<div class="wrap"><section class="card"><p class="note">Loading…</p></section></div>'; return; }
  if (g === null) {
    setHero('<div class="txt"><h1>Group not found</h1><p>The link may be wrong, or the organizer removed this group.</p></div>');
    $('view').innerHTML = '<div class="wrap"><section class="card"><a class="btn" href="#events">Go back</a></section></div>'; return;
  }
  const own = !!g.isOwner, t = today();
  const mine = own ? [] : g.members.filter(m => m.by && m.by === me);
  g.events.forEach(e => { counts[e.id] = e.count || 0; });
  const up = g.events.filter(e => !e.date || e.date >= t).sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.time || '').localeCompare(b.time || ''));
  const past = g.events.filter(e => e.date && e.date < t).sort((a, b) => b.date.localeCompare(a.date));
  setHero(`<div class="txt"><span class="grouplink">Group</span><h1>${esc(g.name)}</h1><p>${g.members.length} member${g.members.length === 1 ? '' : 's'} · ${g.events.length} event${g.events.length === 1 ? '' : 's'}</p></div>`);
  const hcpTxt = m => (m.hcp !== '' && m.hcp != null ? 'Index ' + (+m.hcp < 0 ? '+' + -m.hcp : m.hcp) : '');
  const joinHtml = own ? `<h2>Add a member</h2><p class="note" style="margin:-6px 0 12px">Add people who haven't joined themselves.</p>
      <form id="gjf" novalidate>
        <div><label for="gj-name">Name <span class="req">*</span></label><input type="text" id="gj-name" maxlength="40" autocomplete="off"></div>
        <div><label for="gj-hcp">Handicap index</label><input type="number" id="gj-hcp" step="0.1" min="-10" max="54" inputmode="decimal"></div>
        <p class="err" id="gjerr" role="alert"></p><button class="btn gold" type="submit" id="gjsave">Add member</button></form>`
    : mine.length ? `<h2>You're in this group</h2><p class="ok">You're a member as ${mine.map(m => esc(m.name)).join(', ')}.</p><p class="note">Sign up for each event from the schedule. The organizer may also add the whole group to an event.</p>`
    : g.status === 'closed' ? '<h2>Join this group</h2><p>This group isn’t taking new members. Ask the organizer to add you.</p>'
    : !canWrite ? '<h2>Join this group</h2><p>This preview can only show the group. Ask the organizer to add you.</p>'
    : `<h2>Join this group</h2>${guestNote().replace('Your sign-up is saved', 'Joining is saved').replace('Signing up as a guest', 'Joining as a guest')}
      <form id="gjf" novalidate>
        <div><label for="gj-name">Name <span class="req">*</span></label><input type="text" id="gj-name" maxlength="40" autocomplete="name" value="${profile ? esc(profile.name) : ''}"></div>
        <div><label for="gj-hcp">Handicap index</label><input type="number" id="gj-hcp" step="0.1" min="-10" max="54" inputmode="decimal" value="${profile ? esc(profile.hcp) : ''}"></div>
        <p class="note" style="margin:-4px 0 0">For a plus handicap, put a minus sign: +2.0 is -2.</p>
        <p class="err" id="gjerr" role="alert"></p><button class="btn gold" type="submit" id="gjsave">Join group</button></form>`;
  $('view').innerHTML = `<div class="wrap two">
    <section class="card full"><div class="lbhead"><h2>Schedule</h2>${own ? `<a class="btn gold sm" href="#new-${esc(g.id)}">Add an event</a>` : ''}</div>
      ${g.notes ? `<p class="notes" style="margin-top:0">${esc(g.notes)}</p>` : ''}
      ${up.length ? `<div class="elist">${up.map(evCard).join('')}</div>` : `<div class="empty">No upcoming events yet.${own ? ' Add one and it will show up here for everyone in the group.' : ''}</div>`}
      ${past.length ? `<details class="past"><summary>Past events (${past.length})</summary><div class="elist">${past.map(evCard).join('')}</div></details>` : ''}
      ${own && g.events.length ? '<p class="note">A new event copies the games, scoring, payouts and stakes from the group’s latest event.</p>' : ''}</section>
    <section class="card">${joinHtml}</section>
    <section class="card"><h2>Members</h2>${g.members.length ? `<ol class="plist">${g.members.map(m => `<li><div><span class="nm">${esc(m.name)}</span>${!own && m.by && m.by === me ? '<span class="me">You</span>' : ''}<span class="sub">${esc(hcpTxt(m))}</span></div>
      ${own || (m.by && m.by === me) ? `<button class="btn sm" data-rmm="${esc(m.id)}" aria-label="${own ? 'Remove ' + esc(m.name) : 'Leave the group'}">${own ? 'Remove' : 'Leave'}</button>` : '<span></span>'}</li>`).join('')}</ol>` : '<div class="empty">No members yet.</div>'}</section>
    ${own ? `<section class="card full"><h2>Organizer tools</h2>
      <label for="glink">Share this link so people can join the group and see its events</label>
      <div class="share"><input id="glink" readonly value="${esc(groupUrl(g.id))}"><button class="btn pri" data-gcopy="${esc(g.id)}" data-label="Copy group link">Copy group link</button></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
        <a class="btn" href="#editgroup-${esc(g.id)}">Edit group</a>
        <button class="btn" id="gtoggle">${g.status === 'closed' ? 'Let people join again' : 'Stop new members joining'}</button>
        <button class="btn" id="gdel">Delete group</button><span id="gconfirm"></span>
      </div></section>` : ''}
  </div>`;
  const f = $('gjf');
  if (f) f.addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('gj-name').value.trim(), hv = $('gj-hcp').value.trim();
    if (!name) { $('gjerr').textContent = 'Enter a name.'; $('gj-name').focus(); return; }
    if (g.members.some(m => m.name.toLowerCase() === name.toLowerCase())) { $('gjerr').textContent = name + ' is already in the group.'; return; }
    if (hv !== '' && !(+hv >= -10 && +hv <= 54)) { $('gjerr').textContent = 'Handicap index must be between -10 and 54.'; return; }
    $('gjsave').disabled = true;
    try {
      await store.joinGroup(g.id, { name, hcp: hv === '' ? '' : +hv, by: own ? null : me, at: new Date().toISOString() });
      rememberMe(own, name, hv);
      if (own && $('gj-name')) { $('gj-name').value = ''; $('gj-hcp').value = ''; $('gjsave').disabled = false; $('gj-name').focus(); }
    } catch (err) {
      $('gjsave').disabled = false;
      const c = err && err.code;
      $('gjerr').textContent = c === 'name_taken' ? name + ' is already in the group.' : c === 'group_closed' ? 'This group isn’t taking new members.' : c === 'group_not_found' ? 'This group no longer exists.' : 'Couldn’t save. Check your connection and try again.';
    }
  });
  const gt = $('gtoggle'); if (gt) gt.onclick = () => store.patchGroup(g.id, { status: g.status === 'closed' ? 'open' : 'closed' }).catch(() => {});
  const gd = $('gdel'); if (gd) gd.onclick = () => {
    $('gconfirm').innerHTML = '<span class="note" style="margin:0 6px">Delete this group? Its events stay, they just won’t be in a group.</span><button class="btn warn sm" id="gyes">Delete</button> <button class="btn sm" id="gno">Cancel</button>';
    $('gyes').focus();
    $('gyes').onclick = async () => { await store.deleteGroup(g.id); location.hash = 'events'; };
    $('gno').onclick = () => { $('gconfirm').innerHTML = ''; };
  };
}
function renderGroupForm(id) {
  const g = id ? groupsList.find(x => x.id === id) || (curGroup.id === id && curGroup.g) || null : {};
  setHero(`<div class="txt"><h1>${id ? 'Edit group' : 'Create a group'}</h1><p>A group keeps one roster and one link for a series of events: a weekly game, a league, a trip.</p></div>`);
  if (!organizer || !store.saveGroup) { $('view').innerHTML = store.supa ? `<div class="wrap">${signInCard()}</div>` : '<div class="wrap"><section class="card"><p>Only organizers can create groups.</p></section></div>'; bindAuth(); return; }
  if (id && !g) { $('view').innerHTML = groupsLoaded ? '<div class="wrap"><section class="card"><p>You can only edit groups you organize.</p></section></div>' : '<div class="wrap"><section class="card"><p class="note">Loading…</p></section></div>'; return; }
  $('view').innerHTML = `<div class="wrap"><section class="card"><form id="grf" novalidate>
    <div><label for="gr-name">Group name <span class="req">*</span></label><input type="text" id="gr-name" maxlength="60" placeholder="Tuesday Night Fight" value="${esc(g.name)}"></div>
    <div><label for="gr-notes">About the group</label><textarea id="gr-notes" maxlength="600" placeholder="Every Tuesday, first tee 4:30. Cock Fight with skins.">${esc(g.notes)}</textarea></div>
    <p class="err" id="grerr" role="alert"></p>
    <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn gold" type="submit" id="grsave">${id ? 'Save changes' : 'Create group and get link'}</button><a class="btn" href="${id ? '#g-' + esc(id) : '#events'}">Cancel</a></div>
  </form></section></div>`;
  $('gr-name').focus();
  $('grf').addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('gr-name').value.trim();
    if (!name) { $('grerr').textContent = 'Give the group a name.'; $('gr-name').focus(); return; }
    $('grsave').disabled = true;
    try { const gid = await store.saveGroup(id || null, { name, notes: $('gr-notes').value.trim() }); location.hash = 'g-' + gid; }
    catch (err) { $('grsave').disabled = false; $('grerr').textContent = 'Couldn’t save the group. If the database was just updated, try again in a minute. Otherwise check your connection.'; }
  });
}
document.addEventListener('click', e => {
  const c = e.target.closest('[data-gcopy]'); if (c) copy(groupUrl(c.dataset.gcopy), c);
  const r = e.target.closest('[data-rmm]'); if (r && curGroup.id) store.removeMember(curGroup.id, r.dataset.rmm).catch(() => {});
});

/* ---------- routing ---------- */
function route() {
  const h = location.hash.slice(1);
  if (h.startsWith('e-')) return { v: 'event', id: h.slice(2) };
  if (h.startsWith('edit-')) return { v: 'edit', id: h.slice(5) };
  if (h.startsWith('score-')) return { v: 'score', id: h.slice(6).split('.')[0], key: h.slice(6).split('.')[1] || '' };
  if (h === 'new') return { v: 'new' };
  if (h.startsWith('new-')) return { v: 'new', group: h.slice(4) };
  if (h.startsWith('g-')) return { v: 'group', id: h.slice(2) };
  if (h === 'newgroup') return { v: 'newgroup' };
  if (h.startsWith('editgroup-')) return { v: 'editgroup', id: h.slice(10) };
  if (h === 'account') return { v: 'account' };
  if (h === 'signin') return { v: 'signin' };
  return { v: 'list' };
}
function show() {
  if (!store) return;
  const r = route();
  $('newbtn').hidden = !organizer || r.v === 'new';
  const ab = $('acctbtn');
  if (ab) { ab.hidden = !store.supa || r.v === 'account' || r.v === 'signin'; ab.textContent = signedIn ? 'Account' : 'Sign in'; ab.href = signedIn ? '#account' : '#signin'; }
  if (r.v !== 'signin') { try { sessionStorage.setItem('cf.after.pending', location.hash.slice(1)); } catch (e) {} }
  if (r.v !== 'group' && curGroup.unsub) { curGroup.unsub(); curGroup = { id: null }; }
  if (r.v === 'score' && r.key) { rememberScoreKey(r.id, r.key); history.replaceState(null, '', location.pathname + location.search + '#score-' + r.id); if (cur.id === r.id) { cur.id = null; } }
  if (r.v === 'event' || r.v === 'score') openEvent(r.id);
  else if (r.v === 'new') renderForm();
  else if (r.v === 'edit') renderForm(r.id);
  else if (r.v === 'group') openGroup(r.id);
  else if (r.v === 'newgroup') renderGroupForm();
  else if (r.v === 'editgroup') renderGroupForm(r.id);
  else if (r.v === 'account') renderAccount();
  else if (r.v === 'signin') renderSignIn();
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
      const fromLink = /[?&](code|error)=/.test(location.search);
      if (fromLink) history.replaceState(null, '', location.pathname + location.hash);
      const session = data && data.session;
      signedIn = organizer = !!session; authEmail = session ? session.user.email || '' : '';
      // back to the page they signed in from
      try { const back = localStorage.getItem('cf.after'); if (fromLink && session && back != null) { localStorage.removeItem('cf.after'); if (back && back !== 'signin') history.replaceState(null, '', location.pathname + '#' + back); } } catch (e) {}
      me = session ? session.user.id : deviceId();
      store = sbStore(sbClient, me, organizer); canWrite = true;
      if (signedIn) { try { profile = await withTimeout(store.profile(), 8000); } catch (e) { profile = null; } }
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
  if (store.groups) {
    store.groups(list => { groupsList = list; groupsLoaded = true; if (route().v === 'list') renderList(); });
    store.mine(x => { myStuff = x; if (route().v === 'list') renderList(); });
  }
  show();
}
boot();
}
