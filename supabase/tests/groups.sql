-- Groups and player accounts. Run after access-rules.sql (needs the stub users).
\set ON_ERROR_STOP 0
\set QUIET 1
\pset tuples_only on
insert into auth.users values ('33333333-3333-3333-3333-333333333333') on conflict do nothing;
-- organizer A makes a group and an event in it
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
insert into public.groups (id, name) values ('99999999-0000-0000-0000-000000000001', 'Tuesday Game');
insert into public.events (id, name, event_date, group_id, scoring) values ('99999999-0000-0000-0000-0000000000e1', 'Week 1', current_date + 3, '99999999-0000-0000-0000-000000000001',
  '{"tees":[{"id":"b","name":"Blue","rating":72,"slope":113,"par":72}]}');
insert into public.group_members (group_id, name, handicap) values ('99999999-0000-0000-0000-000000000001', 'Ann', 4.2);
select 'A adds Ann by hand: ' || count(*) from public.group_members;
reset role;

-- B can't see A's group, put an event in it, or add members
set role authenticated; set request.jwt.claim.sub = '22222222-2222-2222-2222-222222222222';
select 'B sees groups: ' || count(*) from public.groups;
select 'B event in A''s group (expect error):'; insert into public.events (name, event_date, group_id) values ('sneak', current_date, '99999999-0000-0000-0000-000000000001');
select 'B adds member to A''s group (expect error):'; insert into public.group_members (group_id, name) values ('99999999-0000-0000-0000-000000000001', 'Spy');
select 'B add_group_to_event (expect not_allowed):'; select public.add_group_to_event('99999999-0000-0000-0000-0000000000e1');
reset role;

-- a guest joins the group, then leaves with the token
create temp table gj as select public.join_group('99999999-0000-0000-0000-000000000001', 'Guest Gus', 18) as r;
grant select on gj to anon, authenticated;
set role anon; set request.jwt.claim.sub = '';
select 'anon reads group: ' || (public.get_group('99999999-0000-0000-0000-000000000001')->>'name') || ', members ' || jsonb_array_length(public.get_group('99999999-0000-0000-0000-000000000001')->'members')
  || ', events ' || jsonb_array_length(public.get_group('99999999-0000-0000-0000-000000000001')->'events');
select 'anon reads group tables (expect error):'; select count(*) from public.group_members;
select 'duplicate name (expect name_taken):'; select public.join_group('99999999-0000-0000-0000-000000000001', 'ann');
select 'token hidden: ' || (public.get_group('99999999-0000-0000-0000-000000000001')::text not like '%cancel_token%');
select 'leave wrong token: ' || public.leave_group(((select r from gj)->>'id')::uuid, gen_random_uuid());
select 'leave right token: ' || public.leave_group(((select r from gj)->>'id')::uuid, ((select r from gj)->>'cancel_token')::uuid);
select 'anon my_stuff (expect error):'; select public.my_stuff();
reset role;

-- player C signs in: joins the group and the event, then leaves the event without a token
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
insert into public.profiles (name, handicap) values ('Cy', 9.1);
select 'C profile: ' || name from public.profiles;
select 'C makes profile for someone else (expect error):'; insert into public.profiles (user_id, name) values ('11111111-1111-1111-1111-111111111111', 'x');
select 'C joins group: ' || (public.join_group('99999999-0000-0000-0000-000000000001', 'Cy', 9.1) ? 'id');
select 'C member is mine: ' || (select count(*) from jsonb_array_elements(public.get_group('99999999-0000-0000-0000-000000000001')->'members') m where (m->>'mine')::boolean);
create temp table cj as select public.join_event('99999999-0000-0000-0000-0000000000e1', 'Cy', 9.1) as r;
select 'C signup is mine: ' || (select count(*) from jsonb_array_elements(public.get_event('99999999-0000-0000-0000-0000000000e1')->'signups') s where (s->>'mine')::boolean);
select 'C event shows group: ' || (public.get_event('99999999-0000-0000-0000-0000000000e1')->'group'->>'name');
select 'C my_stuff: groups ' || jsonb_array_length(public.my_stuff()->'groups') || ', events ' || jsonb_array_length(public.my_stuff()->'events');
select 'C leaves event without token: ' || public.leave_event(((select r from cj)->>'id')::uuid, null);
reset role;
set role anon; set request.jwt.claim.sub = '';
create temp table aj as select public.join_event('99999999-0000-0000-0000-0000000000e1', 'Walk-in') as r;
grant select on aj to authenticated;
reset role;
set role authenticated; set request.jwt.claim.sub = '33333333-3333-3333-3333-333333333333';
select 'C removes a guest''s sign-up (expect false): ' || public.leave_event((select (r->>'id')::uuid from aj), null);
reset role;

-- A adds the whole group to the event: Ann and Cy, once; the one set of tees is filled in
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select 'A adds group: ' || public.add_group_to_event('99999999-0000-0000-0000-0000000000e1');
select 'A adds group again: ' || public.add_group_to_event('99999999-0000-0000-0000-0000000000e1');
select 'signups: ' || string_agg(name || '/' || coalesce(tee, '-'), ', ' order by name) from public.signups where event_id = '99999999-0000-0000-0000-0000000000e1';
select 'A sees members: ' || count(*) from public.group_members;
select 'A reads member tokens (expect error):'; select cancel_token from public.group_members;
update public.groups set status = 'closed'; select 'A closed the group';
reset role;
set role anon; set request.jwt.claim.sub = '';
select 'join closed group (expect group_closed):'; select public.join_group('99999999-0000-0000-0000-000000000001', 'Late');
reset role;
set role authenticated; set request.jwt.claim.sub = '11111111-1111-1111-1111-111111111111';
select 'A adds to closed group: ' || (public.join_group('99999999-0000-0000-0000-000000000001', 'Late') ? 'id');
delete from public.groups; select 'A deleted group; event kept without group: ' || count(*) from public.events where id = '99999999-0000-0000-0000-0000000000e1' and group_id is null;
reset role;
