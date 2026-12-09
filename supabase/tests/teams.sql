\set ON_ERROR_STOP 0
\pset tuples_only on
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into public.events (id, name, event_date, max_players) values ('bbbbbbbb-0000-0000-0000-000000000001', 'Big Fight', current_date + 3, 0);
update public.events set teams = '{"size":4,"tiers":true,"list":[["x","y"]]}' where id = 'bbbbbbbb-0000-0000-0000-000000000001';
select 'organizer saved teams: ' || (public.get_event('bbbbbbbb-0000-0000-0000-000000000001')->'teams'->>'size');
select 'max 1000 ok:'; update public.events set max_players = 1000 where id = 'bbbbbbbb-0000-0000-0000-000000000001';
select 'max 1001 (expect error):'; update public.events set max_players = 1001 where id = 'bbbbbbbb-0000-0000-0000-000000000001';
update public.events set max_players = 0 where id = 'bbbbbbbb-0000-0000-0000-000000000001';
select 'teams as text (expect error):'; update public.events set teams = '"hi"' where id = 'bbbbbbbb-0000-0000-0000-000000000001';
reset role;
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
update public.events set teams = null where id = 'bbbbbbbb-0000-0000-0000-000000000001';
reset role;
select 'other organizer could not clear teams: ' || (public.get_event('bbbbbbbb-0000-0000-0000-000000000001')->'teams' is not null);
set role anon; set request.jwt.claim.sub = '';
select 'anon sees teams: ' || (public.get_event('bbbbbbbb-0000-0000-0000-000000000001')->'teams'->>'tiers');
select 'anon update teams (expect error):'; update public.events set teams = null;
do $$ begin for i in 1..60 loop perform public.join_event('bbbbbbbb-0000-0000-0000-000000000001', 'Golfer ' || i, i % 30); end loop; end $$;
select 'no-limit event took 60 sign-ups: ' || jsonb_array_length(public.get_event('bbbbbbbb-0000-0000-0000-000000000001')->'signups');
reset role;
