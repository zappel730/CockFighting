/* Event sign-up pages: organizers create events and share a link; golfers sign up.
   Data lives in the artifact's shared db when available, otherwise on this device only. */
{
// On the real website, links point at this page; inside the Claude preview, at the artifact.
const SHARE_BASE = window.self === window.top && location.protocol.startsWith('http')
  ? location.origin + location.pathname
  : 'https://claude.ai/artifact/BmZsf1AXfgj2zDA7XMpNu4';
const GAMES = [['skins', 'Skins'], ['nassau', 'Nassau'], ['wolf', 'Wolf'], ['nines', 'Nines'], ['vegas', 'Vegas'], ['scotch', 'Scotch'], ['birdies', 'Birdies'], ['lrc', 'Left Right Center']];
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
    saveEvent: (id, e) => db.doc('events/' + id).set(e),
    patchEvent: (id, p) => db.doc('events/' + id).update(p),
    async deleteEvent(id) {
      const s = await db.collection('events/' + id + '/players').get();
      for (const d of s.docs) await db.doc('events/' + id + '/players/' + d.id).delete();
      await db.doc('events/' + id).delete();
    },
    addPlayer: (id, pid, p) => db.doc('events/' + id + '/players/' + pid).set(p),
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
    async saveEvent(id, e) { data.events[id] = e; emit(); },
    async patchEvent(id, p) { Object.assign(data.events[id], p); emit(); },
    async deleteEvent(id) { delete data.events[id]; delete data.players[id]; emit(); },
    async addPlayer(id, pid, p) { (data.players[id] = data.players[id] || {})[pid] = p; emit(); },
    async removePlayer(id, pid) { if (data.players[id]) delete data.players[id][pid]; emit(); }
  };
}

let store = null, me = null, canWrite = true, organizer = false;
let events = [], eventsLoaded = false;
const counts = {}, countSubs = {};
let cur = { id: null, ev: undefined, players: [], unsubs: [], loaded: false };
let groupsOn = false;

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
  if (!eventsLoaded) { $('view').innerHTML = '<div class="wrap"><section class="card"><p class="note" id="loadnote">Loading events…</p></section></div>'; return; }
  const t = today();
  const up = events.filter(e => !e.date || e.date >= t).sort((a, b) => (a.date || '').localeCompare(b.date || '') || (a.time || '').localeCompare(b.time || ''));
  const past = events.filter(e => e.date && e.date < t).sort((a, b) => b.date.localeCompare(a.date));
  $('view').innerHTML = `<div class="wrap"><section class="card"><h2>Upcoming</h2>
    ${up.length ? `<div class="elist">${up.map(evCard).join('')}</div>` : `<div class="empty">No upcoming events yet.${organizer ? '<br><br><a class="btn gold" href="#new">Create your first event</a>' : ''}</div>`}
    ${past.length ? `<details class="past"><summary>Past events (${past.length})</summary><div class="elist">${past.map(evCard).join('')}</div></details>` : ''}
  </section></div>`;
}

/* ---------- create / edit ---------- */
function renderForm(editId) {
  const e = editId ? events.find(x => x.id === editId) || {} : { max: 16, games: ['skins'] };
  setHero(`<div class="txt"><h1>${editId ? 'Edit event' : 'Create an event'}</h1><p>You'll get a link to share as soon as you save.</p></div>`);
  if (!organizer) { $('view').innerHTML = '<div class="wrap"><section class="card"><p>Only the organizer can create events.</p></section></div>'; return; }
  $('view').innerHTML = `<div class="wrap"><section class="card"><form id="evf" novalidate>
    <div><label for="f-name">Event name <span class="req">*</span></label><input type="text" id="f-name" maxlength="60" placeholder="Wednesday Skins" value="${esc(e.name)}"></div>
    <div class="cols">
      <div><label for="f-date">Date <span class="req">*</span></label><input type="date" id="f-date" value="${esc(e.date)}"></div>
      <div><label for="f-time">First tee time</label><input type="time" id="f-time" value="${esc(e.time)}"></div>
      <div><label for="f-max">Spots</label><input type="number" id="f-max" min="2" max="200" inputmode="numeric" value="${esc(e.max)}"></div>
      <div><label for="f-deadline">Sign-ups close</label><input type="date" id="f-deadline" value="${esc(e.deadline)}"></div>
    </div>
    <div><label for="f-course">Course</label><input type="text" id="f-course" maxlength="60" placeholder="Course or club name" value="${esc(e.course)}"></div>
    <div><span id="glab" style="display:block;font-size:14px;color:var(--mute);font-weight:600;margin-bottom:6px">Games</span><div class="gpick" role="group" aria-labelledby="glab">${GAMES.map(([id, n]) => `<label><input type="checkbox" name="g" value="${id}"${(e.games || []).includes(id) ? ' checked' : ''}>${n}</label>`).join('')}</div></div>
    <div><label for="f-fee">Entry and stakes</label><input type="text" id="f-fee" maxlength="80" placeholder="$20 skins buy-in, $5 Nassau" value="${esc(e.fee)}"></div>
    <div><label for="f-notes">Notes for players</label><textarea id="f-notes" maxlength="600" placeholder="Shotgun start, carts included, bring cash for the skins pot.">${esc(e.notes)}</textarea></div>
    <p class="err" id="ferr" role="alert"></p>
    <div style="display:flex;gap:10px;flex-wrap:wrap"><button class="btn gold" type="submit" id="fsave">${editId ? 'Save changes' : 'Create event and get link'}</button><a class="btn" href="${editId ? '#e-' + esc(editId) : '#events'}">Cancel</a></div>
  </form></section></div>`;
  $('f-name').focus();
  $('evf').addEventListener('submit', async ev => {
    ev.preventDefault();
    const v = id => $(id).value.trim();
    const name = v('f-name'), date = v('f-date'), deadline = v('f-deadline');
    if (!name) return fail('Give the event a name.', 'f-name');
    if (!date) return fail('Pick a date.', 'f-date');
    if (deadline && deadline > date) return fail('Sign-ups should close on or before the event date.', 'f-deadline');
    const data = Object.assign({}, editId ? events.find(x => x.id === editId) : {}, {
      name, date, deadline, time: v('f-time'), course: v('f-course'), fee: v('f-fee'), notes: $('f-notes').value.trim(),
      max: Math.max(0, parseInt(v('f-max'), 10) || 0), games: [...document.querySelectorAll('input[name=g]:checked')].map(x => x.value)
    });
    delete data.id;
    if (!editId) Object.assign(data, { status: 'open', createdBy: me, createdAt: new Date().toISOString() });
    const id = editId || newId();
    $('fsave').disabled = true;
    try { await store.saveEvent(id, data); location.hash = 'e-' + id; }
    catch (e) { $('fsave').disabled = false; fail(e && e.code === 'quota_exceeded' ? 'Storage is full. Delete some old events and try again.' : 'Couldn’t save the event. Check your connection and try again.'); }
  });
}
function fail(msg, focusId) { $('ferr').textContent = msg; if (focusId) $(focusId).focus(); }

/* ---------- event page ---------- */
function openEvent(id) {
  if (cur.id === id) return renderEvent();
  cur.unsubs.forEach(u => u());
  cur = { id, ev: undefined, players: [], unsubs: [], loaded: false };
  groupsOn = false;
  const timer = setTimeout(() => { if (!cur.loaded) { const n = $('evload'); if (n) n.textContent = 'Can’t reach this event yet. It will appear when the connection returns.'; } }, 10000);
  cur.unsubs.push(store.event(id, (ev, cache) => { cur.ev = ev; if (!cache) { cur.loaded = true; clearTimeout(timer); } if (route().id === id) renderEvent(); }, () => { cur.loaded = true; clearTimeout(timer); cur.ev = cur.ev || null; renderEvent(); }));
  cur.unsubs.push(store.players(id, ps => { cur.players = sortPlayers(ps); if (route().id === id) renderEvent(); }, () => {}));
  renderEvent();
}

function makeGroups(ps) {
  const k = Math.ceil(ps.length / 4); if (!k) return [];
  const sorted = ps.slice().sort((a, b) => (+a.hcp || 0) - (+b.hcp || 0));
  const g = Array.from({ length: k }, () => []);
  sorted.forEach((p, i) => { const r = Math.floor(i / k), c = i % k; g[r % 2 ? k - 1 - c : c].push(p); });
  return g;
}

function renderEvent() {
  const ev = cur.ev;
  if (ev === undefined) { setHero('<div class="txt"><h1>Loading event…</h1></div>'); $('view').innerHTML = '<div class="wrap"><section class="card"><p class="note" id="evload">Loading…</p></section></div>'; return; }
  if (ev === null) {
    setHero('<div class="txt"><h1>Event not found</h1><p>The link may be wrong, or the organizer removed this event.</p></div>');
    $('view').innerHTML = `<div class="wrap"><section class="card"><a class="btn" href="#events">See all events</a></section></div>`; return;
  }
  const ps = cur.players, max = +ev.max || 0;
  const inList = max ? ps.slice(0, max) : ps, wait = max ? ps.slice(max) : [];
  const st = state(ev, ps.length);
  setHero(`${calBlock(ev.date)}<div class="txt"><h1>${esc(ev.name)}</h1><p>${esc([fmtDay(ev.date, { weekday: 'long', month: 'long', day: 'numeric' }), fmtTime(ev.time) && 'first tee ' + fmtTime(ev.time), ev.course].filter(Boolean).join(' · '))}</p><div class="chips">${chips(ev.games)}</div></div>`);

  const mine = ps.filter(p => p.by && p.by === me);
  let formHtml;
  if (st === 'closed' && !organizer) formHtml = `<h2>Sign-ups are closed</h2><p>Contact the organizer if you need to change your spot.</p>`;
  else if (!canWrite) formHtml = `<h2>Sign up</h2><p>This preview can only take sign-ups from people the organizer has invited. Ask them to add you.</p>`;
  else formHtml = `<h2>${mine.length ? 'Add another player' : st === 'full' ? 'Join the waitlist' : 'Sign up'}</h2>
    ${mine.length ? `<p class="ok">You're in as ${mine.map(p => esc(p.name)).join(', ')}.</p>` : ''}
    <form id="suf" novalidate>
      <div><label for="s-name">Name <span class="req">*</span></label><input type="text" id="s-name" maxlength="40" autocomplete="name"></div>
      <div class="cols"><div><label for="s-hcp">Handicap</label><input type="number" id="s-hcp" step="0.1" min="-10" max="54" inputmode="decimal"></div></div>
      <div><label for="s-note">Note for the organizer</label><input type="text" id="s-note" maxlength="100" placeholder="Pair me with Raj, need a cart…"></div>
      <p class="err" id="serr" role="alert"></p>
      <button class="btn gold" type="submit" id="ssave">${st === 'full' ? 'Join the waitlist' : 'Sign me up'}</button>
      ${st === 'closed' ? '<p class="note">Sign-ups are closed to players. As the organizer you can still add people.</p>' : ''}
    </form>`;

  const row = p => `<li><div><span class="nm">${esc(p.name)}</span>${p.by && p.by === me ? '<span class="me">You</span>' : ''}<span class="sub">${esc([p.hcp !== '' && p.hcp != null ? 'Handicap ' + p.hcp : '', p.note].filter(Boolean).join(' · '))}</span></div>
    ${organizer || (p.by && p.by === me) ? `<button class="btn sm" data-rm="${esc(p.id)}" aria-label="Remove ${esc(p.name)}">Remove</button>` : '<span></span>'}</li>`;

  const groups = groupsOn ? makeGroups(inList) : [];
  const orgHtml = organizer ? `<section class="card full"><h2>Organizer tools</h2>
      <label for="sharelink">Share this link with your players</label>
      <div class="share"><input id="sharelink" readonly value="${esc(shareUrl(ev.id))}"><button class="btn pri" data-copy="${esc(ev.id)}" data-label="Copy link">Copy link</button></div>
      <div style="display:flex;gap:8px;flex-wrap:wrap;margin-top:14px">
        <button class="btn" id="toggle">${ev.status === 'closed' ? 'Reopen sign-ups' : 'Close sign-ups'}</button>
        <a class="btn" href="#edit-${esc(ev.id)}">Edit details</a>
        <button class="btn" id="copylist" data-label="Copy player list">Copy player list</button>
        <button class="btn" id="mkgroups" ${inList.length < 2 ? 'disabled' : ''}>${groupsOn ? 'Hide groups' : 'Make groups'}</button>
        <button class="btn" id="delev">Delete event</button><span id="confirm"></span>
      </div>
      ${groupsOn ? `<p class="note">Foursomes balanced by handicap: each group gets a mix of low and high handicaps.</p><div class="groups">${groups.map((g, i) => `<div class="group"><h3>Group ${i + 1}${ev.time ? ' · ' + fmtTime(addMin(ev.time, i * 10)) : ''}</h3><ol>${g.map(p => `<li>${esc(p.name)} <small>${p.hcp !== '' && p.hcp != null ? esc(p.hcp) : '–'}</small></li>`).join('')}</ol></div>`).join('')}</div>` : ''}
    </section>` : '';

  $('view').innerHTML = `<div class="wrap two">
    <section class="card full">${statusPill(ev, ps.length)}<div style="margin-top:12px">${meter(inList.length, max)}</div>
      <div class="facts">${ev.fee ? `<div><b>Entry and stakes</b><span>${esc(ev.fee)}</span></div>` : ''}${ev.deadline ? `<div><b>Sign-ups close</b><span>${esc(fmtDay(ev.deadline))}</span></div>` : ''}${ev.time ? `<div><b>First tee</b><span>${esc(fmtTime(ev.time))}</span></div>` : ''}</div>
      ${ev.notes ? `<p class="notes">${esc(ev.notes)}</p>` : ''}</section>
    <section class="card">${formHtml}</section>
    <section class="card"><h2>Who's playing</h2>${inList.length ? `<ol class="plist">${inList.map(row).join('')}</ol>` : '<div class="empty">Nobody yet. Be the first.</div>'}
      ${wait.length ? `<h3 style="margin-top:18px">Waitlist</h3><ol class="plist">${wait.map(row).join('')}</ol>` : ''}</section>
    ${orgHtml}
  </div>`;
  bindEvent(ev);
}
const addMin = (t, m) => { const [h, mm] = t.split(':').map(Number); const x = h * 60 + mm + m; return pad2(Math.floor(x / 60) % 24) + ':' + pad2(x % 60); };

function bindEvent(ev) {
  const f = $('suf');
  if (f) f.addEventListener('submit', async e => {
    e.preventDefault();
    const name = $('s-name').value.trim();
    if (!name) { $('serr').textContent = 'Enter your name.'; $('s-name').focus(); return; }
    if (cur.players.some(p => p.name.toLowerCase() === name.toLowerCase())) { $('serr').textContent = name + ' is already on the list.'; return; }
    const hv = $('s-hcp').value.trim();
    $('ssave').disabled = true;
    try { await store.addPlayer(ev.id, newId(), { name, hcp: hv === '' ? '' : +hv, note: $('s-note').value.trim(), by: me, at: new Date().toISOString() }); }
    catch (err) { $('ssave').disabled = false; $('serr').textContent = err && err.code === 'invalid_argument' ? 'This preview can’t take your sign-up. Ask the organizer to add you.' : 'Couldn’t save. Try again.'; }
  });
  const t = $('toggle'); if (t) t.onclick = () => store.patchEvent(ev.id, { status: ev.status === 'closed' ? 'open' : 'closed' });
  const g = $('mkgroups'); if (g) g.onclick = () => { groupsOn = !groupsOn; renderEvent(); };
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

async function boot() {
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
    try { me = localStorage.getItem('cf.device') || newId(); localStorage.setItem('cf.device', me); } catch (e) { me = 'device'; }
    $('banner').innerHTML = '<p class="banner">Preview mode: events are saved on this device only, so share links won’t show your events to anyone else yet.</p>';
  }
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
