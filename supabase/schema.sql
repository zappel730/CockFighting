-- CockFighting: events and sign-ups.
-- Paste this whole file into Supabase → SQL Editor → New query, then click Run.
-- It is safe to run more than once.
--
-- Who can do what:
--   * Anyone with an event's link can read that event and its player list, sign up,
--     and later remove their own sign-up (using a private token kept on their device).
--   * Nobody can list other people's events: there is no public read access to the tables.
--   * A signed-in organizer creates events and reads, edits, closes or deletes only their own,
--     and can remove anyone from their own events or change their tees and handicap.
--   * Scores: anyone with the event link can see them. The organizer can always enter them; anyone else
--     only while the organizer has live scoring on, and only with the scoring link (it carries a private key).

-- ---------- tables ----------
create table if not exists public.events (
  id               uuid primary key default gen_random_uuid(),
  owner_id         uuid not null default auth.uid() references auth.users (id) on delete cascade,
  name             text not null check (char_length(name) between 1 and 60),
  event_date       date not null,
  tee_time         time,
  course           text check (char_length(course) <= 60),
  max_players      int,
  signup_deadline  date,
  games            text[] not null default '{}' check (cardinality(games) <= 10),
  fee              text check (char_length(fee) <= 80),
  notes            text check (char_length(notes) <= 600),
  status           text not null default 'open' check (status in ('open', 'closed')),
  created_at       timestamptz not null default now()
);

-- Added later (kept separate so re-running this file updates an existing database):
--   teams: the organizer's saved teams, {"size": 4, "tiers": true, "list": [[signup ids], ...]}
--   max_players: up to 1000 (0 or empty means no limit)
--   scoring: Cock Fight setup, {"points": {"albatross": 16, "eagle": 8, ...},
--            "tees": [{"id": "b", "name": "Blue", "rating": 72.4, "slope": 131, "par": 72}, ...]}
alter table public.events add column if not exists teams jsonb;
alter table public.events add column if not exists scoring jsonb;
alter table public.events drop constraint if exists events_scoring_check;
alter table public.events add constraint events_scoring_check
  check (scoring is null or (jsonb_typeof(scoring) = 'object' and pg_column_size(scoring) < 20000));
alter table public.events drop constraint if exists events_teams_check;
alter table public.events add constraint events_teams_check
  check (teams is null or (jsonb_typeof(teams) = 'object' and pg_column_size(teams) < 200000));
alter table public.events drop constraint if exists events_max_players_check;
alter table public.events add constraint events_max_players_check check (max_players between 0 and 1000);
create index if not exists events_owner_idx on public.events (owner_id, event_date);

create table if not exists public.signups (
  id            uuid primary key default gen_random_uuid(),
  event_id      uuid not null references public.events (id) on delete cascade,
  name          text not null check (char_length(name) between 1 and 40),
  handicap      numeric(4, 1) check (handicap between -10 and 54),
  note          text check (char_length(note) <= 100),
  cancel_token  uuid not null default gen_random_uuid(),
  created_at    timestamptz not null default now()
);
create index if not exists signups_event_idx on public.signups (event_id, created_at);
-- Added later: the id of the tees this player plays (one of the event's scoring.tees).
alter table public.signups add column if not exists tee text;
alter table public.signups drop constraint if exists signups_tee_check;
alter table public.signups add constraint signups_tee_check check (char_length(tee) <= 40);

-- Added later: live scoring. Scores are one row per player per round, with 18 holes. Nobody reads or writes this
-- table directly: scores are read with get_event and entered with set_score.
alter table public.events add column if not exists live_scoring boolean not null default false;
alter table public.events add column if not exists score_key uuid not null default gen_random_uuid();
create table if not exists public.scores (
  signup_id   uuid not null references public.signups (id) on delete cascade,
  event_id    uuid not null references public.events (id) on delete cascade,
  round       smallint not null default 1 check (round between 1 and 4),
  strokes     smallint[] not null default array_fill(null::smallint, array[18]) check (array_length(strokes, 1) = 18),
  updated_at  timestamptz not null default now(),
  primary key (signup_id, round)
);
-- databases made before rounds existed: add the round and key scores by player and round
alter table public.scores add column if not exists round smallint not null default 1;
alter table public.scores drop constraint if exists scores_round_check;
alter table public.scores add constraint scores_round_check check (round between 1 and 4);
do $$ begin
  if exists (select 1 from pg_constraint c where c.conrelid = 'public.scores'::regclass and c.contype = 'p' and array_length(c.conkey, 1) = 1) then
    alter table public.scores drop constraint scores_pkey;
    alter table public.scores add primary key (signup_id, round);
  end if;
end $$;
create index if not exists scores_event_idx on public.scores (event_id);
alter table public.scores enable row level security;
revoke all on public.scores from anon, authenticated;

-- ---------- table access: organizers only, through row level security ----------
alter table public.events  enable row level security;
alter table public.signups enable row level security;

revoke all on public.events, public.signups from anon, authenticated;
grant select, insert, update, delete on public.events to authenticated;
grant select (id, event_id, name, handicap, note, tee, created_at), delete on public.signups to authenticated;
grant update (handicap, tee) on public.signups to authenticated;

drop policy if exists "organizers read own events"   on public.events;
drop policy if exists "organizers create events"     on public.events;
drop policy if exists "organizers edit own events"   on public.events;
drop policy if exists "organizers delete own events" on public.events;
create policy "organizers read own events"   on public.events for select to authenticated using (owner_id = (select auth.uid()));
create policy "organizers create events"     on public.events for insert to authenticated with check (owner_id = (select auth.uid()));
create policy "organizers edit own events"   on public.events for update to authenticated using (owner_id = (select auth.uid())) with check (owner_id = (select auth.uid()));
create policy "organizers delete own events" on public.events for delete to authenticated using (owner_id = (select auth.uid()));

drop policy if exists "organizers read sign-ups to own events"   on public.signups;
drop policy if exists "organizers remove sign-ups to own events" on public.signups;
drop policy if exists "organizers edit sign-ups to own events" on public.signups;
create policy "organizers read sign-ups to own events" on public.signups for select to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.owner_id = (select auth.uid())));
create policy "organizers remove sign-ups to own events" on public.signups for delete to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.owner_id = (select auth.uid())));
create policy "organizers edit sign-ups to own events" on public.signups for update to authenticated
  using (exists (select 1 from public.events e where e.id = event_id and e.owner_id = (select auth.uid())))
  with check (exists (select 1 from public.events e where e.id = event_id and e.owner_id = (select auth.uid())));

-- ---------- public actions: work for anyone who has the event's id ----------

-- The event, its player list and scores, as one JSON object, or null if there is no such event.
-- can_score says whether the caller may enter scores: the organizer always, anyone else only while live
-- scoring is on and with the event's scoring key (from the scoring link). Only the organizer gets the key.
drop function if exists public.get_event(uuid);
create or replace function public.get_event(p_event uuid, p_key uuid default null)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', e.id, 'name', e.name, 'event_date', e.event_date, 'tee_time', to_char(e.tee_time, 'HH24:MI'),
    'course', e.course, 'max_players', e.max_players, 'signup_deadline', e.signup_deadline,
    'games', to_jsonb(e.games), 'fee', e.fee, 'notes', e.notes, 'status', e.status, 'teams', e.teams, 'scoring', e.scoring,
    'is_owner', coalesce(e.owner_id = auth.uid(), false),
    'live_scoring', e.live_scoring,
    'can_score', coalesce(e.owner_id = auth.uid(), false) or (e.live_scoring and p_key is not null and p_key = e.score_key),
    'score_key', case when e.owner_id = auth.uid() then e.score_key end,
    -- scores: { signup id: { round: [18 holes] } }
    'scores', coalesce((select jsonb_object_agg(x.signup_id, x.rounds) from (
        select sc.signup_id, jsonb_object_agg(sc.round, to_jsonb(sc.strokes)) as rounds
        from public.scores sc where sc.event_id = e.id group by sc.signup_id) x), '{}'::jsonb),
    'signups', coalesce((
      select jsonb_agg(jsonb_build_object('id', s.id, 'name', s.name, 'handicap', s.handicap, 'note', s.note, 'tee', s.tee, 'created_at', s.created_at)
                       order by s.created_at, s.id)
      from public.signups s where s.event_id = e.id), '[]'::jsonb))
  from public.events e where e.id = p_event;
$$;

-- Sign up. Returns the new sign-up's id and a private token that lets this device remove it later.
-- p_tee is the id of one of the event's tees; anything else is ignored.
drop function if exists public.join_event(uuid, text, numeric, text);
create or replace function public.join_event(p_event uuid, p_name text, p_handicap numeric default null, p_note text default null, p_tee text default null)
returns jsonb
language plpgsql volatile security definer set search_path = ''
as $$
declare
  e public.events;
  n text := btrim(coalesce(p_name, ''));
  s public.signups;
  cap int;
begin
  select * into e from public.events where id = p_event for update;
  if not found then raise exception 'event_not_found' using errcode = 'P0002'; end if;
  if e.owner_id is distinct from auth.uid() then
    if e.status <> 'open' then raise exception 'signups_closed' using errcode = 'P0001'; end if;
    if e.event_date < current_date or (e.signup_deadline is not null and e.signup_deadline < current_date) then
      raise exception 'signups_closed' using errcode = 'P0001';
    end if;
  end if;
  if n = '' then raise exception 'name_required' using errcode = 'P0001'; end if;
  if exists (select 1 from public.signups where event_id = p_event and lower(name) = lower(n)) then
    raise exception 'name_taken' using errcode = 'P0001';
  end if;
  -- events with a limit keep a waitlist; "no limit" still stops at 1000 to keep out floods of fake sign-ups
  cap := case when coalesce(e.max_players, 0) > 0 then greatest(e.max_players * 2, e.max_players + 50) else 1000 end;
  if (select count(*) from public.signups where event_id = p_event) >= cap then
    raise exception 'event_full' using errcode = 'P0001';
  end if;
  insert into public.signups (event_id, name, handicap, note, tee)
    values (p_event, n, p_handicap, nullif(btrim(coalesce(p_note, '')), ''),
            case when exists (select 1 from jsonb_array_elements(case when jsonb_typeof(e.scoring -> 'tees') = 'array' then e.scoring -> 'tees' else '[]'::jsonb end) t
                              where t ->> 'id' = p_tee) then p_tee end)
    returning * into s;
  return jsonb_build_object('id', s.id, 'cancel_token', s.cancel_token);
end;
$$;

-- Remove your own sign-up with the token you got when you signed up.
create or replace function public.leave_event(p_signup uuid, p_token uuid)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
begin
  delete from public.signups where id = p_signup and cancel_token = p_token;
  return found;
end;
$$;

-- Enter (or clear, with null) one player's score on one hole of one round.
drop function if exists public.set_score(uuid, uuid, int, int, uuid);
create or replace function public.set_score(p_event uuid, p_signup uuid, p_hole int, p_strokes int, p_key uuid default null, p_round int default 1)
returns boolean
language plpgsql volatile security definer set search_path = ''
as $$
declare
  e public.events;
begin
  select * into e from public.events where id = p_event;
  if not found then raise exception 'event_not_found' using errcode = 'P0002'; end if;
  if not (coalesce(e.owner_id = auth.uid(), false) or (e.live_scoring and p_key is not null and p_key = e.score_key)) then
    raise exception 'not_allowed' using errcode = '42501';
  end if;
  if p_hole is null or p_hole not between 1 and 18 then raise exception 'bad_hole' using errcode = 'P0001'; end if;
  if p_strokes is not null and p_strokes not between 1 and 20 then raise exception 'bad_score' using errcode = 'P0001'; end if;
  if p_round is null or p_round not between 1 and 4 then raise exception 'bad_round' using errcode = 'P0001'; end if;
  if not exists (select 1 from public.signups where id = p_signup and event_id = p_event) then
    raise exception 'player_not_found' using errcode = 'P0002';
  end if;
  insert into public.scores (signup_id, event_id, round) values (p_signup, p_event, p_round) on conflict (signup_id, round) do nothing;
  update public.scores set strokes[p_hole] = p_strokes, updated_at = now() where signup_id = p_signup and round = p_round;
  return true;
end;
$$;

revoke all on function public.get_event(uuid, uuid) from public;
revoke all on function public.set_score(uuid, uuid, int, int, uuid, int) from public;
revoke all on function public.join_event(uuid, text, numeric, text, text) from public;
revoke all on function public.leave_event(uuid, uuid) from public;
grant execute on function public.get_event(uuid, uuid) to anon, authenticated;
grant execute on function public.set_score(uuid, uuid, int, int, uuid, int) to anon, authenticated;
grant execute on function public.join_event(uuid, text, numeric, text, text) to anon, authenticated;
grant execute on function public.leave_event(uuid, uuid) to anon, authenticated;
