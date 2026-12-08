\set ON_ERROR_STOP 0
\set QUIET 1
\pset tuples_only on
-- organizer A creates two events
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into public.events (id, name, event_date, max_players, games) values ('aaaaaaaa-0000-0000-0000-000000000001', 'Wed Skins', current_date + 7, 2, '{skins}');
insert into public.events (id, name, event_date, status) values ('aaaaaaaa-0000-0000-0000-000000000002', 'Closed one', current_date + 7, 'closed');
select 'A sees own events: ' || count(*) from public.events;
-- A cannot create an event owned by B
insert into public.events (name, event_date, owner_id) values ('spoof', current_date, '22222222-2222-2222-2222-222222222222');
reset role;

-- a golfer with no account
set role anon; set request.jwt.claim.sub = '';
select 'anon list events (expect error):'; select count(*) from public.events;
select 'anon list signups (expect error):'; select count(*) from public.signups;
select 'anon get_event name: ' || (public.get_event('aaaaaaaa-0000-0000-0000-000000000001')->>'name');
select 'anon get_event is_owner: ' || (public.get_event('aaaaaaaa-0000-0000-0000-000000000001')->>'is_owner');
select 'join Dana: ' || (public.join_event('aaaaaaaa-0000-0000-0000-000000000001', 'Dana', 8, 'cart') ? 'cancel_token');
select 'join dana again (expect name_taken):'; select public.join_event('aaaaaaaa-0000-0000-0000-000000000001', ' dana ', 8);
select 'join blank (expect name_required):'; select public.join_event('aaaaaaaa-0000-0000-0000-000000000001', '   ');
select 'join closed event (expect signups_closed):'; select public.join_event('aaaaaaaa-0000-0000-0000-000000000002', 'Raj');
select 'join missing event (expect event_not_found):'; select public.join_event('aaaaaaaa-0000-0000-0000-00000000000f', 'Raj');
select 'cancel_token hidden from get_event: ' || (public.get_event('aaaaaaaa-0000-0000-0000-000000000001')::text not like '%cancel_token%');
select 'anon delete signup directly (expect error):'; delete from public.signups;
reset role;

-- leave with wrong and right token
create temp table t as select public.join_event('aaaaaaaa-0000-0000-0000-000000000001', 'Raj', 12) as r;
grant select on t to anon;
set role anon;
select 'leave wrong token: ' || public.leave_event(((select r from t)->>'id')::uuid, gen_random_uuid());
select 'leave right token: ' || public.leave_event(((select r from t)->>'id')::uuid, ((select r from t)->>'cancel_token')::uuid);
select 'players now: ' || jsonb_array_length(public.get_event('aaaaaaaa-0000-0000-0000-000000000001')->'signups');
reset role;

-- organizer B cannot see or touch A's event
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select 'B sees events: ' || count(*) from public.events;
update public.events set name = 'hacked'; select 'B update hit rows: done';
delete from public.signups; 
select 'B sees signups: ' || count(*) from public.signups;
reset role;
select 'name after B update: ' || name from public.events where id = 'aaaaaaaa-0000-0000-0000-000000000001';
select 'signups after B delete: ' || count(*) from public.signups;

-- owner A: can add players even when closed, sees signups, can remove them, can close
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select 'A joins closed event as owner: ' || (public.join_event('aaaaaaaa-0000-0000-0000-000000000002', 'Guest') ? 'id');
select 'A is_owner: ' || (public.get_event('aaaaaaaa-0000-0000-0000-000000000001')->>'is_owner');
select 'A sees signups: ' || count(*) from public.signups;
select 'A reads cancel_token (expect error):'; select cancel_token from public.signups;
delete from public.signups where name = 'Dana'; select 'A removed Dana, left: ' || count(*) from public.signups;
update public.events set status = 'closed' where id = 'aaaaaaaa-0000-0000-0000-000000000001'; select 'A closed event';
delete from public.events where id = 'aaaaaaaa-0000-0000-0000-000000000002'; select 'A deleted event 2, signups cascade: ' || count(*) from public.signups;
reset role;
