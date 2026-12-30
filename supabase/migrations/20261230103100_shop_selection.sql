alter table public.profiles
  add column preferred_shop_id uuid references public.businesses(id) on delete set null;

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

create trigger profiles_validate_preferred_shop
before insert or update of preferred_shop_id
on public.profiles
for each row execute function public.validate_preferred_shop();

create or replace function public.list_my_shops()
returns table (
  shop_id uuid,
  name text,
  kind public.business_kind,
  role public.business_role,
  active boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  select
    b.id,
    b.name,
    b.kind,
    m.role,
    m.active
  from public.business_members m
  join public.businesses b on b.id = m.business_id
  where m.user_id = (select auth.uid())
    and m.active
  order by b.name;
$$;

create or replace function public.switch_preferred_shop(p_shop_id uuid)
returns void
language plpgsql
security invoker
set search_path = ''
as $$
begin
  if not public.is_business_member(p_shop_id) then
    raise exception 'shop is not accessible';
  end if;

  update public.profiles
  set preferred_shop_id = p_shop_id
  where id = (select auth.uid());
end;
$$;

grant update (preferred_shop_id) on public.profiles to authenticated;
grant execute on function public.list_my_shops() to authenticated;
grant execute on function public.switch_preferred_shop(uuid) to authenticated;
revoke all on function public.list_my_shops() from public, anon;
revoke all on function public.switch_preferred_shop(uuid) from public, anon;
