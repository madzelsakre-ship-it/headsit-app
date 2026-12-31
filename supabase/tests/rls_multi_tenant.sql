begin;

select plan(10);

insert into auth.users (
  instance_id,
  id,
  aud,
  role,
  email,
  encrypted_password,
  email_confirmed_at,
  raw_app_meta_data,
  raw_user_meta_data,
  created_at,
  updated_at
)
values
  ('00000000-0000-0000-0000-000000000000', '11111111-1111-1111-1111-111111111111', 'authenticated', 'authenticated', 'user-a@example.test', '', now(), '{"provider":"email","providers":["email"]}', '{}', now(), now()),
  ('00000000-0000-0000-0000-000000000000', '22222222-2222-2222-2222-222222222222', 'authenticated', 'authenticated', 'user-b@example.test', '', now(), '{"provider":"email","providers":["email"]}', '{}', now(), now());

set local role authenticated;
select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
select set_config('request.jwt.claim.role', 'authenticated', true);

insert into public.businesses (id, name, kind, created_by)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Boutique A', 'SHOP', '11111111-1111-1111-1111-111111111111');

select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);
insert into public.businesses (id, name, kind, created_by)
values ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb', 'Boutique B', 'SHOP', '22222222-2222-2222-2222-222222222222');

select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
select is(count(*)::integer, 1, 'User A sees only its own shop') 
from public.businesses 
where id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

select is(count(*)::integer, 0, 'User A cannot read shop B')
from public.businesses
where id = 'bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';

insert into public.live_sessions (shop_id, title, opened_by, status)
values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa', 'Live A', '11111111-1111-1111-1111-111111111111', 'OUVERT');

select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);
select is(count(*)::integer, 0, 'User B cannot read shop A live sessions')
from public.live_sessions
where shop_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
select is(count(*)::integer, 1, 'User A reads its live session')
from public.live_sessions
where shop_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

reset role;
insert into public.orders (
  id,
  business_id,
  shop_id,
  live_session_id,
  customer_name,
  created_by,
  request_key
)
select
  'cccccccc-cccc-cccc-cccc-cccccccccccc',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
  id,
  'Client A',
  '11111111-1111-1111-1111-111111111111',
  'dddddddd-dddd-dddd-dddd-dddddddddddd'
from public.live_sessions
where shop_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'
limit 1;
set local role authenticated;

select set_config('request.jwt.claim.sub', '22222222-2222-2222-2222-222222222222', true);
select is(count(*)::integer, 0, 'User B cannot read shop A orders')
from public.orders
where shop_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

select throws_ok(
  $$insert into public.orders (
    business_id,
    shop_id,
    live_session_id,
    customer_name,
    created_by,
    request_key
  ) values (
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',
    null,
    'Forbidden by RLS',
    '22222222-2222-2222-2222-222222222222',
    'eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'
  )$$,
  '42501',
  'new row violates row-level security policy for table "orders"',
  'User B cannot create orders in shop A'
);

select set_config('request.jwt.claim.sub', '11111111-1111-1111-1111-111111111111', true);
select is(count(*)::integer, 1, 'User A can read its order')
from public.orders
where id = 'cccccccc-cccc-cccc-cccc-cccccccccccc';

set local role anon;
select set_config('request.jwt.claim.sub', '', true);
select is(count(*)::integer, 0, 'Anonymous token cannot read shop A')
from public.live_sessions
where shop_id = 'aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa';

select is(count(*)::integer, 0, 'Anonymous token cannot read businesses')
from public.businesses;

select is(count(*)::integer, 0, 'Anonymous token cannot read payments')
from public.payments;

select * from finish();
rollback;
