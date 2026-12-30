create or replace function public.create_shop_for_current_user(p_name text)
returns uuid
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop_id uuid;
  v_user_id uuid;
begin
  v_user_id := (select auth.uid());
  if v_user_id is null then
    raise exception 'Authentification requise';
  end if;

  if coalesce(trim(p_name), '') = '' then
    raise exception 'Nom de boutique requis';
  end if;

  select b.id
  into v_shop_id
  from public.businesses b
  join public.business_members m on m.business_id = b.id
  where m.user_id = v_user_id
    and m.active
    and b.created_by = v_user_id
  order by b.created_at
  limit 1;

  if v_shop_id is null then
    insert into public.businesses (name, kind, created_by)
    values (trim(p_name), 'SHOP', v_user_id)
    returning id into v_shop_id;
  end if;

  update public.profiles
  set preferred_shop_id = v_shop_id
  where id = v_user_id;

  return v_shop_id;
end;
$$;

revoke all on function public.create_shop_for_current_user(text) from public, anon;
grant execute on function public.create_shop_for_current_user(text) to authenticated;

create or replace function public.create_profile_for_auth_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_shop_id uuid;
  v_shop_name text;
begin
  insert into public.profiles (id, display_name)
  values (
    new.id,
    coalesce(new.raw_user_meta_data->>'display_name', '')
  )
  on conflict (id) do nothing;

  v_shop_name := nullif(trim(coalesce(new.raw_user_meta_data->>'shop_name', '')), '');
  if v_shop_name is not null then
    insert into public.businesses (name, kind, created_by)
    values (v_shop_name, 'SHOP', new.id)
    returning id into v_shop_id;

    update public.profiles
    set preferred_shop_id = v_shop_id
    where id = new.id;
  end if;

  return new;
end;
$$;
