begin;

select plan(7);

select has_table('public', 'profiles', 'profiles table exists');
select has_table('public', 'businesses', 'businesses table exists');
select has_table('public', 'business_members', 'business_members table exists');
select is(
  exists (
    select 1
    from pg_proc p
    join pg_namespace n on n.oid = p.pronamespace
    where n.nspname = 'public'
      and p.proname = 'create_profile_for_auth_user'
  ),
  true,
  'profile trigger function exists'
);
select has_function(
  'public',
  'create_shop_for_current_user',
  array['text'],
  'shop creation RPC exists'
);
select is(
  exists (
    select 1
    from pg_trigger t
    join pg_class c on c.oid = t.tgrelid
    join pg_namespace n on n.oid = c.relnamespace
    where n.nspname = 'auth'
      and c.relname = 'users'
      and t.tgname = 'auth_user_profile_created'
      and not t.tgisinternal
  ),
  true,
  'auth profile trigger exists'
);
select is(
  pg_get_functiondef('public.create_profile_for_auth_user()'::regprocedure) !~ 'insert into public\.businesses',
  true,
  'profile trigger does not insert businesses directly'
);

select * from finish();
rollback;
