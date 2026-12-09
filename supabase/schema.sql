-- CockFighting: events and sign-ups.
-- Paste this whole file into Supabase → SQL Editor → New query, then click Run.
-- It is safe to run more than once.
--
-- Who can do what:
--   * Anyone with an event's link can read that event and its player list, sign up,
--     and later remove their own sign-up (using a private token kept on their device).
--   * Nobody can list other people's events: there is no public read access to the tables.
--   * A signed-in organizer creates events and reads, edits, closes or deletes only their own,
--     and can remove anyone from their own events.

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

-- The event and its player list, as one JSON object, or null if there is no such event.
create or replace function public.get_event(p_event uuid)
returns jsonb
language sql stable security definer set search_path = ''
as $$
  select jsonb_build_object(
    'id', e.id, 'name', e.name, 'event_date', e.event_date, 'tee_time', to_char(e.tee_time, 'HH24:MI'),
    'course', e.course, 'max_players', e.max_players, 'signup_deadline', e.signup_deadline,
    'games', to_jsonb(e.games), 'fee', e.fee, 'notes', e.notes, 'status', e.status, 'teams', e.teams, 'scoring', e.scoring,
    'is_owner', coalesce(e.owner_id = auth.uid(), false),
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

revoke all on function public.get_event(uuid) from public;
revoke all on function public.join_event(uuid, text, numeric, text, text) from public;
revoke all on function public.leave_event(uuid, uuid) from public;
grant execute on function public.get_event(uuid) to anon, authenticated;
grant execute on function public.join_event(uuid, text, numeric, text, text) to anon, authenticated;
grant execute on function public.leave_event(uuid, uuid) to anon, authenticated;
