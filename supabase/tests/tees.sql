\set ON_ERROR_STOP 0
\pset tuples_only on
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into public.events (id, name, event_date, scoring) values ('dddddddd-0000-0000-0000-000000000001', 'Quota', current_date + 3,
  '{"tees":[{"id":"b","name":"Blue","rating":72.4,"slope":131,"par":72}]}');
reset role;
set role anon; set request.jwt.claim.sub = '';
select 'join with Blue: ' || (public.join_event('dddddddd-0000-0000-0000-000000000001', 'Ann', 12.4, null, 'b') ? 'id');
select 'join with made-up tee: ' || (public.join_event('dddddddd-0000-0000-0000-000000000001', 'Bo', 5, null, 'zzz') ? 'id');
select 'join the old way (no tee): ' || (public.join_event('dddddddd-0000-0000-0000-000000000001', 'Cy', 5) ? 'id');
select 'tees saved: ' || string_agg(coalesce(s->>'tee', 'none'), ',' order by s->>'name') from jsonb_array_elements(public.get_event('dddddddd-0000-0000-0000-000000000001')->'signups') s;
select 'anon change tee (expect error):'; update public.signups set tee = 'b';
reset role;
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
update public.signups set tee = 'x', handicap = 1 where name = 'Bo';
reset role;
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
update public.signups set tee = 'b', handicap = 6.1 where name = 'Bo';
select 'organizer cannot rename a player (expect error):'; update public.signups set name = 'X' where name = 'Bo';
reset role;
select 'Bo after: ' || tee || ' ' || handicap from public.signups where name = 'Bo';
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
update public.signups set tee = 'x', handicap = 1 where name = 'Cy';
reset role;
select 'Cy unchanged by another organizer: ' || (tee is null and handicap = 5) from public.signups where name = 'Cy';
