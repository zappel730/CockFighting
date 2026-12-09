\set ON_ERROR_STOP 0
\pset tuples_only on
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into public.events (id, name, event_date, scoring) values ('cccccccc-0000-0000-0000-000000000001', 'Points', current_date + 3, '{"points":{"birdie":3}}');
reset role;
set role anon; set request.jwt.claim.sub = '';
select 'anon sees points: birdie ' || (public.get_event('cccccccc-0000-0000-0000-000000000001')->'scoring'->'points'->>'birdie');
reset role;
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select 'scoring as a list (expect error):'; update public.events set scoring = '[1]' where id = 'cccccccc-0000-0000-0000-000000000001';
reset role;
