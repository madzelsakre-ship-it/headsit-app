create or replace function public.validate_preferred_shop()
returns trigger
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if new.preferred_shop_id is null then
    return new;
  end if;

  if new.id <> (select auth.uid()) then
    raise exception 'cannot update another user profile';
  end if;

  if not public.is_business_member(new.preferred_shop_id) then
    raise exception 'preferred shop is not accessible';
  end if;
  return new;
end;
$$;

create or replace function public.create_profile_for_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'display_name', '')
  )
  on conflict (id) do nothing;

  return new;
end;
$$;
